import { test } from "node:test";
import assert from "node:assert/strict";
import { cast, moveScene, newScene, renumber } from "../client/src/store.js";
import { paginate } from "../client/src/pages/pagination.js";

test("scene moves preserve script and planning data without changing the undo snapshot", () => {
  const original = renumber([
    { ...newScene(), notes: "Wide shot", status: "Shot" },
    newScene(),
    newScene(),
  ]);
  const snapshot = structuredClone(original);
  const moved = moveScene(original, 0, 2);
  assert.deepEqual(original, snapshot);
  assert.deepEqual(moved[2], { ...original[0], title: "Scene 3" });
  assert.deepEqual(moveScene(moved, 2, 0), original);
  for (const [from, to] of [
    [0, -1],
    [2, 3],
    [1, 1],
  ]) {
    assert.equal(moveScene(original, from, to), original);
  }
});

test("cast merges assigned characters and cues without duplicate suggestions", () => {
  assert.deepEqual(
    cast({
      characters: [" Mira ", "Arun"],
      blocks: [
        { type: "character", content: "MIRA" },
        { type: "character", content: "Ravi" },
        { type: "character", content: " " },
        { type: "dialogue", content: "Hello" },
      ],
    }),
    ["MIRA", "ARUN", "RAVI"],
  );
});

test("screenplay layout numbers headings and aligns cues, dialogue and transitions", () => {
  const [page] = paginate([
    {
      heading: "int. hall",
      blocks: [
        { type: "character", content: "Mira" },
        { type: "parenthetical", content: "quietly" },
        { type: "dialogue", content: "Hello." },
        { type: "transition", content: "cut to:" },
      ],
    },
    { heading: "ext. road", blocks: [] },
  ]);
  assert.deepEqual(
    page.filter((r) => r.text).map((r) => [r.x, r.text]),
    [
      [9, "1     INT. HALL"],
      [37, "MIRA"],
      [30, "(quietly)"],
      [25, "Hello."],
      [68, "CUT TO:"],
      [9, "2     EXT. ROAD"],
    ],
  );
});

test("wrapping keeps Unicode graphemes intact at the action margin", () => {
  const glyph = "e\u0301";
  const [page] = paginate([
    { heading: "", blocks: [{ type: "action", content: glyph.repeat(61) }] },
  ]);
  assert.deepEqual(
    page.map((r) => r.text),
    [glyph.repeat(60), glyph],
  );
});

test("long dialogue preserves every line across multiple page breaks", () => {
  const lines = Array.from({ length: 160 }, (_, i) => "Line " + i);
  const pages = paginate([
    {
      heading: "INT. TRAIN",
      blocks: [
        { type: "character", content: "Mira" },
        { type: "dialogue", content: lines.join("\n") },
      ],
    },
  ]);
  assert.ok(pages.length >= 3);
  for (const [i, page] of pages.entries()) {
    assert.ok(page.length <= 54);
    if (i) assert.equal(page[0].text, "MIRA (CONT'D)");
    if (i < pages.length - 1) assert.equal(page.at(-1).text, "(MORE)");
  }
  assert.deepEqual(
    pages
      .flat()
      .filter((r) => r.x === 25)
      .map((r) => r.text),
    lines,
  );
});
