import { useEffect, useRef, useState } from "react";
import {
  FiX,
  FiDownload,
  FiChevronLeft,
  FiChevronRight,
  FiEye,
  FiUpload,
  FiEdit2,
  FiZoomIn,
  FiZoomOut,
} from "react-icons/fi";
import { generatePdf, savePdf } from "./pagination";
import { getData, write } from "../api";
import "./script-export.css";

const fields = {
  title: "Project title",
  writer: "Written by",
  director: "Directed by",
  genre: "Genre",
  production: "Production name",
  draft: "Draft version",
  date: "Date",
};

async function readLogo(file) {
  if (
    !["image/png", "image/jpeg", "image/webp"].includes(file.type) ||
    file.size > 10 * 1024 * 1024
  )
    throw new Error("Choose a PNG, JPG or WebP up to 10 MB.");
  const image = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  const ratio = Math.min(1, 720 / image.width, 140 / image.height);
  canvas.width = Math.max(1, Math.round(image.width * ratio));
  canvas.height = Math.max(1, Math.round(image.height * ratio));
  canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  return canvas.toDataURL();
}

async function logoData(src, tint) {
  if (!tint) return src;
  const original = new Image();
  original.src = src;
  await original.decode();
  const canvas = document.createElement("canvas");
  canvas.width = original.naturalWidth;
  canvas.height = original.naturalHeight;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(original, 0, 0);
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
  // Preserve transparent silhouettes and shading on opaque artwork.
  const transparent = pixels.data.some((v, i) => i % 4 === 3 && v < 255);
  if (!transparent) {
    for (let i = 0; i < pixels.data.length; i += 4) {
      pixels.data[i + 3] =
        255 - Math.min(pixels.data[i], pixels.data[i + 1], pixels.data[i + 2]);
    }
    ctx.putImageData(pixels, 0, 0);
  }
  ctx.globalCompositeOperation = "source-in";
  ctx.fillStyle = tint;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  return canvas.toDataURL();
}

function Preview({ pdf, number, onError }) {
  const canvas = useRef(null);
  useEffect(() => {
    let active = true,
      task;
    const el = canvas.current;
    pdf
      .getPage(number)
      .then((page) => {
        if (!active) return;
        const viewport = page.getViewport({ scale: 2 });
        el.width = viewport.width;
        el.height = viewport.height;
        task = page.render({ canvasContext: el.getContext("2d"), viewport });
        return task.promise;
      })
      .catch(() => {
        if (active)
          onError("Could not render this page. Edit the details and retry.");
      });
    return () => {
      active = false;
      task?.cancel();
    };
  }, [pdf, number, onError]);
  return <canvas ref={canvas} aria-label={"PDF preview page " + number} />;
}

export default function ScriptExport({
  open,
  close,
  project,
  pages,
  episodes,
}) {
  const key = "pdf:" + project.id;
  const saved = getData(key, null);
  const mark = saved?.watermark;
  const modal = useRef(null),
    loading = useRef(null),
    abort = useRef(null);
  const [details, setDetails] = useState(
    () =>
      saved?.cover ?? {
        writer: "",
        director: "",
        genre: project.genre || "",
        production: "",
        draft: "First draft",
        date: new Date(Date.now() - new Date().getTimezoneOffset() * 60000)
          .toISOString()
          .slice(0, 10),
      },
  );
  const cover = { ...details, title: project.name };
  const label =
    episodes?.length === 1
      ? "Episode " + episodes[0].number + " · " + episodes[0].title
      : episodes
        ? episodes.length + " episodes"
        : "";
  const [enabled, toggle] = useState(mark?.enabled ?? false),
    [type, setType] = useState(mark?.type ?? "text"),
    [text, setText] = useState(mark?.text ?? "Confidential");
  const [zoomed, setZoomed] = useState(false);
  const [color, setColor] = useState(mark?.color ?? "#454545"),
    [size, setSize] = useState(mark?.size ?? 14),
    [opacity, setOpacity] = useState(mark?.opacity ?? 40);
  const [logo, setLogo] = useState(mark?.logo ?? null),
    [tint, setTint] = useState(mark?.tint ?? false);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [preview, setPreview] = useState(null),
    [number, setNumber] = useState(1);
  const chapter = episodes
    ?.map((e, i) => ({ ...e, cover: e.start + i + 1 }))
    .findLast((e) => e.cover <= number);
  const pageLabel = chapter
    ? "Ep. " +
      chapter.number +
      " · " +
      (number === chapter.cover
        ? "Cover"
        : "Script " + (number - chapter.cover))
    : number === 1
      ? "Cover"
      : "Script " + (number - 1);
  useEffect(() => {
    if (!open) return;
    const dialog = modal.current;
    dialog.showModal();
    return () => {
      dialog.close();
      abort.current?.abort();
      loading.current?.destroy();
    };
  }, [open]);
  function edit() {
    abort.current?.abort();
    loading.current?.destroy();
    loading.current = null;
    setPreview(null);
    setError("");
    setBusy(false);
    setNumber(1);
    setZoomed(false);
  }
  function dismiss() {
    edit();
    close();
  }
  async function upload(e) {
    const file = e.target.files[0];
    if (!file) return;
    e.target.value = "";
    setBusy(true);
    setError("");
    try {
      setLogo(await readLogo(file));
    } catch {
      setError("Choose a readable PNG, JPG or WebP up to 10 MB.");
    } finally {
      setBusy(false);
    }
  }
  async function generate(e) {
    e.preventDefault();
    if (busy) return;
    if (enabled && (type === "text" ? !text.trim() : !logo))
      return setError(
        type === "text" ? "Enter watermark text." : "Upload a watermark logo.",
      );
    const controller = new AbortController();
    abort.current = controller;
    setError("");
    setBusy(true);
    try {
      const settings = {
        cover: details,
        watermark: { size, color, opacity, enabled, type, text, logo, tint },
      };
      if (JSON.stringify(settings) !== JSON.stringify(saved))
        await write(key, settings);
      if (controller.signal.aborted) return;
      const watermark = enabled
        ? {
            type,
            color,
            size,
            opacity,
            ...(type === "text"
              ? { text }
              : { logo: await logoData(logo, tint ? color : null) }),
          }
        : undefined;
      const [blob, reader, worker] = await Promise.all([
        generatePdf(
          { projectId: Number(project.id), cover, pages, watermark, episodes },
          controller.signal,
        ),
        import("pdfjs-dist"),
        import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
      ]);
      const data = await blob.arrayBuffer();
      if (controller.signal.aborted) return;
      reader.GlobalWorkerOptions.workerSrc = worker.default;
      loading.current = reader.getDocument({ data, isEvalSupported: false });
      const pdf = await loading.current.promise;
      if (!controller.signal.aborted) setPreview({ blob, pdf });
    } catch (err) {
      if (!controller.signal.aborted)
        setError(err.message || "Could not load the PDF. Try again.");
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  if (!open) return null;
  return (
    <dialog
      className={"script-export" + (preview ? " reviewing" : "")}
      ref={modal}
      aria-labelledby="export-heading"
      onCancel={(e) => {
        e.preventDefault();
        dismiss();
      }}
    >
      <header>
        <div>
          <h2 id="export-heading">
            {preview ? "PDF preview" : "Export screenplay"}
          </h2>
          <p>
            {label ||
              (preview
                ? cover.title
                : "US Letter · Cover + " +
                  pages.length +
                  " script page" +
                  (pages.length === 1 ? "" : "s"))}
          </p>
        </div>
        <button aria-label="Close export" onClick={dismiss}>
          <FiX />
        </button>
      </header>
      {preview ? (
        <div className="proof">
          <nav aria-label="PDF pages">
            <button
              aria-label="Previous page"
              disabled={number === 1}
              onClick={() => setNumber(number - 1)}
            >
              <FiChevronLeft />
            </button>
            <span aria-live="polite">
              {pageLabel} · {number} / {preview.pdf.numPages}
            </span>
            <button
              aria-label="Next page"
              disabled={number === preview.pdf.numPages}
              onClick={() => setNumber(number + 1)}
            >
              <FiChevronRight />
            </button>
            <button
              aria-label={zoomed ? "Fit page" : "Zoom in"}
              title={zoomed ? "Fit page" : "Zoom in"}
              onClick={() => setZoomed(!zoomed)}
            >
              {zoomed ? <FiZoomOut /> : <FiZoomIn />}
            </button>
          </nav>
          <div className={zoomed ? "paper enlarged" : "paper"} key={number}>
            <Preview pdf={preview.pdf} number={number} onError={setError} />
          </div>
        </div>
      ) : (
        <form id="export-form" onSubmit={generate}>
          <fieldset disabled={busy}>
            <legend>Cover page</legend>
            <p className="export-note">
              Previewing saves these settings for this project.
            </p>
            <div className="export-fields">
              {Object.entries(fields).map(([key, label]) => (
                <label key={key}>
                  {label}
                  <input
                    type={key === "date" ? "date" : "text"}
                    readOnly={key === "title"}
                    maxLength={120}
                    value={cover[key]}
                    onChange={(e) =>
                      setDetails({ ...details, [key]: e.target.value })
                    }
                  />
                </label>
              ))}
            </div>
            <label className="mark-toggle">
              <span>
                Watermark<small>Bottom right of every page</small>
              </span>
              <input
                type="checkbox"
                role="switch"
                aria-label="Watermark"
                checked={enabled}
                onChange={(e) => toggle(e.target.checked)}
              />
            </label>
            {enabled && (
              <div className="mark-options">
                <div className="mark-types">
                  {["text", "logo"].map((t) => (
                    <button
                      key={t}
                      type="button"
                      aria-pressed={type === t}
                      onClick={() => {
                        setType(t);
                        setError("");
                      }}
                    >
                      {t === "logo" ? "Logo" : "Text"}
                    </button>
                  ))}
                </div>
                {type === "text" ? (
                  <label>
                    Watermark text
                    <input
                      type="text"
                      required
                      maxLength={48}
                      value={text}
                      onChange={(e) => setText(e.target.value)}
                    />
                  </label>
                ) : (
                  <label className="logo-file">
                    {logo ? (
                      <img alt="Selected logo" src={logo} />
                    ) : (
                      <FiUpload />
                    )}
                    {logo ? "Replace logo" : "Upload logo"}
                    <input
                      aria-label="Upload logo"
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={upload}
                    />
                  </label>
                )}
                <div className="mark-style">
                  <label>
                    Size · {size} pt
                    <input
                      type="range"
                      aria-label="Watermark size"
                      min={8}
                      max={28}
                      value={size}
                      onChange={(e) => setSize(+e.target.value)}
                    />
                  </label>
                  <label>
                    Opacity · {opacity}%
                    <input
                      type="range"
                      aria-label="Watermark opacity"
                      min={5}
                      max={100}
                      value={opacity}
                      onChange={(e) => setOpacity(+e.target.value)}
                    />
                  </label>
                  <label>
                    Colour
                    <input
                      type="color"
                      value={color}
                      onChange={(e) => {
                        setColor(e.target.value);
                        setTint(true);
                      }}
                    />
                  </label>
                </div>
                {type === "logo" && (
                  <label className="tint">
                    <input
                      type="checkbox"
                      checked={tint}
                      onChange={(e) => setTint(e.target.checked)}
                    />
                    Apply colour to logo
                  </label>
                )}
              </div>
            )}
          </fieldset>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
      <footer>
        {preview ? (
          <>
            <button onClick={edit}>
              <FiEdit2 />
              Edit details
            </button>
            <button
              className="primary"
              disabled={!!error}
              onClick={() => {
                savePdf(
                  preview.blob,
                  cover.title.trim() + (label ? " - " + label : ""),
                );
                dismiss();
              }}
            >
              <FiDownload />
              Download PDF
            </button>
          </>
        ) : (
          <>
            <button onClick={dismiss}>Cancel</button>
            <button className="primary" form="export-form" disabled={busy}>
              <FiEye />
              {busy ? "Preparing…" : "Preview PDF"}
            </button>
          </>
        )}
      </footer>
    </dialog>
  );
}
