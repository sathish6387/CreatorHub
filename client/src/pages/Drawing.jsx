import { useEffect, useRef, useState } from "react";
import { FiUpload, FiCornerUpLeft, FiEdit3, FiTrash2 } from "react-icons/fi";

const paper = "#fffdf7";
const width = 960,
  height = 540;
function blank(ctx) {
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, width, height);
}
function place(ctx, image) {
  blank(ctx);
  const scale = Math.min(width / image.width, height / image.height);
  const w = image.width * scale,
    h = image.height * scale;
  ctx.drawImage(image, (width - w) / 2, (height - h) / 2, w, h);
}
function encode(canvas) {
  for (const quality of [0.88, 0.7, 0.5, 0.3, 0.15]) {
    const data = canvas.toDataURL("image/jpeg", quality);
    if (data.length <= 320000) return data;
  }
  throw new Error("This image is too detailed. Try a smaller image.");
}
export default function Drawing({ initial, onChange, onBusy }) {
  const canvas = useRef(null),
    stroke = useRef(null),
    history = useRef([]),
    current = useRef(initial);
  const [count, setCount] = useState(0),
    [ink, setInk] = useState("#22201d"),
    [erase, setErase] = useState(false),
    [size, setSize] = useState(4),
    [error, setError] = useState("");
  const [loading, setLoading] = useState(!!initial);
  useEffect(() => {
    const ctx = canvas.current.getContext("2d", { willReadFrequently: true });
    if (!initial) {
      blank(ctx);
      return;
    }
    const image = new Image();
    image.onload = () => {
      place(ctx, image);
      setLoading(false);
    };
    image.onerror = () => {
      blank(ctx);
      setError("Could not load the saved frame.");
      setLoading(false);
    };
    image.src = initial;
    return () => {
      image.onload = image.onerror = null;
    };
  }, [initial]);
  function remember(ctx) {
    history.current.push({
      pixels: ctx.getImageData(0, 0, width, height),
      image: current.current,
    });
    if (history.current.length > 12) history.current.shift();
    setCount(history.current.length);
  }
  function update(image) {
    current.current = image;
    onChange(image);
    setError("");
  }
  function undo() {
    const last = history.current.pop();
    if (!last) return;
    canvas.current.getContext("2d").putImageData(last.pixels, 0, 0);
    update(last.image);
    setCount(history.current.length);
  }
  function point(e) {
    const r = canvas.current.getBoundingClientRect();
    return [
      ((e.clientX - r.left) * width) / r.width,
      ((e.clientY - r.top) * height) / r.height,
    ];
  }
  function start(e) {
    if (
      loading ||
      stroke.current ||
      e.button !== 0 ||
      canvas.current.closest("fieldset:disabled")
    )
      return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const ctx = canvas.current.getContext("2d");
    remember(ctx);
    ctx.lineCap = "round";
    ctx.strokeStyle = erase ? paper : ink;
    ctx.lineWidth = erase ? Math.max(20, size * 3) : size;
    stroke.current = { id: e.pointerId, point: point(e) };
    draw(e);
  }
  function draw(e) {
    if (stroke.current?.id !== e.pointerId) return;
    const ctx = canvas.current.getContext("2d"),
      next = point(e);
    ctx.beginPath();
    ctx.moveTo(...stroke.current.point);
    ctx.lineTo(...next);
    ctx.stroke();
    stroke.current.point = next;
  }
  function finish(e) {
    if (stroke.current?.id !== e.pointerId) return;
    stroke.current = null;
    try {
      update(encode(canvas.current));
    } catch (err) {
      undo();
      setError(err.message);
    }
  }
  async function upload(e) {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    if (
      !["image/png", "image/jpeg", "image/webp"].includes(file.type) ||
      file.size > 10 * 1024 * 1024
    )
      return setError("Choose a PNG, JPG or WebP up to 10 MB.");
    setLoading(true);
    onBusy(true);
    try {
      const image = await createImageBitmap(file);
      try {
        if (!canvas.current) return;
        const ctx = canvas.current.getContext("2d");
        remember(ctx);
        place(ctx, image);
        try {
          update(encode(canvas.current));
        } catch (err) {
          undo();
          setError(err.message);
        }
      } finally {
        image.close();
      }
    } catch {
      setError("Unable to open this image. Try another file.");
    } finally {
      setLoading(false);
      onBusy(false);
    }
  }
  return (
    <div className="drawing">
      <fieldset disabled={loading} className="pencils">
        <button
          type="button"
          aria-pressed={!erase}
          onClick={() => setErase(false)}
        >
          <FiEdit3 />
          Pen
        </button>
        <input
          aria-label="Pen colour"
          type="color"
          value={ink}
          onChange={(e) => {
            setInk(e.target.value);
            setErase(false);
          }}
        />
        <input
          aria-label="Stroke width"
          type="range"
          min="1"
          max="18"
          value={size}
          onChange={(e) => setSize(Number(e.target.value))}
        />
        <button
          type="button"
          aria-pressed={erase}
          onClick={() => setErase(true)}
        >
          Eraser
        </button>
        <button type="button" disabled={!count} onClick={undo}>
          <FiCornerUpLeft />
          Undo
        </button>
        <button
          type="button"
          onClick={() => {
            const ctx = canvas.current.getContext("2d");
            remember(ctx);
            blank(ctx);
            update(undefined);
          }}
        >
          <FiTrash2 />
          Clear
        </button>
        <label>
          <FiUpload />
          Upload
          <input
            type="file"
            aria-label="Storyboard frame"
            accept="image/png,image/jpeg,image/webp"
            onChange={upload}
          />
        </label>
      </fieldset>
      <canvas
        ref={canvas}
        width={width}
        height={height}
        aria-label="Draw storyboard frame"
        onPointerDown={start}
        onPointerMove={draw}
        onPointerUp={finish}
        onPointerCancel={finish}
        onLostPointerCapture={finish}
      />
      <small>
        {loading
          ? "Loading image…"
          : "Draw on the frame or upload a sketch. PNG, JPG or WebP up to 10 MB."}
      </small>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
