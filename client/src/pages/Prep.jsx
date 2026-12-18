import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import Production from "./Production.jsx";
import "./production.css";
import {
  FiPlus,
  FiEdit3,
  FiTrash2,
  FiX,
  FiSearch,
  FiChevronDown,
  FiArrowUpRight,
} from "react-icons/fi";
import { gsap } from "gsap";
import { useGSAP } from "@gsap/react";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { cast, loadScenes, locationOf, read } from "../store";
import { access, write } from "../api";
import ProjectImage from "../components/ProjectImage";
import "./prep.css";

gsap.registerPlugin(useGSAP, ScrollTrigger);
const Budget = lazy(() => import("./Budget.jsx"));
const contacts = [
  ["phone", "Phone", "tel", 60],
  ["email", "Email", "email", 254],
];
const groups = {
  characters: {
    title: "Characters",
    noun: "character",
    hint: "Build character profiles and link them to scenes.",
    fields: [["appearance", "Appearance", "textarea", 1000]],
    notes: "Backstory",
  },
  cast: {
    title: "Cast",
    noun: "actor",
    hint: "Assign actors to characters and keep their contact details together.",
    fields: contacts,
  },
  crew: {
    title: "Crew",
    noun: "crew member",
    hint: "Organize the team by department and role.",
    fields: [
      ["department", "Department", "text", 120, true],
      ["role", "Role", "text", 120, true],
      ...contacts,
    ],
  },
  locations: {
    title: "Locations",
    noun: "location",
    hint: "Connect shooting locations with scenes, photos and scouting notes.",
    fields: [["address", "Address", "text", 500]],
  },
};
const empty = { characters: [], cast: [], crew: [], locations: [] };
const normalize = (value) => value.trim().toUpperCase();

function ProfileDialog({ item, group, data, scenes, save, close }) {
  const config = groups[group];
  const ref = useRef(null);
  const [photo, setPhoto] = useState(item.image);
  const [upload, setUpload] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const links =
    group === "cast" ? "characterIds" : group === "crew" ? null : "sceneIds";
  const options = group === "cast" ? data.characters : scenes;
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  async function commit(row) {
    setBusy(true);
    try {
      await save(row);
      close();
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }
  function submit(e) {
    e.preventDefault();
    if (busy || upload) return;
    const values = new FormData(e.currentTarget);
    const name = values.get("name").trim();
    if (!name) return setError("Enter a name.");
    if (
      group === "characters" &&
      data.characters.some(
        (c) => c.id !== item.id && normalize(c.name) === normalize(name),
      )
    )
      return setError("This character already has a profile.");
    const row = {
      id: item.id || crypto.randomUUID(),
      name,
      image: photo,
      notes: values.get("notes").trim(),
    };
    for (const [key] of config.fields) row[key] = values.get(key).trim();
    if (links) row[links] = values.getAll(links);
    commit(row);
  }
  function remove() {
    const message =
      group === "characters"
        ? " This also removes the character from cast assignments. Your script stays unchanged."
        : "";
    if (window.confirm("Delete “" + item.name + "”?" + message)) commit(null);
  }
  return (
    <dialog
      className="prep-dialog"
      aria-labelledby="profile-title"
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <form onSubmit={submit}>
        <header>
          <h2 id="profile-title">
            {item.id ? "Edit" : "Add"} {config.noun}
          </h2>
          <button
            type="button"
            aria-label="Close profile"
            disabled={busy}
            onClick={close}
          >
            <FiX />
          </button>
        </header>
        <fieldset disabled={busy}>
          <label className="prep-field">
            Name
            <input
              name="name"
              required
              maxLength={120}
              defaultValue={item.name}
            />
          </label>
          <ProjectImage
            photoLabel="Profile photo"
            image={photo}
            onChange={setPhoto}
            onBusy={setUpload}
          />
          {[
            ...config.fields,
            ["notes", config.notes || "Notes", "textarea", 4000],
          ].map(([key, label, type, maxLength, required]) => {
            const Tag = type === "textarea" ? "textarea" : "input";
            return (
              <label key={key} className="prep-field">
                {label}
                <Tag
                  type={Tag === "input" ? type : undefined}
                  name={key}
                  required={required}
                  maxLength={maxLength}
                  defaultValue={item[key]}
                />
              </label>
            );
          })}
          {links && (
            <fieldset className="prep-options">
              <legend>
                {group === "cast" ? "Characters played" : "Linked scenes"}
              </legend>
              {!options.length && (
                <p>Add a character first to assign a role.</p>
              )}
              {options.map((o) => (
                <label key={o.id}>
                  <input
                    type="checkbox"
                    name={links}
                    value={o.id}
                    defaultChecked={item[links]?.includes(o.id)}
                  />
                  {o.name || [o.title, o.heading].filter(Boolean).join(" · ")}
                </label>
              ))}
            </fieldset>
          )}
        </fieldset>
        {error && <p role="alert">{error}</p>}
        <footer>
          {item.id && (
            <button
              type="button"
              className="prep-delete"
              disabled={busy || upload}
              aria-label={"Delete " + config.noun}
              onClick={remove}
            >
              <FiTrash2 />
              Delete
            </button>
          )}
          <button type="button" disabled={busy} onClick={close}>
            Cancel
          </button>
          <button className="gold" disabled={busy || upload}>
            {busy ? "Saving…" : "Save"}
          </button>
        </footer>
      </form>
    </dialog>
  );
}

export default function Prep({ project }) {
  const [params] = useSearchParams();
  const views = {
    directory: "Directory",
    board: "Storyboard",
    shots: "Shot list",
    schedule: "Schedule",
    progress: "Progress",
    ...(!access() ? { budget: "Budget" } : {}),
  };
  const view = Object.hasOwn(views, params.get("view"))
    ? params.get("view")
    : "directory";
  return (
    <>
      <div
        className="production-nav"
        role="group"
        aria-label="Production tools"
      >
        {Object.entries(views).map(([id, title]) => (
          <Link
            key={id}
            to={"?view=" + id}
            aria-current={view === id ? "page" : undefined}
          >
            {title}
          </Link>
        ))}
      </div>
      {view === "budget" ? (
        <Suspense fallback={<p role="status">Loading budget…</p>}>
          <Budget
            project={project}
            days={read("prep:" + project.id, empty).days || []}
          />
        </Suspense>
      ) : view === "directory" ? (
        <Directory project={project} />
      ) : (
        <Production
          project={project}
          view={view}
          title={views[view]}
          initial={read("prep:" + project.id, empty)}
        />
      )}
    </>
  );
}

function Directory({ project }) {
  const key = "prep:" + project.id;
  const [data, setData] = useState(() => read(key, empty));
  const [scenes] = useState(() => loadScenes(project));
  const [group, select] = useState("characters");
  const [query, search] = useState("");
  const [item, edit] = useState(null);
  const root = useRef(null);
  const config = groups[group];
  const rows = data[group];
  const suggestions = new Map();
  if (group === "characters" || group === "locations") {
    const known = new Set(rows.map((r) => normalize(r.name)));
    for (const scene of scenes) {
      for (const raw of group === "characters"
        ? cast(scene)
        : [locationOf(scene)]) {
        const name = normalize(raw);
        if (!name || known.has(name) || name.length > 120) continue;
        if (!suggestions.has(name))
          suggestions.set(name, { name: raw.trim(), sceneIds: [] });
        suggestions.get(name).sceneIds.push(scene.id);
      }
    }
  }
  function related(row) {
    if (group === "cast")
      return data.characters
        .filter((c) => row.characterIds.includes(c.id))
        .map((c) => c.name);
    if (group === "characters")
      return data.cast
        .filter((a) => a.characterIds.includes(row.id))
        .map((a) => a.name);
    if (group === "crew") return [row.department, row.role];
    return [row.address];
  }
  const visible = rows.filter((row) =>
    [
      row.name,
      row.notes,
      ...config.fields.map(([k]) => row[k]),
      ...related(row),
    ]
      .join(" ")
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  async function save(row) {
    const next = {
      ...data,
      [group]: !item.id
        ? [...rows, row]
        : row
          ? rows.map((r) => (r.id === item.id ? row : r))
          : rows.filter((r) => r.id !== item.id),
    };
    if (!row && group === "characters")
      next.cast = data.cast.map((a) => ({
        ...a,
        characterIds: a.characterIds.filter((id) => id !== item.id),
      }));
    if (!row && data.days && ["cast", "crew"].includes(group))
      next.days = data.days.map((day) => ({
        ...day,
        people: day.people.filter((id) => id !== item.id),
      }));
    await write(key, next);
    setData(next);
    search("");
  }
  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        gsap.from(root.current.querySelector(".prep-intro p"), {
          opacity: 0,
          y: 6,
          duration: 0.28,
        });
        root.current.querySelectorAll(".prep-photo img").forEach((img) =>
          gsap.from(img, {
            scale: 0.85,
            opacity: 0,
            duration: 0.35,
            scrollTrigger: { trigger: img, start: "top 98%", once: true },
          }),
        );
      });
      return () => mm.revert();
    },
    { scope: root, dependencies: [group, data], revertOnUpdate: true },
  );
  return (
    <section className="prep" ref={root}>
      <div className="prep-intro">
        <div>
          <h1 className="max-w-6xl">Pre-production</h1>
          <p>{config.hint}</p>
        </div>
        <button className="gold" onClick={() => edit({})}>
          <FiPlus />
          Add {config.noun}
        </button>
      </div>
      <div
        className="prep-tabs grid-flow-dense"
        role="group"
        aria-label="Pre-production sections"
      >
        {Object.entries(groups).map(([k, g]) => (
          <button
            key={k}
            aria-pressed={group === k}
            onClick={() => {
              select(k);
              search("");
            }}
          >
            {g.title}
            <span>{data[k].length}</span>
          </button>
        ))}
      </div>
      {!!suggestions.size && (
        <div className="prep-suggest">
          <strong>From the script</strong>
          {[...suggestions.values()].map((s) => (
            <button key={s.name} onClick={() => edit(s)}>
              <FiPlus />
              {s.name}
            </button>
          ))}
        </div>
      )}
      {!!rows.length && (
        <label className="prep-search">
          <FiSearch />
          <input
            type="search"
            aria-label="Search profiles"
            placeholder={"Search " + config.title.toLowerCase()}
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </label>
      )}
      {!visible.length && (
        <div className="prep-empty">
          {rows.length
            ? "No matching profiles."
            : "No " + config.title.toLowerCase() + " yet."}
        </div>
      )}
      <div key={group} className="prep-list grid-flow-dense">
        {visible.map((row) => {
          const linked = scenes.filter((s) => row.sceneIds?.includes(s.id));
          const info = related(row).filter(Boolean).join(" · ");
          return (
            <article key={row.id}>
              <details>
                <summary>
                  <span className="prep-photo">
                    {row.image ? (
                      <img src={row.image} alt="" />
                    ) : (
                      row.name.slice(0, 1).toUpperCase()
                    )}
                  </span>
                  <span>
                    <strong>{row.name}</strong>
                    <small>
                      {info || (group === "cast" ? "Unassigned" : null)}
                    </small>
                  </span>
                  {!!linked.length && (
                    <span className="prep-count">
                      {linked.length} {linked.length === 1 ? "scene" : "scenes"}
                    </span>
                  )}
                  <FiChevronDown />
                </summary>
                <div className="prep-body">
                  {config.fields
                    .filter(
                      ([k]) =>
                        row[k] &&
                        !["address", "department", "role"].includes(k),
                    )
                    .map(([k, label]) => (
                      <p key={k}>
                        <b>{label}</b>
                        {row[k]}
                      </p>
                    ))}
                  {row.notes && (
                    <p>
                      <b>{config.notes || "Notes"}</b>
                      {row.notes}
                    </p>
                  )}
                  {linked.map((s) => (
                    <Link
                      key={s.id}
                      to={"/projects/" + project.id + "/script"}
                      state={{ sceneId: s.id }}
                    >
                      {s.title} ·{" "}
                      {s.sceneTitle || s.heading || "Untitled scene"}
                      <FiArrowUpRight />
                    </Link>
                  ))}
                  {!linked.length &&
                    !row.notes &&
                    !row.appearance &&
                    !row.phone &&
                    !row.email && <p>No additional details.</p>}
                </div>
              </details>
              <button
                className="prep-edit"
                aria-label={"Edit " + row.name}
                onClick={() => edit(row)}
              >
                <FiEdit3 />
              </button>
            </article>
          );
        })}
      </div>
      {item && (
        <ProfileDialog
          {...{ group, item, data, scenes, save }}
          close={() => edit(null)}
        />
      )}
    </section>
  );
}
