export const types = {
  scene: "Scene edits",
  dialogue: "Dialogue",
  added: "Scenes added",
  deleted: "Scenes deleted",
  restored: "Draft restores",
  episode: "Episodes",
  project: "Project created",
};

function inferKind(title) {
  if (/restored/i.test(title)) return "restored";
  if (/project created/i.test(title)) return "project";
  if (/dialogue/i.test(title)) return "dialogue";
  if (/added|first draft/i.test(title)) return "added";
  if (/deleted/i.test(title)) return "deleted";
  return "scene";
}

// Entries are newest first. Keep the revision immediately before each edit
// so expanded groups show the entire interval, including the first change.
export function revisionEvents(
  rows,
  history,
  project,
  episodeId,
  includeBaseline = false,
) {
  const saved = new Map(history.map((h) => [h.draftId, h]));
  return rows.flatMap((row, index) => {
    if (!includeBaseline && row.label === "Earlier screenplay" && !row.role)
      return [];
    const info = row.activity || saved.get(row._id) || {};
    const restore = /^Restored/i.test(row.label);
    const title =
      restore && episodeId
        ? "Draft " + row.number + " · Restored draft"
        : info.title || row.label.replace(/^(Scene \d+) edited$/, "Updated $1");
    return [
      {
        ...info,
        p: project,
        title,
        author: row.author,
        role: row.role,
        member: row.member,
        updatedAt: row.at,
        startedAt: row.at,
        draftId: row._id,
        previousId: rows[index + 1]?._id,
        episodeId,
        sceneId: row.sceneId || info.sceneId,
        heading: row.heading || info.heading,
        kinds: restore ? ["restored"] : info.kinds,
      },
    ];
  });
}
const windowMs = 5 * 60 * 1000;
function dateKey(value) {
  return value ? new Date(value).toDateString() : "";
}
export function dateSection(value, now = new Date()) {
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  return dateKey(value) === now.toDateString()
    ? "Today"
    : dateKey(value) === yesterday.toDateString()
      ? "Yesterday"
      : "Earlier";
}

export function groupActivities(events) {
  const result = [];
  const seen = new Set();
  for (const event of events) {
    const member = event.member || [event.role, event.author].join("/");
    const key = JSON.stringify([
      event.p.id,
      event.episodeId,
      event.draftId || [
        event.updatedAt,
        member,
        event.title,
        event.sceneId,
        event.excerpt,
      ],
    ]);
    if (seen.has(key)) continue;
    seen.add(key);
    const kinds = event.kinds || [inferKind(event.title)];
    const prev = result.at(-1);
    const elapsed = prev
      ? Date.parse(prev.startedAt) - Date.parse(event.updatedAt)
      : NaN;
    const canGroup =
      prev &&
      prev.p.id === event.p.id &&
      prev.episodeId === event.episodeId &&
      prev.member === member &&
      event.author &&
      event.author !== "Unknown" &&
      elapsed >= 0 &&
      elapsed < windowMs &&
      dateKey(prev.updatedAt) === dateKey(event.updatedAt) &&
      ![...prev.kinds, ...kinds].some((type) =>
        ["restored", "project", "episode"].includes(type),
      );
    if (!canGroup) {
      result.push({
        ...event,
        key,
        member,
        kinds,
        startedAt: event.startedAt || event.updatedAt,
        scenes: new Set(event.sceneId ? [event.sceneId] : []),
        draftIds: event.draftId ? [event.draftId] : [],
      });
      continue;
    }
    if (event.draftId) prev.draftIds.push(event.draftId);
    prev.startedAt = event.startedAt || event.updatedAt;
    prev.previousId = event.previousId;
    prev.kinds = [...new Set([...prev.kinds, ...kinds])];
    if (event.sceneId) prev.scenes.add(event.sceneId);
    if (prev.scenes.size > 1)
      prev.title = "Updated " + prev.scenes.size + " scenes";
    else if (
      prev.kinds.includes("dialogue") &&
      prev.sceneTitle &&
      !prev.kinds.includes("deleted")
    )
      prev.title = "Modified character dialogue · " + prev.sceneTitle;
    if (!prev.excerpt) prev.excerpt = event.excerpt;
  }
  return result;
}
