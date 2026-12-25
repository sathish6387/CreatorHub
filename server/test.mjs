import { breakdown } from "../client/src/pages/breakdown.js";
import { backfillDirectory } from "./backfill-directory.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { MongoClient } from "mongodb";
import { makeApp } from "./index.mjs";
import { checkRestore } from "./check-restore.mjs";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { categories } from "../client/src/pages/ledger.js";
const budgetFixture = {
  limit: 10000,
  currency: "INR",
  allocations: Object.fromEntries(categories.map((c) => [c, 0])),
  expenses: [],
};

async function setup(t) {
  const mongo = new MongoClient("mongodb://127.0.0.1:27017");
  await mongo.connect();
  const db = mongo.db("creatorhub_test_" + randomUUID().replaceAll("-", ""));
  t.after(async () => {
    await db.dropDatabase();
    await mongo.close();
  });
  const app = await makeApp(db);
  // Never use live provider credentials during tests.
  app.locals.drawFrame = async () => ({
    mediaType: "image/jpeg",
    uint8Array: await readFile("../client/public/frame.jpg"),
  });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const url = "http://127.0.0.1:" + server.address().port;
  const request = (
    path,
    body,
    cookie = "",
    method = body ? "POST" : "GET",
    grant,
  ) =>
    fetch(url + "/api/" + path, {
      method,
      headers: {
        "X-CreatorHub": "1",
        "Content-Type": "application/json",
        cookie,
        ...(grant ? { "X-Project-Access": grant } : {}),
      },
      body: JSON.stringify(body),
    });
  return { url, request, db, app };
}
const film = (id, name) => ({
  id,
  name,
  type: "Short Film",
  description: "",
  status: "New",
  created: new Date().toISOString(),
});

test("series isolate episode writes, preserve legacy scripts and reject episode metadata on films", async (t) => {
  const { request, db } = await setup(t);
  const scene = {
    id: "one",
    heading: "Old heading",
    title: "Scene 1",
    blocks: [],
  };
  const legacy = { scenes: [scene], activeSceneId: "one", unified: true };
  const login = await request("auth/register", {
    name: "Series",
    email: "series@example.com",
    password: randomUUID(),
    data: {
      projects: [
        { ...film(41, "Platform"), type: "Web Series" },
        film(42, "Film"),
        { ...film(43, "Feature"), type: "Feature Film" },
      ],
      "script:41": legacy,
    },
  });
  const cookie = login.headers.get("set-cookie").split(";")[0],
    account = (await login.json()).user.id;
  const put = (id, value, version = 0) =>
    request(
      "workspace/script:" + id,
      { version, account, value },
      cookie,
      "PUT",
    );
  const second = randomUUID();
  const full = {
    ...legacy,
    episodes: [
      { id: "original", number: 1, title: "Pilot", activeSceneId: "one" },
      { id: second, number: 2, title: "Return", activeSceneId: "two" },
    ],
    scenes: [
      { ...scene, episodeId: "original" },
      { ...scene, id: "two", episodeId: second, heading: "Second" },
    ],
  };
  for (const id of [42, 43]) assert.equal((await put(id, full)).status, 400);
  assert.equal(
    (
      await put(41, {
        ...full,
        episodes: full.episodes.map((e) => ({ ...e, number: 1 })),
      })
    ).status,
    400,
  );
  assert.equal((await put(41, full)).status, 200);
  const edit = {
    episodeId: second,
    activeSceneId: "two",
    scenes: [{ ...scene, id: "two", heading: "New heading" }],
  };
  assert.equal((await put(41, edit, 0)).status, 409);
  assert.equal((await put(41, edit, 1)).status, 200);
  assert.equal((await put(41, legacy, 2)).status, 400);
  const data = (await (await request("workspace", undefined, cookie)).json())
    .data["script:41"];
  assert.deepEqual(
    data.scenes.map((s) => s.heading),
    ["Old heading", "New heading"],
  );
  const revisions = await (
    await request("projects/41/drafts", undefined, cookie)
  ).json();
  assert.equal(revisions[0].episodes.length, 2);
  assert.equal(revisions.at(-1).episodes, undefined);
  const history = async (id) =>
    (
      await request(
        "projects/41/drafts?activity=1&episode=" + id,
        undefined,
        cookie,
      )
    ).json();
  const first = await history("original");
  assert.equal(first.entries.length, 1);
  const list = await history(second);
  assert.deepEqual(
    list.entries.map((d) => d.number),
    [2, 1],
  );
  const firstEdit = {
    episodeId: "original",
    activeSceneId: "one",
    scenes: [{ ...scene, heading: "Keep this scene" }],
  };
  assert.equal((await put(41, firstEdit, 2)).status, 200);
  const before = await history("original");
  const state = async () =>
    (await (await request("workspace", undefined, cookie)).json()).data[
      "script:41"
    ];
  const saved = await state();
  const restore = { episodeId: second, restoreDraft: list.entries[1]._id };
  assert.equal(
    (await put(41, { ...restore, episodeId: "original" }, 3)).status,
    404,
  );
  assert.equal((await put(41, restore, 3)).status, 200);
  const restored = await state();
  assert.deepEqual(restored.episodes[0], saved.episodes[0]);
  assert.deepEqual(restored.scenes[0], saved.scenes[0]);
  assert.equal(restored.scenes[1].heading, "Second");
  assert.deepEqual(await history("original"), before);
  assert.deepEqual(
    (await history(second)).entries.map((e) => e.number),
    [3, 2, 1],
  );
  // Simulate the old snapshot format without per-episode indexes.
  await db
    .collection("drafts")
    .updateMany({ projectId: 41 }, { $unset: { episodeEdits: "" } });
  assert.deepEqual(
    (await history(second)).entries.map((e) => e.number),
    [3, 2, 1],
  );
  assert.equal((await history("original")).entries.length, 2);
  const save = (key, episodeId, value, version = 4) =>
    request(
      "workspace/" + key,
      { account, episodeId, value, version },
      cookie,
      "PUT",
    );
  const plan = (sceneId, name) => {
    const row = { id: "c", name, notes: "", sceneIds: [sceneId] };
    const person = { name, notes: "", phone: "", email: "" };
    return {
      characters: [{ ...row, appearance: "" }],
      locations: [{ ...row, id: "l", address: "" }],
      cast: [{ ...person, id: "a", characterIds: ["c"] }],
      crew: [{ ...person, id: "b", department: "Camera", role: "Operator" }],
      days: [
        {
          id: sceneId,
          date: "2028-02-29",
          call: "08:00",
          wrap: "16:00",
          meeting: name,
          notes: "",
          sceneIds: [sceneId],
          people: ["a", "b"],
        },
      ],
      shots: [
        {
          id: "shot",
          sceneId,
          description: name,
          angle: "Wide",
          movement: "",
          lens: "",
          done: false,
        },
      ],
    };
  };
  const pilot = plan("one", "Pilot"),
    finale = plan("two", "Finale");
  for (const target of [undefined, randomUUID(), second])
    assert.equal((await save("prep:41", target, pilot)).status, 400);
  assert.equal((await save("prep:42", second, pilot)).status, 400);
  assert.equal((await save("prep:41", "original", pilot)).status, 200);
  assert.equal((await save("prep:41", second, finale, 5)).status, 200);
  const ledger = {
    ...budgetFixture,
    expenses: [
      {
        id: "e",
        amount: 5,
        category: "Equipment",
        description: "Lens",
        vendor: "Rental",
        paid: false,
        date: "2028-02-29",
        dayId: "one",
      },
    ],
  };
  assert.equal((await save("budget:41", second, ledger, 6)).status, 400);
  assert.equal((await save("budget:41", "original", ledger, 6)).status, 200);
  assert.equal((await save("budget:41", second, budgetFixture, 7)).status, 200);
  const workspace = async () =>
    (await (await request("workspace", undefined, cookie)).json()).data;
  const savedPlans = await workspace();
  assert.deepEqual(savedPlans["prep:41"].byEpisode, {
    original: pilot,
    [second]: finale,
  });
  assert.deepEqual(savedPlans["budget:41"].byEpisode, {
    original: ledger,
    [second]: budgetFixture,
  });
  assert.equal(
    (
      await request(
        "projects/41/storyboard",
        { episodeId: second, shotId: "shot", style: "pencil", direction: "" },
        cookie,
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await put(
        41,
        { ...full, episodes: [full.episodes[0]], scenes: [full.scenes[0]] },
        8,
      )
    ).status,
    200,
  );
  assert.deepEqual((await workspace())["prep:41"].byEpisode, {
    original: pilot,
  });
  assert.deepEqual((await workspace())["budget:41"].byEpisode, {
    original: ledger,
  });
  assert.equal(
    (await put(41, { episodes: [], scenes: [], activeSceneId: "empty" }, 9))
      .status,
    200,
  );
  assert.equal((await checkRestore(db)).invalidDrafts, 0);
});

test(
  "Web Series folder, switching with pending edits, duplication and PDF bundles",
  {
    skip:
      !process.env.BROWSER_TEST &&
      process.env.npm_lifecycle_event !== "test:all",
  },
  async (t) => {
    const { url } = await setup(t);
    const { chromium } = await import("playwright-core");
    const browser = await chromium.launch({
      channel:
        process.env.PDF_BROWSER === "chromium"
          ? undefined
          : process.env.PDF_BROWSER || "msedge",
    });
    t.after(() => browser.close());
    const context = await browser.newContext({
      viewport: { width: 1220, height: 850 },
    });
    const page = await context.newPage();
    page.setDefaultTimeout(6500);
    page.on("pageerror", (e) => console.error(e.message));
    await page.request.post(url + "/api/auth/register", {
      headers: { "X-CreatorHub": "1" },
      data: {
        name: "Showrunner",
        email: "show@example.com",
        password: randomUUID(),
      },
    });
    await page.goto(url);
    const click = (name) =>
      page.getByRole("button", { name, exact: true }).click();
    await click("Web Series");
    await page.fill("[name=name]", "Last Train");
    await page.locator("form button[type=submit]").click();
    await page.getByText("Add your first episode to start writing.").waitFor();
    const add = async (title) => {
      await click("Add Episode");
      await page.getByLabel("Episode title").fill(title);
      await click("Create episode");
      await page.getByRole("heading", { name: title, exact: true }).waitFor();
    };
    await add("Pilot");
    await add("Nightfall");
    const shots = page.locator(".episodes article");
    const open = (title) =>
      shots.filter({ hasText: title }).getByText("Open script").click();
    await open("Pilot");
    const action = page.getByLabel("action", { exact: true });
    if (process.env.SERIES_PREVIEW)
      await page.screenshot({ path: "../tmp/series-editor.png" });
    const titleInput = page.getByLabel("Scene title", { exact: true });
    await titleInput.fill("Arrival");
    await page.locator(".outline-list .chosen").getByText("Arrival").waitFor();
    await titleInput.press("Enter");
    assert.equal(
      await page
        .getByLabel("Scene heading")
        .evaluate((el) => el === document.activeElement),
      true,
    );
    await action.fill("A train arrives.");
    const fonts = await action.evaluate(async (el) => {
      const family = getComputedStyle(el).fontFamily;
      const faces = await document.fonts.load("12pt " + family, "Train காற்று");
      return faces.map((face) => face.family.replaceAll('"', ""));
    });
    assert.ok(fonts.includes("Courier Prime"));
    assert.ok(fonts.includes("Screenplay Noto"));
    const selector = page.getByLabel("Switch episode");
    await selector.selectOption({ index: 1 });
    await page.waitForFunction(
      () => document.querySelector('[aria-label="action"]')?.value === "",
    );
    assert.equal(await titleInput.inputValue(), "");
    await action.fill("The platform is empty.");
    await page.getByText("Saved", { exact: true }).waitFor();
    await page.reload();
    assert.equal(await action.inputValue(), "The platform is empty.");
    await click("Add scene");
    await page.getByLabel("Scene heading").fill("EXT. STATION - DAWN");
    await page.getByText("Saved", { exact: true }).waitFor();
    await click("Back to project");
    await open("Pilot");
    assert.equal(await titleInput.inputValue(), "Arrival");
    assert.equal(await action.inputValue(), "A train arrives.");
    assert.equal(
      await page.locator(".outline-list [draggable=true]").count(),
      1,
    );
    await click("Back to project");
    await click("Duplicate episode 1");
    await page.getByText("Pilot (copy)", { exact: true }).waitFor();
    await click("Rename episode 3");
    await page.getByLabel("Episode title").fill("Finale");
    await page.getByLabel("Episode number").fill("7");
    await click("Save changes");
    await click("Move up episode 7");
    await shots.first().getByText("Finale").waitFor();
    await click("Complete episode 7");
    await page.getByText("1 of 3 episodes complete").waitFor();
    page.once("dialog", (d) => d.accept());
    await click("Delete episode 2");
    await page.getByText("1 of 2 episodes complete").waitFor();
    await page.reload();
    await shots.first().getByText("Finale").waitFor();
    if (process.env.SERIES_PREVIEW)
      await page.screenshot({ path: "../tmp/series-wide.png" });
    await page.setViewportSize({ width: 360, height: 800 });
    assert.ok(
      await page
        .locator(".episodes")
        .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    );
    if (process.env.SERIES_PREVIEW)
      await page.screenshot({ path: "../tmp/episodes.png", fullPage: true });
    await page.setViewportSize({ width: 1220, height: 850 });
    for (const [button, count] of [
      ["All episodes PDF", 4],
      ["Download PDF for episode 7", 2],
    ]) {
      await click(button);
      const dialog = page.locator("dialog.script-export");
      if (count === 4) {
        await dialog.getByRole("switch").check();
        await dialog.getByLabel("Watermark text").fill("Review copy");
      } else
        assert.equal(
          await dialog.getByLabel("Watermark text").inputValue(),
          "Review copy",
        );
      await click("Preview PDF");
      await dialog.locator("canvas").waitFor({ timeout: 20000 });
      const pending = page.waitForEvent("download");
      await dialog.getByRole("button", { name: "Download PDF" }).click();
      const file = await pending;
      checkPdf(await readFile(await file.path()), count);
      if (process.env.SERIES_PREVIEW)
        await file.saveAs("../tmp/series-" + count + ".pdf");
    }
    await open("Finale");
    await action.fill("Only the finale changes.");
    await click("Back to project");
    await page
      .getByRole("link", { name: "Script updates for episode 1" })
      .click();
    const latestSession = page.locator(".session-toggle").first();
    await latestSession.waitFor();
    assert.equal(await latestSession.getAttribute("aria-expanded"), "false");
    assert.equal(await page.locator(".session-save").count(), 0);
    await latestSession.click();
    assert.equal(await page.locator(".session-save").count(), 2);
    await latestSession.click();
    assert.equal(await page.locator(".session-save").count(), 0);
    await latestSession.click();
    await page
      .locator(".diff ins")
      .filter({ hasText: "A train arrives." })
      .waitFor();
    const feed = page.locator(".feed");
    assert.equal(await feed.locator(".activity-row").count(), 1);
    await feed.getByText("View Changes").click();
    await feed
      .locator(".diff ins")
      .filter({ hasText: "A train arrives." })
      .waitFor();
    await feed.getByText("View Changes").click();
    await page.getByLabel("Activity type").selectOption("restored");
    await feed.getByText("No matching activity.").waitFor();
    await page.getByRole("button", { name: "Clear filters" }).click();
    await page
      .getByLabel("Team member", { exact: true })
      .selectOption({ index: 1 });
    await feed.getByText("By Showrunner · Owner").waitFor();
    await page.getByLabel("Episode history").selectOption({ index: 0 });
    await latestSession.click();
    await page
      .locator(".diff ins")
      .filter({ hasText: "Only the finale changes." })
      .waitFor();
    await page.getByLabel("Episode history").selectOption({ index: 1 });
    await latestSession.click();
    await page
      .locator(".diff ins")
      .filter({ hasText: "A train arrives." })
      .waitFor();
    page.once("dialog", (d) => {
      assert.match(d.message(), /Episode 1 · Pilot only/);
      return d.accept();
    });
    await click("Restore draft 1");
    await page
      .locator(".feed")
      .getByText(/Draft 3 · Restored draft/)
      .waitFor();
    await page.reload();
    await page.getByRole("link", { name: "Open script", exact: true }).click();
    assert.equal(await action.inputValue(), "");
    await click("Back to project");
    await open("Finale");
    assert.equal(await action.inputValue(), "Only the finale changes.");
    await click("Back to project");
    await page
      .getByRole("link", { name: "Pre-production for episode 1", exact: true })
      .click();
    const productionSelector = page.getByLabel("Production episode");
    const crew = () =>
      page.locator(".prep-tabs button").filter({ hasText: "Crew" }).click();
    await crew();
    await click("Add crew member");
    for (const [name, value] of [
      ["Name", "Pilot operator"],
      ["Department", "Camera"],
      ["Role", "Operator"],
    ])
      await page
        .locator(".prep dialog")
        .getByLabel(name, { exact: true })
        .fill(value);
    await click("Save");
    await page.getByText("Pilot operator", { exact: true }).waitFor();
    await productionSelector.selectOption({ index: 0 });
    await crew();
    assert.equal(
      await page.getByText("Pilot operator", { exact: true }).count(),
      0,
    );
    await productionSelector.selectOption({ index: 1 });
    await page.reload();
    await crew();
    await page.getByText("Pilot operator", { exact: true }).waitFor();
    const reader = await browser.newPage();
    reader.setDefaultTimeout(6500);
    const email = "reviewer@example.com";
    const headers = { "X-CreatorHub": "1" };
    await reader.request.post(url + "/api/auth/register", {
      headers,
      data: { name: "Reader", email, password: randomUUID() },
    });
    await page.goto(page.url().split("/prep")[0]);
    await page
      .getByRole("link", { name: "Team & Feedback for episode 1", exact: true })
      .click();
    const choices = page.locator(".team-choices input");
    assert.equal(await choices.nth(1).isChecked(), true);
    assert.equal(await choices.nth(0).isChecked(), false);
    await page.getByLabel("Account email").fill(email);
    await click("Invite");
    await page.getByText("Cancel invite").waitFor();
    await page.getByLabel("Feedback note").fill("Pilot note only");
    await click("Post note");
    await page.getByText("Pilot note only", { exact: true }).waitFor();
    await page.getByLabel("Feedback episode").selectOption({ index: 0 });
    await page.getByText("No notes here yet.").waitFor();
    assert.equal(await page.getByText("Cancel invite").count(), 0);
    const [grant] = await (await reader.request.get(url + "/api/team")).json();
    await reader.request.patch(url + "/api/team/" + grant.id, {
      headers,
      data: { action: "accept" },
    });
    await reader.goto(url + "/shared/" + grant.id + "/");
    await reader.getByText("Pilot note only", { exact: true }).waitFor();
    assert.equal(await reader.locator(".episode-history option").count(), 1);
    assert.equal(await reader.getByText("Only the finale changes.").count(), 0);
    await click("Manage all members");
    await page.getByText("Edit episode access").click();
    await page.locator(".team-edit input").first().check();
    await click("Save access");
    await page.getByText("Episodes 7, 1", { exact: true }).waitFor();
    await reader.reload();
    await reader
      .getByText("Only the finale changes.", { exact: true })
      .waitFor();
    await reader.getByText("No notes here yet.").waitFor();

    // Simulate two open tabs, including overlapping edits after a successful retry.
    await page.goto(page.url().split("/team")[0]);
    await open("Pilot");
    let secondTab = await context.newPage();
    secondTab.setDefaultTimeout(9000);
    await secondTab.goto(page.url());
    let title = secondTab.getByLabel("Scene title", { exact: true });
    await title.waitFor();
    const savedIn = (tab) => tab.getByText("Saved", { exact: true }).waitFor();
    await action.fill("Owner edit");
    await savedIn(page);
    await title.fill("சந்திப்பு");
    await savedIn(secondTab);
    let secondAction = secondTab.getByLabel("action", { exact: true });
    assert.equal(await secondAction.inputValue(), "Owner edit");
    await action.fill("New owner edit");
    await savedIn(page);
    assert.equal(await titleInput.inputValue(), "சந்திப்பு");
    await secondAction.fill("My alternate line");
    await secondTab.getByText("Save selected changes").waitFor();
    assert.equal(await secondAction.inputValue(), "My alternate line");
    await secondTab
      .locator(".save-review")
      .getByText("New owner edit", { exact: true })
      .waitFor();
    await secondTab.getByText(/Saved locally in this browser/).waitFor();
    await secondTab.close();
    secondTab = await context.newPage();
    secondTab.setDefaultTimeout(9000);
    await secondTab.goto(page.url());
    title = secondTab.getByLabel("Scene title", { exact: true });
    secondAction = secondTab.getByLabel("action", { exact: true });
    await secondTab.getByText(/Recovered your unsaved script/).waitFor();
    await secondTab.getByText("Save selected changes").waitFor();
    assert.equal(await secondAction.inputValue(), "My alternate line");
    await secondTab.getByLabel(/My edit/).check();
    await secondTab.getByText("Save selected changes").click();
    await savedIn(secondTab);
    await page.reload();
    assert.equal(await action.inputValue(), "My alternate line");
    assert.equal(await titleInput.inputValue(), "சந்திப்பு");
    // Another episode advancing the shared workspace version must not
    // block this editor or replace either episode's screenplay.
    await secondTab.getByLabel("Switch episode").selectOption({ index: 0 });
    await secondTab
      .getByText("Episode 7 · Finale", { exact: true })
      .first()
      .waitFor({ state: "attached" });
    await title.fill("Final scene");
    await savedIn(secondTab);
    await action.fill("Pilot after another episode changed");
    await savedIn(page);
    await page.reload();
    assert.equal(
      await action.inputValue(),
      "Pilot after another episode changed",
    );
    await secondTab.reload();
    assert.equal(await title.inputValue(), "Final scene");
    await secondTab.close();
    await page.waitForFunction(() => navigator.serviceWorker.controller);
    const pilotUrl = page.url();
    await context.setOffline(true);
    await action.fill("பயணம் · offline pilot");
    const local = page.getByText("Saved offline", { exact: true });
    await local.waitFor();
    await page.reload();
    await local.waitFor();
    assert.equal(await action.inputValue(), "பயணம் · offline pilot");
    await page.getByLabel("Switch episode").selectOption({ index: 0 });
    await page.waitForFunction(
      () =>
        document.querySelector("[name=sceneTitle]")?.value === "Final scene",
    );
    await titleInput.fill("Offline finale");
    await local.waitFor();
    await context.setOffline(false);
    await savedIn(page);
    // Verify both writes on the server before reopening either script.
    const bothSynced = async () => {
      const response = await page.request.get(url + "/api/workspace", {
        headers: { "X-CreatorHub": "1" },
      });
      const { data } = await response.json();
      const scenes =
        data["script:" + new URL(pilotUrl).pathname.split("/")[2]].scenes;
      return (
        scenes.some((s) => s.sceneTitle === "Offline finale") &&
        scenes.some((s) =>
          s.blocks.some((b) => b.content === "பயணம் · offline pilot"),
        )
      );
    };
    const deadline = Date.now() + 6500;
    while (!(await bothSynced())) {
      assert.ok(
        Date.now() < deadline,
        "Both offline episodes must reach the server before reopening",
      );
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    await page.reload();
    assert.equal(await titleInput.inputValue(), "Offline finale");
    await page.goto(pilotUrl);
    await savedIn(page);
    assert.equal(await action.inputValue(), "பயணம் · offline pilot");
  },
);

test("storyboard generation checks saved shots, limits requests and sends only relevant fields", async (t) => {
  const { request, app } = await setup(t);
  const path = "projects/42/storyboard";
  const body = { shotId: "shot", style: "pencil", direction: "early morning" };
  assert.equal((await request(path, body)).status, 401);
  const shot = {
    id: "shot",
    sceneId: "s",
    description: "The train arrives",
    angle: "Wide",
    movement: "Tracking",
    lens: "35 mm",
    done: false,
  };
  const data = {
    projects: [film(42, "Private title")],
    "prep:42": {
      crew: [],
      characters: [],
      cast: [],
      locations: [],
      shots: [shot],
    },
    "script:42": {
      activeSceneId: "s",
      scenes: [
        {
          id: "s",
          title: "Scene 1",
          heading: "EXT. STATION",
          blocks: [{ type: "action", id: "block", content: "Private line" }],
        },
      ],
    },
  };
  const auth = await request("auth/register", {
    email: "frame@example.com",
    name: "Director",
    password: randomUUID(),
    data,
  });
  const cookie = auth.headers.get("set-cookie").split(";")[0];
  assert.equal(
    (await request(path, { ...body, style: "invalid" }, cookie)).status,
    400,
  );
  assert.equal(
    (await request(path, { ...body, shotId: "other" }, cookie)).status,
    404,
  );
  let prompt;
  app.locals.drawFrame = async (text) => {
    prompt = text;
    return { mediaType: "image/png", uint8Array: Buffer.from("sample") };
  };
  const response = await request(path, body, cookie);
  assert.equal(response.status, 200);
  assert.match((await response.json()).image, /^data:image\/png;base64,/);
  for (const part of [
    "The train arrives",
    "EXT. STATION",
    "35 mm",
    "early morning",
  ])
    assert.ok(prompt.includes(part));
  assert.doesNotMatch(prompt, /Private|@example/);
  app.locals.drawFrame = async () => {
    throw Object.assign(new Error("sensitive details"), { statusCode: 403 });
  };
  const rejected = await request(path, body, cookie);
  assert.equal(rejected.status, 503);
  assert.doesNotMatch(await rejected.text(), /sensitive details/);
  const rest = await Promise.all(
    Array.from({ length: 9 }, () => request(path, body, cookie)),
  );
  assert.equal(rest.filter((r) => r.status === 429).length, 1);
});
test("series invitations restrict feedback, drafts, production, saves and alerts to assigned episodes", async (t) => {
  const { request } = await setup(t);
  async function register(name, data = {}) {
    const email = name + "@example.com";
    const login = await request("auth/register", {
      email,
      name,
      password: randomUUID(),
      data,
    });
    const cookie = login.headers.get("set-cookie").split(";")[0];
    return {
      email,
      id: (await login.json()).user.id,
      send: (path, body, method, grant) =>
        request(path, body, cookie, method, grant),
    };
  }
  const a = randomUUID(),
    b = randomUUID(),
    c = randomUUID();
  const episodes = [a, b, c].map((id, i) => ({
    id,
    title: ["Pilot", "Confidential", "Finale"][i],
    number: i + 1,
    activeSceneId: "scene" + i,
  }));
  const scenes = episodes.map((e) => ({
    episodeId: e.id,
    id: e.activeSceneId,
    title: "Scene",
    heading: e.title,
    blocks: [],
  }));
  const owner = await register("Producer", {
    projects: [{ ...film(22, "Series"), type: "Web Series" }],
  });
  const ad = await register("Assistant");
  const team = "projects/22/team",
    notes = "projects/22/notes?episode=",
    drafts = "projects/22/drafts";
  const save = (account, version, value) => ({ account, version, value });
  const script = "workspace/script:22";
  assert.equal(
    (
      await owner.send(
        script,
        save(owner.id, 0, { episodes, scenes, activeSceneId: "scene0" }),
        "PUT",
      )
    ).status,
    200,
  );
  const invite = (episodeIds) =>
    owner.send(team, { email: ad.email, role: "ad", episodeIds });
  for (const ids of [undefined, [], [randomUUID()], [a, a]])
    assert.equal((await invite(ids)).status, 400);
  assert.equal((await invite([a, c])).status, 200);
  const inbox = async () => (await (await ad.send("team")).json())[0];
  const grant = await inbox();
  assert.deepEqual(
    grant.episodes.map((e) => e.number),
    [1, 3],
  );
  await ad.send("team/" + grant.id, { action: "accept" }, "PATCH");
  const shared = (path, body, method) => ad.send(path, body, method, grant.id);
  const workspace = async () => (await (await shared("workspace")).json()).data;
  assert.deepEqual(
    (await workspace())["script:22"].episodes.map((e) => e.id),
    [a, c],
  );
  assert.equal(
    (await shared(notes + a, { sceneId: "scene0", body: "Pilot feedback" }))
      .status,
    200,
  );
  assert.equal(
    (await shared(notes + a, { sceneId: "scene1", body: "Wrong episode" }))
      .status,
    403,
  );
  assert.deepEqual(await (await shared(notes + c)).json(), []);
  const [note] = await (await owner.send(notes + a)).json();
  assert.equal(
    (await shared(notes + c, { id: note.id }, "DELETE")).status,
    403,
  );
  for (const path of [notes + b, drafts, drafts + "?episode=" + b])
    assert.equal((await shared(path)).status, 403);
  const edit = (i) => ({
    episodeId: episodes[i].id,
    activeSceneId: scenes[i].id,
    scenes: [{ ...scenes[i], heading: "Edited " + i }],
  });
  assert.equal(
    (await shared(script, save(ad.id, 2, edit(1)), "PUT")).status,
    403,
  );
  const plan = { cast: [], characters: [], crew: [], locations: [] };
  const prep = { ...save(owner.id, 2, plan), episodeId: b };
  assert.equal(
    (await shared("workspace/prep:22", { ...prep, account: ad.id }, "PUT"))
      .status,
    403,
  );
  assert.equal(
    (await owner.send("workspace/prep:22", prep, "PUT")).status,
    200,
  );

  const plans = (await workspace())["prep:22"].byEpisode;
  assert.deepEqual(Object.keys(plans).sort(), [a, c].sort());
  for (const id of [a, c]) {
    assert.equal(plans[id].crew.length, 1);
    const [assistant] = plans[id].crew;
    assert.equal(assistant.name, "Assistant");
    assert.equal(assistant.email, ad.email.toLowerCase());
    assert.equal(assistant.department, "Direction");
    assert.equal(assistant.role, "Assistant Director");
  }
  assert.notEqual(plans[a].crew[0].id, plans[c].crew[0].id);
  assert.equal(
    (await owner.send(script, save(owner.id, 3, edit(1)), "PUT")).status,
    200,
  );
  assert.equal((await inbox()).scriptAlert, undefined);
  const saved = await shared(script, save(ad.id, 4, edit(0)), "PUT");
  assert.equal(saved.status, 200);
  assert.doesNotMatch(await saved.text(), /Confidential|Edited 1|scene1/);
  const { entries } = await (await shared(drafts + "?episode=" + a)).json();
  const draft = drafts + "/" + entries[0]._id;
  assert.equal((await shared(draft)).status, 403);
  assert.equal((await shared(draft + "?episode=" + b)).status, 403);
  assert.doesNotMatch(
    await (await shared(draft + "?episode=" + a)).text(),
    /Edited 1|scene1/,
  );
  assert.equal(
    (await owner.send(script, save(owner.id, 5, edit(2)), "PUT")).status,
    200,
  );
  assert.equal((await inbox()).scriptAlert.episodeId, c);
  assert.equal(
    (await owner.send(team + "/" + grant.id, { episodeIds: [a] }, "PATCH"))
      .status,
    200,
  );
  assert.equal((await inbox()).scriptAlert, undefined);
  assert.equal((await shared(notes + c)).status, 403);
  assert.equal(
    (await shared(script, save(ad.id, 6, edit(2)), "PUT")).status,
    403,
  );
  assert.equal((await workspace())["script:22"].episodes.length, 1);
  const artist = await register("Artist");
  const cast = async () =>
    (await (await owner.send("workspace")).json()).data["prep:22"].byEpisode;
  assert.deepEqual((await cast())[a], plans[a]);
  assert.deepEqual((await cast())[c].crew, []);
  assert.equal(
    (await owner.send(team + "/" + grant.id, { episodeIds: [a, c] }, "PATCH"))
      .status,
    200,
  );
  assert.equal((await cast())[c].crew.length, 1);
  assert.deepEqual((await cast())[a], plans[a]);
  assert.equal(
    (await owner.send(team + "/" + grant.id, { role: "remove" }, "PATCH"))
      .status,
    200,
  );
  assert.equal(
    (await cast())[a].crew.length + (await cast())[c].crew.length,
    0,
  );
  for (let round = 0; round < 2; round++) {
    assert.equal(
      (
        await owner.send(team, {
          email: artist.email,
          role: "artist",
          episodeIds: [b],
        })
      ).status,
      200,
    );
    const [invitation] = await (await artist.send("team")).json();
    const path = "team/" + invitation.id;
    assert.equal((await cast())[b].cast.length, 0);
    assert.equal(
      (await artist.send(path, { action: "accept" }, "PATCH")).status,
      200,
    );
    assert.equal(
      (await artist.send(path, { action: "accept" }, "PATCH")).status,
      403,
    );
    const directory = await cast();
    assert.equal(directory[b].cast.length, 1);
    assert.equal(directory[b].cast[0].name, "Artist");
    assert.equal(directory[b].cast[0].email, artist.email.toLowerCase());
    assert.deepEqual(directory[b].cast[0].characterIds, []);
    assert.equal(directory[b].crew.length, 0);
    assert.equal(directory[a].cast.length + directory[c].cast.length, 0);
    if (round === 0) {
      const path = team + "/" + invitation.id;
      assert.equal(
        (await owner.send(path, { episodeIds: [b, c] }, "PATCH")).status,
        200,
      );
      const kept = (await cast())[c].cast;
      assert.equal(kept.length, 1);
      assert.equal(
        (await owner.send(path, { episodeIds: [c] }, "PATCH")).status,
        200,
      );
      assert.deepEqual((await cast())[c].cast, kept);
      assert.equal((await cast())[b].cast.length, 0);
      assert.equal(
        (await owner.send(path, { role: "remove" }, "PATCH")).status,
        200,
      );
      assert.equal((await cast())[c].cast.length, 0);
    } else {
      assert.equal(
        (await artist.send(path, { action: "leave" }, "PATCH")).status,
        200,
      );
      assert.equal((await cast())[b].cast.length, 0);
    }
  }
});
test("sharing isolates projects, protects contacts and enforces role changes and revocation", async (t) => {
  const { request, db } = await setup(t);
  async function register(name, data = {}) {
    const email = name.toLowerCase() + "@example.com";
    const res = await request("auth/register", {
      email,
      name,
      password: randomUUID(),
      data,
    });
    const cookie = res.headers.get("set-cookie").split(";")[0];
    return {
      email,
      id: (await res.json()).user.id,
      send: (path, body, method, grant) =>
        request(path, body, cookie, method, grant),
    };
  }
  const script = {
    activeSceneId: "s",
    scenes: [
      {
        id: "s",
        title: "Scene 1",
        heading: "Hall",
        blocks: [],
        notes: "Private",
      },
    ],
  };
  const owner = await register("Owner", {
    projects: [film(11, "Shared"), film(12, "Private")],
    "script:11": script,
    "budget:11": budgetFixture,
    "prep:11": { cast: [], crew: [], locations: [], characters: [] },
    "prep:12": {
      cast: [],
      locations: [],
      characters: [],
      crew: [
        {
          id: "assistant",
          name: "Other",
          phone: "5551234",
          email: "",
          notes: "Evening calls",
          role: "Assistant Director",
          department: "Direction",
        },
      ],
    },
  });
  const member = await register("Writer"),
    other = await register("Other");
  const team = "projects/11/team",
    notes = "projects/11/notes";
  const invite = { email: member.email, role: "reviewer" };
  assert.equal((await owner.send(team, invite)).status, 200);
  assert.equal((await owner.send(team, invite)).status, 409);
  const [grant] = await (await member.send("team")).json();
  const shared = (path, body, method) =>
    member.send(path, body, method, grant.id);
  const accept = "team/" + grant.id;
  assert.equal((await shared("workspace")).status, 403);
  assert.equal(
    (await other.send(accept, { action: "accept" }, "PATCH")).status,
    403,
  );
  assert.equal(
    (await member.send(accept, { action: "accept" }, "PATCH")).status,
    200,
  );
  assert.equal(
    (await other.send("workspace", undefined, "GET", grant.id)).status,
    403,
  );
  const view = await (await shared("workspace")).json();
  assert.equal(
    (await member.send(accept, { action: "decline" }, "PATCH")).status,
    403,
  );
  assert.deepEqual(Object.keys(view.data).sort(), ["projects", "script:11"]);
  assert.equal(view.data.projects.length, 1);
  assert.equal(view.data["script:11"].scenes[0].notes, undefined);
  const save = {
    version: 0,
    account: member.id,
    value: { ...script, scenes: [{ ...script.scenes[0], heading: "New cut" }] },
  };
  assert.equal((await shared("workspace/script:11", save, "PUT")).status, 403);
  assert.equal((await shared("workspace/pdf:11", save, "PUT")).status, 403);
  assert.equal((await shared("projects/11/storyboard", {})).status, 403);
  assert.equal((await shared("projects/11/drafts")).status, 403);
  assert.equal(
    (await shared(notes, { sceneId: "s", body: "Keep this shot" })).status,
    200,
  );
  const [note] = await (await owner.send(notes)).json();
  assert.equal(note.author, "Writer");
  assert.equal(
    (await shared(notes, { id: note.id, resolved: true }, "PATCH")).status,
    403,
  );
  assert.equal(
    (await owner.send(notes, { id: note.id, resolved: true }, "PATCH")).status,
    200,
  );
  assert.equal((await (await shared(notes)).json())[0].resolved, true);
  const setRole = (role) =>
    owner.send(team + "/" + grant.id, { role }, "PATCH");
  assert.equal((await setRole("editor")).status, 200);
  assert.equal(
    (await (await shared("workspace")).json()).data["budget:11"],
    undefined,
  );
  assert.equal(
    (
      await shared(
        "workspace/budget:11",
        { ...save, value: budgetFixture },
        "PUT",
      )
    ).status,
    403,
  );
  assert.equal((await shared("workspace/script:12", save, "PUT")).status, 403);
  assert.equal((await shared("workspace/pdf:12", save, "PUT")).status, 403);
  assert.equal((await shared("projects/12/storyboard", {})).status, 403);
  assert.equal((await shared(team, invite)).status, 403);
  assert.equal((await shared("projects/11", save, "DELETE")).status, 403);
  const peer = await register("Peer");
  async function inviteAD(person, project = 11, accept = true) {
    assert.equal(
      (
        await owner.send("projects/" + project + "/team", {
          email: person.email,
          role: "ad",
        })
      ).status,
      200,
    );
    const id = (await (await person.send("team")).json()).find(
      (g) => g.projectId === project,
    ).id;
    if (accept)
      assert.equal(
        (await person.send("team/" + id, { action: "accept" }, "PATCH")).status,
        200,
      );
    return id;
  }
  const otherGrant = await inviteAD(other);
  await inviteAD(other, 12);
  await inviteAD(peer);
  const pending = await register("Pending");
  const afterInvites = await (await owner.send("workspace")).json();
  assert.equal(afterInvites.data["prep:11"].crew.length, 2);
  assert.equal(afterInvites.data["prep:12"].crew.length, 1);
  const [existing] = afterInvites.data["prep:12"].crew;
  assert.equal(existing.email, other.email);
  assert.equal(existing.id, "assistant");
  assert.equal(existing.phone, "5551234");
  assert.equal(existing.notes, "Evening calls");
  save.version = afterInvites.version;
  const pendingGrant = await inviteAD(pending, 11, false);
  const peerAlerts = async (person, project = 11) =>
    (await (await person.send("team")).json()).find(
      (g) => g.projectId === project,
    ).peerAlerts;
  for (const role of ["editor", "artist", "ad"]) {
    assert.equal((await setRole(role)).status, 200);
    assert.equal(
      (await shared("workspace/script:11", save, "PUT")).status,
      role === "ad" ? 200 : 403,
    );
    assert.equal(
      (await shared("projects/11/drafts")).status,
      role === "ad" ? 200 : 403,
    );
    const data = (await (await shared("workspace")).json()).data;
    assert.equal(Boolean(data["prep:11"]), role !== "artist");
  }
  const alerts = async () => (await owner.send("script-alerts")).json();
  const [notice] = await alerts();
  assert.equal(notice.author, "Writer");
  assert.equal(notice.project, "Shared");
  assert.deepEqual(await peerAlerts(member), []);
  assert.deepEqual(await peerAlerts(other, 12), []);
  await pending.send("team/" + pendingGrant, { action: "accept" }, "PATCH");
  assert.deepEqual(await peerAlerts(pending), []);
  const [firstPeerAlert] = await peerAlerts(other);
  assert.equal(firstPeerAlert.author, "Writer");
  assert.equal(firstPeerAlert.draft, notice.draft);
  const acknowledge = "team/" + otherGrant + "/script-alert";
  await other.send(acknowledge, firstPeerAlert, "PATCH");
  assert.deepEqual(await peerAlerts(other), []);
  assert.deepEqual(await peerAlerts(peer), [firstPeerAlert]);
  assert.deepEqual(await alerts(), [notice]);
  assert.deepEqual(await (await other.send("script-alerts")).json(), []);
  assert.equal((await shared("script-alerts")).status, 403);
  const latest = await (await owner.send("workspace")).json();
  assert.equal(latest.data["script:11"].history[0].author, "Writer");
  assert.equal(latest.data["script:11"].history[0].role, "ad");
  const edit = (version, heading) =>
    shared(
      "workspace/script:11",
      {
        ...save,
        version,
        value: { ...script, scenes: [{ ...script.scenes[0], heading }] },
      },
      "PUT",
    );
  assert.equal((await edit(0, "Stale")).status, 409);
  assert.equal((await edit(5, "New cut")).status, 200);
  assert.deepEqual(await alerts(), [notice]);
  assert.equal((await edit(6, "Next cut")).status, 200);
  await other.send(acknowledge, firstPeerAlert, "PATCH");
  assert.equal((await peerAlerts(peer)).length, 1);
  assert.deepEqual(await peerAlerts(other), []);
  assert.equal((await peerAlerts(peer))[0].session, firstPeerAlert.session);
  assert.notEqual((await peerAlerts(peer))[0].draft, firstPeerAlert.draft);
  const unread = await alerts();
  assert.equal(unread.length, 1);
  assert.notEqual(unread[0].draft, notice.draft);
  assert.equal(unread[0].session, notice.session);
  assert.equal(unread[0].saves, 2);
  await owner.send("script-alerts", notice, "PATCH");
  assert.deepEqual(await alerts(), []);
  const ownSave = await owner.send(
    "workspace/script:11",
    {
      account: owner.id,
      version: 7,
      value: {
        ...script,
        scenes: [{ ...script.scenes[0], heading: "Owner edit" }],
      },
    },
    "PUT",
  );
  assert.equal(ownSave.status, 200);
  assert.deepEqual(await alerts(), []);
  const adAlert = async () =>
    (await (await member.send("team")).json())[0].scriptAlert;
  const ownerNotice = await adAlert();
  assert.equal(ownerNotice.author, "Owner");
  const draftPath = "projects/11/drafts/" + ownerNotice.draft;
  assert.equal(
    (await (await shared(draftPath)).json()).scenes[0].heading,
    "Owner edit",
  );
  assert.equal((await shared("projects/12/drafts")).status, 403);
  await other.send(accept + "/script-alert", ownerNotice, "PATCH");
  await member.send(accept + "/script-alert", { draft: notice.draft }, "PATCH");
  assert.deepEqual(await adAlert(), ownerNotice);
  const activity = await (
    await owner.send("projects/11/drafts?activity=1")
  ).json();
  assert.deepEqual(
    activity.history.map((e) => e.author),
    ["Owner", "Writer"],
  );
  const ownEdit = async (version, heading) => {
    const result = await owner.send(
      "workspace/script:11",
      {
        account: owner.id,
        version,
        value: { ...script, scenes: [{ ...script.scenes[0], heading }] },
      },
      "PUT",
    );
    assert.equal(result.status, 200);
  };
  await member.send(accept + "/script-alert", ownerNotice, "PATCH");
  await ownEdit(8, "Owner continues");
  assert.equal(await adAlert(), undefined);
  const peerInbox = async () =>
    (await (await peer.send("team")).json())[0].scriptAlerts;
  assert.equal((await peerInbox()).length, 1);
  assert.notEqual((await peerInbox())[0].draft, ownerNotice.draft);
  const expire = () =>
    db.collection("users").updateOne(
      { name: "Owner" },
      {
        $set: {
          "alertHeads.11.film.at": new Date(Date.now() - 301000).toISOString(),
        },
      },
    );
  await expire();
  await ownEdit(9, "Second session");
  assert.notEqual((await adAlert()).session, ownerNotice.session);
  assert.equal((await peerInbox()).length, 2);
  await member.send(accept + "/script-alert", ownerNotice, "PATCH");
  assert.equal((await adAlert()).author, "Owner");
  assert.equal((await edit(10, "Writer returns")).status, 200);
  const [again] = await alerts();
  assert.notEqual(again.session, notice.session);
  await owner.send("script-alerts", again, "PATCH");
  assert.equal((await edit(11, "Writer continues")).status, 200);
  assert.deepEqual(await alerts(), []);
  await expire();
  assert.equal((await edit(12, "Writer next session")).status, 200);
  assert.equal((await alerts()).length, 1);
  assert.equal((await peerAlerts(peer)).length, 3);
  const prepSave = {
    ...save,
    version: 13,
    value: { characters: [], cast: [], crew: [], locations: [] },
  };
  assert.equal(
    (await shared("workspace/prep:11", prepSave, "PUT")).status,
    200,
  );
  assert.deepEqual((await (await member.send("workspace")).json()).data, {});
  assert.equal((await setRole("reviewer")).status, 200);
  assert.equal(await adAlert(), undefined);
  assert.equal((await shared(draftPath)).status, 403);
  assert.equal(
    (await shared("workspace/prep:11", { ...prepSave, version: 1 }, "PUT"))
      .status,
    403,
  );
  assert.equal(
    (await shared("workspace/script:11", { ...save, version: 1 }, "PUT"))
      .status,
    403,
  );
  assert.equal((await setRole("remove")).status, 200);
  assert.equal((await shared("workspace")).status, 403);
  assert.equal((await owner.send(team, invite)).status, 200);
  assert.equal(
    (
      await owner.send(
        "projects/11",
        { account: owner.id, version: 14 },
        "DELETE",
      )
    ).status,
    200,
  );
  assert.deepEqual(await (await member.send("team")).json(), []);
  const user = await db.collection("users").findOne({ name: "Owner" });
  assert.ok(user.team.every((g) => g.projectId === 12));
  assert.equal(user.feedback?.[11], undefined);
  assert.equal(user.alertHeads?.[11], undefined);
  assert.deepEqual(user.ownerAlerts, []);
});

test(
  "owner and invited collaborator work in separate Edge sessions",
  {
    skip:
      !process.env.BROWSER_TEST &&
      process.env.npm_lifecycle_event !== "test:all",
  },
  async (t) => {
    const { url } = await setup(t);
    const { chromium } =
      await import("../client/node_modules/@playwright/test/index.mjs");
    const browser = await chromium.launch({
      channel:
        process.env.PDF_BROWSER === "chromium"
          ? undefined
          : process.env.PDF_BROWSER || "msedge",
    });
    t.after(() => browser.close());
    const errors = [];
    t.after(() => assert.deepEqual(errors, []));
    async function session(name, data = {}) {
      const page = await browser.newPage({
        viewport: { width: 390, height: 850 },
      });
      page.on("pageerror", (e) => errors.push(e.message));
      page.setDefaultTimeout(6500);
      const response = await page.request.post(url + "/api/auth/register", {
        headers: { "X-CreatorHub": "1" },
        data: {
          name,
          email: name + "@example.com",
          password: randomUUID(),
          data,
        },
      });
      assert.ok(response.ok());
      return page;
    }
    const owner = await session("director", {
        projects: [film(42, "First light"), film(43, "Midnight")],
      }),
      writer = await session("writer");
    await writer.goto(url);
    const bell = writer.getByRole("button", { name: /Notifications,/ });
    await bell.click();
    await writer.getByText(/No pending invitations/).waitFor();
    await bell.click();
    await owner.goto(url + "/projects/42");
    await owner.getByText("Team & feedback").click();
    await owner.getByLabel("Account email").fill("writer@example.com");
    await owner.getByRole("button", { name: "Invite", exact: true }).click();
    await owner.getByText(/· Invited/).waitFor();
    const notice = writer.getByRole("region", { name: "Project invitations" });
    await notice
      .getByText("First light", { exact: true })
      .waitFor({ timeout: 21000 });
    await notice
      .getByText("director invited you to join as a reviewer.")
      .waitFor();
    assert.equal(await bell.innerText(), "1");
    await bell.click();
    await notice.waitFor({ state: "hidden" });
    const second = await owner.request.post(url + "/api/projects/43/team", {
      headers: { "X-CreatorHub": "1" },
      data: { email: "writer@example.com", role: "editor" },
    });
    assert.ok(second.ok());
    await writer.evaluate(() => window.dispatchEvent(new Event("focus")));
    await notice.getByText("Midnight").waitFor();
    assert.equal(await bell.innerText(), "2");
    await notice.getByLabel("Next invitation").click();
    await notice.getByText("First light").waitFor();
    await notice.getByLabel("Previous invitation").click();
    await notice.getByText("Midnight").waitFor();
    for (const width of [320, 390, 768, 1440]) {
      await writer.setViewportSize({ width, height: 850 });
      assert.ok(
        await notice.evaluate(
          (n) =>
            n.scrollWidth <= n.clientWidth + 1 &&
            n.getBoundingClientRect().right <= innerWidth,
        ),
        "Invitations fit " + width,
      );
    }
    await writer.setViewportSize({ width: 390, height: 850 });
    writer.once("dialog", (d) => d.accept());
    await notice.getByText("Decline").click();
    await notice.getByText("Invitation declined.").waitFor();
    await writer.reload();
    await notice.getByText("First light").waitFor();
    assert.equal(await bell.innerText(), "1");
    await writer.getByText("Accept", { exact: true }).click();
    await notice.getByText(/You joined/).waitFor();
    assert.equal(await bell.innerText(), "");
    await notice.getByText("Open project").click();
    await writer.getByText("Screenplay", { exact: true }).waitFor();
    await writer
      .locator(".team-header")
      .getByText("Team", { exact: true })
      .click();
    await writer.getByText("Open project").waitFor();
    assert.equal(await writer.getByText("Midnight").count(), 0);
    await writer.getByLabel("Dashboard", { exact: true }).click();
    await bell.click();
    await writer.getByText(/No pending invitations/).waitFor();
    await writer.getByLabel("Team", { exact: true }).click();
    await writer.getByText("Open project").click();
    await writer.getByText("Screenplay", { exact: true }).waitFor();
    assert.equal(await writer.locator(".editor").count(), 0);
    await writer.getByLabel("Feedback note").fill("Start at dawn.");
    await writer.getByText("Post note").click();
    await writer.getByText("Start at dawn.").waitFor();
    await owner.reload();
    await owner.getByText("Start at dawn.").waitFor();
    const change = owner.getByLabel("Access for writer@example.com");
    const update = owner.waitForResponse(
      (r) => r.request().method() === "PATCH",
    );
    await change.selectOption("ad");
    assert.ok((await update).ok());
    await owner.goto(url);
    await writer.reload();
    await writer.locator(".team-header").getByText("Pre-production").click();
    await writer.locator(".prep").waitFor();
    assert.equal(await writer.getByLabel("Scene heading").count(), 0);
    await writer.getByRole("link", { name: "Edit script" }).click();
    const peer = await session("peer");
    const headers = { "X-CreatorHub": "1" };
    const invited = await owner.request.post(url + "/api/projects/42/team", {
      headers,
      data: { email: "peer@example.com", role: "ad" },
    });
    assert.ok(invited.ok());
    const [membership] = await (
      await peer.request.get(url + "/api/team")
    ).json();
    assert.ok(
      (
        await peer.request.patch(url + "/api/team/" + membership.id, {
          headers,
          data: { action: "accept" },
        })
      ).ok(),
    );
    await peer.goto(url);
    await writer.getByLabel("Scene heading").fill("EXT. VALLEY");
    await writer.getByText("Saved", { exact: true }).waitFor();
    await writer.getByLabel("Scene heading").fill("EXT. VALLEY - DAWN");
    await writer.getByText("Saved", { exact: true }).waitFor();
    await writer.getByLabel("Back to project").click();
    await peer.evaluate(() => window.dispatchEvent(new Event("focus")));
    const peerNotice = peer.getByRole("region", {
      name: "Script notifications",
    });
    await peerNotice.getByText(/writer \(AD\) edited the script/i).waitFor();
    await peerNotice.getByText(/2 saves/).waitFor();
    await peerNotice.getByRole("button", { name: "View changes" }).click();
    await peer
      .locator(".versions")
      .getByText(/Saved by writer/)
      .waitFor();
    assert.deepEqual(
      (await (await peer.request.get(url + "/api/team")).json())[0].peerAlerts,
      [],
    );
    await owner.evaluate(() => window.dispatchEvent(new Event("focus")));
    const alert = owner.getByRole("region", { name: "Script notifications" });
    await alert.getByText("First light").waitFor();
    await alert.getByText(/writer .*edited the script/i).waitFor();
    await alert.getByText(/2 saves/).waitFor();
    await alert.getByRole("button", { name: "View changes" }).click();
    await owner.locator(".feed").getByText("By writer · AD").first().waitFor();
    await owner
      .locator(".versions")
      .getByText(/Saved by writer/)
      .waitFor();
    assert.deepEqual(
      await (await owner.request.get(url + "/api/script-alerts")).json(),
      [],
    );
    await owner.goto(url + "/projects/42/script");
    assert.equal(
      await owner.getByLabel("Scene heading").inputValue(),
      "EXT. VALLEY - DAWN",
    );
    await writer.goto(url);
    await owner.getByLabel("Scene heading").fill("EXT. VALLEY - NIGHT");
    await owner.getByText("Saved", { exact: true }).waitFor();
    await writer.evaluate(() => window.dispatchEvent(new Event("focus")));
    const ownerEdit = writer.getByRole("region", {
      name: "Script notifications",
    });
    await ownerEdit.getByText(/director .*edited the script/i).waitFor();
    await ownerEdit.getByRole("button", { name: "View changes" }).click();
    await writer
      .locator(".versions")
      .getByText(/Saved by director/)
      .waitFor();
    await writer.locator(".diff ins").filter({ hasText: "NIGHT" }).waitFor();
    await writer
      .locator(".feed")
      .getByText("By director · Owner")
      .first()
      .waitFor();
    assert.equal(
      await writer.getByRole("button", { name: /Restore draft/ }).count(),
      0,
    );
    assert.equal(
      (await (await writer.request.get(url + "/api/team")).json())[0]
        .scriptAlert,
      undefined,
    );
    await writer.getByRole("link", { name: "Edit script" }).click();
    await writer.getByLabel("Scene heading").waitFor();
    await writer.getByLabel("Back to project").click();
    await writer.getByRole("link", { name: "Script updates" }).click();
    await writer.locator(".session-toggle").first().click();
    await writer
      .locator(".versions")
      .getByText(/Saved by director/)
      .waitFor();
    await owner.goto(url + "/projects/42/team");
    owner.once("dialog", (d) => d.accept());
    await owner
      .locator(".team-row")
      .filter({ has: change })
      .getByRole("button", { name: "Remove", exact: true })
      .click();
    await change.waitFor({ state: "detached" });
    await writer.reload();
    await writer.getByText("Return to team").waitFor();
  },
);

test("restore checks catch missing drafts, broken team links and retained sessions", async (t) => {
  const { db } = await setup(t);
  const users = db.collection("users");
  const { insertedId: owner } = await users.insertOne({
    email: "owner@example.com",
    data: { projects: [{ id: 7 }] },
    team: [{ member: "actor", projectId: 7 }],
    versions: { 7: ["draft"] },
  });
  const incomplete = await checkRestore(db);
  assert.equal(incomplete.invalidDrafts, 1);
  assert.equal(incomplete.brokenMemberships, 1);
  assert.equal(incomplete.ok, false);
  await users.insertOne({ _id: "actor", email: "actor@example.com" });
  await db.collection("drafts").insertOne({
    _id: "draft",
    owner,
    projectId: 7,
    scenes: [{ id: "scene" }],
  });
  assert.equal((await checkRestore(db)).ok, true);
  await db.collection("sessions").insertOne({ owner });
  assert.equal((await checkRestore(db)).ok, false);
});

test("authentication, account boundaries, conflicts and logout", async (t) => {
  const { request } = await setup(t);
  const credentials = {
    name: "Director",
    email: "a@example.com",
    password: randomUUID().slice(0, 8),
  };
  const token = (res) => res.headers.get("set-cookie").split(";")[0];
  assert.equal((await request("workspace")).status, 401);
  assert.equal(
    (await request("auth/register", { ...credentials, password: "1234567" }))
      .status,
    400,
  );
  const a = await request("auth/register", credentials);
  assert.equal(a.status, 200);
  assert.match(a.headers.get("set-cookie"), /HttpOnly/i);
  const account = (await a.json()).user.id;
  const b = await request("auth/register", {
    ...credentials,
    email: "b@example.com",
  });
  const change = { version: 0, account, value: [1, 2] };
  assert.equal(
    (await request("workspace/stars", change, token(b), "PUT")).status,
    403,
  );
  assert.equal(
    (await request("workspace/stars", change, token(a), "PUT")).status,
    200,
  );
  assert.equal(
    (await request("workspace/stars", change, token(a), "PUT")).status,
    409,
  );
  assert.deepEqual(
    (await (await request("workspace", undefined, token(b))).json()).data,
    {},
  );
  await request("logout", {}, token(a));
  assert.equal((await request("workspace", undefined, token(a))).status, 401);
  assert.equal(
    (await request("auth/login", { ...credentials, password: randomUUID() }))
      .status,
    401,
  );
  const login = await request("auth/login", credentials);
  assert.deepEqual((await login.json()).data.stars, [1, 2]);
  const scene = {
    id: "s",
    title: "Scene 1",
    heading: "INT. STUDIO - DAY",
    blocks: [],
  };
  const first = {
    account,
    version: 1,
    value: { activeSceneId: "s", scenes: [scene] },
  };
  assert.equal(
    (await request("workspace/script:1", first, token(login), "PUT")).status,
    200,
  );
  const path = "projects/1/drafts";
  const [draft] = await (await request(path, undefined, token(login))).json();
  assert.equal(draft.author, "Director");
  assert.equal(
    (await request(path + "/" + draft._id, undefined, token(b))).status,
    404,
  );
  assert.equal(
    (await request("workspace/script:1", first, token(login), "PUT")).status,
    409,
  );
  assert.equal(
    (
      await request(
        "projects/1",
        { account, version: 2 },
        token(login),
        "DELETE",
      )
    ).status,
    200,
  );
  assert.deepEqual(
    await (await request(path, undefined, token(login))).json(),
    [],
  );
});

test("competing saves publish one revision and preserve prior drafts", async (t) => {
  const { request, db } = await setup(t);
  const registration = await request("auth/register", {
    name: "Director",
    email: "writer@example.com",
    password: randomUUID(),
  });
  const cookie = registration.headers.get("set-cookie").split(";")[0];
  const account = (await registration.json()).user.id;
  const get = async (path) => (await request(path, undefined, cookie)).json();
  const save = (version, heading) =>
    request(
      "workspace/script:1",
      {
        account,
        version,
        value: {
          activeSceneId: "s",
          scenes: [{ id: "s", title: "Scene 1", heading, blocks: [] }],
        },
      },
      cookie,
      "PUT",
    );
  assert.equal((await save(0, "Original")).status, 200);
  const options = ["First edit", "Second edit"];
  const results = await Promise.all(options.map((heading) => save(1, heading)));
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  const winner = options[results.findIndex((r) => r.ok)];
  const workspace = await get("workspace");
  assert.equal(workspace.version, 2);
  assert.equal(workspace.data["script:1"].scenes[0].heading, winner);
  assert.equal((await save(2, winner)).status, 200);
  const path = "projects/1/drafts";
  const history = await get(path);
  assert.equal(history.length, 2);
  assert.equal(await db.collection("drafts").countDocuments(), 2);
  for (const draft of history) {
    const snapshot = await get(path + "/" + draft._id);
    assert.equal(
      snapshot.scenes[0].heading,
      draft.number === 1 ? "Original" : winner,
    );
  }
  assert.equal(
    (await request("projects/1", { account, version: 3 }, cookie, "DELETE"))
      .status,
    200,
  );
  assert.equal(await db.collection("drafts").countDocuments(), 0);
});

test("PDF settings follow the project, exclude its title and are removed on deletion", async (t) => {
  const { request } = await setup(t);
  const login = await request("auth/register", {
    name: "Director",
    email: "cover@example.com",
    password: randomUUID(),
    data: { projects: [film(1, "One"), film(2, "Two")] },
  });
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const account = (await login.json()).user.id;
  const cover = {
    writer: "Writer",
    director: "A",
    genre: "Drama",
    production: "Unit",
    date: "2026-12-18",
    draft: "V1",
  };
  const watermark = {
    enabled: false,
    text: "Personal copy",
    size: 18,
    color: "#224488",
    opacity: 55,
    type: "text",
    logo: null,
    tint: false,
  };
  const put = (id, version, writer) =>
    request(
      "workspace/pdf:" + id,
      {
        account,
        version,
        value: { cover: { ...cover, writer, title: "Override" }, watermark },
      },
      cookie,
      "PUT",
    );
  assert.equal((await put(3, 0, "Missing")).status, 404);
  assert.equal((await put(1, 0, "Writer")).status, 200);
  assert.equal((await put(2, 1, "Other")).status, 200);
  const read = async () =>
    (await (await request("workspace", undefined, cookie, "GET")).json()).data;
  const data = await read();
  assert.deepEqual(data["pdf:1"], { cover, watermark });
  assert.equal(data["pdf:2"].cover.writer, "Other");
  assert.equal(
    (await request("projects/1", { account, version: 2 }, cookie, "DELETE"))
      .status,
    200,
  );
  const remaining = await read();
  assert.equal(remaining["pdf:1"], undefined);
  assert.deepEqual(remaining["pdf:2"], data["pdf:2"]);
});

test("PDF export requires login and rejects invalid page layouts", async (t) => {
  const { request } = await setup(t);
  assert.equal((await request("pdf", { pages: [[]] })).status, 401);
  const response = await request("auth/register", {
    name: "Director",
    email: "pdf@example.com",
    password: randomUUID(),
  });
  const cookie = response.headers.get("set-cookie").split(";")[0];
  for (const pages of [
    [],
    [[{ x: -1, text: "Outside" }]],
    [Array(55).fill({ x: 15, text: "Line" })],
  ]) {
    assert.equal((await request("pdf", { pages }, cookie)).status, 400);
  }
  for (const options of [
    { cover: { title: " " } },
    {
      watermark: {
        type: "logo",
        logo: "https://example.com/logo",
        color: "#000000",
        opacity: 20,
        size: 10,
      },
    },
  ])
    assert.equal(
      (await request("pdf", { pages: [[]], ...options }, cookie)).status,
      400,
    );
});

test("pre-production records require an existing project and valid character links", async (t) => {
  const { request } = await setup(t);
  const registration = await request("auth/register", {
    name: "Director",
    email: "prep@example.com",
    password: randomUUID(),
  });
  const cookie = registration.headers.get("set-cookie").split(";")[0];
  const account = (await registration.json()).user.id;
  const put = (key, value, version) =>
    request("workspace/" + key, { account, value, version }, cookie, "PUT");
  const data = { characters: [], cast: [], crew: [], locations: [] };
  assert.equal((await put("prep:7", data, 0)).status, 404);
  assert.equal(
    (
      await put(
        "projects",
        [
          {
            id: 7,
            name: "Film",
            status: "New",
            type: "Short",
            created: new Date().toISOString(),
            description: "",
          },
        ],
        0,
      )
    ).status,
    200,
  );
  const actor = {
    id: "a",
    name: "Sam",
    email: "",
    phone: "",
    characterIds: ["m"],
  };
  assert.equal(
    (await put("prep:7", { ...data, cast: [actor] }, 1)).status,
    400,
  );
  const linked = {
    ...data,
    cast: [actor],
    characters: [{ id: "m", name: "Mira", appearance: "", sceneIds: [] }],
  };
  assert.equal((await put("prep:7", linked, 1)).status, 200);
  assert.equal((await put("prep:7", data, 1)).status, 409);
  assert.deepEqual(
    (await (await request("workspace", undefined, cookie)).json()).data[
      "prep:7"
    ],
    linked,
  );
  const day = {
    id: "d",
    date: "2028-02-29",
    call: "22:00",
    wrap: "03:00",
    meeting: "Hall",
    notes: "",
    sceneIds: ["s"],
    people: ["a"],
  };
  for (const days of [
    [{ ...day, date: "2027-02-29" }],
    [day, { ...day, id: "d2" }],
    [{ ...day, people: ["missing"] }],
    [{ ...day, sceneIds: [] }],
    [{ ...day, actualWrap: "17:00" }],
  ]) {
    assert.equal((await put("prep:7", { ...linked, days }, 2)).status, 400);
  }
  assert.equal(
    (await put("prep:7", { ...linked, days: [day] }, 2)).status,
    200,
  );
  const expense = {
    id: "l",
    amount: 5,
    category: "Equipment",
    description: "Lens",
    vendor: "Rental",
    paid: false,
    date: day.date,
    dayId: "d",
  };
  const budget = { ...budgetFixture, expenses: [expense] };
  assert.equal((await put("budget:8", budget, 3)).status, 404);
  for (const invalid of [
    { ...expense, amount: -1 },
    { ...expense, amount: 1.5 },
    { ...expense, dayId: "unknown" },
  ]) {
    assert.equal(
      (await put("budget:7", { ...budget, expenses: [invalid] }, 3)).status,
      400,
    );
  }
  assert.equal((await put("budget:7", budget, 3)).status, 200);
  assert.equal(
    (await put("budget:7", { ...budget, currency: "USD" }, 4)).status,
    400,
  );
  assert.equal((await put("budget:7", budget, 3)).status, 409);
});

function checkPdf(bytes, expectedPages) {
  const pdf = bytes.toString("latin1");
  assert.ok(pdf.startsWith("%PDF-"));
  assert.match(pdf, /%%EOF\s*$/);
  assert.equal(pdf.match(/\/Type\s*\/Page\b/g)?.length, expectedPages);
}

test(
  "director workflow in Edge",
  {
    skip:
      !process.env.BROWSER_TEST &&
      process.env.npm_lifecycle_event !== "test:all",
  },
  async (t) => {
    const { chromium } =
      await import("../client/node_modules/@playwright/test/index.mjs");
    const browser = await chromium.launch({
      channel:
        process.env.PDF_BROWSER === "chromium"
          ? undefined
          : process.env.PDF_BROWSER || "msedge",
    });
    t.after(() => browser.close());
    const page = await browser.newPage();
    page.setDefaultTimeout(5500);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    t.after(() => assert.deepEqual(errors, []));
    page.on("response", (r) => {
      if (r.status() >= 400 && r.status() !== 401)
        console.error(r.url(), r.status());
    });
    const { url } = await setup(t);
    await page.goto(url);
    const email = "director@example.com",
      password = randomUUID().slice(0, 8);
    const fill = async () => {
      await page.fill("[name=email]", email);
      await page.fill("[name=password]", password);
      const field = page.locator("[name=password]");
      assert.equal(await field.getAttribute("placeholder"), null);
      assert.equal(await field.getAttribute("minlength"), "8");
      assert.equal(await field.getAttribute("type"), "password");
      await page.getByRole("button", { name: "Show password" }).click();
      assert.equal(await field.getAttribute("type"), "text");
      await page.getByRole("button", { name: "Hide password" }).click();
      assert.equal(await field.getAttribute("type"), "password");
      assert.equal(await field.inputValue(), password);
    };
    await page.evaluate(() => localStorage.setItem("creatorhub:stars", "[4]"));
    await page.reload();
    await page.locator(".switch").click();
    await page.fill("[name=name]", "Director");
    await fill();
    await page.check("[name=import]");
    await page.locator("form .gold").click();
    await page.getByText("Start your first project").waitFor();
    const nav = page.getByRole("navigation", { name: "Workspace" });
    async function checkNav(label) {
      // Wait for the requested route, since the previous page can still be active during navigation.
      await nav
        .getByRole("link", { name: label, exact: true })
        .and(nav.locator('[aria-current="page"]'))
        .waitFor();
      assert.equal(
        await nav.locator('[aria-current="page"]').getAttribute("aria-label"),
        label,
      );
      const centered = await nav.evaluate((el) => {
        const box = el.getBoundingClientRect();
        return (
          Math.abs(
            box.left + box.width / 2 - document.documentElement.clientWidth / 2,
          ) < 1 && el.scrollWidth <= el.clientWidth + 1
        );
      });
      assert.ok(centered, label + " navigation should be centered and fit");
    }
    await checkNav("Dashboard");
    assert.equal(await nav.getByRole("link").count(), 3);
    await page.getByRole("button", { name: "Web Series" }).click();
    assert.equal(
      await page.locator("select[name=type]").inputValue(),
      "Web Series",
    );
    await page.getByText("Cancel").click();
    await page.getByText("New project", { exact: true }).click();
    assert.equal(
      await page.locator("select[name=type]").inputValue(),
      "Short Film",
    );
    await page.fill("[name=name]", "First draft");
    const upload = page.getByLabel("Project image", { exact: true });
    await upload.setInputFiles("../client/public/frame.jpg");
    await page.getByAltText("Project cover").waitFor();
    assert.equal(
      await page
        .locator('form input[type="date"], form [name="status"]')
        .count(),
      0,
    );
    await page.locator("form button[type=submit]").click();
    await page.getByText("Open script").waitFor();
    const cover = page.locator(".feature img.still");
    const original = await cover.getAttribute("src");
    assert.ok(original.startsWith("data:image/jpeg;base64,"));
    await page.reload();
    assert.ok((await cover.getAttribute("src")) === original);
    await upload.setInputFiles("../client/public/drama.jpg");
    await page.waitForFunction(
      (src) => document.querySelector(".feature img.still")?.src !== src,
      original,
    );
    await page.getByLabel("Remove image").click();
    await cover.waitFor({ state: "detached" });
    await page.reload();
    await page.getByText("Open script").waitFor();
    assert.equal(await cover.count(), 0);
    await checkNav("Projects");
    async function choose(section, name, count = 2) {
      await nav.getByRole("link", { name: section, exact: true }).click();
      await page.getByRole("heading", { name: "Choose a project" }).waitFor();
      await checkNav(section);
      assert.equal(await page.locator(".project").count(), count);
      assert.equal(
        await page
          .locator(".editor, .feed, [aria-label='Select project']")
          .count(),
        0,
      );
      await page.locator(".project").getByText(name, { exact: true }).click();
    }
    await choose("Script editor", "First draft", 1);
    await page.getByLabel("Scene heading").waitFor();
    for (const width of [320, 390, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 850 });
      await checkNav("Script editor");
      if (process.env.NAV_PREVIEW && (width === 390 || width === 1440))
        await page.screenshot({
          path: "../client/.covers/nav" + width + ".png",
        });
    }
    await page.getByLabel("Add scene").click();
    const scriptRoute = "**/api/workspace/script:*";
    const delayed = new Promise((resolve) => {
      void page.route(scriptRoute, (route) => resolve(route), { times: 1 });
    });
    await page
      .getByLabel("Scene title", { exact: true })
      .fill("River crossing");
    const requestInFlight = await delayed;
    await page.route(scriptRoute, (route) => route.abort(), { times: 1 });
    await page.getByLabel("Scene heading").fill("EXT. RIVER - NIGHT");
    await requestInFlight.abort();
    await page.getByText("Save failed", { exact: true }).waitFor();
    await page.getByText(/Saved locally in this browser/).waitFor();
    await page.reload();
    await page.getByText(/Recovered your unsaved script/).waitFor();
    assert.equal(
      await page.getByLabel("Scene title", { exact: true }).inputValue(),
      "River crossing",
    );
    assert.equal(
      await page.getByLabel("Scene heading").inputValue(),
      "EXT. RIVER - NIGHT",
    );
    await page.keyboard.press("Control+s");
    await page.getByText("Saved", { exact: true }).waitFor();
    await page.reload();
    await page.getByText("Saved", { exact: true }).waitFor();
    assert.equal(
      await page.getByText(/Recovered your unsaved script/).count(),
      0,
    );
    await page.getByLabel("Back to project").click();
    await page.locator(".feed a").first().click();
    await page.reload();
    assert.equal(
      await page.getByLabel("Scene heading").inputValue(),
      "EXT. RIVER - NIGHT",
    );
    await page.getByLabel("Back to project").click();
    await page.getByText("Manage scenes").click();
    await checkNav("Scenes");
    await page.locator(".plans article").getByText("River crossing").waitFor();
    await page.getByText("Add Scene", { exact: true }).click();
    await page.fill("[name=notes]", "Track the train");
    await page.fill("[name=characters]", "Mira, Arun");
    await page
      .getByLabel("Scene reference")
      .setInputFiles("../client/public/frame.jpg");
    await page.getByLabel("Remove reference 1").waitFor();
    await page.selectOption("[name=status]", "Shot");
    const sceneTitle = page.getByLabel("Scene title", { exact: true });
    assert.equal(await sceneTitle.getAttribute("placeholder"), null);
    assert.equal(await sceneTitle.inputValue(), "");
    await sceneTitle.fill("The last train");
    await page.selectOption("[name=setting]", "EXT");
    await page.fill("[name=location]", "Station");
    await page.getByText("Save scene", { exact: true }).click();
    await page.getByText("The last train").waitFor();
    const checkCards = async () => {
      await nav.getByRole("link", { name: "Dashboard" }).click();
      await page.locator(".desk-projects article").first().waitFor();
      for (const width of [320, 390, 847, 1080, 1440]) {
        await page.setViewportSize({ width, height: 850 });
        assert.ok(
          await page.locator(".desk-projects article").evaluateAll((cards) =>
            cards.every((card) => {
              const box = card.getBoundingClientRect();
              const [star, trash] = Array.from(
                card.querySelectorAll("button"),
                (b) => b.getBoundingClientRect(),
              );
              return (
                Math.abs(
                  box.top + box.height / 2 - star.top - star.height / 2,
                ) < 1 &&
                star.top === trash.top &&
                trash.right <= box.right &&
                box.right - trash.right < 20
              );
            }),
          ),
          "Card actions aligned at " + width,
        );
      }
    };
    await checkCards();
    await page.reload();
    await choose("Scenes", "First draft", 1);
    await page.getByText("The last train").waitFor();
    await page.getByText("Track the train").waitFor();
    await page.locator(".plans img").waitFor();
    const filter = page.getByLabel("Filter by shooting status");
    const search = page.getByLabel("Search scenes");
    await filter.selectOption("Shot");
    assert.equal(await page.locator(".plans article").count(), 1);
    await search.fill("River");
    assert.equal(await page.locator(".plans article").count(), 0);
    await search.fill("mira");
    await page.locator(".plans article").getByText("The last train").waitFor();
    await search.fill("");
    await filter.selectOption("");
    await page.getByLabel("Move Scene 3 up").click();
    const station = page.locator(".plans article").nth(1);
    await station.getByText("The last train").waitFor();
    await station.getByRole("button", { name: "Edit", exact: true }).click();
    assert.equal(await sceneTitle.inputValue(), "The last train");
    await sceneTitle.fill("Missed departure");
    await page.getByText("Save scene", { exact: true }).click();
    await station.getByText("Missed departure").waitFor();
    await station.getByText("Open script").click();
    assert.equal(
      await page.getByLabel("Scene heading").inputValue(),
      "EXT. STATION - DAY",
    );
    const field = (name) => page.getByLabel(name, { exact: true });
    assert.equal(await field("Scene title").inputValue(), "Missed departure");
    await field("action").fill("A train disappears into the fog.");
    await field("Undo").click();
    assert.equal(await field("action").inputValue(), "");
    await field("Redo").click();
    await page.getByText("+ character", { exact: true }).click();
    await field("character").fill("MI");
    await field("character").press("Tab");
    assert.equal(await field("character").inputValue(), "MIRA");
    await field("character").press("Enter");
    await field("dialogue").fill("We missed it.");
    await field("Focus mode").click();
    await nav.waitFor({ state: "hidden" });
    await page.keyboard.press("Escape");
    await page.keyboard.press("Control+s");
    await page.getByText("Saved", { exact: true }).waitFor();
    await page.getByTitle("Download PDF").click();
    const dialog = page.getByRole("dialog");
    const exportButton = (name) =>
      dialog.getByRole("button", { name, exact: true });
    const checkMark = async (name) => {
      // Sample the reserved bottom-right band on the actual PDF.js canvas.
      await page.waitForFunction(() => {
        const canvas = document.querySelector("dialog canvas");
        if (!canvas || canvas.width <= 300) return false;
        const { width: w, height: h } = canvas;
        const pixels = canvas
          .getContext("2d")
          .getImageData(w / 2, h * 0.93, w / 2, h * 0.07).data;
        return pixels.some(
          (v, i) => i % 4 === 0 && v < 245 && pixels[i + 3] === 255,
        );
      });
      if (process.env.EXPORT_PREVIEW)
        await dialog
          .locator("canvas")
          .screenshot({ path: "../tmp/pdfs/" + name + ".png" });
    };
    const review = async () => {
      await exportButton("Preview PDF").click();
      await dialog.locator("canvas").waitFor({ timeout: 20000 });
      await page.waitForFunction(
        () => document.querySelector("dialog canvas")?.width > 300,
      );
    };
    const title = dialog.getByLabel("Project title");
    assert.equal(await title.inputValue(), "First draft");
    assert.equal(await title.isEditable(), false);
    await dialog.getByLabel("Written by").fill("Mira");
    await dialog.getByLabel("Directed by").fill("Director");
    await dialog.getByLabel("Production name").fill("Test Studio");
    await dialog.getByLabel("Genre").fill("Drama");
    await dialog.getByRole("switch").check();
    await dialog.getByLabel("Watermark text").fill("Private copy");
    if (process.env.EXPORT_PREVIEW)
      await dialog.screenshot({ path: "../tmp/pdfs/export.png" });
    await review();
    await checkMark("cover");
    await exportButton("Zoom in").click();
    await exportButton("Fit page").click();
    await exportButton("Next page").click();
    await dialog.getByText("Script 1 · 2 / 2").waitFor();
    await checkMark("short-script");
    await exportButton("Edit details").click();
    assert.equal(await dialog.getByLabel("Written by").inputValue(), "Mira");
    await dialog.getByLabel("Draft version").fill("Revision 2");
    const rendered = page.waitForResponse((r) => r.url().endsWith("/api/pdf"));
    await review();
    const expectedPdf = await (await rendered).body();
    const download = page.waitForEvent("download", { timeout: 20000 });
    await exportButton("Download PDF").click();
    const pdf = await download;
    assert.equal(await pdf.failure(), null);
    assert.deepEqual(await readFile(await pdf.path()), expectedPdf);
    checkPdf(expectedPdf, 2);
    if (process.env.NAV_PREVIEW) await pdf.saveAs("../tmp/pdfs/check.pdf");
    await page.reload();
    await page.getByTitle("Download PDF").click();
    assert.equal(await title.inputValue(), "First draft");
    assert.equal(
      await dialog.getByLabel("Draft version").inputValue(),
      "Revision 2",
    );
    assert.equal(
      await dialog.getByLabel("Watermark text").inputValue(),
      "Private copy",
    );
    await exportButton("Cancel").click();
    const extended = Array.from(
      { length: 95 },
      (_, i) => "I remember that day. Line " + (i + 1),
    ).join("\n");
    await field("dialogue").fill(extended);
    const printed = page.locator(".printed section");
    assert.ok((await printed.count()) >= 2);
    assert.match(await printed.first().textContent(), /\(MORE\)/);
    assert.match(await printed.nth(1).textContent(), /CONT'D/);
    const printedPdf = await page.pdf({
      path: process.env.NAV_PREVIEW ? "../tmp/pdfs/print.pdf" : undefined,
      preferCSSPageSize: true,
    });
    checkPdf(printedPdf, await printed.count());
    await page.getByTitle("Download PDF").click();
    await exportButton("Logo").click();
    await dialog
      .locator("input[type=file]")
      .setInputFiles("../client/public/creatorHub_logo.png");
    await dialog.getByAltText("Selected logo").waitFor();
    await review();
    await checkMark("logo-cover");
    await exportButton("Next page").click();
    await checkMark("full-script");
    const second = page.waitForEvent("download", { timeout: 20000 });
    await exportButton("Download PDF").click();
    const longPdf = await second;
    checkPdf(await readFile(await longPdf.path()), 1 + (await printed.count()));
    if (process.env.NAV_PREVIEW) await longPdf.saveAs("../tmp/pdfs/long.pdf");
    await page.reload();
    await page.getByTitle("Download PDF").click();
    await dialog.getByAltText("Selected logo").waitFor();
    await exportButton("Cancel").click();
    await field("dialogue").fill("We missed it.");
    await page.keyboard.press("Control+s");
    await page.getByText("Saved", { exact: true }).waitFor();
    await field("Scene heading").fill("EXT. PLATFORM - DAY");
    await choose("Script updates", "First draft", 1);
    await page.locator(".session-toggle").first().click();
    await page.locator(".diff ins").filter({ hasText: "PLATFORM" }).waitFor();
    await page.locator(".diff del").filter({ hasText: "STATION" }).waitFor();
    page.once("dialog", (d) => d.accept());
    await page.getByRole("button", { name: /Restore draft/ }).click();
    await page
      .locator(".feed")
      .getByText(/Restored draft/)
      .first()
      .waitFor();
    await choose("Scenes", "First draft", 1);
    await page.getByText("Missed departure").waitFor();
    await page.getByText("Track the train").waitFor();
    await page.locator(".plans img").waitFor();
    await choose("Pre-production", "First draft", 1);
    const prep = page.locator(".prep");
    const modal = prep.locator("dialog");
    const button = (name) => prep.getByRole("button", { name, exact: true });
    const tab = (label) =>
      prep.locator(".prep-tabs button").filter({ hasText: label }).click();
    const saveProfile = async () => {
      await button("Save").click();
      await modal.waitFor({ state: "detached" });
    };
    await button("Edit MIRA").click();
    assert.equal(await modal.locator("input:checked").count(), 1);
    await modal.getByLabel("Backstory").fill("Missed the last train.");
    await saveProfile();
    await tab("Cast");
    await button("Add actor").click();
    await modal.getByLabel("Name", { exact: true }).fill("Sam");
    await modal.getByLabel("MIRA").check();
    await modal
      .getByLabel("Profile photo")
      .setInputFiles("../client/public/frame.jpg");
    await modal.getByLabel("Remove image").waitFor();
    await saveProfile();
    await tab("Crew");
    await button("Add crew member").click();
    for (const [name, value] of [
      ["Name", "Jay"],
      ["Department", "Camera"],
      ["Role", "Operator"],
    ])
      await modal.getByLabel(name, { exact: true }).fill(value);
    await saveProfile();
    await tab("Locations");
    await prep
      .getByRole("button", { name: /Edit .*station/i })
      .first()
      .click();
    await modal.getByLabel("Address").fill("Station Road");
    await saveProfile();
    await page.reload();
    await prep.locator("summary").filter({ hasText: "Sam" }).click();
    await prep.getByText("Missed the last train.").waitFor();
    await prep.getByRole("link", { name: /Missed departure/ }).waitFor();
    for (const width of [320, 390, 768, 1024, 1152, 1440]) {
      await page.setViewportSize({ width, height: 860 });
      await checkNav("Pre-production");
      assert.ok(
        await prep.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
        "Prep fits " + width,
      );
    }
    await tab("Locations");
    await prep.getByText("Station Road").waitFor();
    await tab("Crew");
    await button("Edit Jay").click();
    await modal.getByLabel("Role", { exact: true }).fill("Camera assistant");
    await saveProfile();
    await prep.getByText(/Camera assistant/).waitFor();
    await tab("Characters");
    await button("Edit MIRA").click();
    page.once("dialog", (d) => d.accept());
    await button("Delete character").click();
    await modal.waitFor({ state: "detached" });
    await tab("Cast");
    await prep.getByText("Unassigned").waitFor();
    await prep.locator(".prep-photo img").waitFor();
    const tool = async (name) =>
      page.locator(".production-nav").getByText(name, { exact: true }).click();
    await tool("Storyboard");
    const sceneSelect = page.getByLabel("Select scene", { exact: true });
    await sceneSelect.selectOption({ index: 2 });
    for (const description of ["Train arrives", "Passengers leave"]) {
      await button("Add frame").click();
      await modal.getByLabel("Shot description").fill(description);
      await modal.getByLabel("Lens").fill("35 mm");
      if (description === "Train arrives") {
        await modal
          .getByLabel("Storyboard frame", { exact: true })
          .setInputFiles("../client/public/frame.jpg");
        await modal.getByText(/Draw on the frame/).waitFor();
      } else {
        const canvas = modal.getByLabel("Draw storyboard frame");
        await canvas.evaluate((el) => el.scrollIntoView({ block: "center" }));
        const bounds = await canvas.boundingBox();
        await page.mouse.move(bounds.x + 50, bounds.y + bounds.height / 2);
        await page.mouse.down();
        await page.mouse.move(
          bounds.x + 180,
          bounds.y + bounds.height / 2 + 60,
          { steps: 8 },
        );
        await page.mouse.up();
        assert.ok(await button("Undo").isEnabled());
        if (process.env.BOARD_PREVIEW)
          await modal.screenshot({ path: "../tmp/drawing.png" });
      }
      await saveProfile();
    }
    await button("Move shot 2 earlier").click();
    await prep
      .locator(".frame-grid article")
      .first()
      .getByText("Passengers leave")
      .waitFor();
    await button("Enlarge frame 2").click();
    await button("Previous frame").click();
    await prep.getByText("Frame 1 of 2").waitFor();
    await page.keyboard.press("ArrowRight");
    await prep.getByText("Frame 2 of 2").waitFor();
    await button("Close frame").click();
    if (process.env.BOARD_PREVIEW)
      await prep.screenshot({ path: "../tmp/board.png" });
    await tool("Shot list");
    await prep.getByLabel("Shot 1", { exact: true }).check();
    await prep.getByText("1 of 2 shots complete").waitFor();
    await tool("Schedule");
    await button("Add shoot day").click();
    await modal.getByLabel("Shoot date").fill("2028-02-29");
    await modal.getByLabel("Meeting point").fill("South gate");
    await modal.getByLabel(/Missed departure/).check();
    await modal.getByLabel(/Jay/).check();
    await modal.getByLabel("Instructions").fill("Bring rain covers.");
    await modal.getByLabel("Actual start").fill("07:15");
    await modal.getByLabel("Actual wrap").fill("18:45");
    await modal.getByLabel("Production notes").fill("Pickup required");
    await saveProfile();
    await page.reload();
    await prep.getByText("South gate").waitFor();
    await prep.getByText("Bring rain covers.").waitFor();
    assert.doesNotMatch(
      await page.locator(".production-nav").innerText(),
      /Call sheets/i,
    );
    await tool("Progress");
    await prep.getByText("Pickup required").waitFor();
    await prep.getByText(/30 min over plan/).waitFor();
    await prep.getByText("1 / 2", { exact: true }).waitFor();
    await prep.getByLabel("Scene 1 status").selectOption("Completed");
    await prep.getByText("2 / 3", { exact: true }).waitFor();
    await prep.getByLabel("Pending only").check();
    assert.equal(await prep.locator(".progress-line").count(), 1);
    await tool("Budget");
    await button("Set budget").click();
    const totalBudget = modal.getByLabel("Total budget");
    assert.equal(await totalBudget.isEditable(), false);
    for (const category of categories) {
      await modal.getByLabel(category, { exact: true }).fill("10.01");
    }
    assert.equal(await totalBudget.inputValue(), "90.09");
    for (const category of categories) {
      await modal.getByLabel(category, { exact: true }).fill("");
    }
    assert.equal(await totalBudget.inputValue(), "0.00");
    await modal.getByLabel("Equipment").fill("600");
    await modal.getByLabel("Unallocated reserve").fill("400");
    assert.equal(await totalBudget.inputValue(), "1000.00");
    await button("Save budget").click();
    await button("Edit budget").click();
    assert.equal(await totalBudget.inputValue(), "1000.00");
    await modal.getByLabel("Equipment").fill("600.75");
    assert.equal(await totalBudget.inputValue(), "1000.75");
    await modal.getByText("Cancel", { exact: true }).click();
    await button("Equipment").click();
    await button("Record settlement").click();
    assert.equal(await modal.getByLabel("Payment status").inputValue(), "paid");
    assert.equal(await modal.getByLabel("Amount (INR)").inputValue(), "600.00");
    await modal.getByText("Cancel", { exact: true }).click();
    await button("Equipment").click();
    await button("Add expense").click();
    await modal.getByLabel("Description").fill("Lens rental");
    await modal.getByLabel("Amount (INR)").fill("750.25");
    await modal
      .getByRole("combobox", { name: "Category", exact: true })
      .selectOption("Equipment");
    await modal
      .getByRole("combobox", { name: "Shoot day", exact: true })
      .selectOption({ index: 1 });
    await button("Save expense").click();
    await prep.getByText(/150.25 over allocation/).waitFor();
    await page.reload();
    await prep.locator(".ledger-balance").getByText("₹249.75").waitFor();
    await button("Edit Lens rental").click();
    await modal.getByLabel("Payment status").selectOption("paid");
    await button("Save expense").click();
    await prep.locator(".ledger-line .settled").waitFor();
    assert.equal(await prep.locator(".ledger-line select").count(), 0);
    await button("Equipment").click();
    const payment = prep.getByLabel("Payment status for Equipment", {
      exact: true,
    });
    await payment.selectOption("unpaid");
    await prep.locator(".ledger-line .due").waitFor();
    await prep.getByLabel("Filter payment").selectOption("unpaid");
    await payment.selectOption({ label: "Settled" });
    await prep.getByText("No matching expenses.").waitFor();
    await prep.getByLabel("Filter payment").selectOption("paid");
    await prep.locator(".ledger-line .settled").waitFor();
    await page.reload();
    await button("Equipment").click();
    assert.equal(await payment.inputValue(), "paid");
    for (const area of [
      ".ledger-balance",
      ".ledger-totals",
      ".ledger-line",
      ".category-toggle",
      ".category-payments",
    ]) {
      const amount = prep.locator(area + " .ledger-inr").first();
      assert.match(await amount.textContent(), /^₹[\d,]+\.\d{2}$/);
      const symbol = amount.locator("svg[aria-hidden=true]");
      await symbol.waitFor({ state: "visible" });
      assert.equal(
        await symbol.evaluate((el) => getComputedStyle(el).transform),
        "none",
      );
    }
    await prep.locator(".ledger-totals").getByText("Settled ₹750.25").waitFor();
    await prep.locator(".ledger-balance").getByText("₹249.75").waitFor();
    await button("+ Add expense").click();
    await modal.getByLabel("Description").fill("Tripod");
    await modal.getByLabel("Amount (INR)").fill("50");
    await button("Save expense").click();
    await prep.locator(".ledger-line .due").waitFor();
    assert.equal(await payment.inputValue(), "mixed");
    await payment.selectOption("paid");
    await prep.locator(".ledger-line .settled").nth(1).waitFor();
    await prep.getByLabel("Payment status for Tripod").selectOption("unpaid");
    await prep.locator(".ledger-line .due").waitFor();
    await button("Edit Tripod").click();
    page.once("dialog", (d) => d.accept());
    await modal.getByRole("button", { name: "Delete", exact: true }).click();
    await modal.waitFor({ state: "detached" });
    await button("Shoot days").click();
    await prep.locator("aside").getByText("₹750.25").waitFor();
    const csv = page.waitForEvent("download");
    await button("Export CSV").click();
    assert.match(
      await readFile(await (await csv).path(), "utf8"),
      /Lens rental.*2028-02-29.*Settled.*750.25/,
    );
    await page.setViewportSize({ width: 320, height: 740 });
    for (const name of [
      "Budget",
      "Schedule",
      "Storyboard",
      "Shot list",
      "Progress",
    ]) {
      await tool(name);
      await prep.getByRole("heading", { name, exact: true }).waitFor();
      assert.ok(
        await prep.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
        name + " mobile width",
      );
    }
    await page.setViewportSize({ width: 1440, height: 860 });
    await tool("Storyboard");
    await sceneSelect.selectOption({ index: 2 });
    await prep
      .locator(".frame-grid article")
      .first()
      .getByText("Passengers leave")
      .waitFor();
    assert.equal(await prep.locator(".frame-art img").count(), 2);
    await button("Edit frame 1").click();
    page.once("dialog", (d) => d.accept());
    await button("Delete frame").click();
    await modal.waitFor({ state: "detached" });
    await tool("Schedule");
    await button("Edit shoot day").click();
    page.once("dialog", (d) => d.accept());
    await button("Delete shoot day").click();
    await modal.waitFor({ state: "detached" });
    await tool("Budget");
    await prep.getByText(/Shoot · Removed shoot day/).waitFor();
    await button("Edit Lens rental").click();
    page.once("dialog", (d) => d.accept());
    await modal.getByRole("button", { name: "Delete", exact: true }).click();
    await prep.getByText("No expenses recorded.").waitFor();

    await tool("Storyboard");
    await sceneSelect.selectOption({ index: 2 });
    await button("Plan shots from script").click();
    await button("Deselect all").click();
    await modal.getByRole("checkbox").first().check();
    await button("Add 1 shot").click();
    await modal.waitFor({ state: "detached" });
    await page.reload();
    await sceneSelect.selectOption({ index: 2 });
    await button("Draw frame 2").click();
    await modal.getByLabel("Draw storyboard frame").waitFor();
    assert.ok(await modal.getByLabel("Shot description").inputValue());
    assert.ok(await modal.getByLabel("Camera angle").inputValue());
    await button("Cancel").click();
    await button("Plan shots from script").click();
    await modal.getByText(/1 already planned|All suggested shots/).waitFor();
    await button("Close shot plan").click();
    await prep.locator(".frame-grid article").first().waitFor();
    assert.equal(await prep.locator(".frame-grid article").count(), 2);
    assert.equal(await prep.locator(".frame-art img").count(), 1);
    const originalFrame = await prep
      .locator(".frame-art img")
      .getAttribute("src");
    await button("Draw empty frames (1)").click();
    await modal.getByLabel("Drawing style").selectOption("ink");
    await button("Generate").click();
    await modal.getByAltText("Generated frame 1").waitFor();
    await button("Save drawing").click();
    await modal.waitFor({ state: "detached" });
    await page.reload();
    await sceneSelect.selectOption({ index: 2 });
    assert.equal(await prep.locator(".frame-art img").count(), 2);
    assert.equal(
      await prep.locator(".frame-art img").first().getAttribute("src"),
      originalFrame,
    );
    await button("Edit frame 2").click();
    await modal.getByLabel("Draw storyboard frame").waitFor();
    await button("Cancel").click();
    await button("AI drawing for frame 1").click();
    await button("Generate").click();
    await button("Replace drawing").waitFor();
    page.once("dialog", (d) => d.accept());
    await button("Close AI drawings").click();
    assert.equal(
      await prep.locator(".frame-art img").first().getAttribute("src"),
      originalFrame,
    );

    await page.getByText("New project", { exact: true }).click();
    await page.fill("[name=name]", "Screen test");
    await page.locator("form button[type=submit]").click();
    await page.locator(".feature").getByText("Open script").click();
    await page
      .locator(".element textarea")
      .first()
      .fill("A car stops outside the station.");
    await choose("Script editor", "First draft");
    await page.waitForFunction(
      () =>
        document.querySelector('[aria-label="Scene heading"]')?.value ===
        "EXT. STATION - DAY",
    );
    await choose("Scenes", "First draft");
    await page.getByText("Missed departure").waitFor();
    await choose("Scenes", "Screen test");
    await page.getByText("Untitled scene").waitFor();
    await choose("Script updates", "Screen test");
    await page
      .locator(".feed")
      .getByText("A car stops outside the station.")
      .waitFor();
    await checkNav("Script updates");
    await choose("Script updates", "First draft");
    await page.locator(".feed a").first().waitFor();
    await page
      .getByText("A car stops outside the station.")
      .waitFor({ state: "hidden" });
    await checkCards();
    await page.getByLabel("Account").click();
    await page.getByRole("button", { name: "Sign out" }).click();
    await page.locator(".access form").waitFor();
    await page.evaluate(() => localStorage.clear());
    await fill();
    await page.locator("form .gold").click();
    await page.getByText("Resume writing").click();
    assert.equal(
      await page.locator(".element textarea").first().inputValue(),
      "A car stops outside the station.",
    );
    await page.getByLabel("Back to project").click();
    await page.getByRole("button", { name: "Delete project" }).click();
    await page.getByRole("button", { name: "Cancel" }).click();
    await page.getByText("Open script").waitFor();
    await page.getByRole("link", { name: "Projects", exact: true }).click();
    await page.getByLabel("Star First draft").click();
    await page.getByLabel("Delete First draft").click();
    await page.locator("dialog .gold").click();
    await page.locator("dialog").waitFor({ state: "detached" });
    await page.reload();
    await page.getByLabel("Delete Screen test").waitFor();
    assert.equal(await page.locator(".project").count(), 1);
    await page.getByText("Screen test", { exact: true }).first().click();
    await page.getByRole("button", { name: "Delete project" }).click();
    await page.locator("dialog .gold").click();
    await page.getByText("Start your first project").waitFor();
    await page.reload();
    await page.getByText("Start your first project").waitFor();
    const { data } = await (
      await page.request.get(url + "/api/workspace")
    ).json();
    assert.deepEqual(data.projects, []);
    assert.ok(!data.stars.some((id) => id > 4));
    assert.ok(
      !Object.keys(data).some((key) =>
        /^(scenes|script|prep|budget):/.test(key),
      ),
    );
  },
);

test("existing accepted team members are backfilled once, only in assigned directories", async (t) => {
  const { db } = await setup(t);
  const users = db.collection("users");
  const a = randomUUID(),
    b = randomUUID(),
    c = randomUUID();
  const grant = (role, projectId, name, extra = {}) => ({
    id: randomUUID(),
    projectId,
    role,
    accepted: true,
    name,
    email: name.toLowerCase() + "@example.com",
    ...extra,
  });
  const team = [
    grant("artist", 11, "Mira"),
    grant("ad", 11, "Jay"),
    grant("artist", 11, "Waiting", { accepted: false }),
    grant("reviewer", 11, "Reviewer"),
    grant("ad", 22, "Sam", { episodeIds: [a, c] }),
    grant("artist", 22, "Ann", { episodeIds: [b] }),
    grant("artist", 22, "Gone", { episodeIds: [randomUUID()] }),
  ];
  const saved = {
    id: "actor",
    name: "Mira",
    email: "",
    phone: "555",
    characterIds: ["part"],
    notes: "Keep",
  };
  const crew = {
    id: "ad",
    name: "Jay",
    email: "JAY@example.com",
    phone: "555",
    department: "Direction",
    role: "AD",
  };
  const data = {
    projects: [film(11, "Test"), { ...film(22, "Series"), type: "Web Series" }],
    "prep:11": {
      cast: [saved],
      crew: [crew],
      characters: [{ id: "part", name: "Lead" }],
      locations: [],
    },
    "script:22": { episodes: [a, b, c].map((id) => ({ id })), scenes: [] },
  };
  const { insertedId: _id } = await users.insertOne({
    version: 5,
    email: "test@example.com",
    team,
    data,
  });
  const read = () => users.findOne({ _id });
  const preview = await backfillDirectory(users);
  assert.equal(preview.adChanges, 1);
  assert.equal(preview.artistChanges, 2);
  assert.deepEqual((await read()).data, data);
  assert.equal((await backfillDirectory(users, true)).updated, 1);
  const result = await read();
  assert.equal(result.version, 6);
  assert.deepEqual(result.team, team);
  assert.deepEqual(result.data["prep:11"].cast, [
    { ...saved, email: "mira@example.com", automatic: false },
  ]);
  assert.deepEqual(result.data["prep:11"].crew, [crew]);
  const plans = result.data["prep:22"].byEpisode;
  assert.equal(Object.keys(plans).length, 3);
  for (const id of [a, c]) {
    assert.equal(plans[id].crew[0].name, "Sam");
    assert.equal(plans[id].cast.length, 0);
  }
  assert.equal(plans[b].cast[0].name, "Ann");
  assert.equal(plans[b].crew.length, 0);
  assert.equal((await backfillDirectory(users, true)).updated, 0);
  assert.deepEqual(await read(), result);
});

test("removing accepted film members clears only linked credits and shoot-day assignments", async (t) => {
  const { db, request } = await setup(t);
  const register = async (name, data = {}) => {
    const email = name + "@example.com";
    const res = await request("auth/register", {
      name,
      email,
      data,
      password: randomUUID(),
    });
    const cookie = res.headers.get("set-cookie").split(";")[0];
    return {
      email,
      send: (path, body, method) => request(path, body, cookie, method),
    };
  };
  const owner = await register("director", { projects: [film(11, "Shared")] });
  const path = "projects/11/team";
  async function join(name, role) {
    const member = await register(name);
    assert.equal(
      (await owner.send(path, { email: member.email, role })).status,
      200,
    );
    const [grant] = await (await member.send("team")).json();
    assert.equal(
      (await member.send("team/" + grant.id, { action: "accept" }, "PATCH"))
        .status,
      200,
    );
    return grant.id;
  }
  const ad = await join("alex", "ad"),
    artist = await join("kim", "artist");
  const read = async () =>
    (await (await owner.send("workspace")).json()).data["prep:11"];
  const plan = await read();
  const assistant = plan.crew[0],
    actor = plan.cast[0];
  const operator = {
    ...assistant,
    role: "Operator",
    department: "Camera",
    id: "camera",
  };
  plan.crew.push(operator);
  assistant.email = "updated@example.com";
  plan.characters.push({
    id: "lead",
    name: "Lead",
    appearance: "",
    sceneIds: [],
  });
  actor.characterIds = ["lead"];
  plan.days = [{ id: "day", people: [actor.id, assistant.id, operator.id] }];
  // Simulate an older accepted artist without a stored directory link.
  await db
    .collection("users")
    .updateOne(
      { name: "director", "team.id": artist },
      { $set: { "data.prep:11": plan }, $unset: { "team.$.directory": "" } },
    );
  const remove = (id) =>
    owner.send(path + "/" + id, { role: "remove" }, "PATCH");
  assert.equal((await remove(ad)).status, 200);
  const partial = await read();
  assert.deepEqual(partial.crew, [operator]);
  assert.deepEqual(partial.cast, [actor]);
  assert.deepEqual(partial.days[0].people, [actor.id, operator.id]);
  assert.equal((await remove(artist)).status, 200);
  const final = await read();
  assert.deepEqual(final.cast, []);
  assert.deepEqual(final.crew, [operator]);
  assert.deepEqual(final.characters, plan.characters);
  assert.deepEqual(final.days[0].people, [operator.id]);
  const directory = breakdown(final, [
    {
      id: "s",
      heading: "",
      blocks: [{ type: "action", content: "AD: Alex\nCast: Kim as Lead" }],
    },
  ]);
  assert.equal(directory.cast[0].name, "Uncast · Lead");
  assert.equal(
    directory.crew.find((person) => person.role === "Assistant Director").name,
    "Open · Assistant Director",
  );
  assert.ok(directory.crew.some((person) => person.id === operator.id));
});
