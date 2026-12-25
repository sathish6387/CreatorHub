const key = (value) =>
  value.trim().normalize().toUpperCase().replace(/\s+/g, " ");
const clean = (value) => value.trim().slice(0, 120);
const cue = (value) =>
  clean(value.replace(/\s*\((?:V\.?O\.?|O\.?S\.?|CONT['’]?D|OFF)\)\s*$/i, ""));
const valid = (value) =>
  value &&
  value.length <= 120 &&
  !/^(?:LOCATION|INT\.?|EXT\.?|SCENE\s*\d+|EPISODE\s*\d+)$/i.test(value);

// Rebuild only untouched rows. Keep IDs for assignments, manual edits and scheduled people.
export function breakdown(saved, scenes) {
  const data = { ...saved };
  const assigned = new Set((saved.days || []).flatMap((day) => day.people));
  const retained = new Set(
    saved.cast
      .filter((a) => !a.automatic || assigned.has(a.id))
      .flatMap((a) => a.characterIds),
  );
  const hidden = new Set(saved.dismissed);
  const previous = new Map();
  for (const group of ["characters", "locations", "cast", "crew"]) {
    data[group] = saved[group]
      .map((row) =>
        row.automatic
          ? { ...row, ...(row.sceneIds ? { sceneIds: [] } : {}) }
          : row,
      )
      .filter((row) => {
        if (row.source) previous.set(row.source, row);
        return !row.automatic || assigned.has(row.id) || retained.has(row.id);
      });
  }
  function create(group, token, values) {
    const source = group + ":" + key(token);
    if (hidden.has(source)) return;
    const old = previous.get(source);
    if (old && data[group].includes(old)) return old;
    const row = {
      id: old?.id || crypto.randomUUID(),
      source,
      automatic: true,
      notes: "",
      ...values,
    };
    data[group].push(row);
    previous.set(source, row);
    return row;
  }
  const characters = new Map(),
    actors = new Map(),
    jobs = new Map();
  function link(group, raw, scene) {
    const name = group === "characters" ? key(raw) : raw.trim();
    if (!valid(name)) return;
    const row =
      data[group].find((r) => key(r.name) === key(name)) ||
      create(group, name, {
        name,
        sceneIds: [],
        ...(group === "locations" ? { address: "" } : { appearance: "" }),
      });
    if (!row) return;
    if (row.automatic && !row.sceneIds.includes(scene.id)) {
      row.sceneIds.push(scene.id);
    }
    if (group === "characters") characters.set(key(name), row);
  }
  function job(department, role, name = "") {
    if (!jobs.has(key(role)) || name)
      jobs.set(key(role), { department, role, name });
  }
  for (const scene of scenes) {
    const heading = scene.heading?.trim() || "";
    const slug = heading.match(
      /^(?:INT\.?\/EXT|EXT\.?\/INT|INT|EXT|I\/E|உள்|வெளி)(?:\.|\s)\s*(.+)/i,
    );
    const location =
      scene.location?.trim() ||
      slug?.[1] ||
      (/\s[-–—]\s(?:DAY|NIGHT|DAWN|DUSK|MORNING|EVENING|பகல்|இரவு)$/i.test(
        heading,
      )
        ? heading
        : "");
    link("locations", location.split(/\s+[-–—]\s+/)[0], scene);
    for (const name of scene.characters || [])
      link("characters", cue(name), scene);
    for (const block of scene.blocks) {
      if (block.type === "character")
        link("characters", cue(block.content), scene);
      if (!block.content.trim()) continue;
      if (block.type === "dialogue" || /SFX:|SOUND:|சத்தம்/i.test(block.content))
        job("Sound", "Sound recordist");
      if (block.type !== "action") continue;
      for (const line of block.content.split("\n")) {
        const credit = line
          .trim()
          .match(/^(?:CAST|நடிகர்)\s*:\s*(.+?)\s+(?:[-–—]|as)\s+(.+)$/i);
        if (credit) {
          const name = clean(credit[1]),
            part = cue(credit[2]);
          link("characters", part, scene);
          actors.set(key(part), name);
        }
        const crew = line
          .trim()
          .match(/^(?:CREW|குழு)\s*:\s*(.+?)\s+[-–—]\s+(.+?)\s+[-–—]\s+(.+)$/i);
        if (crew) job(clean(crew[1]), clean(crew[2]), clean(crew[3]));
        const creditLine = line
          .trim()
          .match(
            /^(Director|Directed by|AD|Assistant Director|DOP|Cinematographer|இயக்குநர்|ஒளிப்பதிவு)\s*:\s*(.+)$/i,
          );
        if (creditLine) {
          const camera = /DOP|Cinematographer|ஒளிப்பதிவு/i.test(creditLine[1]);
          job(
            camera ? "Camera" : "Direction",
            camera
              ? "Cinematographer"
              : /^(AD|Assistant Director)$/i.test(creditLine[1])
                ? "Assistant Director"
                : "Director",
            clean(creditLine[2]),
          );
        }
      }
    }
    if (heading || scene.blocks.some((b) => b.content.trim())) {
      job("Direction", "Director");
      job("Direction", "Assistant Director");
      job("Camera", "Cinematographer");
    }
    if (location) job("Locations", "Location manager");
    if (/NIGHT|இரவு/i.test(heading)) job("Lighting", "Gaffer");
  }
  for (const [part, character] of characters) {
    if (data.cast.some((a) => a.characterIds.includes(character.id))) continue;
    const actor = actors.get(part);
    const existing = actor && data.cast.find((a) => key(a.name) === key(actor));
    if (existing) {
      if (existing.automatic)
        existing.characterIds = [...existing.characterIds, character.id];
      continue;
    }
    create("cast", part, {
      name:
        actor && !hidden.has("former:cast:" + key(actor))
          ? actor
          : clean("Uncast · " + character.name),
      characterIds: [character.id],
      phone: "",
      email: "",
    });
  }
  for (const { department, role, name } of jobs.values()) {
    if (!data.crew.some((r) => key(r.role) === key(role)))
      create("crew", role, {
        department,
        role,
        name:
          name &&
          !(
            /^(AD|Assistant Director)$/i.test(role) &&
            hidden.has("former:crew:" + key(name))
          )
            ? name
            : clean("Open · " + role),
        phone: "",
        email: "",
      });
  }
  return data;
}
