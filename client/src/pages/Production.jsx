import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  FiPlus,
  FiChevronLeft,
  FiChevronRight,
  FiEdit3,
  FiArrowLeft,
  FiArrowRight,
  FiTrash2,
  FiDownload,
  FiPrinter,
  FiImage,
  FiX,
} from "react-icons/fi";
import { write } from "../api";
import { loadScenes, record, script } from "../store";
import ProjectImage from "../components/ProjectImage";
import { downloadPdf } from "./pagination";
import {
  dateKey,
  daySummary,
  displayDate,
  monthGrid,
  sceneName,
  swapShot,
  sheetSections,
  callPages,
  isShot,
} from "./production.js";

function EditPlan({ item, scenes, data, close, commit, busy, error }) {
  const ref = useRef(null);
  const [image, setImage] = useState(item.image);
  const [upload, setUpload] = useState(false);
  const day = !!item.date;
  const noun = day ? "shoot day" : "shot";
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  function submit(e) {
    e.preventDefault();
    if (busy || upload) return;
    const fields = new FormData(e.currentTarget);
    const values = Object.fromEntries(fields);
    const row = { ...values, id: item.id || crypto.randomUUID() };
    if (day) {
      if (!row.actualStart) delete row.actualStart;
      if (!row.actualWrap) delete row.actualWrap;
      row.sceneIds = fields.getAll("sceneIds");
      row.people = fields.getAll("people");
    } else {
      row.image = image;
      row.done = !!item.done;
    }
    commit(row);
  }
  function checks(title, options, key) {
    return (
      <fieldset className="prep-options">
        <legend>{title}</legend>
        {options.map((o) => (
          <label key={o.id}>
            <input
              type="checkbox"
              name={key}
              value={o.id}
              defaultChecked={item[key]?.includes(o.id)}
            />
            {o.name || sceneName(o)}
            {o.role && " · " + o.role}
          </label>
        ))}
      </fieldset>
    );
  }
  return (
    <dialog
      ref={ref}
      className="prep-dialog shoot-dialog"
      aria-labelledby="plan-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <form onSubmit={submit}>
        <header>
          <h2 id="plan-title">
            {item.id ? "Edit" : "Add"} {noun}
          </h2>
          <button
            type="button"
            aria-label="Close"
            disabled={busy}
            onClick={close}
          >
            <FiX />
          </button>
        </header>
        <fieldset disabled={busy}>
          {day ? (
            <>
              <label className="prep-field">
                Shoot date
                <input
                  type="date"
                  name="date"
                  required
                  defaultValue={item.date}
                />
              </label>
              <div className="time-pair">
                <label className="prep-field">
                  General call
                  <input
                    type="time"
                    required
                    name="call"
                    defaultValue={item.call || "07:00"}
                  />
                </label>
                <label className="prep-field">
                  Wrap
                  <input
                    type="time"
                    required
                    name="wrap"
                    defaultValue={item.wrap || "18:00"}
                  />
                </label>
              </div>
              <label className="prep-field">
                Meeting point
                <input
                  name="meeting"
                  list="shoot-locations"
                  maxLength={500}
                  required
                  defaultValue={item.meeting}
                />
              </label>
              <datalist id="shoot-locations">
                {data.locations.map((l) => (
                  <option
                    key={l.id}
                    value={[l.name, l.address].filter(Boolean).join(", ")}
                  />
                ))}
              </datalist>
              {checks("Scenes", scenes, "sceneIds")}
              {!!data.cast.length && checks("Cast", data.cast, "people")}
              {!!data.crew.length && checks("Crew", data.crew, "people")}
              <small>
                The call sheet includes phone numbers for selected people.
              </small>
              <label className="prep-field">
                Instructions
                <textarea
                  name="notes"
                  maxLength={4000}
                  defaultValue={item.notes}
                />
              </label>
              <fieldset className="shoot-log">
                <legend>Production report</legend>
                <small>
                  Actual times and internal notes stay off the call sheet.
                </small>
                <div className="time-pair">
                  <label className="prep-field">
                    Actual start
                    <input
                      type="time"
                      name="actualStart"
                      defaultValue={item.actualStart}
                    />
                  </label>
                  <label className="prep-field">
                    Actual wrap
                    <input
                      type="time"
                      name="actualWrap"
                      defaultValue={item.actualWrap}
                    />
                  </label>
                </div>
                <label className="prep-field">
                  Production notes
                  <textarea
                    name="report"
                    maxLength={4000}
                    defaultValue={item.report}
                  />
                </label>
              </fieldset>
            </>
          ) : (
            <>
              <label className="prep-field">
                Scene
                <select
                  name="sceneId"
                  required
                  defaultValue={
                    scenes.some((s) => s.id === item.sceneId)
                      ? item.sceneId
                      : ""
                  }
                >
                  <option value="">Choose a scene</option>
                  {scenes.map((s) => (
                    <option key={s.id} value={s.id}>
                      {sceneName(s)}
                    </option>
                  ))}
                </select>
              </label>
              <ProjectImage
                photoLabel="Storyboard frame"
                onBusy={setUpload}
                image={image}
                onChange={setImage}
              />
              <label className="prep-field">
                Shot description
                <textarea
                  name="description"
                  required
                  maxLength={1500}
                  defaultValue={item.description}
                />
              </label>
              {[
                ["angle", "Camera angle"],
                ["movement", "Camera movement"],
                ["lens", "Lens"],
              ].map(([key, label]) => (
                <label key={key} className="prep-field">
                  {label}
                  <input name={key} maxLength={120} defaultValue={item[key]} />
                </label>
              ))}
            </>
          )}
        </fieldset>
        {error && <p role="alert">{error}</p>}
        <footer>
          {item.id && (
            <button
              type="button"
              className="prep-delete"
              disabled={busy || upload}
              aria-label={"Delete " + noun}
              onClick={() => {
                if (window.confirm("Delete this " + noun + "?")) commit(null);
              }}
            >
              <FiTrash2 />
              Delete
            </button>
          )}
          <button type="button" onClick={close} disabled={busy}>
            Cancel
          </button>
          <button className="gold" disabled={busy || upload}>
            {busy ? "Saving…" : "Save"}
          </button>
        </footer>
      </form>
    </dialog>
  );
}

function Calendar({ date, days, select }) {
  const month = monthGrid(date);
  return (
    <div className="shoot-calendar">
      <header>
        <button
          aria-label="Previous month"
          onClick={() => select(monthGrid(date, -1).key)}
        >
          <FiChevronLeft />
        </button>
        <strong>
          {new Date(month.key + "T12:00").toLocaleDateString("en-GB", {
            month: "long",
            year: "numeric",
          })}
        </strong>
        <button
          aria-label="Next month"
          onClick={() => select(monthGrid(date, 1).key)}
        >
          <FiChevronRight />
        </button>
      </header>
      <div>
        {["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((d) => (
          <small key={d}>{d}</small>
        ))}
        {month.dates.map((key, i) => {
          const planned = days.some((d) => d.date === key);
          return (
            <button
              key={key}
              style={
                i === 0 ? { gridColumnStart: month.blanks + 1 } : undefined
              }
              aria-label={displayDate(key) + (planned ? ", scheduled" : "")}
              aria-pressed={date === key}
              className={planned ? "planned" : ""}
              onClick={() => select(key)}
            >
              {i + 1}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default function Production({ project, view, title, initial }) {
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState(() => ({ shots: [], days: [], ...initial }));
  const [scenes, setScenes] = useState(() => loadScenes(project));
  const [item, edit] = useState(null);
  const [busy, wait] = useState(false);
  const [error, report] = useState("");
  const [pending, filter] = useState(false);
  const [toggling, setToggling] = useState(null);
  const [selected, select] = useState("");
  const [zoom, show] = useState(null);
  const today = dateKey(new Date());
  const { days, shots } = data;
  const ordered = [...days].sort((a, b) => a.date.localeCompare(b.date));
  const upcoming = ordered.find((d) => d.date >= today && !d.actualWrap);
  const [date, pick] = useState(
    () => upcoming?.date || ordered.at(-1)?.date || today,
  );
  const active =
    ordered.find((d) => d.id === params.get("day")) ||
    upcoming ||
    ordered.at(-1);
  const planned = ordered.find((d) => d.date === date);
  const sections = active ? sheetSections(active, scenes, data) : [];
  const board = view === "board" || view === "shots";
  const sceneId = selected || scenes[0].id;
  const sceneIds = new Set(scenes.map((s) => s.id));
  const missing = [
    ...new Set(
      shots.filter((s) => !sceneIds.has(s.sceneId)).map((s) => s.sceneId),
    ),
  ];
  const list = shots.filter((s) => s.sceneId === sceneId);
  const finished = scenes.filter(isShot).length;
  const recorded = shots.filter((s) => s.done).length;
  const sheetLink = (day) => "?view=calls&day=" + encodeURIComponent(day.id);
  function open(value) {
    report("");
    edit(value);
  }
  async function run(task) {
    if (busy) return;
    wait(true);
    report("");
    try {
      await task();
    } catch (e) {
      report(e.message);
    } finally {
      setToggling(null);
      wait(false);
    }
  }
  async function store(next) {
    await write("prep:" + project.id, next);
    setData(next);
  }
  function commit(row) {
    run(async () => {
      const key = item.date ? "days" : "shots";
      if (row && item.date) {
        if (
          row.actualWrap &&
          (!row.actualStart || row.actualStart === row.actualWrap)
        )
          throw new Error(
            "Enter an actual start time different from the actual wrap.",
          );
        if (!row.sceneIds.length) throw new Error("Choose at least one scene.");
        if (!row.meeting.trim()) throw new Error("Enter a meeting point.");
        if (row.call === row.wrap)
          throw new Error("Choose a different wrap time.");
        if (days.some((d) => d.date === row.date && d.id !== row.id))
          throw new Error(
            "This date already has a shoot. Edit that day to add scenes.",
          );
      } else if (row && !row.description.trim())
        throw new Error("Describe the shot.");
      const next = !item.id
        ? [...data[key], row]
        : row
          ? data[key].map((r) => (r.id === item.id ? row : r))
          : data[key].filter((r) => r.id !== item.id);
      await store({ ...data, [key]: next });
      if (item.date && row) pick(row.date);
      if (!item.date) select(row?.sceneId || "");
      edit(null);
    });
  }
  function status(scene, value) {
    run(async () => {
      const next = scenes.map((s) =>
        s.id === scene.id ? { ...s, status: value } : s,
      );
      const active = script(project.id).activeSceneId;
      await record(
        project.id,
        next,
        sceneIds.has(active) ? active : next[0].id,
        scenes,
      );
      setScenes(next);
    });
  }
  const hints = {
    board: "Arrange frames in shooting order for each scene.",
    shots: "Plan camera setups and mark each shot as you finish.",
    schedule: "Pick a date to assign scenes, cast and crew.",
    calls: "Review the day’s instructions before sharing a PDF.",
    progress: "Track shooting progress and update scene status.",
  };
  return (
    <section className="prep production">
      <div className="prep-intro">
        <div>
          <h1 className="max-w-6xl">{title}</h1>
          <p>{hints[view]}</p>
        </div>
        {board && (
          <button
            className="gold"
            disabled={busy}
            onClick={() => open({ sceneId })}
          >
            <FiPlus />
            Add shot
          </button>
        )}
        {view === "schedule" && (
          <button className="gold" onClick={() => open(planned || { date })}>
            {planned ? (
              <>
                <FiEdit3 />
                Edit shoot day
              </>
            ) : (
              <>
                <FiPlus />
                Add shoot day
              </>
            )}
          </button>
        )}
        {view === "calls" && active && (
          <div className="shoot-controls">
            <button className="glass" onClick={() => window.print()}>
              <FiPrinter />
              Print
            </button>
            <button
              className="gold"
              disabled={busy}
              onClick={() =>
                run(() =>
                  downloadPdf(
                    callPages(project.name, active.date, sections),
                    project.name.slice(0, 80) + " Call sheet " + active.date,
                  ),
                )
              }
            >
              <FiDownload />
              Download PDF
            </button>
          </div>
        )}
        {view === "progress" && (
          <Link className="glass" to={"/projects/" + project.id + "/scenes"}>
            Manage scenes
          </Link>
        )}
      </div>
      {!item && error && <p role="alert">{error}</p>}
      {board && (
        <>
          <div className="shoot-bar">
            <select
              aria-label="Select scene"
              value={sceneId}
              onChange={(e) => select(e.target.value)}
            >
              {scenes.map((s) => (
                <option key={s.id} value={s.id}>
                  {sceneName(s)}
                </option>
              ))}
              {missing.map((id, i) => (
                <option key={id} value={id}>
                  Removed scene {i + 1} · Reassign shots
                </option>
              ))}
            </select>
            <span>
              {list.filter((s) => s.done).length} of {list.length} shots
              complete
            </span>
          </div>
          {!list.length && (
            <p className="prep-empty">
              Add the first shot for this scene. You can upload a frame now or
              later.
            </p>
          )}
          <div className="shot-grid" data-view={view}>
            {list.map((s, i) => (
              <article key={s.id}>
                {view === "board" &&
                  (s.image ? (
                    <button
                      className="shot-frame"
                      aria-label={"Enlarge frame " + (i + 1)}
                      onClick={() => show(s)}
                    >
                      <img src={s.image} alt={s.description} />
                    </button>
                  ) : (
                    <button className="shot-frame" onClick={() => open(s)}>
                      <FiImage />
                      Upload frame
                    </button>
                  ))}
                <div className="shot-copy">
                  <label>
                    <input
                      type="checkbox"
                      checked={toggling === s.id ? !s.done : s.done}
                      disabled={busy}
                      onChange={() => {
                        setToggling(s.id);
                        run(() =>
                          store({
                            ...data,
                            shots: shots.map((r) =>
                              r.id === s.id ? { ...r, done: !r.done } : r,
                            ),
                          }),
                        );
                      }}
                    />
                    Shot {i + 1}
                  </label>
                  <div>
                    <strong>{s.description}</strong>
                    <p>
                      {[s.angle, s.movement, s.lens]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>
                  <div className="shot-actions">
                    {[-1, 1].map((step) => (
                      <button
                        key={step}
                        disabled={busy || !list[i + step]}
                        aria-label={
                          "Move shot " +
                          (i + 1) +
                          (step === 1 ? " later" : " earlier")
                        }
                        onClick={() =>
                          run(() =>
                            store({
                              ...data,
                              shots: swapShot(shots, s.id, step),
                            }),
                          )
                        }
                      >
                        {step === 1 ? <FiArrowRight /> : <FiArrowLeft />}
                      </button>
                    ))}
                    <button
                      aria-label={"Edit shot " + (i + 1)}
                      disabled={busy}
                      onClick={() => open(s)}
                    >
                      <FiEdit3 />
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </>
      )}
      {view === "schedule" && (
        <div className="schedule-layout">
          <div>
            <Calendar date={date} days={days} select={pick} />
            <button className="calendar-today" onClick={() => pick(today)}>
              Today
            </button>
          </div>
          <div>
            <h2>{displayDate(date)}</h2>
            {planned ? (
              <div className="day-info">
                <p>
                  Call {planned.call} · Wrap {planned.wrap}
                  {planned.wrap < planned.call ? " (next day)" : ""}
                </p>
                <p>{planned.meeting}</p>
                <strong>{daySummary(planned)}</strong>
                {planned.report && (
                  <p className="whitespace-pre-wrap">{planned.report}</p>
                )}
                {planned.sceneIds.map((id) => (
                  <p key={id}>
                    {sceneIds.has(id)
                      ? sceneName(scenes.find((s) => s.id === id))
                      : "Scene unavailable — edit this day"}
                  </p>
                ))}
                <Link to={sheetLink(planned)}>View call sheet →</Link>
              </div>
            ) : (
              <p>No shoot scheduled for this date.</p>
            )}
            {!!days.length && <h3>All shoot days</h3>}
            {ordered.map((d) => (
              <button
                key={d.id}
                className="shoot-day"
                aria-pressed={date === d.date}
                onClick={() => pick(d.date)}
              >
                <span>{displayDate(d.date)}</span>
                <span>
                  {d.call} · {d.sceneIds.length}{" "}
                  {d.sceneIds.length === 1 ? "scene" : "scenes"}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
      {view === "calls" &&
        (active ? (
          <>
            <div className="shoot-bar">
              <select
                aria-label="Call sheet date"
                value={active.id}
                onChange={(e) =>
                  setParams({ view: "calls", day: e.target.value })
                }
              >
                {ordered.map((d) => (
                  <option key={d.id} value={d.id}>
                    {displayDate(d.date)}
                  </option>
                ))}
              </select>
              <button onClick={() => open(active)}>Edit shoot day</button>
            </div>
            <article className="call-sheet">
              <header>
                <h2>{project.name}</h2>
                <p>Call sheet · {displayDate(active.date)}</p>
              </header>
              {sections.map((section) => (
                <section key={section.title}>
                  <h3>{section.title}</h3>
                  {section.rows.map((text, i) => (
                    <p key={i}>{text}</p>
                  ))}
                </section>
              ))}
            </article>
          </>
        ) : (
          <p className="prep-empty">
            <Link to="?view=schedule">
              Schedule a shoot day to create a call sheet →
            </Link>
          </p>
        ))}
      {view === "progress" && (
        <>
          <div className="shoot-metrics">
            <div>
              <strong>
                {finished} / {scenes.length}
              </strong>
              Scenes shot
              <progress value={finished} max={scenes.length} />
            </div>
            <Link to="?view=shots">
              <strong>
                {recorded} / {shots.length}
              </strong>
              Shots complete
              <progress value={recorded} max={shots.length || 1} />
            </Link>
            <Link to={upcoming ? sheetLink(upcoming) : "?view=schedule"}>
              <strong>
                {upcoming ? displayDate(upcoming.date) : "Unscheduled"}
              </strong>
              {upcoming
                ? "Next call · " + upcoming.call
                : "Plan the next shoot →"}
            </Link>
          </div>
          {days.length > 0 && (
            <section className="day-reports">
              <div className="shoot-bar">
                <h2>Daily reports</h2>
                <span>
                  {days.filter((d) => d.actualWrap).length} of {days.length}{" "}
                  days wrapped
                </span>
              </div>
              {ordered.map((day) => (
                <article key={day.id}>
                  <div>
                    <strong>{displayDate(day.date)}</strong>
                    <p>{daySummary(day)}</p>
                    {day.report && (
                      <p className="whitespace-pre-wrap">{day.report}</p>
                    )}
                  </div>
                  <button disabled={busy} onClick={() => open(day)}>
                    {day.actualStart || day.report
                      ? "Edit report"
                      : "Log shoot"}
                  </button>
                </article>
              ))}
            </section>
          )}
          <div className="shoot-bar">
            <h2>Scene progress</h2>
            <label>
              <input
                type="checkbox"
                checked={pending}
                onChange={(e) => filter(e.target.checked)}
              />{" "}
              Pending only
            </label>
          </div>
          {pending && finished === scenes.length && (
            <p className="prep-empty">All scenes have been shot.</p>
          )}
          {scenes
            .filter((s) => !pending || !isShot(s))
            .map((s) => {
              const coverage = shots.filter((r) => r.sceneId === s.id);
              const dates = ordered.filter((d) => d.sceneIds.includes(s.id));
              return (
                <div key={s.id} className="progress-line">
                  <button
                    onClick={() => {
                      select(s.id);
                      setParams({ view: "board" });
                    }}
                  >
                    {sceneName(s)}
                    <small>
                      {coverage.filter((r) => r.done).length} of{" "}
                      {coverage.length} shots complete
                    </small>
                  </button>
                  <div>
                    {dates.length
                      ? dates.map((d) => (
                          <Link key={d.id} to={sheetLink(d)}>
                            {displayDate(d.date)}
                          </Link>
                        ))
                      : "Unscheduled"}
                  </div>
                  <select
                    aria-label={s.title + " status"}
                    value={s.status || "Planned"}
                    disabled={busy}
                    onChange={(e) => status(s, e.target.value)}
                  >
                    {["Planned", "Ready to Shoot", "Shot", "Completed"].map(
                      (v) => (
                        <option key={v}>{v}</option>
                      ),
                    )}
                  </select>
                </div>
              );
            })}
        </>
      )}
      {zoom && <Frame shot={zoom} close={() => show(null)} />}
      {item && (
        <EditPlan
          {...{ item, scenes, data, commit, busy, error }}
          close={() => open(null)}
        />
      )}
    </section>
  );
}

function Frame({ shot, close }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog className="full-frame" ref={ref} onCancel={close}>
      <button onClick={close} aria-label="Close frame">
        <FiX />
      </button>
      <img src={shot.image} alt={shot.description} />
      <p>{shot.description}</p>
    </dialog>
  );
}
