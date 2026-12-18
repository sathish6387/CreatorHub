import { useState } from "react";
import { FiUpload, FiX } from "react-icons/fi";

async function prepare(file) {
  if (
    !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
    file.size > 10 * 1024 * 1024
  )
    throw new Error("Choose a JPG, PNG or WebP file up to 10 MB.");
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error("Unable to read this image. Choose another file.");
  });
  try {
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 1440 / bitmap.width, 1080 / bitmap.height);
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#191a1d";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.86, 0.72, 0.55, 0.38]) {
      const image = canvas.toDataURL("image/jpeg", quality);
      if (image.length <= 320000) return image;
    }
    throw new Error("Choose a smaller image.");
  } finally {
    bitmap.close();
  }
}

export default function ProjectImage({
  image,
  onChange,
  onBusy,
  disabled,
  reference = false,
  photoLabel,
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function update(file) {
    setBusy(true);
    onBusy?.(true);
    setError("");
    try {
      await onChange(file ? await prepare(file) : undefined);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
      onBusy?.(false);
    }
  }
  return (
    <div className="project-upload">
      <div>
        {image && <img src={image} alt={photoLabel || "Project cover"} />}
        <label>
          <FiUpload />
          {busy
            ? "Processing…"
            : image
              ? "Replace image"
              : photoLabel
                ? "Upload photo"
                : reference
                  ? "Add reference image"
                  : "Upload project image"}
          <input
            type="file"
            aria-label={
              photoLabel || (reference ? "Scene reference" : "Project image")
            }
            accept="image/jpeg,image/png,image/webp"
            disabled={disabled || busy}
            onChange={(e) => {
              const file = e.target.files[0];
              e.target.value = "";
              if (file) update(file);
            }}
          />
        </label>
        {image && (
          <button
            type="button"
            disabled={disabled || busy}
            aria-label="Remove image"
            title="Remove image"
            onClick={() => update()}
          >
            <FiX />
          </button>
        )}
      </div>
      <small>JPG, PNG or WebP up to 10 MB</small>
      {error && <div role="alert">{error}</div>}
    </div>
  );
}
