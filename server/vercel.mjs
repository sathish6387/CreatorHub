import { MongoClient } from "mongodb";
import { makeApp } from "./index.mjs";
import { settings } from "./runtime.mjs";

async function connect(browserOptions) {
  const host =
    process.env.VERCEL_ENV === "production"
      ? process.env.VERCEL_PROJECT_PRODUCTION_URL
      : process.env.VERCEL_URL;
  const config = settings({
    NODE_ENV: "production",
    TRUST_PROXY_HOPS: "1",
    PUBLIC_ORIGIN: process.env.PUBLIC_ORIGIN || (host && "https://" + host),
    MONGODB_URI: process.env.MONGODB_URI,
  });
  const client = new MongoClient(config.uri, {
    maxPoolSize: 5,
    serverSelectionTimeoutMS: 5000,
  });
  try {
    await client.connect();
    const app = await makeApp(client.db(), config);
    app.locals.browserOptions = browserOptions;
    return app;
  } catch (error) {
    await client.close();
    throw error;
  }
}

export function createHandler(browserOptions) {
  let pending;
  return async function handler(req, res) {
    // Share one connection pool across concurrent requests on a warm instance.
    pending ??= connect(browserOptions).catch((error) => {
      pending = undefined;
      console.error("CreatorHub initialization failed", error.name);
      return null;
    });
    const app = await pending;
    if (app) return app(req, res);
    res.writeHead(503, {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    });
    res.end(JSON.stringify({ error: "Database unavailable. Try again." }));
  };
}
