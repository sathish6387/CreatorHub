import { account, sharedBase, request, acceptSync } from "./api.js";
import { episodeScenes } from "./store.js";
import { mergeScript, same } from "./mergeScript.js";
import { draftWriter, queuedDrafts, latestDraft } from "./localDraft.js";

// Sync a closed editor against a separate workspace snapshot. Never advance
// the active editor past unseen server changes.
async function send(draft, id, episodeId) {
  const workspace = await request("workspace");
  const { user, data, version, access } = workspace;
  if (user.id !== account().id || (sharedBase && access?.role !== "ad"))
    return false;
  const project = data.projects?.find((p) => String(p.id) === id);
  if (!project || Boolean(episodeId) !== (project.type === "Web Series"))
    return false;
  const key = "script:" + id;
  const episode =
    episodeId && data[key]?.episodes?.find((e) => e.id === episodeId);
  if (episodeId && !episode) return false;
  const remote = episodeScenes(
    project,
    episode,
    (k, fallback) => data[k.replace("creatorhub:", "")] ?? fallback,
  );
  if (!remote.length) return false;
  const { scenes, conflicts } = mergeScript(draft.base, draft.scenes, remote);
  if (conflicts.length) return false;
  if ((await latestDraft(draft.scope))?.token !== draft.token) return true;
  if (!same(remote, scenes)) {
    const activeSceneId = scenes.some((s) => s.id === draft.activeSceneId)
      ? draft.activeSceneId
      : scenes[0].id;
    const value = {
      unified: true,
      scenes,
      activeSceneId,
      episodeId: episodeId || undefined,
    };
    const result = await request("workspace/" + key, "PUT", {
      account: user.id,
      version,
      value,
    });
    await acceptSync(workspace, key, result, value);
  }
  await draftWriter(draft.scope, draft)(null);
  return true;
}

export async function syncClosed(active) {
  const drafts = await queuedDrafts(account().id, sharedBase);
  const unresolved = [];
  for (const draft of drafts) {
    const [, , id, episode] = JSON.parse(draft.scope);
    const path = "/projects/" + id + "/script";
    if (
      active.pathname === path &&
      active.searchParams.get("episode") === episode
    )
      continue;
    // Reconnecting an open episode and a queued one can race on version.
    const sendLatest = () => send(draft, id, episode);
    const done = await sendLatest().catch((error) =>
      error.status === 409 ? sendLatest().catch(() => false) : false,
    );
    if (!done)
      unresolved.push(
        path + (episode ? "?episode=" + encodeURIComponent(episode) : ""),
      );
  }
  return unresolved;
}
