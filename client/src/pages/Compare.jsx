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
export default function Compare({ a, b }) {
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
