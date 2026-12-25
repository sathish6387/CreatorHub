// Dry run by default. Use --apply to persist missing directory contacts.
import { BSON, MongoClient } from "mongodb";
import { pathToFileURL } from "node:url";
import { enroll } from "./team.mjs";

const eligible = { accepted: true, role: { $in: ["ad", "artist"] } };

export async function backfillDirectory(users, apply = false) {
  const report = {
    owners: 0,
    accepted: 0,
    adChanges: 0,
    artistChanges: 0,
    updated: 0,
  };
  const owners = users.find(
    { team: { $elemMatch: eligible } },
    { projection: { _id: 1 } },
  );
  for await (const { _id } of owners) {
    report.owners++;
    for (let attempt = 0; ; attempt++) {
      const owner = await users.findOne(
        { _id },
        { projection: { data: 1, team: 1, version: 1 } },
      );
      if (!owner) break;
      const grants = (owner.team || []).filter(
        (g) => g.accepted === true && eligible.role.$in.includes(g.role),
      );
      const changes = {};
      let ad = 0,
        artist = 0;
      for (const grant of grants) {
        const key = enroll(owner.data, grant);
        if (!key) continue;
        changes["data." + key] = owner.data[key];
        if (grant.role === "ad") ad++;
        else artist++;
      }
      if (Object.keys(changes).length) {
        if (BSON.calculateObjectSize(owner.data) > 12000000)
          throw new RangeError("Workspace storage limit reached.");
        if (apply) {
          // Membership changes can occur without incrementing version.
          const result = await users.updateOne(
            { _id, version: owner.version, team: owner.team },
            { $set: changes, $inc: { version: 1 } },
          );
          if (!result.matchedCount) {
            if (attempt >= 3)
              throw new Error(
                "Concurrent workspace changes. Retry the backfill.",
              );
            continue;
          }
          report.updated++;
        }
      }
      report.accepted += grants.length;
      report.adChanges += ad;
      report.artistChanges += artist;
      break;
    }
  }
  return report;
}

async function run() {
  if (!process.env.MONGODB_URI) {
    console.error("MONGODB_URI is unavailable.");
    process.exitCode = 1;
    return;
  }
  const client = new MongoClient(process.env.MONGODB_URI, {
    serverSelectionTimeoutMS: 10000,
  });
  try {
    await client.connect();
    const apply = process.argv.includes("--apply");
    console.log(
      apply ? "Applied" : "Dry run",
      await backfillDirectory(client.db().collection("users"), apply),
    );
  } finally {
    await client.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  run().catch((error) => {
    console.error("Directory backfill failed", error.name, error.code);
    process.exitCode = 1;
  });
