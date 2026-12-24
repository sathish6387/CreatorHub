import { useEffect, useRef, useState } from "react";
import { FiX, FiCheck, FiZap } from "react-icons/fi";
import { request } from "../api";

// Keep generated art compatible with the manual drawing editor and prep limits.
async function prepareFrame(src) {
  const input = new Image();
  input.src = src;
  await input.decode();
  const canvas = document.createElement("canvas");
  canvas.width = 960;
  canvas.height = 540;
  const scale = Math.max(
    canvas.width / input.naturalWidth,
    canvas.height / input.naturalHeight,
  );
  const w = input.naturalWidth * scale,
    h = input.naturalHeight * scale;
  canvas.getContext("2d").drawImage(input, (960 - w) / 2, (540 - h) / 2, w, h);
  for (const quality of [0.82, 0.65, 0.48, 0.3]) {
    const frame = canvas.toDataURL("image/jpeg", quality);
    if (frame.length <= 180000) return frame;
  }
  throw new Error("Image too detailed for the storyboard. Try another style.");
}

export default function GenerateFrames({
  items,
  projectId,
  episodeId,
  save,
  close,
}) {
  const dialog = useRef(null),
    controller = useRef(null);
  const [style, setStyle] = useState("pencil"),
    [direction, setDirection] = useState("");
  const [results, setResults] = useState([]),
    [running, setRunning] = useState(false),
    [saving, setSaving] = useState(false),
    [error, setError] = useState("");
  const replacing = items.length === 1 && !!items[0].shot.image;
  const chosen = results.filter((r) => r.keep);
  useEffect(() => {
    const el = dialog.current;
    el.showModal();
    return () => {
      controller.current?.abort();
      el.close();
    };
  }, []);
  async function generate() {
    const batch = new AbortController();
    controller.current = batch;
    setRunning(true);
    setError("");
    try {
      for (const { shot, label } of items.slice(results.length)) {
        if (batch.signal.aborted) break;
        const response = await request(
          "projects/" + projectId + "/storyboard",
          "POST",
          { shotId: shot.id, episodeId, style, direction },
          batch.signal,
        );
        const image = await prepareFrame(response.image);
        if (batch.signal.aborted) break;
        setResults((prev) => [...prev, { shot, label, image, keep: true }]);
      }
    } catch (e) {
      if (!batch.signal.aborted) setError(e.message);
    } finally {
      setRunning(false);
    }
  }
  async function apply() {
    setSaving(true);
    setError("");
    try {
      await save(new Map(chosen.map((r) => [r.shot.id, r.image])));
      close();
    } catch (e) {
      setError(e.message);
      setSaving(false);
    }
  }
  function dismiss() {
    if (saving) return;
    if (
      (results.length || running) &&
      !window.confirm(
        "Discard unsaved drawings? Requests already sent may use credits.",
      )
    )
      return;
    controller.current?.abort();
    close();
  }
  return (
    <dialog
      className="prep-dialog ai-frames"
      aria-labelledby="ai-title"
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault();
        dismiss();
      }}
    >
      <header>
        <h2 id="ai-title">Generate drawings</h2>
        <button
          disabled={saving}
          aria-label="Close AI drawings"
          onClick={dismiss}
        >
          <FiX />
        </button>
      </header>
      <div className="ai-body">
        {!results.length && (
          <>
            <p>
              {replacing
                ? "Preview a new drawing before replacing this frame."
                : items.length === 1
                  ? "Preview a drawing for this shot."
                  : "Generate " +
                    items.length +
                    " empty frames in story order. Existing drawings are skipped."}
            </p>
            <fieldset disabled={running}>
              <label className="prep-field">
                Drawing style
                <select
                  value={style}
                  onChange={(e) => setStyle(e.target.value)}
                >
                  <option value="pencil">Graphite pencil</option>
                  <option value="ink">Black ink</option>
                  <option value="color">Cinematic colour</option>
                </select>
              </label>
              <label className="prep-field">
                Visual direction (optional)
                <textarea
                  placeholder="Character appearance, lighting or mood"
                  maxLength={400}
                  value={direction}
                  onChange={(e) => setDirection(e.target.value)}
                />
              </label>
            </fieldset>
            <div className="ai-shots">
              {items.map(({ shot, label }) => (
                <div key={shot.id}>
                  <small>{label}</small>
                  <p>{shot.description}</p>
                </div>
              ))}
            </div>
            <small>
              Generation sends scene headings, shot descriptions, camera details
              and your direction to FLUX through Vercel AI Gateway. Each request
              uses credits. Up to 10 requests per owner and 15 sitewide per UTC
              day.
            </small>
          </>
        )}
        {results.map((r, i) => (
          <label className="ai-result" key={r.shot.id}>
            <img alt={"Generated frame " + (i + 1)} src={r.image} />
            <span>
              <input
                disabled={running || saving}
                type="checkbox"
                checked={r.keep}
                onChange={() =>
                  setResults(
                    results.map((row) =>
                      row === r ? { ...row, keep: !row.keep } : row,
                    ),
                  )
                }
              />
              {r.shot.description}
            </span>
          </label>
        ))}
      </div>
      {running && (
        <p role="status">
          Drawing {Math.min(items.length, results.length + 1)} of {items.length}
          …
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      <footer>
        {running ? (
          <button onClick={() => controller.current?.abort()}>
            Stop generation
          </button>
        ) : (
          <>
            {results.length === 0 && <button onClick={dismiss}>Cancel</button>}
            {results.length < items.length && (
              <button
                className={results.length ? "" : "gold"}
                disabled={saving}
                onClick={generate}
              >
                <FiZap />
                {results.length ? "Continue" : "Generate"}
              </button>
            )}
            {results.length > 0 && (
              <button
                className="gold"
                disabled={saving || !chosen.length}
                onClick={apply}
              >
                <FiCheck />
                {saving
                  ? "Saving…"
                  : replacing
                    ? "Replace drawing"
                    : chosen.length === 1
                      ? "Save drawing"
                      : "Save " + chosen.length + " drawings"}
              </button>
            )}
          </>
        )}
      </footer>
    </dialog>
  );
}
