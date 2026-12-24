import { randomUUID } from "node:crypto";
import { z } from "zod";
import { rateLimit } from "express-rate-limit";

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
    req.access = access;
    req.owner = user._id;
    req.permission = {
      team: { $elemMatch: { ...match, role: access.role, projectId: id } },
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
        if (project)
          result.push({
            id: grant.id,
            accepted: grant.accepted,
            role: grant.role,
            scriptAlert:
              grant.accepted && grant.role === "ad"
                ? grant.scriptAlert
                : undefined,
            peerAlerts:
              grant.accepted && grant.role === "ad"
                ? Object.entries(grant.peerAlerts || {}).map(
                    ([writer, alert]) => ({ ...alert, writer }),
                  )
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
    const field = writer ? "peerAlerts." + writer : "scriptAlert";
    const match = {
      id: z.uuid().parse(req.params.id),
      member: String(req.actor),
      accepted: true,
      role: "ad",
      [field + ".draft"]: z
        .string()
        .regex(/^[a-f0-9]{32}$/)
        .parse(req.body.draft),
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
    const result = await users.updateOne(
      { team: { $elemMatch: match } },
      action === "accept"
        ? { $set: { "team.$.accepted": true } }
        : { $pull: { team: match } },
    );
    if (!result.matchedCount) return denied(res);
    res.json({ ok: true });
  });
  api.get("/projects/:id/team", async (req, res) => {
    const id = projectId.parse(req.params.id);
    const user = await users.findOne(
      { _id: req.owner, "data.projects.id": id },
      { projection: { team: 1 } },
    );
    if (!user) return denied(res);
    res.json(
      (user.team || [])
        .filter((g) => g.projectId === id)
        .map((g) => ({
          id: g.id,
          role: g.role,
          accepted: g.accepted,
          email: g.email,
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
        })
        .parse(req.body);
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
    const value = z.union([role, z.literal("remove")]).parse(req.body.role);
    const result = await users.updateOne(
      { _id: req.owner, team: { $elemMatch: match } },
      value === "remove"
        ? { $pull: { team: match } }
        : {
            $set: { "team.$.role": value },
            ...(value !== "ad" && {
              $unset: { "team.$.scriptAlert": "", "team.$.peerAlerts": "" },
            }),
          },
    );
    if (!result.matchedCount) return denied(res);
    res.json({ ok: true });
  });

  api.all("/projects/:id/notes", async (req, res) => {
    const id = projectId.parse(req.params.id);
    const field = "feedback." + id;
    const who = String(req.actor);
    const match = { _id: req.owner, "data.projects.id": id, ...req.permission };
    if (req.method === "GET") {
      const user = await users.findOne(match, { projection: { [field]: 1 } });
      if (!user) return denied(res);
      return res.json(
        (user.feedback?.[id] || []).map((n) => ({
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
      const actor =
        req.identity || (await users.findOne({ _id: req.actor }, named));
      const note = {
        ...input,
        id: randomUUID(),
        actor: who,
        author: actor.name,
        at: new Date().toISOString(),
        resolved: false,
      };
      match[field + ".199"] = { $exists: false };
      update = { $push: { [field]: note } };
    } else {
      const target = { id: z.uuid().parse(req.body.id) };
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
  const screenplay = owner.data["script:" + id];
  if (["ad", "editor"].includes(role)) {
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
