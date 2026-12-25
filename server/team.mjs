import { randomUUID } from "node:crypto";
import { z } from "zod";
import { rateLimit } from "express-rate-limit";

import { BSON } from "mongodb";
import { scopeProduction, seriesEpisodes } from "./production.mjs";
const selection = z
  .array(z.union([z.uuid(), z.literal("original")]))
  .min(1)
  .refine((ids) => new Set(ids).size === ids.length);
async function context(users, owner, id, extra = {}) {
  const script = "data.script:" + id;
  const user = await users.findOne(
    { _id: owner, "data.projects.id": id },
    {
      projection: {
        version: 1,
        "data.projects.id": 1,
        "data.projects.type": 1,
        [script + ".episodes"]: 1,
        [script + ".scenes.id"]: 1,
        [script + ".scenes.episodeId"]: 1,
        ["data.scenes:" + id + ".id"]: 1,
        ...extra,
      },
    },
  );
  if (!user) return;
  if (user.data.projects.find((p) => p.id === id)?.type === "Web Series") {
    user.episodes = seriesEpisodes(user.data, id);
    user.ids = user.episodes.map((e) => e.id);
  }
  return user;
}
function permittedIds(user, grant) {
  return user.ids?.filter(
    (id) => !grant.episodeIds || grant.episodeIds.includes(id),
  );
}
function validSelection(user, ids) {
  return user.ids
    ? ids?.every((id) => user.ids.includes(id))
    : ids === undefined;
}
export function selectedScript(script, ids) {
  if (!ids || !script) return script;
  const episodes = script.episodes?.filter((e) => ids.includes(e.id));
  const scenes = script.scenes.filter((s) =>
    ids.includes(s.episodeId || "original"),
  );
  return {
    unified: true,
    episodes,
    scenes,
    activeSceneId: episodes?.[0]?.activeSceneId || scenes[0]?.id,
  };
}
const role = z.enum(["editor", "reviewer", "ad", "artist"]);
const projectId = z.coerce.number().int().positive();
const error = (res, status, message) =>
  res.status(status).json({ error: message });
const denied = (res) =>
  error(
    res,
    403,
    "Access unavailable. Check your team or ask the project owner.",
  );
const normalize = (value) =>
  value.trim().normalize().toLowerCase().replace(/\s+/g, " ");

function addContact(plan, grant, directory, scope) {
  const ad = grant.role === "ad";
  const rows = ad ? plan.crew : plan.cast;
  const eligible = rows.filter(
    (row) => !ad || /^(ad|assistant director)$/i.test(row.role.trim()),
  );
  const email = normalize(grant.email);
  const existing =
    eligible.find((row) => normalize(row.email) === email) ??
    eligible.find(
      (row) => !row.email && normalize(row.name) === normalize(grant.name),
    ) ??
    (ad &&
      eligible.find(
        (row) =>
          row.automatic &&
          !row.email &&
          row.name === "Open · Assistant Director",
      ));
  const id = existing?.id ?? randomUUID();
  if (directory) directory[scope] = { id, group: ad ? "crew" : "cast" };
  if (existing) {
    if (existing.email && !existing.automatic) return false;
    if (existing.automatic) existing.name = grant.name;
    existing.email = grant.email;
    existing.automatic = false;
  } else {
    rows.push({
      id,
      name: grant.name,
      email: grant.email,
      phone: "",
      notes: "",
      ...(ad
        ? { department: "Direction", role: "Assistant Director" }
        : { characterIds: [] }),
    });
  }
  return true;
}

export function enroll(data, grant, directory) {
  const project = data.projects?.find((p) => p.id === grant.projectId);
  if (!project || !["ad", "artist"].includes(grant.role)) return;
  const key = "prep:" + project.id;
  const blank = () => ({ characters: [], cast: [], crew: [], locations: [] });
  if (project.type !== "Web Series") {
    if (addContact((data[key] ??= blank()), grant, directory, "film"))
      return key;
    return;
  }
  scopeProduction(data, [project]);
  const plans = (data[key] ??= { byEpisode: {} }).byEpisode;
  let changed = false;
  for (const { id } of seriesEpisodes(data, project.id)) {
    if (grant.episodeIds && !grant.episodeIds.includes(id)) continue;
    if (addContact((plans[id] ??= blank()), grant, directory, id))
      changed = true;
  }
  if (changed) return key;
}

// Grant and directory live on the same owner document. Match both the grant
// and workspace version so neither concurrent role changes nor edits get lost.
async function acceptInvitation(users, match, res) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const owner = await users.findOne(
      { team: { $elemMatch: match } },
      { projection: { version: 1, data: 1, team: { $elemMatch: match } } },
    );
    if (!owner) return denied(res);
    const grant = owner.team[0];
    const directory = {};
    const key = enroll(owner.data, grant, directory);
    const update = { $set: { "team.$.accepted": true } };
    if (Object.keys(directory).length)
      update.$set["team.$.directory"] = directory;
    if (key) {
      if (BSON.calculateObjectSize(owner.data) > 12000000)
        return error(
          res,
          413,
          "Workspace storage limit reached. Ask the owner to free up space.",
        );
      update.$set["data." + key] = owner.data[key];
      update.$inc = { version: 1 };
    }
    const result = await users.updateOne(
      {
        _id: owner._id,
        version: owner.version,
        team: {
          $elemMatch: {
            ...match,
            role: grant.role,
            episodeIds: grant.episodeIds ?? { $exists: false },
          },
        },
      },
      update,
    );
    if (result.matchedCount) return res.json({ ok: true });
  }
  return error(
    res,
    409,
    "The project changed. Please accept the invitation again.",
  );
}

// Use the linked row even if its contact details changed. Older invitations
// predate these links, so only fall back to a matching email and role.
function removeContact(plan, grant, scope) {
  if (!plan) return false;
  const link = grant.directory?.[scope];
  const group =
    link?.group ??
    (grant.role === "ad" ? "crew" : grant.role === "artist" ? "cast" : null);
  if (!group) return false;
  const row = plan[group].find((person) =>
    link
      ? person.id === link.id
      : person.email &&
        normalize(person.email) === normalize(grant.email) &&
        (group === "cast" ||
          /^(ad|assistant director)$/i.test(person.role.trim())),
  );
  if (!row) return false;
  plan[group] = plan[group].filter((person) => person.id !== row.id);
  for (const day of plan.days || [])
    day.people = day.people.filter((id) => id !== row.id);
  // Keep the role open if an old screenplay credit still names this member.
  const dismissed = new Set(plan.dismissed);
  for (const name of [row.name, grant.name]) {
    const credit = name.trim().normalize().toUpperCase().replace(/\s+/g, " ");
    dismissed.add("former:" + group + ":" + credit);
  }
  plan.dismissed = [...dismissed];
  return true;
}

function updateDirectory(data, grant, removing, episodeIds, role, update) {
  if (!grant.accepted || (!removing && !episodeIds)) return;
  const project = data.projects?.find((p) => p.id === grant.projectId);
  if (!project) return;
  const key = "prep:" + project.id;
  if (project.type !== "Web Series")
    return removing && removeContact(data[key], grant, "film")
      ? key
      : undefined;

  scopeProduction(data, [project]);
  const directory = { ...grant.directory };
  const added = [];
  let changed = false;
  for (const { id } of seriesEpisodes(data, project.id)) {
    const before = !grant.episodeIds || grant.episodeIds.includes(id);
    const after = !removing && episodeIds.includes(id);
    if (before && !after) {
      if (removeContact(data[key]?.byEpisode[id], grant, id)) changed = true;
      delete directory[id];
    } else if (!before && after) added.push(id);
  }
  if (
    added.length &&
    enroll(
      data,
      { ...grant, role: role || grant.role, episodeIds: added },
      directory,
    )
  )
    changed = true;
  if (!removing) update.$set["team.$.directory"] = directory;
  if (changed) return key;
}

// Update membership, production records and schedule references atomically.
async function changeAccess(users, res, filter, match, role, episodeIds) {
  const removing = role === "remove";
  for (let attempt = 0; attempt < 4; attempt++) {
    const owner = await users.findOne(
      { ...filter, team: { $elemMatch: match } },
      { projection: { version: 1, data: 1, team: { $elemMatch: match } } },
    );
    if (!owner) return denied(res);
    const grant = owner.team[0];
    if (episodeIds) {
      const series = owner.data.projects?.some(
        (p) => p.id === grant.projectId && p.type === "Web Series",
      );
      const ids = seriesEpisodes(owner.data, grant.projectId).map((e) => e.id);
      if (!series || !episodeIds.every((id) => ids.includes(id)))
        return error(res, 400, "Select available episodes.");
    }
    const update = removing
      ? { $pull: { team: match } }
      : {
          $set: {
            ...(role && { "team.$.role": role }),
            ...(episodeIds && { "team.$.episodeIds": episodeIds }),
          },
          ...(role &&
            role !== "ad" && {
              $unset: {
                "team.$.scriptAlert": "",
                "team.$.peerAlerts": "",
                "team.$.sessionAlerts": "",
              },
            }),
        };
    const key = updateDirectory(
      owner.data,
      grant,
      removing,
      episodeIds,
      role,
      update,
    );
    if (key) {
      if (!removing && BSON.calculateObjectSize(owner.data) > 12000000)
        return error(res, 413, "Workspace storage limit reached.");
      (update.$set ??= {})["data." + key] = owner.data[key];
      update.$inc = { version: 1 };
    }
    const result = await users.updateOne(
      {
        _id: owner._id,
        version: owner.version,
        team: {
          $elemMatch: {
            ...match,
            role: grant.role,
            accepted: grant.accepted,
            episodeIds: grant.episodeIds ?? { $exists: false },
          },
        },
      },
      update,
    );
    if (result.matchedCount) return res.json({ ok: true });
  }
  return error(res, 409, "The project changed. Try updating access again.");
}

const named = { projection: { name: 1, email: 1 } };

export async function installTeam(api, users) {
  await users.createIndex({ "team.member": 1 }, { sparse: true });
  // The signed-in actor stays distinct from the account that owns the data.
  api.use(async (req, res, next) => {
    req.actor = req.owner;
    const grant = req.get("X-Project-Access");
    if (!grant) return next();
    const member = String(req.actor);
    const match = { id: grant, member, accepted: true };
    const user = await users.findOne(
      { team: { $elemMatch: match } },
      { projection: { team: { $elemMatch: match } } },
    );
    if (!user) return denied(res);
    const access = user.team[0];
    const id = access.projectId;
    const base = "/projects/" + id;
    const planner = ["editor", "ad"].includes(access.role);
    const permitted =
      (req.method === "GET" && req.path === "/workspace") ||
      (access.role === "ad" &&
        req.method === "GET" &&
        (req.path === base + "/drafts" ||
          req.path.startsWith(base + "/drafts/"))) ||
      (access.role === "ad" &&
        req.method === "PUT" &&
        req.path === "/workspace/script:" + id) ||
      (req.path === base + "/notes" &&
        ["GET", "POST", "PATCH", "DELETE"].includes(req.method)) ||
      (planner && req.method === "POST" && req.path === base + "/storyboard") ||
      (planner && req.method === "PUT" && req.path === "/workspace/prep:" + id);
    if (!permitted) return denied(res);
    const userScope = await context(users, user._id, id);
    if (!userScope || (!userScope.ids && access.episodeIds)) return denied(res);
    req.allowed = permittedIds(userScope, access);
    if (req.allowed) {
      if (!req.allowed.length) return denied(res);
      if (req.path !== "/workspace") {
        const target =
          req.path === "/workspace/script:" + id
            ? (req.body.value?.episodeId ??
              (!userScope.data["script:" + id]?.episodes
                ? "original"
                : undefined))
            : req.method === "GET" || req.path === base + "/notes"
              ? req.query.episode
              : req.body.episodeId;
        if (!req.allowed.includes(target)) return denied(res);
      }
    }
    req.access = access;
    req.owner = user._id;
    req.permission = {
      team: {
        $elemMatch: {
          ...match,
          role: access.role,
          projectId: id,
          episodeIds: access.episodeIds ?? { $exists: false },
        },
      },
      "data.projects.id": id,
    };
    req.identity = await users.findOne({ _id: req.actor }, named);
    if (!req.identity) return denied(res);
    next();
  });

  api.get("/team", async (req, res) => {
    const member = String(req.actor);
    const owners = await users
      .find(
        { "team.member": member },
        {
          projection: {
            name: 1,
            "data.projects.id": 1,
            "data.projects.name": 1,
            "data.projects.type": 1,
            team: 1,
          },
        },
      )
      .toArray();
    const result = [];
    for (const owner of owners) {
      for (const grant of owner.team.filter((g) => g.member === member)) {
        const project = owner.data.projects?.find(
          (p) => p.id === grant.projectId,
        );
        if (!project) continue;
        const scope =
          project.type === "Web Series"
            ? await context(users, owner._id, project.id)
            : {};
        if (!scope) continue;
        const ids = permittedIds(scope, grant);
        if (ids && !ids.length) continue;
        const visible = (alert) => !ids || ids.includes(alert?.episodeId);
        const activeAD = grant.accepted && grant.role === "ad";
        const sessions = activeAD
          ? (grant.sessionAlerts || []).filter(visible).reverse()
          : [];
        const ownerEdits = sessions.filter((alert) => !alert.writer);
        if (activeAD && grant.scriptAlert && visible(grant.scriptAlert))
          ownerEdits.push(grant.scriptAlert);
        result.push({
          episodes: scope.episodes
            ?.filter((e) => ids.includes(e.id))
            .map((e) => ({
              number: e.number || 1,
              title: e.title || "Original script",
            })),
          id: grant.id,
          accepted: grant.accepted,
          role: grant.role,
          scriptAlert: ownerEdits[0],
          scriptAlerts: activeAD ? ownerEdits : undefined,
          peerAlerts:
            grant.accepted && grant.role === "ad"
              ? [
                  ...sessions.filter((alert) => alert.writer),
                  ...Object.entries(grant.peerAlerts || {})
                    .filter(([, alert]) => visible(alert))
                    .map(([writer, alert]) => ({ ...alert, writer })),
                ]
              : undefined,
          project: project.name,
          owner: owner.name,
          projectId: project.id,
        });
      }
    }
    res.json(result);
  });
  api.patch("/team/:id/script-alert", async (req, res) => {
    const writer = z.uuid().optional().parse(req.body.writer);
    const session = z
      .string()
      .regex(/^[a-f0-9]{32}$/)
      .optional()
      .parse(req.body.session);
    const draft = z
      .string()
      .regex(/^[a-f0-9]{32}$/)
      .parse(req.body.draft);
    const recipient = {
      id: z.uuid().parse(req.params.id),
      member: String(req.actor),
      accepted: true,
      role: "ad",
    };
    await users.updateOne(
      { team: { $elemMatch: recipient } },
      { $pull: { "team.$.sessionAlerts": session ? { session } : { draft } } },
    );
    if (session) return res.json({ ok: true });
    const field = writer ? "peerAlerts." + writer : "scriptAlert";
    const match = {
      ...recipient,
      [field + ".draft"]: draft,
    };
    await users.updateOne(
      { team: { $elemMatch: match } },
      { $unset: { ["team.$." + field]: "" } },
    );
    res.json({ ok: true });
  });
  api.patch("/team/:id", async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const action = z
      .enum(["accept", "decline", "leave"])
      .parse(req.body.action);
    const match = { id, member: String(req.actor) };
    if (action !== "leave") match.accepted = false;
    if (action === "accept") return acceptInvitation(users, match, res);
    if (action === "leave")
      return changeAccess(users, res, {}, match, "remove");
    const result = await users.updateOne(
      { team: { $elemMatch: match } },
      { $pull: { team: match } },
    );
    if (!result.matchedCount) return denied(res);
    res.json({ ok: true });
  });
  api.get("/projects/:id/team", async (req, res) => {
    const id = projectId.parse(req.params.id);
    const user = await context(users, req.owner, id, { team: 1 });
    if (!user) return denied(res);
    res.json(
      (user.team || [])
        .filter((g) => g.projectId === id)
        .map((g) => ({
          id: g.id,
          role: g.role,
          accepted: g.accepted,
          email: g.email,
          episodeIds: permittedIds(user, g),
          name: g.name,
        })),
    );
  });
  api.post(
    "/projects/:id/team",
    rateLimit({ windowMs: 60000, limit: 20 }),
    async (req, res) => {
      const id = projectId.parse(req.params.id);
      const input = z
        .object({
          email: z.string().trim().toLowerCase().email().max(254),
          role,
          episodeIds: selection.optional(),
        })
        .parse(req.body);
      const user = await context(users, req.owner, id);
      if (!user) return denied(res);
      if (!validSelection(user, input.episodeIds))
        return error(res, 400, "Select at least one available episode.");
      const target = await users.findOne({ email: input.email }, named);
      if (!target)
        return error(
          res,
          404,
          "Ask this person to create a CreatorHub account first.",
        );
      const member = String(target._id);
      if (member === String(req.actor))
        return error(res, 400, "You already own this project.");
      const grant = {
        id: randomUUID(),
        projectId: id,
        member,
        name: target.name,
        ...input,
        accepted: false,
      };
      const result = await users.updateOne(
        {
          _id: req.owner,
          "data.projects.id": id,
          version: user.version,
          "team.499": { $exists: false },
          team: { $not: { $elemMatch: { projectId: id, member } } },
        },
        { $push: { team: grant } },
      );
      if (!result.modifiedCount)
        return error(
          res,
          409,
          "Check the project, existing invitations and team limit.",
        );
      res.json({ ok: true });
    },
  );
  api.patch("/projects/:id/team/:grant", async (req, res) => {
    const match = {
      projectId: projectId.parse(req.params.id),
      id: z.uuid().parse(req.params.grant),
    };
    const episodeIds = selection.optional().parse(req.body.episodeIds);
    const value = z
      .union([role, z.literal("remove")])
      .optional()
      .parse(req.body.role);
    if (!value && !episodeIds)
      return error(res, 400, "Choose an access change.");
    return changeAccess(
      users,
      res,
      { _id: req.owner, "data.projects.id": match.projectId },
      match,
      value,
      episodeIds,
    );
  });

  api.all("/projects/:id/notes", async (req, res) => {
    const id = projectId.parse(req.params.id);
    const field = "feedback." + id;
    const who = String(req.actor);
    const match = { _id: req.owner, "data.projects.id": id, ...req.permission };
    const user = await context(users, req.owner, id, { [field]: 1 });
    if (!user) return denied(res);
    const targetEpisode = req.query.episode;
    const archive = user.ids && !req.access && targetEpisode === "legacy";
    if (
      user.ids
        ? !archive && !user.ids.includes(targetEpisode)
        : targetEpisode !== undefined
    )
      return denied(res);
    const scenes =
      user.data["script:" + id]?.scenes || user.data["scenes:" + id] || [];
    const sceneOwner = (sceneId) => {
      const scene = scenes.find((s) => s.id === sceneId);
      return scene && (scene.episodeId || "original");
    };
    const notes = (user.feedback?.[id] || []).filter((note) => {
      if (!user.ids) return true;
      const episode = note.episodeId || sceneOwner(note.sceneId);
      return archive ? !user.ids.includes(episode) : episode === targetEpisode;
    });
    match.version = user.version;
    if (req.method === "GET") {
      if (!(await users.findOne(match, { projection: { _id: 1 } })))
        return denied(res);
      return res.json(
        notes.map((n) => ({
          id: n.id,
          author: n.author,
          mine: n.actor === who,
          sceneId: n.sceneId,
          body: n.body,
          at: n.at,
          resolved: n.resolved,
        })),
      );
    }
    let update;
    if (req.method === "POST") {
      const input = z
        .object({
          sceneId: z.string().max(150),
          body: z.string().trim().min(1).max(1500),
        })
        .parse(req.body);
      if (
        archive ||
        (user.ids &&
          input.sceneId &&
          sceneOwner(input.sceneId) !== targetEpisode)
      )
        return denied(res);
      const actor =
        req.identity || (await users.findOne({ _id: req.actor }, named));
      const note = {
        ...input,
        id: randomUUID(),
        actor: who,
        ...(user.ids && { episodeId: targetEpisode }),
        author: actor.name,
        at: new Date().toISOString(),
        resolved: false,
      };
      match[field + ".199"] = { $exists: false };
      update = { $push: { [field]: note } };
    } else {
      const target = { id: z.uuid().parse(req.body.id) };
      if (!notes.some((n) => n.id === target.id)) return denied(res);
      if (req.method === "DELETE") {
        if (req.access) target.actor = who;
        update = { $pull: { [field]: target } };
      } else if (
        req.method === "PATCH" &&
        (!req.access || ["ad", "editor"].includes(req.access.role))
      ) {
        update = {
          $set: {
            [field + ".$[note].resolved"]: z.boolean().parse(req.body.resolved),
          },
        };
      } else return denied(res);
      match[field] = { $elemMatch: target };
    }
    const result = await users.updateOne(
      match,
      update,
      req.method === "PATCH"
        ? { arrayFilters: [{ "note.id": req.body.id }] }
        : {},
    );
    if (!result.matchedCount)
      return error(
        res,
        409,
        "Check access and refresh notes. Each project holds up to 200 notes.",
      );
    res.json({ ok: true });
  });
}

export function sharedProfile(req, owner) {
  const { projectId: id, role } = req.access;
  const project = owner.data.projects.find((p) => p.id === id);
  const data = { projects: [project] };
  const screenplay = selectedScript(owner.data["script:" + id], req.allowed);
  if (["ad", "editor"].includes(role)) {
    if (req.allowed) {
      data["script:" + id] = screenplay;
      const plans = owner.data["prep:" + id]?.byEpisode;
      if (plans)
        data["prep:" + id] = {
          byEpisode: Object.fromEntries(
            Object.entries(plans).filter(([key]) => req.allowed.includes(key)),
          ),
        };
      if (!screenplay?.episodes && req.allowed.includes("original"))
        data["scenes:" + id] = owner.data["scenes:" + id];
    } else
      for (const type of ["script", "prep", "scenes"])
        data[type + ":" + id] = owner.data[type + ":" + id];
  } else if (screenplay) {
    data["script:" + id] = {
      unified: true,
      ...(screenplay.episodes && {
        episodes: screenplay.episodes.map(({ id, number, title }) => ({
          id,
          number,
          title,
        })),
      }),
      scenes: screenplay.scenes.map(
        ({ id, title, heading, blocks, episodeId }) => ({
          id,
          episodeId,
          title,
          heading,
          blocks,
        }),
      ),
    };
  }
  return {
    user: {
      id: String(req.actor),
      name: req.identity.name,
      email: req.identity.email,
    },
    access: { role, projectId: id, owner: owner.name },
    data,
    version: owner.version,
  };
}
