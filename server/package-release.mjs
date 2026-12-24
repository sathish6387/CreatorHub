import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const output = new URL("../release/", import.meta.url);
await mkdir(output, { recursive: true });
const name =
  "creatorhub-" + new Date().toISOString().replace(/[-:.]/g, "") + ".tar.gz";
const archive = new URL(name, output);
const files = [
  "client/dist",
  "server/index.mjs",
  "server/pdf.mjs",
  "server/fonts",
  "server/storyboard.mjs",
  "server/production.mjs",
  "server/team.mjs",
  "server/runtime.mjs",
  "server/release.test.mjs",
  "server/package.json",
  "server/package-lock.json",
  "server/.env.example",
  "deploy/Caddyfile",
  "DEPLOYMENT.md",
];
execFileSync("tar", ["-czf", fileURLToPath(archive), ...files], { cwd: root });
const hash = createHash("sha256");
for await (const chunk of createReadStream(archive)) hash.update(chunk);
await writeFile(
  new URL(name + ".sha256", output),
  hash.digest("hex") + "  " + name + "\n",
);
console.log("Built", fileURLToPath(archive));
