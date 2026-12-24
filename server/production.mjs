// Old series stored one plan and ledger. Only copy records that have a
// scene link, directly or through a casting or shoot-day assignment.
function splitPlan(plan, scenes) {
  const ids = new Set(scenes.map((s) => s.id));
  const linked = (rows) =>
    (rows || [])
      .map((row) => ({
        ...row,
        sceneIds: row.sceneIds.filter((id) => ids.has(id)),
      }))
      .filter((row) => row.sceneIds.length);
  const days = linked(plan.days);
  const people = new Set(days.flatMap((day) => day.people));
  const characters = linked(plan.characters);
  const roles = new Set(characters.map((row) => row.id));
  return {
    characters,
    days,
    locations: linked(plan.locations),
    cast: plan.cast
      .map((row) => ({
        ...row,
        characterIds: row.characterIds.filter((id) => roles.has(id)),
      }))
      .filter((row) => people.has(row.id) || row.characterIds.length),
    crew: plan.crew.filter((row) => people.has(row.id)),
    shots: (plan.shots || []).filter((row) => ids.has(row.sceneId)),
  };
}

export function seriesEpisodes(data, id) {
  const script = data["script:" + id];
  return (
    script?.episodes ??
    (script?.scenes?.length || data["scenes:" + id]?.length
      ? [{ id: "original" }]
      : [])
  );
}

// Normalize on read and persist with the next version-checked write.
export function scopeProduction(data, projects = data.projects || []) {
  const updates = {};
  for (const project of projects) {
    if (project?.type !== "Web Series") continue;
    const id = project.id;
    const episodes = seriesEpisodes(data, id);
    for (const prefix of ["prep:", "budget:"]) {
      const key = prefix + id;
      const previous = data[key];
      if (!previous || previous.byEpisode) continue;
      const byEpisode = {};
      if (episodes.length === 1) byEpisode[episodes[0].id] = previous;
      else if (prefix === "budget:") byEpisode.legacy = previous;
      else {
        const scenes = data["script:" + id]?.scenes || [];
        const assigned = new Set(scenes.map((s) => s.id));
        byEpisode.legacy = {
          ...previous,
          shots: (previous.shots || []).filter((s) => !assigned.has(s.sceneId)),
        };
        for (const episode of episodes)
          byEpisode[episode.id] = splitPlan(
            previous,
            scenes.filter((s) => s.episodeId === episode.id),
          );
      }
      updates["data." + key] = data[key] = { byEpisode };
    }
  }
  return updates;
}

function sceneLinks(plan) {
  if (!plan) return [];
  return [...plan.characters, ...plan.locations, ...(plan.days || [])]
    .flatMap((row) => row.sceneIds)
    .concat((plan.shots || []).map((s) => s.sceneId));
}

export function validSceneLinks(data, id, target, plan, previous) {
  const scenes = data["script:" + id]?.scenes ?? data["scenes:" + id] ?? [];
  const owners = new Map(scenes.map((s) => [s.id, s.episodeId || "original"]));
  const prior = new Set(sceneLinks(previous));
  // Preserve existing links to a scene removed in a later script draft.
  return sceneLinks(plan).every((scene) =>
    owners.has(scene) ? owners.get(scene) === target : prior.has(scene),
  );
}
