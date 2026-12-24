import { useState, useRef, useEffect } from "react";
import {
  FiMaximize2,
  FiEdit3,
  FiArrowLeft,
  FiArrowRight,
  FiPlus,
  FiZap,
  FiX,
} from "react-icons/fi";
import { frameGroups } from "./production";
import GenerateFrames from "./GenerateFrames";
import "./storyboard.css";

const number = (n) => String(n).padStart(2, "0");
const camera = (shot) =>
  [shot.angle, shot.movement, shot.lens].filter(Boolean).join(" · ");

function Review({ frames, start, close }) {
  const dialog = useRef(null);
  const [index, setIndex] = useState(start);
  useEffect(() => {
    const el = dialog.current;
    el.showModal();
    return () => el.close();
  }, []);
  const { shot, label } = frames[index];
  function step(by) {
    // Keep arrow keys inside the dialog when the clicked button becomes disabled.
    dialog.current.focus({ preventScroll: true });
    setIndex((i) => Math.max(0, Math.min(frames.length - 1, i + by)));
  }
  return (
    <dialog
      className="board-review"
      aria-label="Storyboard review"
      ref={dialog}
      onCancel={close}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft") step(-1);
        if (e.key === "ArrowRight") step(1);
      }}
    >
      <header>
        <strong>{label}</strong>
        <button aria-label="Close frame" onClick={close}>
          <FiX />
        </button>
      </header>
      {shot.image ? (
        <img src={shot.image} alt={shot.description} />
      ) : (
        <div className="no-sketch">Sketch pending</div>
      )}
      <div aria-live="polite">
        <p>{shot.description}</p>
        <small>{camera(shot)}</small>
      </div>
      <footer>
        <button
          aria-label="Previous frame"
          disabled={!index}
          onClick={() => step(-1)}
        >
          <FiArrowLeft />
        </button>
        <span>
          Frame {index + 1} of {frames.length}
        </span>
        <button
          aria-label="Next frame"
          disabled={index === frames.length - 1}
          onClick={() => step(1)}
        >
          <FiArrowRight />
        </button>
      </footer>
    </dialog>
  );
}

export default function Storyboard({
  projectId,
  episodeId,
  saveImages,
  scenes,
  shots,
  selected,
  select,
  open,
  busy,
  move,
}) {
  const groups = frameGroups(scenes, shots);
  const visible = groups.filter((g) => !selected || selected === g.id);
  const sequence = visible.flatMap((g) =>
    g.frames.map((shot) => ({ shot, label: g.label })),
  );
  const order = new Map(sequence.map(({ shot }, i) => [shot.id, i]));
  const [review, show] = useState(null);
  const [targets, generate] = useState(null);
  const empty = sequence.filter(({ shot }) => !shot.image).slice(0, 10);
  return (
    <>
      <div className="shoot-bar board-bar">
        <select
          aria-label="Select scene"
          value={selected}
          onChange={(e) => select(e.target.value)}
        >
          <option value="">All scenes</option>
          {groups.map((g) => (
            <option key={g.id} value={g.id}>
              {g.label}
            </option>
          ))}
        </select>
        <div className="shoot-controls">
          {!!empty.length && (
            <button disabled={busy} onClick={() => generate(empty)}>
              <FiZap />
              Draw empty frames ({empty.length})
            </button>
          )}
          <button disabled={!sequence.length || busy} onClick={() => show(0)}>
            <FiMaximize2 />
            Review sequence
          </button>
        </div>
      </div>
      {visible.map((group) => (
        <section key={group.id} className="board-scene">
          <header>
            <h2>{group.label}</h2>
            <span>
              {group.removed
                ? "Edit frames to reassign them"
                : group.frames.length +
                  (group.frames.length === 1 ? " frame" : " frames")}
            </span>
          </header>
          <div className="frame-grid">
            {group.frames.map((shot, i) => {
              const position = order.get(shot.id);
              return (
                <article key={shot.id}>
                  <button
                    className="frame-art"
                    aria-label={
                      (shot.image ? "Enlarge frame " : "Draw frame ") +
                      (position + 1)
                    }
                    onClick={() => (shot.image ? show(position) : open(shot))}
                    disabled={busy}
                  >
                    {shot.image ? (
                      <img
                        loading="lazy"
                        src={shot.image}
                        alt={shot.description}
                      />
                    ) : (
                      <>
                        <FiEdit3 />
                        Draw or upload
                      </>
                    )}
                  </button>
                  <div className="frame-tools">
                    <strong>Shot {number(i + 1)}</strong>
                    <button
                      className="ai-shot"
                      aria-label={"AI drawing for frame " + (position + 1)}
                      disabled={busy}
                      onClick={() => generate([sequence[position]])}
                    >
                      <FiZap />
                      AI draw
                    </button>
                    {[-1, 1].map((by) => (
                      <button
                        key={by}
                        disabled={busy || !group.frames[i + by]}
                        aria-label={
                          "Move shot " +
                          (i + 1) +
                          (by === 1 ? " later" : " earlier")
                        }
                        onClick={() => move(shot.id, by)}
                      >
                        {by === 1 ? <FiArrowRight /> : <FiArrowLeft />}
                      </button>
                    ))}
                    <button
                      aria-label={"Edit frame " + (position + 1)}
                      disabled={busy}
                      onClick={() => open(shot)}
                    >
                      <FiEdit3 />
                    </button>
                  </div>
                  <p>{shot.description}</p>
                  {camera(shot) && <small>{camera(shot)}</small>}
                </article>
              );
            })}
            {!group.removed && (
              <button
                className="new-sketch"
                disabled={busy}
                onClick={() => open({ sceneId: group.id })}
              >
                <FiPlus />
                {group.frames.length
                  ? "Add next frame"
                  : "Draw the first frame"}
              </button>
            )}
          </div>
        </section>
      ))}
      {review !== null && (
        <Review frames={sequence} start={review} close={() => show(null)} />
      )}
      {targets && (
        <GenerateFrames
          projectId={projectId}
          episodeId={episodeId}
          items={targets}
          save={saveImages}
          close={() => generate(null)}
        />
      )}
    </>
  );
}
