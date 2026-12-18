import { chromium } from "playwright-core";
import { z } from "zod";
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
let running = false;
export async function exportPdf(req, res) {
  const doc = pages.parse(req.body.pages);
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
      '<style>@page{size:letter;margin:0}body{margin:0}section{position:relative;break-after:page;height:11in;font:12pt/12pt "Courier New",monospace;white-space:pre}section:last-child{break-after:auto}div{position:absolute}</style>',
    );
    await page.evaluate((pages) => {
      pages.forEach((rows, i) => {
        const sheet = document.createElement("section");
        document.body.append(sheet);
        function place(text, left, top, bold) {
          const el = document.createElement("div");
          el.textContent = text;
          Object.assign(el.style, {
            left: left + "in",
            top: top + "in",
            fontWeight: bold ? "bold" : "normal",
          });
          sheet.append(el);
        }
        if (i) place(i + 1 + ".", 7.15, 0.5);
        rows.forEach((row, n) =>
          place(row.text, row.x / 10, 1 + n / 6, row.bold),
        );
      });
    }, doc);
    const buffer = await page.pdf({ preferCSSPageSize: true });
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
