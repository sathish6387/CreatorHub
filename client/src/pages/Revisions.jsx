import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { request, write } from "../api";
import { record, renumber, episodesOf, scriptKey } from "../store";
import { Activity } from "./Dashboard";
function fields(s) {
  return [
    ["Scene title", s.sceneTitle],
    ["Heading", s.heading],
    ["Setting", s.setting],
    ["Time", s.time],
    ["Location", s.location],
    ["Cast", s.characters?.join(", ")],
    ["Status", s.status],
    ["Notes", s.notes],
    ["Description", s.description],
    ...s.blocks.map((b) => [b.id, b.type + " · " + b.content]),
    ...(s.references || []).map((src, i) => ["Reference " + (i + 1), src]),
  ].filter(([, v]) => v);
}
function Compare({ a, b }) {
  const outline = (draft) =>
    (draft.episodes || [])
      .map(
        (e) =>
          "Episode " +
          e.number +
          " · " +
          e.title +
          (e.complete ? " (complete)" : ""),
      )
      .join(" / ");
  const before = outline(a),
    after = outline(b);
  const left = new Map(a.scenes.map((s, i) => [s.id, { s, i }]));
  const right = new Map(b.scenes.map((s, i) => [s.id, { s, i }]));
  const changes = [...new Set([...right.keys(), ...left.keys()])]
    .map((id) => {
      const old = left.get(id),
        next = right.get(id);
      const from = new Map(old ? fields(old.s) : []),
        to = new Map(next ? fields(next.s) : []);
      const keys = [...new Set([...from.keys(), ...to.keys()])].filter(
        (k) => from.get(k) !== to.get(k),
      );
      if (!keys.length && old?.i === next?.i) return null;
      const label = !old
        ? "Added"
        : !next
          ? "Deleted"
          : old.i !== next.i
            ? "Moved from scene " + (old.i + 1)
            : "Modified";
      return (
        <article key={id}>
          <h3>
            {(next || old).s.title} · {label}
          </h3>
          {keys.map((k) => (
            <div key={k}>
              {[from, to].map((map, i) => {
                const v = map.get(k);
                if (!v) return null;
                const Tag = i ? "ins" : "del";
                return (
                  <Tag key={i}>
                    {i ? "+ " : "− "}
                    {/^(Heading|Time|Setting|Location|Cast|Status|Notes|Description|Reference \d+)$/.test(
                      k,
                    )
                      ? k + " · "
                      : ""}
                    {v.startsWith("data:image/jpeg;base64,") ? (
                      <img src={v} alt="Reference" />
                    ) : (
                      v
                    )}
                  </Tag>
                );
              })}
            </div>
          ))}
        </article>
      );
    })
    .filter(Boolean);
  return (
    <div className="diff">
      {before !== after && (
        <article>
          <h3>Episode list</h3>
          <div>
            <del>{before || "No episodes"}</del>
            <ins>{after || "No episodes"}</ins>
          </div>
        </article>
      )}
      {changes.length
        ? changes
        : before === after && <p>No differences between these drafts.</p>}
    </div>
  );
}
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
          setHistory(history.map((event) => ({ ...event, p: project })));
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
  }, [path, refresh, project, scope]);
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
      {(!episode || history.length > 0) && (
        <Activity items={[project]} all history={history} episode={episode} />
      )}
    </>
  );
}
