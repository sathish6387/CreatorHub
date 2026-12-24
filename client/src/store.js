import { getData as read, write, account } from "./api.js";
export { read };
const library = "creatorhub:projects";
export const scriptKey = (id) => "creatorhub:script:" + id;
export const script = (id) => read(scriptKey(id), {});
const samples = [
  [
    3,
    "The Silent Woods",
    "Feature Film",
    "Mystery",
    "A woman returns to the forest where her sister disappeared.",
    12,
    "Forest clearing",
  ],
  [
    4,
    "Neon Hours",
    "Web Series",
    "Thriller",
    "A courier races across the city before sunrise.",
    64,
    "Market street",
  ],
  [
    1,
    "He Deserve It",
    "Short Film",
    "Drama",
    "Sathish returns to an empty house.",
    180,
    "House",
  ],
  [
    2,
    "Have a Good Day",
    "Short Film",
    "Drama",
    "An unexpected encounter at the lake.",
    1440,
    "Lakeside",
  ],
];
// Older accounts could save a screenplay before a project library existed.
function libraryItems() {
  const stored = read(library, []);
  const saved = samples.filter(
    ([id]) => read(scriptKey(id)) || read("creatorhub:scenes:" + id),
  );
  const recovered = saved
    .filter(([id]) => !stored.some((p) => p.id === id))
    .map(([id, name, type, genre, description, minutes, location]) => ({
      id,
      name,
      type,
      genre,
      description,
      location,
      status: id === 2 ? "Completed" : "In Progress",
      created: new Date(account().created - minutes * 60000).toISOString(),
    }));
  return [
    ...stored.filter(
      (p) =>
        !samples.some(([id, name]) => id === p.id && name === p.name) ||
        saved.some(([id]) => id === p.id),
    ),
    ...recovered,
  ].map((p) =>
    p.image?.startsWith("data:image/jpeg;base64,")
      ? p
      : { ...p, image: undefined },
  );
}
export function projects() {
  return libraryItems()
    .map((p) => ({ ...p, time: script(p.id).updatedAt || p.created }))
    .sort((a, b) => Date.parse(b.time) - Date.parse(a.time));
}
export const findProject = (id) =>
  projects().find((p) => String(p.id) === String(id));
export function create(project) {
  return write(library, [
    { ...project, created: new Date().toISOString() },
    ...libraryItems(),
  ]);
}
export function setProjectImage(id, image) {
  return write(
    library,
    libraryItems().map((p) => (p.id === id ? { ...p, image } : p)),
  );
}
export function ago(time) {
  const m = Math.floor((Date.now() - Date.parse(time)) / 60000);
  return m < 1
    ? "Just now"
    : m < 60
      ? m + "m ago"
      : m < 1440
        ? Math.floor(m / 60) + "h ago"
        : Math.floor(m / 1440) + "d ago";
}
export const initialScenes = (p) => [
  {
    id: "scene-1",
    title: "Scene 1",
    heading: p.location ? "EXT. " + p.location.toUpperCase() + " - DAWN" : "",
    blocks: [
      {
        id: "opening",
        type: "action",
        content:
          p.id === 3
            ? "A narrow path disappears into the pines. Mira stops at the edge of the clearing. Somewhere beyond the trees, a branch snaps."
            : p.id === 4
              ? "A bicycle cuts through the neon reflections on the wet pavement."
              : "",
      },
    ],
  },
];
const starterScenes = [
  {
    id: "scene-1",
    title: "Scene 1",
    heading: "INT. HOUSE - NIGHT",
    blocks: [
      {
        id: "block-1",
        type: "action",
        content:
          "Sathish enters the room slowly. He looks around the empty room.",
      },
      { id: "block-2", type: "character", content: "SATHISH" },
      { id: "block-3", type: "dialogue", content: "Is anyone here?" },
    ],
  },
  {
    id: "scene-2",
    title: "Scene 2",
    heading: "EXT. STREET - NIGHT",
    blocks: [
      {
        id: "block-4",
        type: "action",
        content: "Sathish walks alone through the empty street.",
      },
    ],
  },
];
export function renumber(scenes) {
  return scenes.map((s, i) =>
    s.title === "Scene " + (i + 1) ? s : { ...s, title: "Scene " + (i + 1) },
  );
}
export function newScene() {
  return {
    id: crypto.randomUUID(),
    heading: "",
    blocks: [{ id: crypto.randomUUID(), type: "action", content: "" }],
  };
}
export function loadScenes(project, source = read) {
  const data = source(scriptKey(project.id), {});
  if (project.type === "Web Series") {
    if (data.episodes) return data.scenes;
    if (
      !data.scenes &&
      !source("scenes:" + project.id, []).length &&
      project.id !== 4
    )
      return [];
  }
  const base =
    data.scenes || (project.id <= 2 ? starterScenes : initialScenes(project));
  if (data.unified) return renumber(base);
  const plans = source("creatorhub:scenes:" + project.id, []);
  const merged = base.map((s) => {
    const plan = plans.find((p) => p.id === s.id);
    if (!plan) return s;
    const notes =
      s.heading && s.heading !== plan.heading
        ? "Earlier planning heading — " + plan.heading
        : "";
    return { ...plan, ...s, heading: s.heading || plan.heading, notes };
  });
  for (const plan of plans)
    if (!base.some((s) => s.id === plan.id))
      merged.push({ ...newScene(), ...plan });
  return renumber(merged);
}
export function moveScene(list, from, to) {
  if (
    from < 0 ||
    from >= list.length ||
    to < 0 ||
    to >= list.length ||
    from === to
  )
    return list;
  const next = list.slice();
  next.splice(to, 0, ...next.splice(from, 1));
  return renumber(next);
}
export const locationOf = (s) =>
  s.location || s.heading.replace(/^(INT|EXT)\.?\s*/i, "").split(" - ")[0];
export function cast(scene) {
  return [
    ...new Set(
      [
        ...(scene.characters || []),
        ...scene.blocks
          .filter((b) => b.type === "character")
          .map((b) => b.content),
      ]
        .map((name) => name.trim().toUpperCase())
        .filter(Boolean),
    ),
  ];
}
export function episodesOf(project) {
  if (project?.type !== "Web Series") return [];
  const data = script(project.id);
  if (data.episodes) return data.episodes;
  const rows = loadScenes(project);
  return rows.length
    ? [
        {
          id: "original",
          title: "Original script",
          number: 1,
          activeSceneId: data.activeSceneId || rows[0].id,
        },
      ]
    : [];
}
export function episodeScenes(project, episode, source) {
  const rows = loadScenes(project, source);
  return episode
    ? renumber(rows.filter((s) => (s.episodeId || "original") === episode.id))
    : rows;
}
export function selectedEpisode(project, location) {
  const list = episodesOf(project);
  if (!list.length) return;
  const requested = new URLSearchParams(location.search).get("episode");
  if (requested) return list.find((e) => e.id === requested);
  const scene =
    location.state?.sceneId &&
    loadScenes(project).find((s) => s.id === location.state.sceneId);
  return scene
    ? list.find((e) => e.id === (scene.episodeId || "original"))
    : undefined;
}
export function saveSeries(id, episodes, scenes, reason, activeSceneId) {
  return write(scriptKey(id), {
    unified: true,
    episodes,
    scenes,
    reason,
    activeSceneId: activeSceneId || scenes[0]?.id || "empty",
  });
}
export function record(id, scenes, activeSceneId, reason, episode) {
  const data = script(id);
  if (episode && !data.episodes)
    return saveSeries(
      id,
      [{ ...episode, activeSceneId }],
      scenes.map((s) => ({ ...s, episodeId: episode.id })),
      reason,
      activeSceneId,
    );
  if (!episode && data.episodes)
    return saveSeries(id, data.episodes, scenes, reason, activeSceneId);
  return write(scriptKey(id), {
    unified: true,
    reason,
    scenes,
    activeSceneId,
    episodeId: episode?.id,
  });
}
export function updates(items) {
  return items
    .flatMap((p) => {
      const data = script(p.id);
      const history = data.history?.length
        ? data.history
        : [
            {
              updatedAt: p.time,
              title: data.updatedAt
                ? "Screenplay saved"
                : p.location
                  ? "Scene 1 added"
                  : "Project created",
              heading: data.scenes?.[0]?.heading || p.location,
            },
          ];
      return history.map((e) => ({ ...e, p }));
    })
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
}
