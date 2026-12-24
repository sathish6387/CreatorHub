import { test } from "node:test";
import assert from "node:assert/strict";
import { breakdown } from "../client/src/pages/breakdown.js";
import { scopeProduction } from "./production.mjs";

test("old series plans follow scene links and shared costs remain in one ledger", () => {
  const project = { id: 1, type: "Web Series" };
  const plan = {
    characters: [{ id: "lead", sceneIds: ["a", "b"] }],
    locations: [{ id: "house", sceneIds: ["b"] }],
    cast: [{ id: "actor", characterIds: ["lead"] }],
    crew: [{ id: "camera" }, { id: "unassigned" }],
    days: [{ id: "day", sceneIds: ["a"], people: ["camera"] }],
    shots: [{ sceneId: "b" }, { sceneId: "removed" }],
  };
  const budget = { expenses: [{ amount: 500 }] };
  const data = {
    projects: [project],
    "prep:1": plan,
    "budget:1": budget,
    "script:1": {
      episodes: [{ id: "first" }, { id: "last" }],
      scenes: [
        { id: "a", episodeId: "first" },
        { id: "b", episodeId: "last" },
      ],
    },
  };
  scopeProduction(data);
  const { first, last, legacy } = data["prep:1"].byEpisode;
  assert.deepEqual(first.characters[0].sceneIds, ["a"]);
  assert.deepEqual(last.characters[0].sceneIds, ["b"]);
  assert.deepEqual(first.locations, []);
  assert.deepEqual(last.locations, plan.locations);
  assert.deepEqual(first.crew, [{ id: "camera" }]);
  assert.deepEqual(last.crew, []);
  assert.deepEqual(legacy.crew, plan.crew);
  assert.deepEqual(last.shots, [{ sceneId: "b" }]);
  assert.deepEqual(legacy.shots, [{ sceneId: "removed" }]);
  assert.deepEqual(data["budget:1"].byEpisode, { legacy: budget });
  assert.deepEqual(scopeProduction(data), {});

  const single = {
    projects: [project],
    "script:1": { scenes: [{ id: "a" }] },
    "prep:1": plan,
    "budget:1": budget,
  };
  scopeProduction(single);
  assert.deepEqual(single["prep:1"].byEpisode, { original: plan });
  assert.deepEqual(single["budget:1"].byEpisode, { original: budget });
});

test("script breakdown links multilingual cues, credits and locations without duplicating edits", () => {
  const empty = { characters: [], cast: [], crew: [], locations: [] };
  const scene = {
    id: "1",
    heading: "EXT. நிலையம் - NIGHT",
    blocks: [
      { type: "character", content: "மீரா (V.O.)" },
      {
        type: "action",
        content: "Cast: Priya as மீரா\nCrew: Camera - Operator - Jay",
      },
      { type: "dialogue", content: "வணக்கம்" },
    ],
  };
  const scenes = [scene, { ...scene, id: "2" }];
  const first = breakdown(empty, scenes);
  assert.equal(first.characters.length, 1);
  assert.deepEqual(first.characters[0].sceneIds, ["1", "2"]);
  assert.equal(first.locations[0].name, "நிலையம்");
  assert.equal(first.cast[0].name, "Priya");
  assert.deepEqual(first.cast[0].characterIds, [first.characters[0].id]);
  assert.ok(first.crew.some((r) => r.name === "Jay" && r.role === "Operator"));
  assert.ok(first.crew.some((r) => r.role === "Sound recordist"));
  assert.deepEqual(breakdown(first, scenes), first);
  first.cast[0] = {
    ...first.cast[0],
    automatic: false,
    name: "Anu",
    phone: "123",
  };
  const edited = breakdown(first, [scene]);
  assert.deepEqual(edited.cast, first.cast);
  assert.deepEqual(edited.characters[0].sceneIds, ["1"]);
  assert.deepEqual(first.characters[0].sceneIds, ["1", "2"]);
  assert.deepEqual(breakdown(empty, []), empty);
});
import { planShots, mergeShots } from "../client/src/pages/shotPlanner.js";
import { minorUnits, totals, expenseCSV } from "../client/src/pages/ledger.js";
import {
  monthGrid,
  daySummary,
  swapShot,
  frameGroups,
} from "../client/src/pages/production.js";

test("planner follows scene order, action beats, dialogue and camera cues", async () => {
  const block = (type, content) => ({ type, content });
  const script = [
    {
      id: "room",
      heading: "INT. ROOM",
      blocks: [
        block(
          "action",
          "A man enters a dark room, notices a letter on the table and opens it.",
        ),
        block("character", "MIRA"),
        block("parenthetical", "quietly"),
        block("dialogue", "Is it yours?"),
        block("character", "RAJ"),
        block("dialogue", "No."),
        block("transition", "CUT TO:"),
      ],
    },
    { id: "empty", heading: "", blocks: [block("action", " ")] },
    {
      id: "road",
      heading: "EXT. ROAD",
      blocks: [block("action", "Mira walks. A car stops.")],
    },
  ];
  const shots = (await planShots(script, [])).map((row) => row.shot);
  assert.deepEqual(
    shots.map((s) => s.sceneId),
    [...Array(6).fill("room"), ...Array(3).fill("road")],
  );
  assert.deepEqual(
    shots.slice(0, 6).map((s) => s.angle),
    [
      "Establishing wide",
      "Medium wide",
      "Close-up",
      "Insert",
      "Close-up",
      "Over the shoulder",
    ],
  );
  assert.match(shots[4].description, /MIRA \(quietly\).*Is it yours/);
  assert.ok(shots.every((s) => s.lens && s.movement && !s.done && !s.image));
});

test("replanning keeps drawings, manual shots, repeated beats and selective additions", async () => {
  const scenes = [
    {
      id: "a",
      heading: "INT. ROOM",
      blocks: [
        { type: "action", content: "A bell rings. Mira walks. A bell rings." },
      ],
    },
  ];
  const manual = {
    id: "manual",
    sceneId: "a",
    description: "Mira walks.",
    image: "original",
    done: true,
  };
  const plan = await planShots(scenes, [manual]);
  assert.equal(plan[2].anchor, "manual");
  const existing = mergeShots([manual], plan, new Set([plan[3].shot.id]));
  existing[1] = { ...existing[1], description: "Revised", image: "sketch" };
  const again = await planShots(scenes, existing);
  const added = mergeShots(
    existing,
    again,
    new Set(again.map((row) => row.shot.id)),
  );
  assert.deepEqual(added, [plan[0].shot, plan[1].shot, manual, existing[1]]);
  assert.ok((await planShots(scenes, added)).every((row) => row.anchor));
  assert.deepEqual(await planShots([], added), []);
});

test("budget arithmetic preserves fractional amounts and distinguishes unpaid expenses", () => {
  assert.deepEqual(
    totals([
      { amount: minorUnits("0.1"), paid: true },
      { amount: minorUnits("0.20"), paid: false },
    ]),
    { paid: 10, due: 20, total: 30 },
  );
  for (const value of ["0", "-99", "12.345", "1e5", "10000000000.01"])
    assert.throws(() => minorUnits(value));
});
test("expense exports quote descriptions, protect spreadsheet formulas and retain deleted day costs", () => {
  const file = expenseCSV(
    [
      {
        date: "2028-02-29",
        description: 'Lights, "large"',
        vendor: "=SUM(1)",
        category: "Equipment",
        amount: 245,
        paid: true,
        dayId: "old",
      },
    ],
    "INR",
    [],
  );
  assert.ok(file.includes('"Lights, ""large"""'));
  assert.ok(file.includes("'=SUM(1)"));
  assert.match(file, /Removed shoot day/);
  assert.match(file, /2\.45/);
});
test("shoot reports compare actual and scheduled durations across midnight", () => {
  const day = {
    call: "22:00",
    wrap: "02:00",
    actualStart: "22:30",
    actualWrap: "03:00",
    report: "Internal",
  };
  assert.equal(daySummary(day), "Wrapped · 4h 30m · 30 min over plan");
  assert.match(daySummary({ ...day, actualWrap: undefined }), /In progress/);
});

test("calendar handles leap years, Monday starts and year boundaries", () => {
  assert.equal(monthGrid("2028-02-01").dates.at(-1), "2028-02-29");
  assert.equal(monthGrid("2027-02-01").blanks, 0);
  assert.equal(monthGrid("2027-01-31", -1).key, "2026-12-01");
  assert.equal(monthGrid("2026-12-31", 1).key, "2027-01-01");
});

test("moving a shot only swaps frames belonging to its own scene", () => {
  const shots = [
    { id: "a", sceneId: "1" },
    { id: "b", sceneId: "2" },
    { id: "c", sceneId: "1" },
  ];
  assert.deepEqual(swapShot(shots, "c", -1), [shots[2], shots[1], shots[0]]);
  assert.equal(swapShot(shots, "b", 1), shots);
  assert.equal(shots[0].id, "a");
});

test("storyboard follows screenplay order, preserves frame order and keeps orphaned frames accessible", () => {
  const scenes = [
    { id: "b", title: "Arrival" },
    { id: "a", title: "Return" },
  ];
  const shots = [
    { id: 1, sceneId: "a" },
    { id: 2, sceneId: "b" },
    { id: 3, sceneId: "a" },
    { id: 4, sceneId: "removed" },
  ];
  const groups = frameGroups(scenes, swapShot(shots, 3, -1));
  assert.deepEqual(
    groups.map((g) => g.frames.map((f) => f.id)),
    [[2], [3, 1], [4]],
  );
  assert.ok(groups[2].removed);
});

import {
  groupActivities,
  dateSection,
  revisionEvents,
} from "../client/src/pages/activity.js";

test("activity groups adjacent saves without losing the before draft or crossing authors, restores and dates", () => {
  const base = {
    author: "Sam",
    member: "a",
    role: "ad",
    label: "Scene 3 edited",
    activity: { sceneId: "s", kinds: ["dialogue"] },
  };
  const draft = (id, minutes) => ({
    ...base,
    _id: id,
    at: new Date(2026, 2, 2, 10, minutes).toISOString(),
  });
  const rows = [draft("d", 9), draft("c", 5), draft("b", 1), draft("a", -5)];
  const events = revisionEvents(rows, [], { id: 42 }, "ep");
  const grouped = groupActivities([...events, events[0]]);
  assert.equal(grouped.length, 2);
  assert.equal(grouped[0].draftId, "d");
  assert.equal(grouped[0].previousId, "a");
  assert.deepEqual(
    grouped.map((s) => s.draftIds),
    [["d", "c", "b"], ["a"]],
  );
  const legacy = {
    _id: "legacy",
    author: "Unknown",
    label: "Earlier screenplay",
    at: null,
  };
  const sessions = groupActivities(
    revisionEvents([...rows, legacy], [], { id: 42 }, undefined, true),
  );
  assert.deepEqual(
    sessions.flatMap((s) => s.draftIds),
    ["d", "c", "b", "a", "legacy"],
  );
  assert.equal(rows.length, 4);
  for (const edit of [
    { member: "different" },
    { p: { id: 5 } },
    { episodeId: "ep2" },
    { kinds: ["restored"] },
  ]) {
    assert.equal(
      groupActivities([events[0], { ...events[1], ...edit }, events[2]]).length,
      3,
    );
  }
  const now = new Date(2026, 2, 2, 0, 1);
  const prior = new Date(2026, 2, 1, 23, 59);
  assert.equal(dateSection(now, now), "Today");
  assert.equal(dateSection(prior, now), "Yesterday");
  assert.equal(dateSection(null, now), "Earlier");
  assert.equal(
    groupActivities([
      { ...events[0], updatedAt: now, startedAt: now },
      { ...events[1], updatedAt: prior },
    ]).length,
    2,
  );
});

import { mergeScript } from "../client/src/mergeScript.js";
test("save recovery merges independent edits and rechecks stale conflict choices", () => {
  const scene = {
    id: "one",
    title: "Scene 1",
    heading: "Hall",
    blocks: [
      { id: "a", type: "action", content: "Open" },
      { id: "b", type: "dialogue", content: "Hi" },
    ],
  };
  const base = [scene];
  const edit = (id, content) => [
    {
      ...scene,
      blocks: scene.blocks.map((b) => (b.id === id ? { ...b, content } : b)),
    },
  ];
  const local = edit("a", "Walk");
  const remote = edit("b", "வணக்கம்");
  const merged = mergeScript(base, local, remote);
  assert.deepEqual(merged.conflicts, []);
  assert.deepEqual(
    merged.scenes[0].blocks.map((b) => b.content),
    ["Walk", "வணக்கம்"],
  );
  const theirs = edit("a", "Run");
  const conflicts = mergeScript(base, local, theirs).conflicts;
  assert.equal(conflicts.length, 1);
  const decisions = [{ ...conflicts[0], choice: "saved" }];
  assert.deepEqual(mergeScript(base, local, theirs, decisions).scenes, theirs);
  assert.equal(
    mergeScript(base, local, edit("a", "Stop"), decisions).conflicts.length,
    1,
  );
  assert.equal(
    mergeScript(base, local, [{ ...scene, blocks: scene.blocks.slice(1) }])
      .conflicts.length,
    1,
  );
  assert.deepEqual(mergeScript(base, local, local).conflicts, []);
});
