import { test } from "node:test";
import assert from "node:assert/strict";
import { minorUnits, totals, expenseCSV } from "../client/src/pages/ledger.js";
import {
  monthGrid,
  daySummary,
  swapShot,
  frameGroups,
} from "../client/src/pages/production.js";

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
