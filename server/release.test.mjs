import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { request } from "node:http";
import { MongoClient } from "mongodb";
import { settings } from "./runtime.mjs";
import { makeApp } from "./index.mjs";

const env = {
  NODE_ENV: "production",
  TRUST_PROXY_HOPS: "1",
  PUBLIC_ORIGIN: "https://creatorhub.example.com",
  MONGODB_URI: "mongodb://127.0.0.1:27017/creatorhub",
};
test("production requires explicit MongoDB, HTTPS origin and trusted proxy configuration", () => {
  for (const field of ["MONGODB_URI", "PUBLIC_ORIGIN", "TRUST_PROXY_HOPS"])
    assert.throws(() => settings({ ...env, [field]: "" }));
  for (const value of [
    "http://localhost",
    "https://example.com/page",
    "https://user@example.com",
  ])
    assert.throws(() => settings({ ...env, PUBLIC_ORIGIN: value }));
  assert.equal(settings({}).host, "127.0.0.1");
});

test("production startup, routing, session, PDF and readiness", async (t) => {
  const host =
    process.env.SMOKE_DOCKER_HOST === "1"
      ? "host.docker.internal"
      : "127.0.0.1";
  const mongo = new MongoClient("mongodb://" + host + ":27017", {
    serverSelectionTimeoutMS: 5000,
  });
  await mongo.connect();
  const db = mongo.db("creatorhub_test_" + randomUUID().replaceAll("-", ""));
  t.after(async () => {
    try {
      await db.dropDatabase();
    } finally {
      await mongo.close();
    }
  });
  const app = await makeApp(db, settings(env));
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  function send(path, body, extra = {}) {
    return new Promise((resolve, reject) => {
      const req = request(
        {
          hostname: "127.0.0.1",
          port: server.address().port,
          path,
          method: body ? "POST" : "GET",
          headers: {
            host: "creatorhub.example.com",
            "x-forwarded-proto": "https",
            "x-forwarded-for": "192.0.2.1",
            origin: env.PUBLIC_ORIGIN,
            "content-type": "application/json",
            "x-creatorhub": "1",
            ...extra,
          },
        },
        (res) => {
          const chunks = [];
          res.on("data", (chunk) => chunks.push(chunk));
          res.on("end", () =>
            resolve({
              status: res.statusCode,
              headers: res.headers,
              text: Buffer.concat(chunks).toString(),
            }),
          );
        },
      );
      req.on("error", reject);
      req.end(body ? JSON.stringify(body) : undefined);
    });
  }
  assert.equal((await send("/healthz")).status, 200);
  assert.equal((await send("/readyz")).status, 200);
  assert.equal(
    (await send("/api/workspace", null, { "x-forwarded-proto": "http" }))
      .status,
    403,
  );
  assert.equal(
    (await send("/api/workspace", null, { host: "wrong.example.com" })).status,
    403,
  );
  assert.equal(
    (
      await send(
        "/api/auth/register",
        {},
        { origin: "https://other.example.com" },
      )
    ).status,
    403,
  );
  const index = await send("/projects/23/prep");
  assert.equal(index.status, 200);
  assert.match(index.headers["cache-control"], /no-cache/);
  assert.match(index.headers["strict-transport-security"], /max-age/);
  const asset = index.text.match(/src="(\/assets\/[^"]+\.js)"/)[1];
  const js = await send(asset);
  assert.equal(js.status, 200);
  assert.match(js.headers["cache-control"], /immutable/);
  assert.equal((await send("/assets/missing.js")).status, 404);
  const login = await send("/api/auth/register", {
    name: "Smoke",
    email: "release@example.com",
    password: randomUUID(),
  });
  assert.equal(login.status, 200);
  const [session] = login.headers["set-cookie"];
  assert.match(session, /Secure/i);
  assert.match(session, /HttpOnly/i);
  const headers = { cookie: session.split(";")[0] };
  const workspace = await send("/api/workspace", null, headers);
  assert.equal(workspace.status, 200);
  assert.match(workspace.headers["cache-control"], /no-store/);
  const pdf = await send(
    "/api/pdf",
    {
      pages: [
        [
          { x: 10, text: "INT. STATION - DAY", bold: true },
          { x: 10, text: "Production check · காற்று வீசும் சத்தம் · नमस्ते" },
        ],
      ],
    },
    headers,
  );
  assert.equal(pdf.status, 200);
  assert.match(pdf.text, /^%PDF-/);
  assert.match(pdf.text, /CourierPrime-Regular/);
  assert.match(pdf.text, /CourierPrime-Bold/);
  assert.match(pdf.text, /NotoSansTamil/);
  assert.match(pdf.text, /NotoSansDevanagari/);
  app.locals.draining = true;
  assert.equal((await send("/readyz")).status, 503);
  assert.equal((await send("/healthz")).status, 200);
});
