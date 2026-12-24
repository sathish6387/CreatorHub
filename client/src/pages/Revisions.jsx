import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { request, write } from "../api";
import { record, renumber, episodesOf, scriptKey } from "../store";
import { Activity } from "./Activity.jsx";
import Compare from "./Compare";
import { revisionEvents } from "./activity";
export default function Revisions({ project, shared = false }) {
  const [params, setParams] = useSearchParams();
  if (project.type !== "Web Series")
    return <DraftHistory project={project} shared={shared} />;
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
          key={episode.id}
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
function DraftHistory({ project, shared, episode }) {
  const path = "projects/" + project.id + "/drafts";
  const scope = episode ? "episode=" + episode.id : "";
  const [entries, setEntries] = useState([]),
    [history, setHistory] = useState([]),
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
          setHistory(
            rows.length
              ? revisionEvents(rows, history, project, episode?.id)
              : history.map((event) => ({ ...event, p: project })),
          );
          setEntries(rows);
          const target = new URLSearchParams(window.location.search).get(
            "draft",
          );
          const index = refresh
            ? 0
            : Math.max(
                0,
                rows.findIndex((d) => d._id === target),
              );
          setPair([rows[index + 1]?._id || rows[index]?._id, rows[index]?._id]);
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
    Promise.all(
      pair.map((id) => request(path + "/" + id + (scope ? "?" + scope : ""))),
    )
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
    };
  }, [path, pair, scope, entries]);
  const ready = drafts && pair.every((id, i) => drafts[i]._id === id);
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
            <div className="plan-bar">
              {["Earlier draft", "Compare with"].map((label, i) => (
                <label key={label}>
                  {label}
                  <select
                    disabled={busy}
                    value={pair[i]}
                    onChange={(e) => {
                      setError("");
                      setPair(
                        pair.map((id, n) => (i === n ? e.target.value : id)),
                      );
                    }}
                  >
                    {entries.map((d) => (
                      <option value={d._id} key={d._id}>
                        Draft {d.number} · {d.author} ·{" "}
                        {d.at
                          ? new Date(d.at).toLocaleString()
                          : "Before versioning"}{" "}
                        · {d.label}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
            {ready && (
              <>
                <p>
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
                {entries.length > 1 ? (
                  <Compare a={drafts[0]} b={drafts[1]} />
                ) : (
                  <p>Save another change to compare drafts.</p>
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
