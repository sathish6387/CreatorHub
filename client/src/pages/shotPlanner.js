// The planner runs entirely in the browser. Shots use the existing prep format.
const sentences = new Intl.Segmenter(undefined, { granularity: "sentence" });
const compact = (text) => text.trim().replace(/\s+/g, " ");
const matchKey = (sceneId, text) =>
  JSON.stringify([sceneId, compact(text).toLowerCase()]);
const encoder = new TextEncoder();

function framing(action, first) {
  if (
    /\b(notices?|sees?|glances?|looks?|stares?|turns? around|reacts?|smiles?|cries|whispers?)\b/i.test(
      action,
    )
  )
    return ["Close-up", "Slow push in", "85 mm"];
  if (
    /\b(hands?|fingers?|keys?|photograph|letter|phone|screen|clock|opens?|picks? up|grabs?|reads?)\b/i.test(
      action,
    )
  )
    return ["Insert", "Static", "85 mm"];
  if (
    /\b(walks?|runs?|enters?|crosses?|drives?|rushes?|follows?|leaves?|rides?|steps?|chases?)\b/i.test(
      action,
    )
  )
    return [first ? "Wide shot" : "Medium wide", "Tracking", "35 mm"];
  return first
    ? ["Wide shot", "Static", "24 mm"]
    : ["Medium shot", "Static", "50 mm"];
}

function actionBeats(text) {
  const beats = [];
  for (const line of text.split(/\n+/)) {
    for (const { segment } of sentences.segment(line)) {
      // Keep noun lists intact. Split joined actions only at a new visual verb.
      const parts = segment.split(
        /\s*;\s*|(?:,\s*(?:(?:and|then)\s+)?|\s+(?:and|then)\s+)(?=(?:notices|turns|opens|walks|runs|enters|leaves|picks up|looks|grabs|stops|sees|reads|closes)\b)/i,
      );
      for (const part of parts.map(compact).filter(Boolean)) beats.push(part);
    }
  }
  return beats;
}

function sceneShots(scene) {
  const result = [];
  function add(description, [angle, movement, lens]) {
    const text = compact(description);
    if (!text) return;
    result.push({
      sceneId: scene.id,
      description: text.length > 1500 ? text.slice(0, 1497) + "…" : text,
      angle,
      movement,
      lens,
      done: false,
    });
  }
  const heading = compact(scene.heading || "");
  if (heading) add(heading, ["Establishing wide", "Static", "24 mm"]);
  let speaker = "",
    direction = "",
    previous = "";
  for (const block of scene.blocks || []) {
    const text = compact(block.content);
    if (!text) continue;
    switch (block.type) {
      case "action":
        for (const beat of actionBeats(block.content))
          add(beat, framing(beat, result.length === 0));
        speaker = direction = previous = "";
        break;
      case "character":
        speaker = text;
        direction = "";
        break;
      case "parenthetical":
        direction = text.startsWith("(") ? text : "(" + text + ")";
        break;
      case "dialogue": {
        const reverse = previous && speaker && previous !== speaker;
        const cue = [speaker, direction].filter(Boolean).join(" ");
        const dialogue = text.length > 180 ? text.slice(0, 177) + "…" : text;
        const setup = /whisper|quietly|tearful/i.test(direction)
          ? ["Close-up", "Static", "85 mm"]
          : reverse
            ? ["Over the shoulder", "Static", "50 mm"]
            : ["Medium close-up", "Static", "50 mm"];
        add((cue ? cue + " · " : "") + "“" + dialogue + "”", setup);
        previous = speaker;
        direction = "";
        break;
      }
      case "transition":
        speaker = direction = previous = "";
        break;
    }
  }
  return result;
}

export async function planShots(scenes, existing) {
  const existingIds = new Set(existing.map((shot) => shot.id));
  const matches = new Map();
  for (const shot of existing) {
    const key = matchKey(shot.sceneId, shot.description);
    if (!matches.has(key)) matches.set(key, []);
    matches.get(key).push(shot.id);
  }
  const counts = new Map();
  const proposals = scenes.flatMap(sceneShots);
  // Stable IDs survive drawing, editing captions and reordering. Repeated beats
  // in a scene still represent distinct shots.
  const planned = await Promise.all(
    proposals.map(async (shot) => {
      const key = matchKey(shot.sceneId, shot.description);
      const occurrence = counts.get(key) || 0;
      counts.set(key, occurrence + 1);
      const digest = await crypto.subtle.digest(
        "SHA-256",
        encoder.encode(key + ":" + occurrence),
      );
      const id =
        "plan-" +
        Array.from(new Uint8Array(digest).slice(0, 16), (n) =>
          n.toString(16).padStart(2, "0"),
        ).join("");
      return { ...shot, id };
    }),
  );
  const reserved = new Set(planned.map((s) => s.id));
  for (const [key, ids] of matches)
    matches.set(
      key,
      ids.filter((id) => !reserved.has(id)),
    );
  return planned.map((shot) => {
    const anchor = existingIds.has(shot.id)
      ? shot.id
      : matches.get(matchKey(shot.sceneId, shot.description))?.shift();
    return { shot, anchor };
  });
}

// Insert skipped beats before the next matching shot without reordering existing artwork.
export function mergeShots(existing, plan, selected) {
  const before = new Map(),
    pending = new Map();
  for (const { shot, anchor } of plan) {
    if (!pending.has(shot.sceneId)) pending.set(shot.sceneId, []);
    if (anchor) {
      before.set(anchor, pending.get(shot.sceneId));
      pending.set(shot.sceneId, []);
    } else if (selected.has(shot.id)) pending.get(shot.sceneId).push(shot);
  }
  return [
    ...existing.flatMap((shot) => [...(before.get(shot.id) || []), shot]),
    ...[...pending.values()].flat(),
  ];
}
