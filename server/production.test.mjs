import { test } from "node:test";
import assert from "node:assert/strict";
import { minorUnits, totals, expenseCSV } from "../client/src/pages/ledger.js";
import {
  monthGrid,
  daySummary,
  swapShot,
  sheetSections,
  callPages,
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

test("call sheets flag missing scenes and overnight wraps and omit unassigned contacts", () => {
  const sections = sheetSections(
    {
      sceneIds: ["deleted"],
      people: ["one"],
      meeting: "Gate",
      call: "19:00",
      wrap: "01:00",
    },
    [],
    {
      cast: [],
      crew: [
        { id: "one", name: "Jay", phone: "123" },
        { id: "two", name: "Sam", phone: "456" },
      ],
    },
  );
  const body = sections.flatMap((s) => s.rows).join("\n");
  assert.match(body, /next day/);
  assert.match(body, /Scene unavailable/);
  assert.match(body, /Jay · 123/);
  assert.doesNotMatch(body, /Sam|456/);
});

test("multi-page call sheets keep the date and all crew rows", () => {
  const rows = Array.from({ length: 140 }, (_, i) => "Person " + i);
  const pages = callPages("Train", "2028-02-29", [{ title: "Crew", rows }]);
  assert.ok(pages.length > 2);
  for (const page of pages) {
    assert.ok(page.length <= 54);
    assert.match(page[0].text, /29 Feb 2028/);
  }
  assert.deepEqual(
    pages
      .flat()
      .map((row) => row.text)
      .filter((text) => text.startsWith("Person")),
    rows,
  );
});
