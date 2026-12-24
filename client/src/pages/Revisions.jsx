import { useEffect, useState } from "react";
import { request } from "../api";
import { record, renumber, saveSeries } from "../store";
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
  const path = "projects/" + project.id + "/drafts";
  const [entries, setEntries] = useState([]),
    [history, setHistory] = useState([]),
    [pair, setPair] = useState([]),
    [drafts, setDrafts] = useState(null);
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [refresh, update] = useState(0);
  useEffect(() => {
    let active = true;
    request(path + "?activity=1")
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
  }, [path, refresh, project]);
  useEffect(() => {
    if (!pair[0]) return;
    let active = true;
    Promise.all(pair.map((id) => request(path + "/" + id)))
      .then((data) => {
        if (active) setDrafts(data);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [path, pair]);
  const ready = drafts && pair.every((id, i) => drafts[i]._id === id);
  async function restore() {
    const target = drafts[0];
    if (
      !window.confirm(
        "Restore draft " +
          target.number +
          (project.type === "Web Series"
            ? " for the entire series, including all episodes and scene plans?"
            : " including its scene plans?") +
          " Your current version will remain in history.",
      )
    )
      return;
    setBusy(true);
    try {
      if (project.type === "Web Series") {
        const episodes = target.episodes ?? [
          {
            id: "original",
            number: 1,
            title: "Original script",
            activeSceneId: target.activeSceneId,
          },
        ];
        await saveSeries(
          project.id,
          episodes,
          target.scenes.map((s) => ({
            ...s,
            episodeId: s.episodeId || "original",
          })),
          "Restored draft " + target.number,
          target.activeSceneId,
        );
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
      <Activity items={[project]} all history={history} />
    </>
  );
}
