// Local Docker Desktop rehearsal against a cleanly installed release directory.
import { execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createServer } from "node:net";
import { once } from "node:events";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { MongoClient } from "mongodb";
import { chromium } from "../client/node_modules/@playwright/test/index.mjs";

const docker = (...args) =>
  execFileSync("docker", args, { encoding: "utf8", timeout: 45000 }).trim();
const mongo = new MongoClient("mongodb://127.0.0.1:27017", {
  serverSelectionTimeoutMS: 5000,
});
const name = "creatorhub_test_" + randomUUID().replaceAll("-", "");
const probe = createServer().listen(0, "127.0.0.1");
await once(probe, "listening");
const port = probe.address().port;
probe.close();
let proxy, api, browser;
try {
  await mongo.connect();
  proxy = docker(
    "run",
    "-d",
    "--rm",
    "-p",
    "127.0.0.1::443",
    "caddy:2-alpine",
    "caddy",
    "reverse-proxy",
    "--from",
    "https://localhost",
    "--to",
    "host.docker.internal:" + port,
    "--internal-certs",
  );
  const tlsPort = docker("port", proxy, "443/tcp").split(":").at(-1);
  const origin = "https://localhost:" + tlsPort;
  api = spawn(process.execPath, ["index.mjs"], {
    cwd: resolve(process.argv[2] || ".", "server"),
    windowsHide: true,
    stdio: "inherit",
    env: {
      ...process.env,
      HOST: "127.0.0.1",
      NODE_ENV: "production",
      TRUST_PROXY_HOPS: "1",
      PUBLIC_ORIGIN: origin,
      PORT: String(port),
      MONGODB_URI: "mongodb://127.0.0.1:27017/" + name,
    },
  });
  browser = await chromium.launch({ channel: "msedge" });
  const page = await browser.newPage({ ignoreHTTPSErrors: true });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  let ready = false;
  for (let i = 0; i < 20; i++) {
    if (api.exitCode !== null) break;
    const response = await page.request
      .get(origin + "/readyz", { timeout: 2500 })
      .catch(() => null);
    if (response?.ok()) {
      ready = true;
      break;
    }
    await delay(500);
  }
  assert.ok(ready, "Local HTTPS proxy did not reach the release API");
  await page.goto(origin);
  await page.locator(".switch").click();
  await page.fill("[name=name]", "Release");
  await page.fill("[name=email]", "release@example.com");
  await page.fill("[name=password]", randomUUID());
  await page.locator("form .gold").click();
  await page.getByText("Start your first project").waitFor();
  const session = (await page.context().cookies()).find(
    (c) => c.name === "creatorhub_session",
  );
  assert.ok(session?.secure && session.httpOnly);
  await page.reload();
  await page.getByText("Start your first project").waitFor();
  await page.getByLabel("Account").click();
  await page.getByText("Sign out").click();
  await page.locator(".access form").waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "Local HTTPS registration, secure session, reload and logout passed.",
  );
} finally {
  await browser?.close();
  if (api && api.exitCode === null) api.kill();
  try {
    if (proxy) docker("stop", "--timeout", "5", proxy);
  } finally {
    try {
      await mongo.db(name).dropDatabase();
    } finally {
      await mongo.close();
    }
  }
}
