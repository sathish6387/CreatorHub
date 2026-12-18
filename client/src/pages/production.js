export function dateKey(date) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}
export function displayDate(key) {
  return new Date(key + "T12:00").toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}
export function monthGrid(key, offset = 0) {
  const start = new Date(key.slice(0, 7) + "-01T12:00");
  start.setMonth(start.getMonth() + offset);
  const next = new Date(start);
  next.setMonth(start.getMonth() + 1, 0);
  return {
    key: dateKey(start),
    blanks: (start.getDay() + 6) % 7,
    dates: Array.from(
      { length: next.getDate() },
      (_, i) => dateKey(start).slice(0, 8) + String(i + 1).padStart(2, "0"),
    ),
  };
}
export function swapShot(shots, id, step) {
  const from = shots.findIndex((s) => s.id === id);
  if (from < 0 || ![-1, 1].includes(step)) return shots;
  let to = from + step;
  while (shots[to] && shots[to].sceneId !== shots[from].sceneId) to += step;
  if (!shots[to]) return shots;
  const next = shots.slice();
  [next[from], next[to]] = [shots[to], shots[from]];
  return next;
}
export const sceneName = (s) =>
  s.title + " · " + (s.sceneTitle || s.heading || "Untitled scene");
export const isShot = (s) => ["Shot", "Completed"].includes(s.status);
export function minutesBetween(start, end) {
  const minutes = (time) =>
    Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  return (minutes(end) - minutes(start) + 1440) % 1440;
}
export function daySummary(day) {
  if (!day.actualStart) return "Scheduled";
  if (!day.actualWrap) return "In progress · Started " + day.actualStart;
  const actual = minutesBetween(day.actualStart, day.actualWrap);
  const delta = actual - minutesBetween(day.call, day.wrap);
  return (
    "Wrapped · " +
    Math.floor(actual / 60) +
    "h " +
    (actual % 60) +
    "m · " +
    (delta === 0
      ? "On time"
      : Math.abs(delta) + " min " + (delta > 0 ? "over" : "under") + " plan")
  );
}

export function frameGroups(scenes, shots) {
  const groups = new Map(
    scenes.map((scene) => [
      scene.id,
      { id: scene.id, label: sceneName(scene), frames: [] },
    ]),
  );
  let removed = 0;
  for (const shot of shots) {
    if (!groups.has(shot.sceneId))
      groups.set(shot.sceneId, {
        id: shot.sceneId,
        label: "Removed scene " + ++removed,
        removed: true,
        frames: [],
      });
    groups.get(shot.sceneId).frames.push(shot);
  }
  return [...groups.values()];
}
