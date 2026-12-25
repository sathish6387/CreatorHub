// Keep the last acknowledged script alongside the edits for a three-way merge.
let opening;
function database() {
  if (!opening) {
    opening = new Promise((resolve, reject) => {
      const req = indexedDB.open("creatorhub-local-scripts", 1);
      req.onupgradeneeded = () => {
        req.result
          .createObjectStore("drafts", { keyPath: "id" })
          .createIndex("scope", "scope");
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    }).catch((error) => {
      opening = null;
      throw error;
    });
  }
  return opening;
}

async function transaction(operation) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("drafts", "readwrite");
    tx.onabort = () => reject(tx.error);
    const result = operation(tx.objectStore("drafts"));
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
