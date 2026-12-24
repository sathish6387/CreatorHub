let current;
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
export function getData(key, fallback) {
  return current?.data[key.replace("creatorhub:", "")] ?? fallback;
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
    throw new Error("Cannot reach CreatorHub. Check the server and retry.");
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
    return account();
  } catch (error) {
    if (error.status === 401) return null;
    throw error;
  }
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
  return account();
}
export async function logout() {
  await queue;
  await request("logout", "POST", {});
  current = null;
  location.replace("/");
}
export function write(storageKey, value) {
  const key = storageKey.replace("creatorhub:", "");
  return commit("workspace/" + key, "PUT", value, (data, result) => {
    data[key] =
      result.series ??
      (result.activity ? { ...value, ...result.activity } : value);
  });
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
function commit(path, method, value, apply) {
  const workspace = current;
  const task = queue.then(async () => {
    if (!workspace || workspace !== current) throw new Error("Sign in again.");
    const result = await request(path, method, {
      account: workspace.user.id,
      version: workspace.version,
      value,
    });
    workspace.version = result.version;
    apply(workspace.data, result);
    window.dispatchEvent(new Event("workspace-saved"));
  });
  queue = task.catch(() => {});
  return task;
}
