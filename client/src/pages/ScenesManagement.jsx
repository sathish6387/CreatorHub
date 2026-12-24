import { useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  FiArrowUp,
  FiArrowDown,
  FiTrash2,
  FiPlus,
  FiEdit3,
} from "react-icons/fi";
import {
  findProject,
  script,
  episodeScenes,
  locationOf,
  cast,
  moveScene,
  newScene,
  record,
  renumber,
} from "../store";
import ProjectImage from "../components/ProjectImage";
const statuses = ["Planned", "Ready to Shoot", "Shot", "Completed"];
function headingFromDetails(scene) {
  const location = scene.location?.trim();
  if (!location) return "";
  return [scene.setting + ". " + location, scene.time?.trim()]
    .filter(Boolean)
    .join(" - ")
    .toUpperCase();
}
export default function ScenesManagement({ episode }) {
  const { id } = useParams();
  const [scenes, setScenes] = useState(() =>
    episodeScenes(findProject(id), episode),
  );
  const [editing, edit] = useState(null),
    [busy, wait] = useState(false),
    [upload, setUpload] = useState(false);
  const [query, search] = useState(""),
    [filter, select] = useState("");
  const drag = useRef(null);
  const visible = scenes.filter(
    (s) =>
      (!filter || (s.status || "Planned") === filter) &&
      [
        s.sceneTitle,
        s.heading,
        s.notes,
        s.description,
        locationOf(s),
        ...cast(s),
      ]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const done = scenes.filter((s) =>
    ["Shot", "Completed"].includes(s.status),
  ).length;
  async function persist(list) {
    if (busy || upload) return;
    wait(true);
    try {
      const next = renumber(list);
      const active = episode?.activeSceneId || script(id).activeSceneId;
      await record(
        id,
        next,
        next.some((s) => s.id === active) ? active : next[0].id,
        undefined,
        episode,
      );
      setScenes(next);
      edit(null);
    } catch (e) {
      window.alert(e.message);
    } finally {
      wait(false);
    }
  }
  function save(e) {
    e.preventDefault();
    const values = Object.fromEntries(new FormData(e.currentTarget));
    const scene = {
      ...editing,
      ...values,
      characters: values.characters
        .split(",")
        .map((c) => c.trim())
        .filter(Boolean),
    };
    scene.sceneTitle = values.sceneTitle.trim();
    // Keep headings written in the screenplay independent of the planning title.
    if (!editing.heading || editing.heading === headingFromDetails(editing))
      scene.heading = headingFromDetails(scene);
    const list = scenes.some((s) => s.id === scene.id)
      ? scenes.map((s) => (s.id === scene.id ? scene : s))
      : [...scenes, scene];
    persist(list);
  }
  return (
    <section className="planner">
      <div className="plan-bar">
        <Link to={"/projects/" + id}>← Project details</Link>
        <Link to={"/projects/" + id + "/prep?view=progress"}>
          Production progress
        </Link>
        <span>
          {done} of {scenes.length} shot
        </span>
        <progress value={done} max={scenes.length} />
        <button className="gold" onClick={() => edit(newScene())}>
          <FiPlus />
          Add Scene
        </button>
      </div>
      <div className="plan-bar">
        <input
          type="search"
          aria-label="Search scenes"
          placeholder="Search scenes, locations or characters"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        <select
          aria-label="Filter by shooting status"
          value={filter}
          onChange={(e) => select(e.target.value)}
        >
          <option value="">All statuses</option>
          {statuses.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </div>
      <div className="plans">
        {visible.map((s) => {
          const i = scenes.indexOf(s);
          return (
            <article
              key={s.id}
              draggable={!busy}
              onDragStart={(e) => {
                drag.current = i;
                e.dataTransfer.setData("text/plain", s.id);
              }}
              onDragOver={(e) => e.preventDefault()}
              onDragEnd={() => (drag.current = null)}
              onDrop={(e) => {
                e.preventDefault();
                if (drag.current !== null && i !== drag.current)
                  persist(moveScene(scenes, drag.current, i));
              }}
            >
              <div className="plan-bar">
                <b>{s.title}</b>
                <span>{s.status || "Planned"}</span>
                <button
                  aria-label={"Move " + s.title + " up"}
                  disabled={!i || busy}
                  onClick={() => persist(moveScene(scenes, i, i - 1))}
                >
                  <FiArrowUp />
                </button>
                <button
                  aria-label={"Move " + s.title + " down"}
                  disabled={i === scenes.length - 1 || busy}
                  onClick={() => persist(moveScene(scenes, i, i + 1))}
                >
                  <FiArrowDown />
                </button>
              </div>
              <h2>{s.sceneTitle || s.heading || "Untitled scene"}</h2>
              <small>
                {[locationOf(s), s.setting, s.time, ...cast(s)]
                  .filter(Boolean)
                  .join(" · ")}
              </small>
              <p>
                {s.description ||
                  s.blocks.find((b) => b.type === "action")?.content}
              </p>
              {s.notes && <p className="notes">{s.notes}</p>}
              <div className="refs">
                {s.references?.map((src, n) => (
                  <img key={n} src={src} alt={"Reference " + (n + 1)} />
                ))}
              </div>
              <div className="plan-bar">
                <Link
                  to={"/projects/" + id + "/script"}
                  state={{ sceneId: s.id }}
                >
                  Open script
                </Link>
                <button disabled={busy} onClick={() => edit(s)}>
                  <FiEdit3 /> Edit
                </button>
                <button
                  disabled={busy || scenes.length === 1}
                  aria-label={"Delete " + s.title}
                  onClick={() => {
                    if (
                      window.confirm(
                        "Delete this scene from the screenplay and scene plan?",
                      )
                    )
                      persist(scenes.filter((x) => x !== s));
                  }}
                >
                  <FiTrash2 />
                </button>
              </div>
            </article>
          );
        })}
      </div>
      {!visible.length && <p>No scenes found</p>}
      {editing && (
        <div className="shade">
          <form
            role="dialog"
            aria-label="Scene details"
            className="plan-form"
            onSubmit={save}
          >
            <h2>Scene details</h2>
            <label>
              Scene title
              <input
                autoFocus
                required={!editing.heading || !!editing.sceneTitle}
                pattern=".*\S.*"
                name="sceneTitle"
                defaultValue={editing.sceneTitle || ""}
              />
            </label>
            <div className="plan-bar">
              <label>
                Setting
                <select
                  name="setting"
                  defaultValue={
                    editing.setting ||
                    (editing.heading.startsWith("EXT") ? "EXT" : "INT")
                  }
                >
                  <option>INT</option>
                  <option>EXT</option>
                  <option>INT/EXT</option>
                </select>
              </label>
              <label>
                Time
                <input
                  name="time"
                  defaultValue={
                    editing.time || editing.heading.split(" - ")[1] || "DAY"
                  }
                />
              </label>
              <label>
                Status
                <select
                  name="status"
                  defaultValue={editing.status || "Planned"}
                >
                  {statuses.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </label>
            </div>
            <label>
              Location
              <input
                name="location"
                defaultValue={editing.location}
                placeholder={locationOf(editing) || "Shooting location"}
              />
            </label>
            <label>
              Additional characters
              <input
                name="characters"
                defaultValue={editing.characters?.join(", ")}
                placeholder="Separate names with commas"
              />
            </label>
            <small>
              From script ·{" "}
              {cast({ ...editing, characters: [] }).join(", ") ||
                "No character cues yet"}
            </small>
            <label>
              Description
              <textarea name="description" defaultValue={editing.description} />
            </label>
            <label>
              Director notes
              <textarea name="notes" defaultValue={editing.notes} />
            </label>
            <div className="refs">
              {editing.references?.map((src, n) => (
                <button
                  key={n}
                  type="button"
                  aria-label={"Remove reference " + (n + 1)}
                  onClick={() =>
                    edit({
                      ...editing,
                      references: editing.references.filter((_, i) => i !== n),
                    })
                  }
                >
                  <img src={src} alt="" />
                  Remove
                </button>
              ))}
            </div>
            {(editing.references?.length || 0) < 6 && (
              <ProjectImage
                reference
                disabled={busy}
                onBusy={setUpload}
                onChange={(image) =>
                  edit((s) => ({
                    ...s,
                    references: [...(s.references || []), image],
                  }))
                }
              />
            )}
            <div className="plan-bar">
              <button
                type="button"
                disabled={busy || upload}
                onClick={() => edit(null)}
              >
                Cancel
              </button>
              <button className="gold" disabled={busy || upload}>
                Save scene
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
