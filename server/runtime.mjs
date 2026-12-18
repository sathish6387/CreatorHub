import { once } from "node:events";
import { access } from "node:fs/promises";
import { MongoClient } from "mongodb";
import { z } from "zod";

export function settings(env) {
  const production = env.NODE_ENV === "production";
  const port = z.coerce
    .number()
    .int()
    .min(1)
    .max(65535)
    .parse(env.PORT || 4000);
  const proxyHops = z.coerce
    .number()
    .int()
    .min(0)
    .max(5)
    .parse(env.TRUST_PROXY_HOPS || 0);
  const host = env.HOST || "127.0.0.1";
  if (production) {
    if (!env.MONGODB_URI) throw new Error("Set MONGODB_URI for production.");
    if (!proxyHops)
      throw new Error("Set TRUST_PROXY_HOPS for the HTTPS reverse proxy.");
    let url;
    try {
      url = new URL(env.PUBLIC_ORIGIN);
    } catch {
      throw new Error("Set PUBLIC_ORIGIN to the HTTPS site origin.");
    }
    if (url.protocol !== "https:" || url.origin !== env.PUBLIC_ORIGIN)
      throw new Error("Use an HTTPS origin without a path or trailing slash.");
  }
  return {
    production,
    port,
    host,
    proxyHops,
    origin: production ? env.PUBLIC_ORIGIN : null,
    uri: env.MONGODB_URI || "mongodb://127.0.0.1:27017/creatorhub",
  };
}

export async function start(makeApp) {
  const config = settings(process.env);
  if (config.production)
    await access(new URL("../client/dist/index.html", import.meta.url));
  const client = new MongoClient(config.uri, {
    serverSelectionTimeoutMS: 5000,
  });
  try {
    await client.connect();
    const app = await makeApp(client.db(), config);
    const server = app.listen(config.port, config.host);
    await once(server, "listening");
    console.log("CreatorHub listening on port", config.port);
    let draining = false;
    const stop = () => {
      if (draining) return;
      draining = true;
      app.locals.draining = true;
      const deadline = setTimeout(() => process.exit(1), 30000);
      deadline.unref();
      server.close(async () => {
        await client.close();
        clearTimeout(deadline);
      });
    };
    for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, stop);
  } catch (error) {
    await client.close();
    throw error;
  }
}
