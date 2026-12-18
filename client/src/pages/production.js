import { wrap } from "./pagination.js";
import { locationOf } from "../store.js";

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
  s.title + " · " + (s.heading || "Untitled scene");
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
export function sheetSections(day, scenes, data) {
  const section = (title, rows) => ({ title, rows });
  const parts = (...items) => items.filter(Boolean).join(" · ");
  const assigned = day.sceneIds.map((id) => {
    const s = scenes.find((scene) => scene.id === id);
    if (!s) return "Scene unavailable — review schedule";
    const locations = data.locations
      .filter((l) => l.sceneIds.includes(id))
      .map((l) => parts(l.name, l.address));
    const count = data.shots?.filter((shot) => shot.sceneId === id).length;
    return parts(
      sceneName(s),
      locations.join(", ") || locationOf(s),
      count && count + " shot" + (count === 1 ? "" : "s"),
    );
  });
  const invited = (p) => day.people.includes(p.id);
  return [
    section("Shoot day", [
      "General call " +
        day.call +
        "   /   Wrap " +
        day.wrap +
        (day.wrap < day.call ? " (next day)" : ""),
      day.meeting,
    ]),
    section("Scenes", assigned),
    section(
      "Cast",
      data.cast.filter(invited).map((a) =>
        parts(
          a.name,
          data.characters
            .filter((c) => a.characterIds.includes(c.id))
            .map((c) => c.name)
            .join(", "),
          a.phone,
        ),
      ),
    ),
    section(
      "Crew",
      data.crew
        .filter(invited)
        .map((c) => parts(c.name, c.department, c.role, c.phone)),
    ),
    section("Instructions", day.notes ? [day.notes] : []),
  ].filter((section) => section.rows.length);
}
export function callPages(project, date, sections) {
  const pages = [];
  let page;
  function start() {
    page = [
      { x: 8, text: "CALL SHEET   /   " + displayDate(date), bold: true },
    ];
    pages.push(page);
  }
  function line(text, bold = false) {
    if (page.length === 54) start();
    page.push({ x: 8, text, bold });
  }
  start();
  for (const text of wrap(project, 68)) line(text, true);
  for (const { title, rows } of sections) {
    if (page.length > 51) start();
    line("");
    line(title.toUpperCase(), true);
    for (const row of rows) for (const text of wrap(row, 68)) line(text);
  }
  return pages;
}
