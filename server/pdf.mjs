import { chromium } from "playwright-core";
import { readFileSync, readdirSync } from "node:fs";
import { z } from "zod";
const fontDir = new URL("./fonts/", import.meta.url);
const faces = readdirSync(fontDir)
  .filter((f) => f.endsWith(".woff2"))
  .map((file, i) => ({
    family: "Print" + i,
    source: readFileSync(new URL(file, fontDir), "base64"),
  }));
const fallback = faces.map((f) => f.family).join(",");
const lines = z
  .array(
    z.object({
      x: z.number().min(0).max(80),
      text: z.string().max(1000),
      bold: z.boolean().optional(),
    }),
  )
  .max(54);
const pages = z.array(lines).min(1).max(500);
const field = z.string().trim().max(120);
const coverSchema = z.object({
  title: z.string().trim().min(1),
  writer: field,
  director: field,
  genre: field,
  production: field,
  draft: field,
  date: z.union([z.literal(""), z.iso.date()]),
});
const style = {
  size: z.number().int().min(8).max(28),
  color: z.string().regex(/^#[\da-f]{6}$/i),
  opacity: z.number().int().min(5).max(100),
};
const logoSchema = z
  .string()
  .max(600000)
  .regex(/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]+=*$/);
export const pdfSettings = z.object({
  cover: coverSchema.omit({ title: true }),
  watermark: z
    .object({
      ...style,
      enabled: z.boolean(),
      type: z.enum(["text", "logo"]),
      text: z.string().max(48),
      logo: logoSchema.nullable(),
      tint: z.boolean(),
    })
    .refine(
      (m) => !m.enabled || (m.type === "text" ? !!m.text.trim() : !!m.logo),
    ),
});
const watermarkSchema = z.discriminatedUnion("type", [
  z.object({ ...style, type: z.literal("text"), text: field.min(1).max(48) }),
  z.object({
    ...style,
    type: z.literal("logo"),
    logo: logoSchema,
  }),
]);
let running = false;
export async function exportPdf(req, res) {
  const doc = z
    .object({
      pages,
      episodes: z
        .array(
          z.object({
            start: z.number().int().nonnegative(),
            number: z.number().int().positive().max(9999),
            title: field.min(1),
          }),
        )
        .min(1)
        .max(500)
        .optional(),
      cover: coverSchema.optional(),
      watermark: watermarkSchema.optional(),
    })
    .refine(
      (d) =>
        !d.episodes ||
        (d.cover &&
          d.episodes.every(
            (e, i) =>
              e.start < d.pages.length &&
              (i === 0 ? e.start === 0 : e.start > d.episodes[i - 1].start),
          )),
    )
    .parse(req.body);
  if (running)
    return res
      .status(429)
      .json({ error: "Another export is running. Please retry." });
  running = true;
  let browser;
  try {
    browser = await chromium.launch(
      req.app.locals.browserOptions
        ? await req.app.locals.browserOptions()
        : {
            channel:
              process.env.PDF_BROWSER === "chromium"
                ? undefined
                : process.env.PDF_BROWSER || "msedge",
            timeout: 15000,
          },
    );
    const page = await browser.newPage();
    await page.setContent(
      `<style>
        ${faces.map(({ family, source }) => "@font-face{font-family:" + family + ";src:url(data:font/woff2;base64," + source + ") format('woff2')}").join("")}
        @page{size:letter;margin:0}
        body{margin:0;-webkit-print-color-adjust:exact}
        section{position:relative;break-after:page;width:8.5in;height:11in;overflow:hidden;font:12pt/12pt "Courier New",${fallback},monospace;white-space:pre}
        section:last-child{break-after:auto}
        div{position:absolute}
        article{position:absolute;inset:1in 1in 2.2in;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:22pt;white-space:normal;overflow-wrap:anywhere;line-height:1.35}
        article>*{max-width:100%}
        h1{margin:0;font-size:23pt;line-height:1.2;text-transform:uppercase}
        small{display:block;font:10pt/1.6 "Courier New",monospace;color:#555}
        aside{position:absolute;bottom:1.15in;left:1in;right:1in;line-height:1.4;white-space:normal;overflow-wrap:anywhere}
        footer{position:absolute;bottom:.23in;right:.55in;height:.5in;max-width:3.5in;display:flex;align-items:center;font-weight:bold;line-height:1;white-space:nowrap}
        footer img{max-height:100%;max-width:3.5in;object-fit:contain}
      </style>`,
    );
    await page.evaluate(async ({ pages, cover, watermark, episodes }) => {
      await Promise.all(Array.from(document.fonts, (face) => face.load()));
      await document.fonts.ready;
      let logo;
      if (watermark?.type === "logo") {
        logo = new Image();
        logo.src = watermark.logo;
        await logo.decode();
      }
      function add(parent, tag, text = "") {
        const node = document.createElement(tag);
        node.textContent = text;
        parent.append(node);
        return node;
      }
      function newSheet() {
        const sheet = add(document.body, "section");
        if (watermark) {
          const mark = add(sheet, "footer");
          mark.style.opacity = String(watermark.opacity / 100);
          if (logo) {
            const img = logo.cloneNode();
            img.style.height = watermark.size + "pt";
            mark.append(img);
          } else {
            mark.style.color = watermark.color;
            mark.textContent = watermark.text;
            mark.style.fontSize = watermark.size + "pt";
            if (mark.scrollWidth > mark.clientWidth)
              mark.style.fontSize =
                (watermark.size * mark.clientWidth) / mark.scrollWidth + "pt";
          }
        }
        return sheet;
      }
      function addCover(episode) {
        const sheet = newSheet();
        const credits = add(sheet, "article");
        add(credits, "h1", cover.title);
        if (episode) {
          const subtitle = add(credits, "strong");
          add(subtitle, "small", "EPISODE " + episode.number);
          subtitle.append(episode.title);
        }
        for (const [label, value] of [
          ["Written by", cover.writer],
          ["Directed by", cover.director],
          ["Genre", cover.genre],
          ["Production", cover.production],
        ]) {
          if (!value) continue;
          const line = add(credits, "span");
          add(line, "small", label);
          line.append(value);
        }
        const details = add(sheet, "aside");
        if (cover.draft) add(details, "strong", cover.draft);
        if (cover.date)
          add(
            details,
            "time",
            new Date(cover.date).toLocaleDateString("en-GB", {
              day: "numeric",
              month: "long",
              year: "numeric",
              timeZone: "UTC",
            }),
          ).style.display = "block";
        // Keep long credits above the draft and date, even for unbroken names.
        credits.style.bottom =
          sheet.clientHeight - details.offsetTop + 22 + "px";
        const items = [...credits.children];
        const height = () =>
          items.reduce((sum, node) => sum + node.offsetHeight, 0) +
          (items.length - 1) * parseFloat(getComputedStyle(credits).gap);
        if (height() > credits.clientHeight) {
          credits.style.gap = "9pt";
          items[0].style.fontSize = "18pt";
          for (let pt = 11; pt >= 7 && height() > credits.clientHeight; pt--)
            credits.style.fontSize = pt + "pt";
        }
      }
      if (cover && !episodes) addCover();
      const starts = new Map(episodes?.map((e) => [e.start, e]));
      let offset = 0;
      pages.forEach((rows, index) => {
        if (starts.has(index)) {
          addCover(starts.get(index));
          offset = index;
        }
        const i = index - offset;
        const sheet = newSheet();
        function place(text, left, top, bold) {
          const el = document.createElement("div");
          el.textContent = text;
          if (/[^\u0000-\u024f\u2000-\u206f]/u.test(text))
            el.style.fontSize = "10pt";
          Object.assign(el.style, {
            left: left + "in",
            top: top + "in",
            fontWeight: bold ? "bold" : "normal",
          });
          el.style.unicodeBidi = "plaintext";
          sheet.append(el);
        }
        if (i) place(i + 1 + ".", 7.15, 0.5);
        rows.forEach((row, n) =>
          place(row.text, row.x / 10, 1 + n / 6, row.bold),
        );
      });
      // Keep wide shaped glyphs inside the screenplay margin.
      const fits = Array.from(
        document.querySelectorAll("section>div"),
        (el) => [
          el,
          (7.5 * 96 - el.offsetLeft) / el.getBoundingClientRect().width,
        ],
      );
      for (const [el, ratio] of fits)
        if (ratio > 0 && ratio < 1) {
          el.style.transformOrigin = "left center";
          el.style.transform = "scaleX(" + ratio + ")";
        }
    }, doc);
    const buffer = await page.pdf({
      preferCSSPageSize: true,
      printBackground: true,
    });
    res.type("application/pdf").send(buffer);
  } catch {
    res.status(503).json({
      error: "PDF export unavailable. Use Print and choose Save as PDF.",
    });
  } finally {
    running = false;
    await browser?.close();
  }
}
