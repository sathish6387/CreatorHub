import { cachedScripts, forgetScripts, storeScripts } from "./localDraft.js";
let current;
export const offlineLibrary = () => current?.offline;
export const sharedBase =
  globalThis.location?.pathname.match(
    /^\/shared\/[a-f0-9-]{36}(?=\/|$)/,
  )?.[0] || "";
export function access() {
  return current?.access;
}
let queue = Promise.resolve();
export function account() {
  return current?.user;
}
export function getData(key, fallback, episodeId) {
  const stored = current?.data[key.replace("creatorhub:", "")];
  return (episodeId ? stored?.byEpisode?.[episodeId] : stored) ?? fallback;
}
export async function request(path, method = "GET", body, signal) {
  let response;
  try {
    response = await fetch("/api/" + path, {
      method,
      signal,
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json",
        "X-CreatorHub": "1",
        ...(sharedBase && !path.startsWith("auth/") && path !== "logout"
          ? { "X-Project-Access": sharedBase.slice(8) }
          : {}),
      },
      body: JSON.stringify(body),
    });
  } catch {
    throw Object.assign(
      new Error("Cannot reach CreatorHub. Check the server and retry."),
      { network: true },
    );
  }
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) {
    const error = new Error(result?.error || "Server unavailable. Try again.");
    error.status = response.status;
    throw error;
  }
  return result;
}
export async function restore() {
  try {
    current = await request("workspace");
    await storeScripts(current, sharedBase, true);
    return account();
  } catch (error) {
    if (error.network) {
      current = await cachedScripts(sharedBase).catch(() => null);
      if (current) return account();
    }
    if (error.status === 401) {
      await forgetScripts();
      return null;
    }
    if (sharedBase && [403, 404].includes(error.status))
      await forgetScripts(sharedBase);
    throw error;
  }
}
// Serialize refreshes with writes. Never advance the version until the editor
// has checked its unsaved changes against this exact workspace snapshot.
export function refreshForEdit(prepare, production = false) {
  const workspace = current;
  const task = queue.then(async () => {
    const latest = await request("workspace");
    if (
      !workspace ||
      current !== workspace ||
      workspace.user.id !== latest.user.id ||
      workspace.access?.projectId !== latest.access?.projectId ||
      (workspace.access &&
        latest.access?.role !== "ad" &&
        !(production && latest.access?.role === "editor"))
    ) {
      throw new Error(
        "Editing access changed. Keep a copy of your draft before signing in again.",
      );
    }
    if (!prepare(latest.data)) return false;
    Object.assign(workspace, latest, { offline: false });
    void storeScripts(workspace, sharedBase);
    return true;
  });
  queue = task.catch(() => {});
  return task;
}
export function legacy() {
  const data = {};
  try {
    for (const key of Object.keys(localStorage)) {
      if (/^creatorhub:(projects|stars|script:\d+|scenes:(\d+|all))$/.test(key))
        data[key.slice(11)] = JSON.parse(localStorage.getItem(key));
    }
  } catch {
    throw new Error(
      "Cannot read previous drafts. Your browser data is unchanged.",
    );
  }
  return data;
}
export async function authenticate(register, form) {
  const body = { email: form.get("email"), password: form.get("password") };
  if (register) {
    body.name = form.get("name");
    if (form.has("import")) body.data = legacy();
  }
  const signedIn = await request(
    "auth/" + (register ? "register" : "login"),
    "POST",
    body,
  );
  current = sharedBase ? await request("workspace") : signedIn;
  await storeScripts(current, sharedBase, true);
  return account();
}
export async function logout() {
  await queue;
  await request("logout", "POST", {});
  await forgetScripts();
  current = null;
  location.replace("/");
}
export function write(storageKey, value, episodeId) {
  const key = storageKey.replace("creatorhub:", "");
  return commit(
    "workspace/" + key,
    "PUT",
    value,
    (data, result) => {
      if (episodeId) {
        const container = (data[key] ??= { byEpisode: {} });
        container.byEpisode[episodeId] = value;
        return;
      }
      data[key] =
        result.series ??
        (result.activity ? { ...value, ...result.activity } : value);
      if (key.startsWith("script:") && data[key].episodes) {
        const keep = new Set([
          "legacy",
          ...data[key].episodes.map((e) => e.id),
        ]);
        for (const prefix of ["prep:", "budget:"]) {
          const buckets = data[prefix + key.slice(7)]?.byEpisode;
          for (const id of Object.keys(buckets || {}))
            if (!keep.has(id)) delete buckets[id];
        }
      }
    },
    episodeId,
  );
}
export function deleteProject(id) {
  return commit("projects/" + id, "DELETE", undefined, (data) => {
    data.projects = (data.projects || []).filter((p) => p.id !== id);
    data.stars = (data.stars || []).filter((star) => star !== id);
    delete data["script:" + id];
    delete data["scenes:" + id];
    delete data["prep:" + id];
    delete data["budget:" + id];
    delete data["pdf:" + id];
  });
}
function commit(path, method, value, apply, episodeId) {
  const workspace = current;
  const task = queue.then(async () => {
    if (!workspace || workspace !== current) throw new Error("Sign in again.");
    if (workspace.offline)
      throw Object.assign(new Error("Reconnect to sync your script."), {
        status: 409,
      });
    const result = await request(path, method, {
      account: workspace.user.id,
      version: workspace.version,
      episodeId,
      value,
    });
    workspace.version = result.version;
    apply(workspace.data, result);
    if (/^workspace\/(script:|projects|scenes:)|^projects\//.test(path))
      await storeScripts(workspace, sharedBase);
    window.dispatchEvent(new Event("workspace-saved"));
  });
  queue = task.catch(() => {});
  return task;
}

export async function acceptSync(workspace, key, result, value) {
  if (
    !current ||
    current.user.id !== workspace.user.id ||
    current.version !== workspace.version
  )
    return;
  workspace.data[key] = result.series ?? { ...value, ...result.activity };
  Object.assign(current, workspace, {
    offline: false,
    version: result.version,
  });
  await storeScripts(current, sharedBase);
}
