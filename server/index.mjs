import { exportPdf, pdfSettings } from "./pdf.mjs";
import { installStoryboard } from "./storyboard.mjs";
import {
  scopeProduction,
  seriesEpisodes,
  validSceneLinks,
} from "./production.mjs";
import { installTeam, sharedProfile, selectedScript } from "./team.mjs";
import express from "express";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import { BSON } from "mongodb";
import { settings, start } from "./runtime.mjs";
import { z } from "zod";
import { parseCookie } from "cookie";
import { randomBytes, createHash, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

const text = z.string(),
  id = text.min(1).max(150),
  pid = z.number().int().positive();
const block = z.object({
  id,
  type: z.enum([
    "action",
    "character",
    "dialogue",
    "parenthetical",
    "transition",
  ]),
  content: text,
});
const jpeg = text
  .max(320000)
  .regex(/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/);
const scene = z.object({
  episodeId: id.optional(),
  sceneTitle: text.trim().optional(),
  location: text.optional(),
  description: text.optional(),
  setting: text.optional(),
  time: text.optional(),
  status: text.optional(),
  notes: text.optional(),
  characters: z.array(text).optional(),
  references: z.array(jpeg).max(6).optional(),
  id,
  title: text,
  heading: text,
  blocks: z.array(block),
});
const event = z.object({
  title: text,
  heading: text.optional(),
  sceneId: id,
  updatedAt: z.iso.datetime(),
  excerpt: text.max(150).optional(),
});
const episode = z.object({
  id: z.union([z.uuid(), z.literal("original")]),
  number: z.number().int().min(1).max(9999),
  title: text.trim().min(1).max(120),
  activeSceneId: id,
  complete: z.boolean().default(false),
  updatedAt: z.iso.datetime().optional(),
});
const screenplay = z
  .object({
    episodes: z.array(episode).optional(),
    episodeId: episode.shape.id.optional(),
    unified: z.boolean().optional(),
    scenes: z.array(scene),
    activeSceneId: id,
    updatedAt: z.iso.datetime().optional(),
    reason: text.max(120).optional(),
    history: z.array(event).max(60).optional(),
  })
  .refine((v) => v.scenes.length > 0 || v.episodes?.length === 0);

// An editor sends just its own scenes. Resolve the other episodes from the
// version-checked database record and retain their order and active scenes.
function prepareSeries(value, old, project, shared) {
  const series = project?.type === "Web Series";
  const hasEpisode =
    value.episodes || value.episodeId || value.scenes.some((s) => s.episodeId);
  if (!series) return !hasEpisode;
  if (value.episodeId) {
    const target = value.episodeId;
    const list = old?.episodes;
    if (
      !list?.some((e) => e.id === target) ||
      !value.scenes.length ||
      !value.scenes.some((s) => s.id === value.activeSceneId)
    )
      return false;
    const incoming = value.scenes.map((s) => ({ ...s, episodeId: target }));
    value.episodes = list.map((e) =>
      e.id === target ? { ...e, activeSceneId: value.activeSceneId } : e,
    );
    value.scenes = [
      ...old.scenes.filter((s) => s.episodeId !== target),
      ...incoming,
    ];
    delete value.episodeId;
  } else if (
    shared &&
    (old?.episodes ||
      (value.episodes &&
        (value.episodes.length !== 1 || value.episodes[0].id !== "original")))
  )
    return false;
  if (!value.episodes) return !old?.episodes && !hasEpisode;
  const list = value.episodes;
  if (
    new Set(list.map((e) => e.id)).size !== list.length ||
    new Set(list.map((e) => e.number)).size !== list.length ||
    new Set(value.scenes.map((s) => s.id)).size !== value.scenes.length
  )
    return false;
  const groups = new Map(list.map((e) => [e.id, []]));
  for (const s of value.scenes) {
    if (!groups.has(s.episodeId)) return false;
    groups.get(s.episodeId).push(s);
  }
  const now = new Date().toISOString();
  for (const e of list) {
    const rows = groups.get(e.id);
    if (!rows.length) return false;
    if (!rows.some((s) => s.id === e.activeSceneId))
      e.activeSceneId = rows[0].id;
    rows.forEach((s, i) => {
      s.title = "Episode " + e.number + " · Scene " + (i + 1);
    });
    const previous = old?.episodes?.find((p) => p.id === e.id);
    e.updatedAt =
      previous &&
      JSON.stringify(old.scenes.filter((s) => s.episodeId === e.id)) ===
        JSON.stringify(rows) &&
      previous.title === e.title &&
      previous.complete === e.complete
        ? previous.updatedAt
        : now;
  }
  value.scenes = [...groups.values()].flat();
  if (!value.scenes.some((s) => s.id === value.activeSceneId))
    value.activeSceneId = value.scenes[0]?.id || "empty";
  value.unified = true;
  return true;
}
// Episode identity survives renaming, reordering and renumbering. Older scripts
// without an episode ID belong to the original episode only.
function episodeRows(draft, target) {
  return (draft?.scenes || []).filter(
    (s) => (s.episodeId || "original") === target,
  );
}
function episodeEdit(previous, rows, id) {
  if (!rows.length) return;
  const before = new Map(previous.map((s) => [s.id, s]));
  const content = (s) =>
    JSON.stringify({ ...s, title: undefined, episodeId: undefined });
  const scene = rows.find(
    (s, i) => s.id !== previous[i]?.id || content(s) !== content(previous[i]),
  );
  if (!scene && previous.length === rows.length) return;
  const focus = scene || rows.at(-1);
  const label = !previous.length
    ? "First draft"
    : previous.length > rows.length
      ? "Scene deleted"
      : focus.title + (before.has(focus.id) ? " edited" : " added");
  return { id, label, sceneId: focus.id, heading: focus.heading };
}
async function episodeHistory(drafts, filter, target) {
  const entries = [];
  let previous = [];
  // Only older snapshots need scene comparisons. New saves index their changes.
  const cursor = drafts.aggregate([
    { $match: filter },
    { $sort: { number: 1 } },
    {
      $project: {
        author: 1,
        role: 1,
        at: 1,
        label: 1,
        episodeEdits: 1,
        member: 1,
        scenes: {
          $cond: [
            { $isArray: "$episodeEdits" },
            "$$REMOVE",
            {
              $filter: {
                input: "$scenes",
                as: "s",
                cond: {
                  $eq: [{ $ifNull: ["$$s.episodeId", "original"] }, target],
                },
              },
            },
          ],
        },
      },
    },
  ]);
  for await (const d of cursor) {
    const edit = d.episodeEdits
      ? d.episodeEdits.find((e) => e.id === target)
      : episodeEdit(previous, d.scenes, target);
    if (d.scenes) previous = d.scenes;
    if (!edit) continue;
    entries.push({
      _id: d._id,
      number: entries.length + 1,
      author: d.author,
      at: d.at,
      role: d.role,
      label: edit.label,
      member: d.member,
      activity: edit.activity,
      sceneId: edit.sceneId,
      heading: edit.heading,
    });
  }
  return entries.reverse();
}
const plan = z.array(
  z.object({
    id,
    number: z.number(),
    heading: text,
    setting: text,
    time: text,
    location: text,
    status: text,
    description: text,
  }),
);
const project = z.object({
  id: pid,
  name: text.trim().min(1),
  type: text,
  status: text,
  description: text,
  created: z.iso.datetime(),
  image: text
    .max(320000)
    .regex(/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/)
    .optional(),
  genre: text.optional(),
  location: text.optional(),
  startDate: text.optional(),
  targetDate: text.optional(),
});
const profileName = text.trim().min(1).max(120);
const profileFields = {
  id,
  source: text.max(500).optional(),
  automatic: z.boolean().optional(),
  name: profileName,
  notes: text.max(4000).optional(),
  image: jpeg.optional(),
};
const linked = { ...profileFields, sceneIds: z.array(id).max(5000) };
const contact = {
  ...profileFields,
  email: z.union([z.literal(""), z.email().max(254)]),
  phone: text.max(60),
};
const prep = z
  .object({
    dismissed: z.array(text.max(500)).optional(),
    shots: z
      .array(
        z.object({
          id,
          sceneId: id,
          image: jpeg.optional(),
          description: text.trim().min(1).max(1500),
          angle: text.max(120),
          movement: text.max(120),
          lens: text.max(120),
          done: z.boolean(),
        }),
      )
      .optional(),
    days: z
      .array(
        z.object({
          id,
          date: z.iso.date(),
          call: z.iso.time({ precision: -1 }),
          wrap: z.iso.time({ precision: -1 }),
          meeting: text.trim().min(1).max(500),
          notes: text.max(4000),
          actualStart: z.iso.time({ precision: -1 }).optional(),
          actualWrap: z.iso.time({ precision: -1 }).optional(),
          report: text.max(4000).optional(),
          sceneIds: z.array(id).min(1),
          people: z.array(id),
        }),
      )
      .optional(),
    characters: z.array(z.object({ ...linked, appearance: text.max(1000) })),
    cast: z.array(z.object({ ...contact, characterIds: z.array(id) })),
    crew: z.array(
      z.object({ ...contact, department: profileName, role: profileName }),
    ),
    locations: z.array(z.object({ ...linked, address: text.max(500) })),
  })
  .refine((data) => {
    const ids = [
      data.characters,
      data.locations,
      data.cast,
      data.crew,
      data.shots || [],
      data.days || [],
    ]
      .flat()
      .map((row) => row.id);
    const names = data.characters.map((row) => row.name.toUpperCase());
    const characters = new Set(data.characters.map((row) => row.id));
    const people = new Set([...data.cast, ...data.crew].map((row) => row.id));
    const days = data.days || [];
    return (
      new Set(days.map((day) => day.date)).size === days.length &&
      days.every(
        (day) =>
          day.people.every((person) => people.has(person)) &&
          new Set(day.sceneIds).size === day.sceneIds.length &&
          new Set(day.people).size === day.people.length &&
          (!day.actualWrap ||
            (day.actualStart && day.actualStart !== day.actualWrap)) &&
          day.call !== day.wrap,
      ) &&
      new Set(ids).size === ids.length &&
      new Set(names).size === names.length &&
      data.cast.every((row) =>
        row.characterIds.every((key) => characters.has(key)),
      )
    );
  });
// Values are minor units. Even a full ledger sums within Number.MAX_SAFE_INTEGER.
const money = z.number().int().min(0).max(1_000_000_000_000);
const department = z.enum([
  "Cast",
  "Crew",
  "Equipment",
  "Locations",
  "Art & wardrobe",
  "Travel",
  "Catering",
  "Post-production",
  "Other",
]);
const budget = z
  .object({
    currency: z.enum(["INR", "USD", "EUR", "GBP", "AUD", "CAD", "AED"]),
    limit: money.positive(),
    allocations: z.record(department, money),
    expenses: z
      .array(
        z.object({
          id,
          category: department,
          description: text.trim().min(1).max(240),
          amount: money.positive(),
          date: z.iso.date(),
          paid: z.boolean(),
          vendor: text.max(120),
          dayId: id.optional(),
        }),
      )
      .max(5000),
  })
  .refine(
    (b) =>
      Object.values(b.allocations).reduce((a, v) => a + v, 0) <= b.limit &&
      new Set(b.expenses.map((e) => e.id)).size === b.expenses.length,
  );
const fields = {
  pdf: pdfSettings,
  budget,
  prep,
  projects: z
    .array(project)
    .refine((list) => new Set(list.map((p) => p.id)).size === list.length),
  stars: z.array(pid),
  script: screenplay,
  scenes: plan,
};
const keyPattern =
  /^(projects|stars|(script|prep|budget|pdf):[1-9]\d{0,15}|scenes:([1-9]\d{0,15}|all))$/;
function validate(key, value) {
  z.string().regex(keyPattern).parse(key);
  // Old browser exports used bundled cover paths.
  if (key === "projects" && Array.isArray(value)) {
    value = value.map((p) =>
      p?.image?.startsWith?.("/") ? { ...p, image: undefined } : p,
    );
  }
  return fields[key.split(":")[0]].parse(value);
}
const credentials = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  password: text.min(8).max(256),
});
const registration = credentials.extend({
  name: text.trim().min(1).max(80),
  data: z.record(text.regex(keyPattern), z.unknown()).default({}),
});
const derive = promisify(scrypt);
const hashPassword = (password, salt) =>
  derive(password, salt, 64, {
    N: 32768,
    r: 8,
    p: 3,
    maxmem: 64 * 1024 * 1024,
  });
const tokenHash = (value) => createHash("sha256").update(value).digest("hex");
const lifetime = 7 * 24 * 3600000;
const cookieName = "creatorhub_session";
const publicFields = { name: 1, email: 1, data: 1, version: 1, created: 1 };
// Build the feed from saved scenes and the authenticated writer, never a submitted byline.
// Keep one compact summary per save. Full snapshots remain independent of this feed.
function describeEdit(old, rows, activeId, reason) {
  const before = new Map(old.map((s) => [s.id, s]));
  const after = new Set(rows.map((s) => s.id));
  const added = rows.filter((s) => !before.has(s.id));
  const removed = old.filter((s) => !after.has(s.id));
  const edits = rows.filter((s) => {
    const prior = before.get(s.id);
    return (
      prior &&
      JSON.stringify({ ...prior, title: undefined, episodeId: undefined }) !==
        JSON.stringify({ ...s, title: undefined, episodeId: undefined })
    );
  });
  const focus =
    added.find((s) => s.id === activeId) ||
    added[0] ||
    removed[0] ||
    edits.find((s) => s.id === activeId) ||
    edits[0] ||
    rows.find((s) => s.id === activeId) ||
    rows[0];
  if (!focus) return;
  const label = focus.title.replace(/^Episode [0-9]+ · /, "");
  const kinds = [];
  const isDialogue = (b) =>
    ["dialogue", "character", "parenthetical"].includes(b.type);
  if (
    added.some((s) => s.blocks.some((b) => isDialogue(b) && b.content.trim()))
  )
    kinds.push("dialogue");
  if (added.length) kinds.push("added");
  if (removed.length) kinds.push("deleted");
  for (const row of edits) {
    const prev = before.get(row.id);
    const dialogue = (s) => s.blocks.filter(isDialogue);
    if (JSON.stringify(dialogue(prev)) !== JSON.stringify(dialogue(row)))
      kinds.push("dialogue");
    const other = (s) =>
      JSON.stringify({
        ...s,
        title: undefined,
        blocks: s.blocks.filter((b) => !isDialogue(b)),
      });
    if (other(prev) !== other(row)) kinds.push("scene");
  }
  if (!kinds.length) kinds.push("scene");
  const count = added.length + removed.length + edits.length;
  const priorBlocks = new Map(
    before.get(focus.id)?.blocks.map((b) => [b.id, b.content]),
  );
  const excerpt = removed.includes(focus)
    ? undefined
    : focus.blocks
        .find((b) => b.content && priorBlocks.get(b.id) !== b.content)
        ?.content.slice(0, 150);
  const title =
    reason ||
    (count > 1
      ? "Updated " + count + " scenes"
      : added.length
        ? "Added " + label
        : removed.length
          ? "Deleted " + label
          : kinds[0] === "dialogue"
            ? "Modified character dialogue · " + label
            : edits.length
              ? "Updated " + label
              : "Reordered scenes");
  return {
    title,
    sceneId: focus.id,
    sceneTitle: label,
    heading: focus.heading,
    ...(focus.episodeId && { episodeId: focus.episodeId }),
    excerpt,
    kinds: /^Restored/i.test(reason)
      ? ["restored"]
      : reason && /episode/i.test(reason)
        ? ["episode"]
        : [...new Set(kinds)],
  };
}
function scriptActivity(old, value, author, role, member) {
  const before = new Map(old?.scenes.map((s) => [s.id, s]));
  const after = new Set(value.scenes.map((s) => s.id));
  const changes = value.scenes.filter(
    (s, i) =>
      (!value.episodes && old?.scenes[i]?.id !== s.id) ||
      JSON.stringify(before.get(s.id)) !== JSON.stringify(s),
  );
  for (const s of before.values()) if (!after.has(s.id)) changes.push(s);
  const metadata = (list) =>
    list?.map(({ id, title, number, complete }) => ({
      id,
      title,
      number,
      complete,
    }));
  const changed =
    changes.length > 0 ||
    JSON.stringify(metadata(old?.episodes)) !==
      JSON.stringify(metadata(value.episodes));
  const history = [...(old?.history || [])];
  const updatedAt = new Date().toISOString();
  if (changed || value.reason) {
    const summary = describeEdit(
      old?.scenes || [],
      value.scenes,
      value.activeSceneId,
      value.reason,
    );
    if (summary) {
      const last = history[0];
      const merge =
        last?.member === member &&
        last.sceneId === summary.sceneId &&
        (last.episodeId ?? null) === (summary.episodeId ?? null) &&
        !value.reason &&
        last.kinds?.every((k) => k === "scene" || k === "dialogue") &&
        summary.kinds.every((k) => k === "scene" || k === "dialogue") &&
        Date.parse(updatedAt) - Date.parse(last.updatedAt) < 300000;
      if (merge) history.shift();
      history.unshift({
        ...summary,
        author,
        member,
        role,
        updatedAt,
        ...(merge && {
          previousId: last.previousId,
          startedAt: last.startedAt || last.updatedAt,
          kinds: [...new Set([...last.kinds, ...summary.kinds])],
        }),
      });
    }
  }
  value.history = history.slice(0, 60);
  value.updatedAt = changed || value.reason ? updatedAt : old?.updatedAt;
  return changed;
}
function profile({ _id, name, email, data, version, created }) {
  scopeProduction(data);
  return { user: { id: String(_id), name, email, created }, data, version };
}
function fail(res, status, error) {
  return res.status(status).json({ error });
}

export async function makeApp(db, config = settings(process.env)) {
  const cookieOptions = {
    httpOnly: true,
    sameSite: "strict",
    secure: config.production,
    path: "/api",
  };
  const drafts = db.collection("drafts");
  const users = db.collection("users"),
    sessions = db.collection("sessions");
  await users.createIndex({ email: 1 }, { unique: true });
  await sessions.createIndex({ expires: 1 }, { expireAfterSeconds: 0 });
  const app = express();
  if (config.proxyHops) app.set("trust proxy", config.proxyHops);
  app.use(
    helmet({
      strictTransportSecurity: config.production ? undefined : false,
      contentSecurityPolicy: {
        directives: {
          "upgrade-insecure-requests": config.production ? [] : null,
        },
      },
    }),
  );
  app.get("/healthz", (_req, res) =>
    res.set("Cache-Control", "no-store").json({ status: "ok" }),
  );
  app.get("/readyz", async (_req, res) => {
    res.set("Cache-Control", "no-store");
    try {
      if (!app.locals.draining) {
        await db.command({ ping: 1 }, { timeoutMS: 2000 });
        return res.json({ status: "ready" });
      }
    } catch {
      /* Keep driver details private. */
    }
    res.status(503).json({ status: "unavailable" });
  });
  if (config.production) {
    const host = new URL(config.origin).host;
    app.use((req, res, next) => {
      if (!req.secure || req.get("host")?.toLowerCase() !== host)
        return fail(res, 403, "Use the configured HTTPS site.");
      if (
        !["GET", "HEAD"].includes(req.method) &&
        req.get("origin") !== config.origin
      )
        return fail(res, 403, "Invalid request origin.");
      next();
    });
  }
  const api = express.Router();
  app.use("/api", api);
  api.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (
      req.method !== "GET" &&
      (req.get("X-CreatorHub") !== "1" ||
        !req.is("application/json") ||
        req.get("Sec-Fetch-Site") === "cross-site")
    )
      return fail(res, 403, "Invalid request origin.");
    req.token = tokenHash(
      parseCookie(req.headers.cookie || "")[cookieName] || "",
    );
    next();
  });
  api.use(
    "/auth",
    rateLimit({
      windowMs: 15 * 60000,
      limit: 25,
      skipSuccessfulRequests: true,
      message: { error: "Too many attempts. Try again in 15 minutes." },
    }),
  );
  api.use(express.json({ limit: "10mb" }));
  async function issue(req, res, user) {
    const token = randomBytes(32).toString("hex");
    await sessions.insertOne({
      _id: tokenHash(token),
      owner: user._id,
      expires: new Date(Date.now() + lifetime),
    });
    await sessions.deleteOne({ _id: req.token });
    res
      .cookie(cookieName, token, { ...cookieOptions, maxAge: lifetime })
      .json(profile(user));
  }
  api.post("/auth/register", async (req, res) => {
    const { name, email, password, data } = registration.parse(req.body);
    for (const key of Object.keys(data)) data[key] = validate(key, data[key]);
    for (const [key, value] of Object.entries(data))
      if (
        key.startsWith("script:") &&
        !prepareSeries(
          value,
          null,
          data.projects?.find((p) => p.id === Number(key.slice(7))),
          false,
        )
      )
        return fail(res, 400, "Invalid episode data.");
    const salt = randomBytes(16).toString("hex");
    const user = {
      name,
      email,
      salt,
      hash: (await hashPassword(password, salt)).toString("hex"),
      created: Date.now(),
      data,
      version: 0,
    };
    if (BSON.calculateObjectSize(user) > 12000000)
      return fail(res, 413, "Imported workspace is too large.");
    try {
      const result = await users.insertOne(user);
      user._id = result.insertedId;
    } catch (error) {
      if (error.code === 11000)
        return fail(
          res,
          409,
          "This email is already registered. Sign in instead.",
        );
      throw error;
    }
    await issue(req, res, user);
  });
  api.post("/auth/login", async (req, res) => {
    const { email, password } = credentials.parse(req.body);
    const user = await users.findOne({ email });
    const digest = await hashPassword(password, user?.salt || "unregistered");
    if (!user || !timingSafeEqual(digest, Buffer.from(user.hash, "hex")))
      return fail(res, 401, "Incorrect email or password.");
    await issue(req, res, user);
  });
  api.post("/logout", async (req, res) => {
    await sessions.deleteOne({ _id: req.token });
    res.clearCookie(cookieName, cookieOptions).json({ ok: true });
  });
  api.use(async (req, res, next) => {
    const session = await sessions.findOne({
      _id: req.token,
      expires: { $gt: new Date() },
    });
    if (!session) return fail(res, 401, "Session expired. Sign in again.");
    req.owner = session.owner;
    next();
  });
  await installTeam(api, users);
  await installStoryboard(api, db);
  api.get("/workspace", async (req, res) => {
    const user = await users.findOne(
      { _id: req.owner, ...req.permission },
      { projection: publicFields },
    );
    if (!user) return fail(res, 401, "Sign in again.");
    if (req.access) scopeProduction(user.data);
    res.json(req.access ? sharedProfile(req, user) : profile(user));
  });
  api.get("/script-alerts", async (req, res) => {
    const owner = await users.findOne(
      { _id: req.owner },
      {
        projection: {
          scriptAlerts: 1,
          ownerAlerts: 1,
          "data.projects.id": 1,
          "data.projects.name": 1,
        },
      },
    );
    const projects = new Map(owner?.data?.projects?.map((p) => [p.id, p.name]));
    const alerts = Object.values(owner?.scriptAlerts || {}).flatMap((group) =>
      Object.values(group),
    );
    res.json(
      alerts
        .concat(owner?.ownerAlerts || [])
        .filter((a) => projects.has(a.projectId))
        .map((a) => ({ ...a, project: projects.get(a.projectId) }))
        .sort((a, b) => b.at.localeCompare(a.at)),
    );
  });
  api.patch("/script-alerts", async (req, res) => {
    const { projectId, grant, draft, session } = z
      .object({
        projectId: pid,
        grant: z.uuid(),
        session: z
          .string()
          .regex(/^[a-f0-9]{32}$/)
          .optional(),
        draft: text.regex(/^[a-f0-9]{32}$/),
      })
      .parse(req.body);
    await users.updateOne(
      { _id: req.owner },
      {
        $pull: {
          ownerAlerts: {
            projectId,
            grant,
            ...(session ? { session } : { draft }),
          },
        },
      },
    );
    if (session) return res.json({ ok: true });
    // Keep acknowledgments working for notifications predating sessions.
    const path = "scriptAlerts." + projectId + "." + grant;
    // A newer save may arrive while the owner is reading an older notification.
    await users.updateOne(
      { _id: req.owner, [path + ".draft"]: draft },
      { $unset: { [path]: "" } },
    );
    res.json({ ok: true });
  });
  api.get("/projects/:id/drafts{/:draft}", async (req, res) => {
    const projectId = z.coerce.number().int().positive().parse(req.params.id);
    const target = episode.shape.id.optional().parse(req.query.episode);
    const includeActivity = !req.params.draft && req.query.activity === "1";
    const projection = { ["versions." + projectId]: 1 };
    if (includeActivity && !target)
      projection["data.script:" + projectId + ".history"] = 1;
    const user = await users.findOne(
      { _id: req.owner, ...req.permission },
      { projection },
    );
    const ids = user?.versions?.[projectId] || [];
    if (req.params.draft) {
      if (!ids.includes(req.params.draft))
        return fail(res, 404, "Draft unavailable.");
      const draft = await drafts.findOne(
        { _id: req.params.draft, owner: req.owner, projectId },
        { projection: { owner: 0 } },
      );
      if (!draft) return fail(res, 404, "Draft unavailable.");
      if (target) {
        const rows = episodeRows(draft, target);
        if (!rows.length) return fail(res, 404, "Episode not in this draft.");
        return res.json({ _id: draft._id, author: draft.author, scenes: rows });
      }
      return res.json(draft);
    }
    if (target) {
      const entries = await episodeHistory(
        drafts,
        { owner: req.owner, projectId, _id: { $in: ids } },
        target,
      );
      const history = entries.map((d) => ({
        author: d.author,
        role: d.role,
        updatedAt: d.at,
        sceneId: d.sceneId,
        heading: d.heading,
        title: "Draft " + d.number + " · " + d.label,
      }));
      return res.json({ entries, history });
    }
    const entries = await drafts
      .find(
        { owner: req.owner, projectId, _id: { $in: ids } },
        { projection: { scenes: 0, owner: 0 } },
      )
      .sort({ number: -1 })
      .toArray();
    if (includeActivity)
      return res.json({
        entries,
        history: user?.data?.["script:" + projectId]?.history || [],
      });
    res.json(entries);
  });
  api.post(
    "/pdf",
    rateLimit({ windowMs: 60000, limit: 10 }),
    async (req, res) => {
      if (req.body?.cover) {
        const id = pid.parse(req.body.projectId);
        if (req.access && req.access.projectId !== id)
          return fail(res, 403, "Project unavailable.");
        const owner = await users.findOne(
          {
            _id: req.owner,
            ...req.permission,
            $or: [
              { "data.projects.id": id },
              { ["data.script:" + id]: { $exists: true } },
              { ["data.scenes:" + id]: { $exists: true } },
            ],
          },
          {
            projection: {
              "data.projects.id": 1,
              "data.projects.name": 1,
              "data.projects.type": 1,
            },
          },
        );
        if (!owner) return fail(res, 404, "Project unavailable.");
        const project = owner.data?.projects?.find((p) => p.id === id);
        if (req.body.episodes && project?.type !== "Web Series")
          return fail(res, 400, "Episode covers require a Web Series.");
        // Legacy scripts can predate the project library.
        if (project) req.body.cover.title = project.name;
      }
      return exportPdf(req, res);
    },
  );
  api.delete("/projects/:id", async (req, res) => {
    const projectId = z.coerce.number().int().positive().parse(req.params.id);
    const { version, account } = z
      .object({ version: z.number().int().nonnegative(), account: text })
      .parse(req.body);
    if (account !== String(req.owner))
      return fail(res, 403, "Account changed. Reload before editing.");
    const script = "data.script:" + projectId;
    const scenes = "data.scenes:" + projectId;
    const result = await users.updateOne(
      {
        _id: req.owner,
        version,
        $or: [
          { "data.projects.id": projectId },
          { [script]: { $exists: true } },
          { [scenes]: { $exists: true } },
        ],
      },
      {
        $pull: {
          "data.projects": { id: projectId },
          "data.stars": projectId,
          team: { projectId },
          ownerAlerts: { projectId },
        },
        $unset: {
          ["feedback." + projectId]: "",
          [script]: "",
          [scenes]: "",
          ["data.prep:" + projectId]: "",
          ["data.budget:" + projectId]: "",
          ["data.pdf:" + projectId]: "",
          ["versions." + projectId]: "",
          ["scriptAlerts." + projectId]: "",
          ["alertHeads." + projectId]: "",
        },
        $inc: { version: 1 },
      },
    );
    if (!result.matchedCount)
      return fail(
        res,
        409,
        "Project unavailable or workspace changed. Reload and try again.",
      );
    await drafts.deleteMany({
      owner: req.owner,
      projectId,
      workspaceVersion: { $lte: version },
    });
    res.json({ version: version + 1 });
  });
  api.put("/workspace/:key", async (req, res) => {
    const { version, account } = z
      .object({ version: z.number().int().nonnegative(), account: text })
      .parse(req.body);
    if (account !== String(req.actor))
      return fail(res, 403, "Account changed. Reload before editing.");
    const key = req.params.key;
    const restore = key.startsWith("script:") && req.body.value?.restoreDraft;
    let value = restore ? null : validate(key, req.body.value);
    const match = { _id: req.owner, version, ...req.permission };
    const existing = await users.findOne(match, {
      projection: {
        data: 1,
        name: 1,
        versions: 1,
        "team.id": 1,
        "team.projectId": 1,
        alertHeads: 1,
      },
    });
    if (!existing)
      return fail(
        res,
        409,
        "Workspace changed elsewhere. Copy unsaved edits and reload.",
      );
    const projectNumber = Number(key.split(":")[1]);
    const project = existing.data.projects?.find((p) => p.id === projectNumber);
    const productionUpdates = scopeProduction(existing.data, [project]);
    const scoped =
      project?.type === "Web Series" &&
      (key.startsWith("prep:") || key.startsWith("budget:"));
    const target = req.body.episodeId;
    const selectPlan = (stored) =>
      scoped ? stored?.byEpisode?.[target] : stored;
    if (scoped) {
      if (target === "legacy") {
        if (
          !existing.data[key]?.byEpisode?.legacy ||
          !key.startsWith("budget:")
        )
          return fail(res, 400, "Archived plans are read-only.");
      } else if (
        !seriesEpisodes(existing.data, projectNumber).some(
          (e) => e.id === target,
        )
      )
        return fail(res, 400, "Select an existing episode.");
      if (
        key.startsWith("prep:") &&
        !validSceneLinks(
          existing.data,
          projectNumber,
          target,
          value,
          selectPlan(existing.data[key]),
        )
      )
        return fail(res, 400, "Choose scenes in this episode.");
    } else if (target !== undefined)
      return fail(res, 400, "Episode unavailable.");
    if (
      key.startsWith("prep:") ||
      key.startsWith("budget:") ||
      key.startsWith("pdf:")
    ) {
      const projectId = Number(key.split(":")[1]);
      if (
        !existing.data.projects?.some((p) => p.id === projectId) &&
        !existing.data["script:" + projectId] &&
        !existing.data["scenes:" + projectId]
      )
        return fail(res, 404, "Project unavailable.");
      if (key.startsWith("budget:")) {
        const previous = selectPlan(existing.data[key]);
        if (previous?.expenses.length && previous.currency !== value.currency)
          return fail(res, 400, "Currency cannot change while expenses exist.");
        const days = new Set(
          (selectPlan(existing.data["prep:" + projectId])?.days || []).map(
            (d) => d.id,
          ),
        );
        const links = new Map(previous?.expenses.map((e) => [e.id, e.dayId]));
        if (
          value.expenses.some(
            (e) => e.dayId && !days.has(e.dayId) && links.get(e.id) !== e.dayId,
          )
        )
          return fail(res, 400, "Choose a shoot day in this project.");
      }
    }
    const old = existing.data[key];
    if (restore) {
      if (req.access)
        return fail(res, 403, "Only the owner can restore a draft.");
      const projectId = Number(key.slice(7));
      const target = episode.shape.id.parse(req.body.value.episodeId);
      const current = old?.episodes?.find((e) => e.id === target);
      if (
        !existing.versions?.[projectId]?.includes(restore) ||
        (!current && (old?.episodes || target !== "original")) ||
        !existing.data.projects?.some(
          (p) => p.id === projectId && p.type === "Web Series",
        )
      )
        return fail(res, 404, "Episode draft unavailable.");
      const draft = await drafts.findOne({
        _id: restore,
        owner: req.owner,
        projectId,
      });
      const rows = episodeRows(draft, target);
      if (
        !rows.length ||
        (draft.episodeEdits && !draft.episodeEdits.some((e) => e.id === target))
      )
        return fail(res, 404, "Episode draft unavailable.");
      const active =
        draft.episodes?.find((e) => e.id === target)?.activeSceneId ||
        draft.activeSceneId;
      value = screenplay.parse({
        unified: true,
        episodeId: current?.id,
        scenes: rows,
        activeSceneId: rows.some((s) => s.id === active) ? active : rows[0].id,
        reason: "Restored episode " + (current?.number || 1),
      });
    }
    const author = req.identity?.name || existing.name;
    // Freeze pre-episode invitations before a structural change can add new episodes.
    if (
      !req.access &&
      key.startsWith("script:") &&
      project?.type === "Web Series" &&
      value.episodes &&
      existing.team?.length
    ) {
      await users.updateOne(
        {
          ...match,
          team: {
            $elemMatch: {
              projectId: projectNumber,
              episodeIds: { $exists: false },
            },
          },
        },
        {
          $set: {
            "team.$[legacy].episodeIds": seriesEpisodes(
              existing.data,
              projectNumber,
            ).map((e) => e.id),
          },
        },
        {
          arrayFilters: [
            {
              "legacy.projectId": projectNumber,
              "legacy.episodeIds": { $exists: false },
            },
          ],
        },
      );
    }
    const isScript = key.startsWith("script:");
    if (
      isScript &&
      !prepareSeries(
        value,
        old,
        existing.data.projects?.find((p) => p.id === Number(key.slice(7))),
        !!req.access,
      )
    )
      return fail(
        res,
        400,
        "Check the episode numbers and scenes, then reload the series.",
      );
    if (isScript && req.access) delete value.reason;
    const changed =
      isScript &&
      scriptActivity(
        old,
        value,
        author,
        req.access?.role || "owner",
        req.access
          ? createHash("sha256")
              .update(req.access.id)
              .digest("hex")
              .slice(0, 16)
          : "owner",
      );
    if (scoped)
      value = {
        byEpisode: { ...existing.data[key]?.byEpisode, [target]: value },
      };
    if (isScript && value.episodes) {
      const keep = new Set(["legacy", ...value.episodes.map((e) => e.id)]);
      for (const prefix of ["prep:", "budget:"]) {
        const planKey = prefix + projectNumber;
        const stored = existing.data[planKey];
        for (const id of Object.keys(stored?.byEpisode || {})) {
          if (keep.has(id)) continue;
          delete stored.byEpisode[id];
          productionUpdates["data." + planKey] = stored;
        }
      }
    }
    existing.data[key] = value;
    if (BSON.calculateObjectSize(existing.data) > 12000000)
      return fail(res, 413, "Workspace storage limit reached.");
    const update = {
      $set: { ...productionUpdates, ["data." + key]: value },
      $inc: { version: 1 },
    };
    const staged = [];
    const options = {};
    if (isScript) {
      const projectId = Number(key.split(":")[1]);
      const ids = existing.versions?.[projectId] || [];
      const stage = (data, label, at, author) => {
        const episodeEdits = data.episodes?.flatMap((e) => {
          const edit = episodeEdit(
            episodeRows(old, e.id),
            episodeRows(data, e.id),
            e.id,
          );
          if (!edit) return [];
          if (restore) edit.label = "Restored draft";
          edit.activity = describeEdit(
            episodeRows(old, e.id),
            episodeRows(data, e.id),
            e.activeSceneId,
            restore ? "Restored draft" : undefined,
          );
          return [edit];
        });
        staged.push({
          _id: randomBytes(16).toString("hex"),
          owner: req.owner,
          projectId,
          workspaceVersion: version + 1,
          number: ids.length + staged.length + 1,
          at,
          author,
          label,
          ...(episodeEdits && { episodeEdits }),
          ...(data === value && {
            role: req.access?.role || "owner",
            member: value.history[0]?.member,
            ...(!value.episodes &&
              (changed || value.reason) && { activity: value.history[0] }),
          }),
          scenes: data.scenes,
          ...(data.episodes && { episodes: data.episodes }),
          activeSceneId: data.activeSceneId,
        });
      };
      if (!ids.length && old?.scenes)
        stage(old, "Earlier screenplay", old.updatedAt || null, "Unknown");
      if (!old || !ids.length || value.reason || changed) {
        stage(
          value,
          value.reason || value.history?.[0]?.title || "Script saved",
          new Date().toISOString(),
          author,
        );
        const latest = staged.at(-1);
        if (value.history[0] && (changed || value.reason)) {
          const item = value.history[0];
          value.history[0] = {
            ...item,
            draftId: latest._id,
            previousId: item.startedAt
              ? item.previousId
              : staged.at(-2)?._id || ids.at(-1),
          };
        }
        const episodeId = latest.episodeEdits?.[0]?.id;
        if (
          changed &&
          (!value.episodes || episodeId) &&
          existing.team?.some((g) => g.projectId === projectId)
        ) {
          const scope = episodeId || "film";
          const previous = existing.alertHeads?.[projectId]?.[scope];
          const writer = req.access?.id || "owner";
          const at = value.updatedAt;
          const boundary = !!restore || /^Restored/i.test(value.reason || "");
          const elapsed = Date.parse(at) - Date.parse(previous?.at);
          const continuing =
            !boundary &&
            !previous?.boundary &&
            previous?.writer === writer &&
            elapsed >= 0 &&
            elapsed < 300000 &&
            previous.at.slice(0, 10) === at.slice(0, 10);
          const session = continuing ? previous.session : latest._id;
          // This cursor survives acknowledgement. Later saves only refresh an
          // existing unread alert, never add the recipient back to the session.
          update.$set["alertHeads." + projectId + "." + scope] = {
            session,
            writer,
            at,
            boundary,
          };
          const alert = {
            session,
            saves: 1,
            author,
            at,
            draft: latest._id,
            ...(episodeId && {
              episodeId,
              episodeNumber: value.episodes.find((e) => e.id === episodeId)
                ?.number,
            }),
          };
          const recipient = {
            "ad.projectId": projectId,
            "ad.role": "ad",
            "ad.accepted": true,
            "ad.member": { $ne: String(req.actor) },
            ...(episodeId && {
              $or: [
                { "ad.episodeIds": episodeId },
                { "ad.episodeIds": { $exists: false } },
              ],
            }),
          };
          options.arrayFilters = [recipient];
          if (continuing) {
            recipient["ad.sessionAlerts.session"] = session;
            options.arrayFilters.push({ "notice.session": session });
            update.$set["team.$[ad].sessionAlerts.$[notice].draft"] =
              latest._id;
            update.$set["team.$[ad].sessionAlerts.$[notice].at"] = at;
            update.$inc["team.$[ad].sessionAlerts.$[notice].saves"] = 1;
            if (req.access) {
              options.arrayFilters.push({ "ownerNotice.session": session });
              update.$set["ownerAlerts.$[ownerNotice].draft"] = latest._id;
              update.$set["ownerAlerts.$[ownerNotice].at"] = at;
              update.$inc["ownerAlerts.$[ownerNotice].saves"] = 1;
            }
          } else {
            update.$push = {
              "team.$[ad].sessionAlerts": {
                ...alert,
                ...(req.access && { writer }),
              },
            };
            if (req.access)
              update.$push.ownerAlerts = { ...alert, projectId, grant: writer };
          }
        }
      }
      if (staged.length) {
        // Publish immutable revisions with the same version check as the current draft.
        await drafts.insertMany(staged);
        update.$push = {
          ...update.$push,
          ["versions." + projectId]: { $each: staged.map((d) => d._id) },
        };
      }
    }
    const result = await users.updateOne(match, update, options);
    if (!result.matchedCount && staged.length)
      await drafts.deleteMany({ _id: { $in: staged.map((d) => d._id) } });
    if (!result.matchedCount)
      return fail(
        res,
        409,
        "Workspace changed elsewhere. Copy unsaved edits and reload.",
      );
    res.json({
      version: version + 1,
      ...(isScript &&
        value.episodes && { series: selectedScript(value, req.allowed) }),
      activity:
        isScript && !req.allowed
          ? { history: value.history, updatedAt: value.updatedAt }
          : undefined,
    });
  });
  api.use((req, res) => fail(res, 404, "Unknown endpoint."));
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (err instanceof z.ZodError || err.status === 400)
      return fail(
        res,
        400,
        "Check your details or draft format and try again.",
      );
    if (err.status === 413) return fail(res, 413, "Request exceeds 10 MB.");
    console.error("Request failed", err.name, err.code);
    return fail(res, 503, "Database unavailable. Try again.");
  });
  const dist = fileURLToPath(new URL("../client/dist/", import.meta.url));
  app.use(
    "/assets",
    express.static(resolve(dist, "assets"), { maxAge: "1y", immutable: true }),
    (_req, res) => res.sendStatus(404),
  );
  app.use(express.static(dist, { index: false }));
  app.get("/{*path}", (req, res) =>
    res.set("Cache-Control", "no-cache").sendFile(resolve(dist, "index.html")),
  );
  return app;
}
if (resolve(process.argv[1] || "") === fileURLToPath(import.meta.url)) {
  try {
    await start(makeApp);
  } catch (error) {
    console.error(
      "CreatorHub startup failed.",
      error.constructor === Error ? error.message : error.name,
      error.code || "",
    );
    process.exitCode = 1;
  }
}
