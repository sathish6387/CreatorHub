import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { request, write } from "../api";
import { record, renumber, episodesOf, scriptKey } from "../store";
import { Activity } from "./Activity.jsx";
import Compare from "./Compare";
import { groupActivities, revisionEvents } from "./activity";
import { FiChevronDown } from "react-icons/fi";
import "./sessions.css";
export default function Revisions({ project, shared = false }) {
  const [params, setParams] = useSearchParams();
  if (project.type !== "Web Series")
    return <DraftHistory key={project.id} project={project} shared={shared} />;
  const list = episodesOf(project);
  const path = "/projects/" + project.id + "/script";
  if (!list.length)
    return (
      <section className="versions">
        <h2>Script updates</h2>
        <p>No episodes yet.</p>
        <Link to={path}>Open episodes</Link>
      </section>
    );
  const selected = params.get("episode");
  const episode = selected ? list.find((e) => e.id === selected) : list[0];
  return (
    <>
      <div className="episode-history">
        <label>
          Episode
          <select
            aria-label="Episode history"
            value={episode?.id || ""}
            onChange={(e) => setParams({ episode: e.target.value })}
          >
            {!episode && (
              <option value="" disabled>
                Select an episode
              </option>
            )}
            {list.map((e) => (
              <option key={e.id} value={e.id}>
                Episode {e.number} · {e.title}
              </option>
            ))}
          </select>
        </label>
        {episode && (
          <Link className="glass" to={path + "?episode=" + episode.id}>
            Open script
          </Link>
        )}
      </div>
      {episode ? (
        <DraftHistory
          key={project.id + ":" + episode.id}
          project={project}
          shared={shared}
          episode={episode}
        />
      ) : (
        <p>This episode is no longer available.</p>
      )}
    </>
  );
}
const dates = new Intl.DateTimeFormat(undefined, {
  day: "numeric",
  month: "short",
  year: "numeric",
});
const times = new Intl.DateTimeFormat(undefined, {
  hour: "numeric",
  minute: "2-digit",
});
const precise = new Intl.DateTimeFormat(undefined, {
  hour: "numeric",
  minute: "2-digit",
  second: "2-digit",
});
function sessionTime({ startedAt, updatedAt }) {
  if (!updatedAt) return "Before versioning";
  const start = new Date(startedAt),
    end = new Date(updatedAt);
  return dates.format(end) + " · " + times.formatRange(start, end);
}

function DraftHistory({ project, shared, episode }) {
  const path = "projects/" + project.id + "/drafts";
  const scope = episode ? "episode=" + episode.id : "";
  const [entries, setEntries] = useState([]),
    [history, setHistory] = useState([]),
    [sessions, setSessions] = useState([]),
    [expanded, setExpanded] = useState([]),
    [pair, setPair] = useState([]),
    [drafts, setDrafts] = useState(null);
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [refresh, update] = useState(0);
  useEffect(() => {
    let active = true;
    request(path + "?activity=1" + (scope ? "&" + scope : ""))
      .then(({ entries: rows, history }) => {
        if (active) {
          const events = revisionEvents(
            rows,
            history,
            project,
            episode?.id,
            true,
          );
          const groups = groupActivities(events);
          setSessions(groups);
          setHistory(
            rows.length
              ? events.filter((e) => e.title !== "Earlier screenplay" || e.role)
              : history.map((event) => ({ ...event, p: project })),
          );
          setEntries(rows);
          // A notification explicitly requests a particular draft and its comparison.
          const target =
            !refresh &&
            new URLSearchParams(window.location.search).get("draft");
          const index = rows.findIndex((d) => d._id === target);
          const selected =
            index < 0 ? [] : [rows[index + 1]?._id || target, target];
          setExpanded(
            groups
              .filter((g) => g.draftIds.some((id) => selected.includes(id)))
              .map((g) => g.draftId),
          );
          setPair(selected);
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [path, refresh, project, scope, episode?.id]);
  useEffect(() => {
    if (!pair[0]) return;
    let active = true;
    const controller = new AbortController();
    const fetchDraft = (id) =>
      request(
        path + "/" + id + (scope ? "?" + scope : ""),
        "GET",
        undefined,
        controller.signal,
      );
    const first = fetchDraft(pair[0]);
    Promise.all([first, pair[0] === pair[1] ? first : fetchDraft(pair[1])])
      .then((data) => {
        if (active)
          setDrafts(
            data.map((d) => ({
              ...d,
              number:
                entries.find((row) => row._id === d._id)?.number ?? d.number,
            })),
          );
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [path, pair, scope, entries]);
  const byId = new Map(entries.map((row) => [row._id, row]));
  function toggle(session) {
    const id = session.draftId;
    const closing = expanded.includes(id);
    const next = closing
      ? expanded.filter((key) => key !== id)
      : [...expanded, id];
    const visible = sessions
      .filter((s) => next.includes(s.draftId))
      .flatMap((s) => s.draftIds);
    setExpanded(next);
    setError("");
    if (!visible.length) {
      setPair([]);
      setDrafts(null);
      return;
    }
    if (
      !pair.length ||
      pair.some((key) => !visible.includes(key)) ||
      pair[0] === pair[1]
    ) {
      setPair([visible[1] || visible[0], visible[0]]);
    }
  }
  const ready =
    pair.length === 2 && drafts && pair.every((id, i) => drafts[i]._id === id);
  async function restore() {
    const target = drafts[0];
    if (
      !window.confirm(
        "Restore draft " +
          target.number +
          (episode
            ? " for Episode " +
              episode.number +
              " · " +
              episode.title +
              " only? This replaces its script and scene plans. Other episodes stay unchanged."
            : " including its scene plans?") +
          " Your current version will remain in history.",
      )
    )
      return;
    setBusy(true);
    try {
      if (episode) {
        await write(scriptKey(project.id), {
          episodeId: episode.id,
          restoreDraft: target._id,
        });
      } else
        await record(
          project.id,
          renumber(target.scenes),
          target.activeSceneId,
          "Restored draft " + target.number,
        );
      update((n) => n + 1);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {(!episode || history.length > 0) && (
        <Activity
          key={project.id}
          items={[project]}
          all
          history={history}
          episode={episode}
        />
      )}
      <section className="versions">
        <h2>Draft history</h2>
        {error && <p role="alert">{error}</p>}
        {entries.length ? (
          <>
            <div className="draft-sessions">
              {sessions.map((session) => {
                const open = expanded.includes(session.draftId);
                const count = session.draftIds.length;
                return (
                  <div key={session.draftId} className="draft-session">
                    <button
                      className="session-toggle"
                      disabled={busy}
                      aria-expanded={open}
                      onClick={() => toggle(session)}
                    >
                      <span>
                        <strong>
                          {session.author || "Unknown"}
                          {session.kinds.includes("restored")
                            ? " · Restored draft"
                            : ""}
                        </strong>
                        <small>{sessionTime(session)}</small>
                      </span>
                      <span>
                        {count} {count === 1 ? "save" : "saves"}
                      </span>
                      <FiChevronDown aria-hidden="true" />
                    </button>
                    {open && (
                      <div className="session-saves">
                        {session.draftIds.map((id) => {
                          const d = byId.get(id);
                          return (
                            <div key={id} className="session-save">
                              <div>
                                <strong>Draft {d.number}</strong>{" "}
                                {d.at && (
                                  <time dateTime={d.at}>
                                    {precise.format(new Date(d.at))}
                                  </time>
                                )}
                                <small>{d.label}</small>
                              </div>
                              <div className="draft-actions">
                                {["Read", "Compare"].map((label, i) => (
                                  <button
                                    key={label}
                                    aria-label={label + " draft " + d.number}
                                    aria-pressed={pair[i] === id}
                                    disabled={busy}
                                    onClick={() => {
                                      setError("");
                                      setPair(
                                        pair.map((value, n) =>
                                          i === n ? id : value,
                                        ),
                                      );
                                    }}
                                  >
                                    {label}
                                  </button>
                                ))}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            {!!pair.length && !ready && !error && (
              <p role="status">Loading drafts…</p>
            )}
            {ready && (
              <>
                <p>
                  {pair[0] !== pair[1] && <>Draft {drafts[0].number} vs. </>}
                  Draft {drafts[1].number} · Saved by{" "}
                  <strong>{drafts[1].author}</strong>
                </p>
                <details className="read-draft">
                  <summary>Read draft {drafts[0].number}</summary>
                  {drafts[0].scenes.map((scene) => (
                    <article key={scene.id}>
                      <h3>
                        {scene.title} · {scene.heading}
                      </h3>
                      {scene.blocks.map((block) => (
                        <p className={block.type} key={block.id}>
                          {block.content}
                        </p>
                      ))}
                    </article>
                  ))}
                </details>
                {!shared && (
                  <button
                    className="gold"
                    disabled={busy || pair[0] === entries[0]._id}
                    onClick={restore}
                  >
                    Restore draft {drafts[0].number}
                  </button>
                )}
                {pair[0] !== pair[1] ? (
                  <Compare a={drafts[0]} b={drafts[1]} />
                ) : (
                  <p>
                    {entries.length > 1
                      ? "Choose Compare on another save to see changes."
                      : "Save another change to compare drafts."}
                  </p>
                )}
              </>
            )}
          </>
        ) : (
          <p>Full drafts appear here after your next save.</p>
        )}
      </section>
    </>
  );
}
