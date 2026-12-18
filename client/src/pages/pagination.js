import { sharedBase } from "../api.js";
const widths = {
  action: 60,
  character: 35,
  dialogue: 35,
  parenthetical: 25,
  transition: 60,
  heading: 60,
};
const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
export function wrap(text, width) {
  return text.split("\n").flatMap((line) => {
    const chars = Array.from(segmenter.segment(line), (item) => item.segment);
    const out = [];
    let start = 0;
    while (chars.length - start > width) {
      let end = start + width;
      while (end > start && chars[end] !== " ") end--;
      if (end === start) end = start + width;
      out.push(chars.slice(start, end).join(""));
      start = end + (chars[end] === " " ? 1 : 0);
    }
    out.push(chars.slice(start).join(""));
    return out;
  });
}
export function paginate(scenes) {
  const pages = [[]];
  let page = pages[0];
  function next() {
    page = [];
    pages.push(page);
  }
  for (const [index, scene] of scenes.entries()) {
    let speaker = "";
    const parts = [
      { type: "heading", content: scene.heading },
      ...scene.blocks,
    ];
    for (const part of parts) {
      const type = part.type;
      let content = part.content.trim();
      if (!content) continue;
      if (["heading", "transition", "character"].includes(type))
        content = content.toUpperCase();
      if (type === "parenthetical" && !content.startsWith("("))
        content = "(" + content + ")";
      if (type === "character") speaker = content;
      if (type === "action" || type === "transition") speaker = "";
      const lines = wrap(content, widths[type]);
      const gap = ["dialogue", "parenthetical"].includes(type) ? 0 : 1;
      const keep = ["heading", "character"].includes(type)
        ? 3
        : type === "parenthetical"
          ? 2
          : 0;
      if (page.length + gap + Math.min(lines.length, 2) + keep > 54) next();
      if (page.length && gap) page.push({ x: 15, text: "" });
      for (const [n, line] of lines.entries()) {
        if (
          page.length === 54 ||
          (type === "dialogue" &&
            speaker &&
            page.length === 53 &&
            n < lines.length - 1)
        ) {
          if (type === "dialogue" && speaker) {
            if (page.length < 54) page.push({ x: 35, text: "(MORE)" });
            next();
            page.push({ x: 37, text: speaker.slice(0, 26) + " (CONT'D)" });
          } else next();
        }
        const numbered = type === "heading" && n === 0;
        const x = numbered
          ? 9
          : type === "character"
            ? 37
            : type === "dialogue"
              ? 25
              : type === "parenthetical"
                ? 30
                : type === "transition"
                  ? 75 - Array.from(line).length
                  : 15;
        page.push({
          x: Math.max(0, x),
          text: numbered ? String(index + 1).padEnd(6) + line : line,
          bold: type === "heading",
        });
      }
    }
  }
  return pages;
}
export async function generatePdf(options, signal) {
  const response = await fetch("/api/pdf", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-CreatorHub": "1",
      ...(sharedBase && options.cover
        ? { "X-Project-Access": sharedBase.slice(8) }
        : {}),
    },
    body: JSON.stringify(options),
    signal,
  });
  if (!response.ok)
    throw new Error(
      (await response.json().catch(() => null))?.error ||
        "Export failed. Try a smaller logo or script.",
    );
  return response.blob();
}
export async function downloadPdf(pages, name) {
  savePdf(await generatePdf({ pages }), name);
}
export function savePdf(blob, name) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = name.replace(/[^\p{L}\p{N} ._-]/gu, "_") + ".pdf";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
