import { useState, useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import {
  FiArrowUp,
  FiArrowDown,
  FiCopy,
  FiEdit3,
  FiTrash2,
  FiDownload,
  FiPlus,
  FiFolder,
  FiCheckCircle,
  FiCircle,
} from "react-icons/fi";
import { episodeScenes, episodesOf, newScene, saveSeries, ago } from "../store";
import { paginate } from "./pagination";
import ScriptExport from "./ScriptExport";
import "./episodes.css";

function Details({ item, busy, close, save, error }) {
  const modal = useRef(null);
  useEffect(() => {
    const el = modal.current;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={modal}
      className="episode-dialog"
      aria-labelledby="episode-heading"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          save(Number(form.get("number")), form.get("title").trim());
        }}
      >
        <h2 id="episode-heading">
          {item.id ? "Rename episode" : "Add episode"}
        </h2>
        <label>
          Episode number
          <input
            type="number"
            min="1"
            max="9999"
            name="number"
            required
            defaultValue={item.number}
          />
        </label>
        <label>
          Episode title
          <input
            name="title"
            maxLength={120}
            required
            defaultValue={item.title}
          />
        </label>
        {error && <p role="alert">{error}</p>}
        <footer>
          <button type="button" disabled={busy} onClick={close}>
            Cancel
          </button>
          <button disabled={busy} className="gold">
            {item.id ? "Save changes" : "Create episode"}
          </button>
        </footer>
      </form>
    </dialog>
  );
}

export default function Episodes({
  project,
  shared = false,
  planning = false,
}) {
  const [item, edit] = useState(null),
    [busy, wait] = useState(false),
    [error, report] = useState(""),
    [pdf, preview] = useState(null);
  const list = episodesOf(project).map((e) => ({
    ...e,
    scenes: episodeScenes(project, e),
  }));
  const base = "/projects/" + project.id;
  let next = 1;
  while (list.some((e) => e.number === next)) next++;
  function open(e) {
    report("");
    edit(e);
  }
  async function persist(rows, reason, target) {
    if (busy) return;
    wait(true);
    report("");
    try {
      const scenes = rows.flatMap((e) =>
        e.scenes.map((s) => ({ ...s, episodeId: e.id })),
      );
      const meta = rows.map(
        ({ id, title, number, activeSceneId, complete }) => ({
          id,
          title,
          number,
          activeSceneId,
          complete,
        }),
      );
      await saveSeries(project.id, meta, scenes, reason, target?.activeSceneId);
      edit(null);
    } catch (e) {
      report(e.message);
    } finally {
      wait(false);
    }
  }
  function save(number, title) {
    if (!title) return report("Enter an episode title.");
    if (list.some((e) => e.number === number && e.id !== item.id))
      return report("That episode number is already in use.");
    if (item.id) {
      const changed = { ...item, title, number };
      return persist(
        list.map((e) => (e.id === item.id ? changed : e)),
        "Renamed episode " + number,
        changed,
      );
    }
    const scene = newScene();
    const added = {
      id: crypto.randomUUID(),
      number,
      title,
      scenes: [{ ...scene, title: "Scene 1" }],
      activeSceneId: scene.id,
    };
    return persist([...list, added], "Added episode " + number, added);
  }
  function duplicate(e, index) {
    const scenes = e.scenes.map((s) => ({
      ...s,
      id: crypto.randomUUID(),
      blocks: s.blocks.map((b) => ({ ...b, id: crypto.randomUUID() })),
    }));
    const copy = {
      id: crypto.randomUUID(),
      number: next,
      title: e.title.slice(0, 113) + " (copy)",
      scenes,
      activeSceneId: scenes[0].id,
    };
    const rows = [...list];
    rows.splice(index + 1, 0, copy);
    persist(rows, "Duplicated episode " + e.number, copy);
  }
  function move(index, delta) {
    const rows = [...list];
    const [row] = rows.splice(index, 1);
    rows.splice(index + delta, 0, row);
    persist(rows, "Moved episode " + row.number, row);
  }
  function exportRows(rows) {
    const pages = [];
    const episodes = rows.map(({ number, title, scenes }) => {
      const start = pages.length;
      pages.push(...paginate(scenes));
      return { number, title, start };
    });
    preview({ episodes, pages });
  }
  const done = list.filter((e) => e.complete).length;
  return (
    <section className="episodes">
      <header>
        <div>
          <small>
            <FiFolder /> Web Series
          </small>
          <h1>{project.name}</h1>
          <p>
            {list.length
              ? done + " of " + list.length + " episodes complete"
              : shared
                ? "The owner hasn’t added episodes yet."
                : "Add your first episode to start writing."}
          </p>
        </div>
        {!shared && (
          <div className="episode-tools">
            {!!list.length && (
              <button
                className="glass"
                disabled={busy}
                onClick={() => exportRows(list)}
              >
                <FiDownload />
                All episodes PDF
              </button>
            )}
            <button
              className="gold"
              disabled={busy}
              onClick={() => open({ number: next, title: "" })}
            >
              <FiPlus />
              Add Episode
            </button>
          </div>
        )}
      </header>
      {error && !item && <p role="alert">{error}</p>}
      {list.map((e, i) => {
        const words = e.scenes
          .flatMap((s) => [s.heading, ...s.blocks.map((b) => b.content)])
          .join(" ")
          .trim()
          .split(/\s+/)
          .filter(Boolean).length;
        const action = (label, icon, click, disabled = false) => (
          <button
            type="button"
            aria-label={label + " episode " + e.number}
            title={label}
            disabled={busy || disabled}
            onClick={click}
          >
            {icon}
          </button>
        );
        const path =
          base + (planning ? "/scenes" : "/script") + "?episode=" + e.id;
        return (
          <article key={e.id}>
            <Link className="episode-name" to={path}>
              <small>Episode {String(e.number).padStart(2, "0")}</small>
              <h2>{e.title}</h2>
              <p>
                {e.complete ? "Complete" : words ? "Writing" : "Not started"} ·{" "}
                {words} {words === 1 ? "word" : "words"} · {e.scenes.length}{" "}
                {e.scenes.length === 1 ? "scene" : "scenes"}
                {e.updatedAt ? " · " + ago(e.updatedAt) : ""}
              </p>
            </Link>
            <div className="episode-links">
              <Link
                className="episode-updates"
                aria-label={"Team & Feedback for episode " + e.number}
                to={base + "/team?episode=" + e.id}
              >
                Team &amp; Feedback
              </Link>
              <Link
                className="episode-updates"
                aria-label={"Pre-production for episode " + e.number}
                to={base + "/prep?episode=" + e.id}
              >
                Pre-production
              </Link>
              <Link
                className="episode-updates"
                aria-label={"Script updates for episode " + e.number}
                to={base + "/updates?episode=" + e.id}
              >
                Script updates
              </Link>
            </div>
            {!shared && (
              <div className="episode-icons">
                {action(
                  e.complete ? "Reopen" : "Complete",
                  e.complete ? <FiCheckCircle color="#efc284" /> : <FiCircle />,
                  () =>
                    persist(
                      list.map((row) =>
                        row === e ? { ...e, complete: !e.complete } : row,
                      ),
                      (e.complete ? "Reopened" : "Completed") +
                        " episode " +
                        e.number,
                      e,
                    ),
                )}
                {action("Move up", <FiArrowUp />, () => move(i, -1), i === 0)}
                {action(
                  "Move down",
                  <FiArrowDown />,
                  () => move(i, 1),
                  i === list.length - 1,
                )}
                {action("Rename", <FiEdit3 />, () => open(e))}
                {action("Duplicate", <FiCopy />, () => duplicate(e, i))}
                {action("Download PDF for", <FiDownload />, () =>
                  exportRows([e]),
                )}
                {action("Delete", <FiTrash2 />, () => {
                  if (
                    window.confirm(
                      "Delete episode " +
                        e.number +
                        " “" +
                        e.title +
                        "”, including its script, pre-production records and budget?",
                    )
                  )
                    persist(
                      list.filter((row) => row !== e),
                      "Deleted episode " + e.number,
                    );
                })}
              </div>
            )}
            <Link className="glass" to={path}>
              {planning ? "Manage scenes" : "Open script"}
            </Link>
          </article>
        );
      })}
      {item && (
        <Details
          item={item}
          busy={busy}
          error={error}
          close={() => edit(null)}
          save={save}
        />
      )}
      {pdf && (
        <ScriptExport
          open
          project={project}
          {...pdf}
          close={() => preview(null)}
        />
      )}
    </section>
  );
}
