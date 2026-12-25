// Keep the last acknowledged script alongside the edits for a three-way merge.
let opening;
function database() {
  if (!opening) {
    opening = new Promise((resolve, reject) => {
      const req = indexedDB.open("creatorhub-local-scripts", 2);
      req.onupgradeneeded = (event) => {
        req.result.createObjectStore("library");
        if (event.oldVersion >= 1) return;
        req.result
          .createObjectStore("drafts", { keyPath: "id" })
          .createIndex("scope", "scope");
      };
      req.onsuccess = () => {
        req.result.onversionchange = () => {
          req.result.close();
          opening = null;
        };
        resolve(req.result);
      };
      req.onerror = () => reject(req.error);
    }).catch((error) => {
      opening = null;
      throw error;
    });
  }
  return opening;
}

async function transaction(operation, table = "drafts") {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(table, "readwrite");
    tx.onabort = () => reject(tx.error);
    const result = operation(tx.objectStore(table));
    tx.oncomplete = () => resolve(result?.result);
  });
}

export async function latestDraft(scope) {
  const drafts = await transaction((store) =>
    store.index("scope").getAll(scope),
  );
  return drafts.sort((a, b) => b.time - a.time)[0] || null;
}

// Each editor writes its own row. Only retire the exact copy that was
// recovered, since another open tab may have continued editing it.
export function draftWriter(scope, recovered) {
  const id = crypto.randomUUID();
  let inherited = recovered;
  async function replace(value) {
    const prior = inherited;
    await transaction((store) => {
      if (value)
        store.put({
          ...value,
          scope,
          id,
          time: Date.now(),
          token: crypto.randomUUID(),
        });
      else store.delete(id);
      if (prior) {
        const check = store.get(prior.id);
        check.onsuccess = () => {
          if (check.result?.token === prior.token) store.delete(prior.id);
        };
      }
    });
    inherited = null;
  }
  return replace;
}

export function cachedScripts(grant) {
  return transaction((store) => store.get(grant), "library");
}
export function forgetScripts(grant) {
  return transaction(
    (store) => (grant ? store.delete(grant) : store.clear()),
    "library",
  ).catch(() => {});
}

// Only cache the editor's inputs. Exclude contacts, budgets, feedback,
// revision histories, export settings and credentials.
export function storeScripts(workspace, grant, signin = false) {
  const { user, version, access, data } = workspace;
  if (grant && access?.role !== "ad") return forgetScripts(grant);
  const scripts = {
    projects: (data.projects || []).map(
      ({ id, name, type, location, created }) => ({
        id,
        name,
        type,
        location,
        created,
      }),
    ),
  };
  for (const [key, value] of Object.entries(data)) {
    if (/^script:\d+$/.test(key)) {
      const { scenes, episodes, unified, activeSceneId, updatedAt } = value;
      scripts[key] = { scenes, episodes, unified, activeSceneId, updatedAt };
    } else if (/^scenes:\d+$/.test(key)) scripts[key] = value;
  }
  const library = {
    user: { id: user.id, name: user.name, created: user.created },
    version,
    access,
    data: scripts,
    offline: true,
  };
  return transaction((store) => {
    const check = store.get("account");
    check.onsuccess = () => {
      if (!signin && check.result !== user.id) return;
      if (check.result !== user.id) store.clear();
      store.put(user.id, "account");
      store.put(library, grant);
    };
  }, "library").catch(() => {});
}

export async function queuedDrafts(account, grant) {
  const rows = await transaction((store) => store.getAll());
  return rows.filter((row) => {
    const [owner, share] = JSON.parse(row.scope);
    return row.offline && owner === account && share === grant;
  });
}
