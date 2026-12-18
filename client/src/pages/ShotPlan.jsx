import { useEffect, useRef, useState } from "react";
import { FiX, FiPlus } from "react-icons/fi";
import { mergeShots, planShots } from "./shotPlanner";
import { frameGroups } from "./production";

export default function ShotPlan({ scenes, shots, close, save }) {
  const modal = useRef(null);
  const [plan, setPlan] = useState(null);
  const [chosen, setChosen] = useState(new Set());
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    const dialog = modal.current;
    dialog.showModal();
    let cancelled = false;
    planShots(scenes, shots)
      .then((rows) => {
        if (cancelled) return;
        setPlan(rows);
        setChosen(
          new Set(rows.filter((row) => !row.anchor).map((row) => row.shot.id)),
        );
      })
      .catch(() => {
        if (!cancelled)
          setError(
            "Unable to read the script. Close this window and try again.",
          );
      });
    return () => {
      cancelled = true;
      dialog.close();
    };
  }, [scenes, shots]);
  const suggestions = (plan || [])
    .filter((row) => !row.anchor)
    .map((row) => row.shot);
  const groups = frameGroups(scenes, suggestions).filter(
    (g) => g.frames.length,
  );
  const skipped = (plan?.length || 0) - suggestions.length;
  function toggle(shot) {
    const next = new Set(chosen);
    if (next.has(shot.id)) next.delete(shot.id);
    else next.add(shot.id);
    setChosen(next);
  }
  async function add() {
    if (saving || !chosen.size) return;
    setSaving(true);
    setError("");
    try {
      await save(mergeShots(shots, plan, chosen));
      close();
    } catch (e) {
      setError(e.message);
      setSaving(false);
    }
  }
  return (
    <dialog
      ref={modal}
      className="prep-dialog shot-plan"
      aria-labelledby="plan-heading"
      onCancel={(e) => {
        e.preventDefault();
        if (!saving) close();
      }}
    >
      <header>
        <h2 id="plan-heading">Plan shots from script</h2>
        <button aria-label="Close shot plan" disabled={saving} onClick={close}>
          <FiX />
        </button>
      </header>
      <div className="plan-body">
        {plan === null && !error && <p role="status">Reading script…</p>}
        {plan?.length === 0 && (
          <p>
            Add a scene heading, action or dialogue in the script editor to plan
            shots.
          </p>
        )}
        {plan?.length > 0 && !suggestions.length && (
          <p>All suggested shots are already on the storyboard.</p>
        )}
        {!!suggestions.length && (
          <>
            <p>
              Choose the shots to add. Draw or upload the artwork for each frame
              afterwards. Existing frames stay in place.
            </p>
            <div className="plan-count">
              <span>
                {chosen.size} of {suggestions.length} selected
                {skipped > 0 ? " · " + skipped + " already planned" : ""}
              </span>
              <button
                disabled={saving}
                onClick={() =>
                  setChosen(
                    chosen.size === suggestions.length
                      ? new Set()
                      : new Set(suggestions.map((s) => s.id)),
                  )
                }
              >
                {chosen.size === suggestions.length
                  ? "Deselect all"
                  : "Select all"}
              </button>
            </div>
            {groups.map((group) => (
              <fieldset key={group.id} disabled={saving}>
                <legend>{group.label}</legend>
                {group.frames.map((shot) => (
                  <label key={shot.id}>
                    <input
                      type="checkbox"
                      checked={chosen.has(shot.id)}
                      onChange={() => toggle(shot)}
                    />
                    <span>
                      {shot.description}
                      <small>
                        {[shot.angle, shot.movement, shot.lens].join(" · ")}
                      </small>
                    </span>
                  </label>
                ))}
              </fieldset>
            ))}
          </>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      <footer>
        <button disabled={saving} onClick={close}>
          {suggestions.length ? "Cancel" : "Close"}
        </button>
        {!!suggestions.length && (
          <button
            className="gold"
            disabled={saving || !chosen.size}
            onClick={add}
          >
            <FiPlus />
            {saving
              ? "Saving…"
              : "Add " + chosen.size + (chosen.size === 1 ? " shot" : " shots")}
          </button>
        )}
      </footer>
    </dialog>
  );
}
