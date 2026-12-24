import { MongoClient } from "mongodb";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Read-only verification. The recovered database must remain offline while checking it.
export async function checkRestore(db) {
  const users = db.collection("users");
  const drafts = db.collection("drafts");
  const report = {
    accounts: 0,
    projects: 0,
    linkedDrafts: 0,
    invalidDrafts: 0,
    brokenMemberships: 0,
    sessions: await db.collection("sessions").countDocuments(),
  };
  const identities = new Set();
  for await (const user of users.find({}, { projection: { _id: 1 } })) {
    identities.add(String(user._id));
  }
  for await (const user of users.find(
    {},
    { projection: { versions: 1, team: 1, "data.projects.id": 1 } },
  )) {
    report.accounts++;
    const ids = new Set((user.data?.projects || []).map((p) => p.id));
    report.projects += ids.size;
    for (const grant of user.team || []) {
      if (!ids.has(grant.projectId) || !identities.has(grant.member))
        report.brokenMemberships++;
    }
    for (const [projectId, links] of Object.entries(user.versions || {})) {
      report.linkedDrafts += links.length;
      for (let i = 0; i < links.length; i += 500) {
        const batch = links.slice(i, i + 500);
        const valid = await drafts.countDocuments({
          _id: { $in: batch },
          owner: user._id,
          projectId: Number(projectId),
          $or: [
            { "scenes.0": { $exists: true } },
            { episodes: { $size: 0 }, scenes: { $size: 0 } },
          ],
        });
        report.invalidDrafts += batch.length - valid;
      }
    }
  }
  return {
    ...report,
    ok:
      report.accounts > 0 &&
      !report.sessions &&
      !report.invalidDrafts &&
      !report.brokenMemberships,
  };
}

if (resolve(process.argv[1] || "") === fileURLToPath(import.meta.url)) {
  let client;
  try {
    if (!process.env.RESTORE_CHECK_URI) throw new Error();
    client = new MongoClient(process.env.RESTORE_CHECK_URI, {
      serverSelectionTimeoutMS: 5000,
    });
    await client.connect();
    const report = await checkRestore(client.db());
    console.log(JSON.stringify(report, null, 2));
    if (!report.ok) process.exitCode = 1;
  } catch {
    console.error(
      "Restore verification failed. Check RESTORE_CHECK_URI and read access.",
    );
    process.exitCode = 1;
  } finally {
    await client?.close();
  }
}
