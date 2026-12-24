// Compare values structurally. The database and editor may serialize keys in
// different orders. Scene numbers are generated from position, not authored.
export function same(a, b) {
  if (a === b) return true;
  if (
    !a ||
    !b ||
    typeof a !== "object" ||
    typeof b !== "object" ||
    Array.isArray(a) !== Array.isArray(b)
  )
    return false;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of keys) if (!same(a[key], b[key])) return false;
  return true;
}

export function mergeScript(base, local, remote, decisions = []) {
  const conflicts = [];
  function choose(path, label, mine, saved) {
    const prior = decisions.find(
      (d) => d.path === path && same(d.mine, mine) && same(d.saved, saved),
    );
    if (prior?.choice === "saved") return saved;
    if (prior?.choice !== "mine") conflicts.push({ path, label, mine, saved });
    return mine;
  }
  function field(before, mine, saved, path, label) {
    if (same(mine, saved) || same(before, saved)) return mine;
    if (same(before, mine)) return saved;
    return choose(path, label, mine, saved);
  }
  function rows(original, ours, theirs, parent, caption) {
    const ids = (list) => list.map((row) => row.id);
    if (same(ours, theirs) || same(original, theirs)) return ours;
    if (same(original, ours)) return theirs;
    const baseIds = ids(original),
      localIds = ids(ours),
      remoteIds = ids(theirs);
    if (
      !same(baseIds, localIds) &&
      !same(baseIds, remoteIds) &&
      !same(localIds, remoteIds)
    ) {
      return choose(parent + "/structure", caption + " list", ours, theirs);
    }
    const order = same(baseIds, localIds) ? remoteIds : localIds;
    const index = (list) => new Map(list.map((row) => [row.id, row]));
    const left = index(ours),
      right = index(theirs),
      initial = index(original);
    const result = [];
    // Include deleted rows in the comparison to detect edit vs. delete.
    for (const id of new Set([...order, ...initial.keys()])) {
      const previous = initial.get(id),
        mine = left.get(id),
        saved = right.get(id);
      const key = parent + "/" + id;
      const name = parent
        ? caption +
          " · " +
          (mine || saved || previous).type +
          " " +
          (baseIds.indexOf(id) + 1)
        : (mine || saved || previous).title;
      if (!previous || !mine || !saved) {
        const row = field(previous, mine, saved, key, name);
        if (row) result.push(row);
        continue;
      }
      const row = { id };
      for (const prop of new Set([
        ...Object.keys(previous),
        ...Object.keys(mine),
        ...Object.keys(saved),
      ])) {
        if (prop === "id" || prop === "title") continue;
        const path = key + "/" + prop;
        const value =
          prop === "blocks"
            ? rows(previous.blocks, mine.blocks, saved.blocks, key, name)
            : field(
                previous[prop],
                mine[prop],
                saved[prop],
                path,
                name + " · " + (prop === "sceneTitle" ? "scene title" : prop),
              );
        if (value !== undefined) row[prop] = value;
      }
      result.push(row);
    }
    return result;
  }
  const scenes = rows(base, local, remote, "", "Scene").map((s, i) => ({
    ...s,
    title: "Scene " + (i + 1),
  }));
  return { scenes, conflicts };
}
