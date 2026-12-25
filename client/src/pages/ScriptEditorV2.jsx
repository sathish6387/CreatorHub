import {
  episodeScenes,
  episodesOf,
  renumber,
  moveScene,
  cast,
  newScene,
} from "../store";
import { latestDraft, draftWriter } from "../localDraft";
import { account, sharedBase, refreshForEdit, getData } from "../api";
import { mergeScript, same } from "../mergeScript";
import { paginate } from "./pagination";
import ScriptExport from "./ScriptExport";
import { createPortal } from "react-dom";
import {
  FiArrowUp,
  FiArrowDown,
  FiRotateCcw,
  FiRotateCw,
  FiMaximize,
  FiMinimize,
  FiPrinter,
  FiDownload,
  FiHelpCircle,
} from "react-icons/fi";
import { findProject, script, record } from "../store";
import {
  useImperativeHandle,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  FiArrowLeft,
  FiCheck,
  FiEdit3,
  FiLoader,
  FiPlus,
  FiSave,
  FiTrash2,
  FiX,
} from "react-icons/fi";
import {
  useBlocker,
  useLocation,
  useNavigate,
  useParams,
} from "react-router-dom";

const screenplayTypes = [
  "action",
  "character",
  "dialogue",
  "parenthetical",
  "transition",
];

const wordsIn = (scenes) =>
  scenes.reduce((total, scene) => {
    const text = [
      scene.heading,
      ...(scene.blocks || []).map((block) => block.content),
    ]
      .join(" ")
      .trim();
    return total + (text ? text.split(/\s+/).length : 0);
  }, 0);

function describeConflict(value) {
  if (value == null) return "Removed";
  if (Array.isArray(value)) return value.map(describeConflict).join("\n");
  if (typeof value === "object")
    return [
      value.title,
      value.sceneTitle,
      value.heading,
      value.content,
      ...(value.blocks || []).map((b) => b.content),
    ]
      .filter(Boolean)
      .join("\n");
  return String(value) || "(empty)";
}
function ScriptEditorV2(props) {
  const { id } = useParams();
  const scope = JSON.stringify([
    account().id,
    sharedBase,
    id,
    props.episode?.id,
  ]);
  const [loaded, setLoaded] = useState(null);
  useEffect(() => {
    let live = true;
    latestDraft(scope)
      .catch(() => null)
      .then((draft) => {
        if (live) setLoaded({ scope, draft });
      });
    return () => {
      live = false;
    };
  }, [scope]);
  if (loaded?.scope !== scope) return <p role="status">Opening script…</p>;
  return <Editor {...props} key={scope} scope={scope} draft={loaded.draft} />;
}

function Editor({ ref, shared = false, episode, scope, draft }) {
  const navigate = useNavigate();
  const { id } = useParams();
  const { state } = useLocation();
  const [project] = useState(
    () => findProject(id) || state?.project || { id, name: "Project Script" },
  );
  const [backup] = useState(() => draftWriter(scope, draft));
  const [recovered] = useState(() =>
    draft && !same(draft.scenes, episodeScenes(project, episode))
      ? draft
      : null,
  );
  const recoveryBase = useRef(recovered?.base);
  const [notice, setNotice] = useState(Boolean(recovered));
  const [online, setOnline] = useState(() => navigator.onLine);
  const [localStatus, setLocalStatus] = useState("");
  const [scenes, setScenes] = useState(
    () => recovered?.scenes || episodeScenes(project, episode),
  );
  const [activeSceneId, setActiveSceneId] = useState(() => {
    const selected =
      recovered?.activeSceneId ||
      state?.sceneId ||
      episode?.activeSceneId ||
      script(id).activeSceneId;
    return scenes.find((s) => s.id === selected)?.id || scenes[0].id;
  });
  const [saveState, setSaveState] = useState(recovered ? "saving" : "saved");
  const [dirty, setDirty] = useState(Boolean(recovered));
  const protecting = useRef(Boolean(recovered));
  const latestEdit = useRef(null);
  useEffect(() => {
    if (draft && !recovered) backup(null).catch(() => {});
  }, [backup, draft, recovered]);
  const timer = useRef(null);
  const textareaRefs = useRef({});
  const headingRef = useRef(null);
  const activeScene =
    scenes.find((scene) => scene.id === activeSceneId) || scenes[0];
  const wordCount = useMemo(() => wordsIn(scenes), [scenes]);

  const undoStack = useRef([]),
    redoStack = useRef([]),
    lastEdit = useRef({});
  const revision = useRef(0);
  const pending = useRef(Promise.resolve());
  const [error, setError] = useState("");
  const [conflicts, review] = useState([]);
  const protect = useCallback(
    async (rows, selected, offline = !navigator.onLine) => {
      protecting.current = true;
      try {
        await backup({
          offline,
          scenes: rows,
          activeSceneId: selected,
          base: recoveryBase.current || episodeScenes(project, episode),
        });
        setLocalStatus("Saved locally in this browser.");
        return true;
      } catch {
        setLocalStatus(
          "Local backup failed. Download your text before leaving.",
        );
      }
    },
    [backup, project, episode],
  );

  useEffect(() => {
    if (!dirty) return;
    latestEdit.current = { scenes, activeSceneId };
    const persist = () => {
      if (!navigator.onLine || protecting.current)
        void protect(scenes, activeSceneId);
    };
    persist();
    window.addEventListener("pagehide", persist);
    return () => window.removeEventListener("pagehide", persist);
  }, [dirty, protect, scenes, activeSceneId]);

  const save = useCallback(
    (nextScenes = scenes, nextId = activeSceneId, choices = []) => {
      let snapshot = revision.current;
      setSaveState("saving");
      const task = pending.current.then(async () => {
        try {
          if (snapshot !== revision.current) return false;
          if (!navigator.onLine) {
            const stored = await protect(nextScenes, nextId, true);
            if (snapshot !== revision.current) return false;
            if (!stored) throw new Error("Could not save offline.");
            setSaveState("local");
            setDirty(false);
            review([]);
            setError("");
            return true;
          }
          function integrate(base, remote) {
            if (!same(base, remote)) {
              const merged = mergeScript(base, nextScenes, remote, choices);
              if (merged.conflicts.length) {
                review(merged.conflicts);
                throw new Error(
                  "The same part of the script changed elsewhere. Choose which version to save.",
                );
              }
              // Old undo snapshots must never roll back a collaborator's work.
              undoStack.current = [];
              redoStack.current = [];
              lastEdit.current = {};
              snapshot = ++revision.current;
              nextScenes = merged.scenes;
              if (!nextScenes.some((s) => s.id === nextId))
                nextId = nextScenes[0].id;
              setScenes(nextScenes);
              setActiveSceneId((current) =>
                nextScenes.some((s) => s.id === current) ? current : nextId,
              );
            }
          }
          if (recoveryBase.current) {
            integrate(recoveryBase.current, episodeScenes(project, episode));
            recoveryBase.current = null;
          }
          for (let attempt = 0; ; attempt++) {
            if (snapshot !== revision.current) return false;
            try {
              await record(id, nextScenes, nextId, undefined, episode);
              break;
            } catch (err) {
              if (err.status !== 409) throw err;
              if (attempt >= 3)
                throw new Error(
                  "The project is changing quickly. Your edits are still here. Try Save again.",
                  { cause: err },
                );
              const prepared = await refreshForEdit((data) => {
                if (snapshot !== revision.current) return false;
                const read = (key, fallback) =>
                  data[key.replace("creatorhub:", "")] ?? fallback;
                const remoteProject = data.projects?.find(
                  (p) => p.id === project.id,
                );
                const remoteScript = data["script:" + id];
                if (
                  (getData("projects", []).some((p) => p.id === project.id) &&
                    !remoteProject) ||
                  (remoteProject && remoteProject.type !== project.type) ||
                  (script(id).scenes && !remoteScript?.scenes) ||
                  (episode &&
                    remoteScript?.episodes &&
                    !remoteScript.episodes.some((e) => e.id === episode.id))
                ) {
                  throw new Error(
                    "This project or episode is no longer available. Download your draft before leaving.",
                  );
                }
                const base = episodeScenes(project, episode);
                const remote = episodeScenes(
                  remoteProject || project,
                  episode,
                  read,
                );
                if (!remote.length)
                  throw new Error(
                    "This script is no longer available. Download your draft before leaving.",
                  );
                integrate(base, remote);
                return true;
              });
              if (!prepared) return false;
            }
          }
          if (snapshot !== revision.current) return false;
          if (protecting.current) {
            protecting.current = false;
            backup(null).catch(() =>
              setError(
                "Saved online, but the local backup could not be removed.",
              ),
            );
            setLocalStatus("");
          }
          review([]);
          setDirty(false);
          setSaveState("saved");
          setError("");
          return true;
        } catch (e) {
          // A slow request can fail after the writer has continued typing.
          if (snapshot !== revision.current) {
            const latest = latestEdit.current;
            if (latest) await protect(latest.scenes, latest.activeSceneId);
            return false;
          }
          await protect(
            nextScenes,
            nextId,
            !navigator.onLine || e.network === true,
          );
          if (snapshot !== revision.current) return false;
          setError(e.message);
          setSaveState("failed");
          return false;
        }
      });
      pending.current = task;
      return task;
    },
    [id, scenes, activeSceneId, episode, project, protect, backup],
  );
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    update();
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  useEffect(() => {
    if (!online || conflicts.length) return;
    if (saveState === "local") {
      const sync = setTimeout(() => save(), 0);
      return () => clearTimeout(sync);
    }
    if (saveState === "failed" && error.startsWith("Cannot reach")) {
      const retry = setTimeout(() => save(), 10000);
      return () => clearTimeout(retry);
    }
  }, [online, dirty, saveState, conflicts.length, save, error]);
  useImperativeHandle(ref, () => ({ flush: () => (dirty ? save() : true) }), [
    dirty,
    save,
  ]);
  const blocker = useBlocker(dirty);
  useEffect(() => {
    if (blocker.state !== "blocked") return;
    if (!dirty) {
      blocker.proceed();
      return;
    }
    let cancelled = false;
    async function leave() {
      const saved = await save();
      // A successful write clears dirty. Only the clean render resumes navigation.
      if (cancelled || saved) return;
      if (window.confirm("Your changes have not been saved. Leave anyway?"))
        blocker.proceed();
      else blocker.reset();
    }
    leave();
    return () => {
      cancelled = true;
    };
  }, [blocker, save, dirty]);
  useEffect(() => {
    if (!dirty) return undefined;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(
      () => save(scenes, activeSceneId),
      online ? 900 : 160,
    );
    return () => window.clearTimeout(timer.current);
  }, [activeSceneId, dirty, save, scenes, online]);

  useEffect(() => {
    const warn = (event) => {
      if (dirty) {
        event.preventDefault();
        event.returnValue = "You have unsaved script changes.";
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
    };
  }, [dirty, save]);

  const [focus, setFocus] = useState(false),
    [help, setHelp] = useState(false),
    [exporting, setExporting] = useState(false);
  const [suggest, setSuggest] = useState(null);
  const drag = useRef(null);
  const pages = useMemo(() => paginate(scenes), [scenes]);
  const names = useMemo(() => [...new Set(scenes.flatMap(cast))], [scenes]);
  const updateScenes = (updater, key) => {
    const next = typeof updater === "function" ? updater(scenes) : updater;
    if (next === scenes) return;
    if (!key || key !== lastEdit.current.key) {
      undoStack.current.push({ scenes, activeSceneId });
      if (undoStack.current.length > 120) undoStack.current.shift();
    }
    clearTimeout(lastEdit.current.timer);
    lastEdit.current = {
      key,
      timer: setTimeout(() => {
        lastEdit.current = {};
      }, 650),
    };
    redoStack.current = [];
    revision.current++;
    setScenes(renumber(next));
    setDirty(true);
    setSaveState("saving");
  };
  function travel(back) {
    const stack = back ? undoStack : redoStack;
    const item = stack.current.pop();
    if (!item) return;
    const opposite = back ? redoStack : undoStack;
    opposite.current.push({ scenes, activeSceneId });
    revision.current++;
    clearTimeout(lastEdit.current.timer);
    lastEdit.current = {};
    setScenes(item.scenes);
    setActiveSceneId(item.activeSceneId);
    setDirty(true);
    setSaveState("saving");
  }
  const updateScene = (field, value) =>
    updateScenes(
      (current) =>
        current.map((scene) =>
          scene.id === activeSceneId ? { ...scene, [field]: value } : scene,
        ),
      field + ":" + activeSceneId,
    );
  const updateBlock = (blockId, field, value) =>
    updateScenes(
      (current) =>
        current.map((scene) =>
          scene.id === activeSceneId
            ? {
                ...scene,
                blocks: scene.blocks.map((block) =>
                  block.id === blockId ? { ...block, [field]: value } : block,
                ),
              }
            : scene,
        ),
      blockId + field,
    );
  function addBlock(type = "action", after) {
    const block = { id: crypto.randomUUID(), type, content: "" };
    const blocks = activeScene.blocks.slice();
    blocks.splice(
      after ? blocks.findIndex((b) => b.id === after) + 1 : blocks.length,
      0,
      block,
    );
    updateScenes(scenes.map((s) => (s === activeScene ? { ...s, blocks } : s)));
    setTimeout(() => textareaRefs.current[block.id]?.focus(), 0);
  }
  function addScene() {
    const scene = newScene();
    updateScenes([...scenes, scene]);
    setActiveSceneId(scene.id);
  }
  function deleteScene() {
    if (
      scenes.length === 1 ||
      !window.confirm("Delete the scene and its production notes?")
    )
      return;
    const next = scenes.filter((s) => s !== activeScene);
    updateScenes(next);
    setActiveSceneId(next[0].id);
  }
  useEffect(() => {
    function key(e) {
      if (exporting) return;
      if (e.key === "Escape") {
        setHelp(false);
        setFocus(false);
        setSuggest(null);
        return;
      }
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const k = e.key.toLowerCase();
      if (!["s", "z", "y", "1", "2", "3", "4", "5"].includes(k)) return;
      e.preventDefault();
      if (k === "s") save();
      else if (k === "z" || k === "y") travel(k === "z" && !e.shiftKey);
      else addBlock(screenplayTypes[Number(k) - 1]);
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  function downloadBackup() {
    const text = scenes
      .map((s) =>
        [s.title, s.sceneTitle, s.heading, ...s.blocks.map((b) => b.content)]
          .filter(Boolean)
          .join("\n\n"),
      )
      .join("\n\n");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(
      new Blob([text], { type: "text/plain;charset=utf-8" }),
    );
    link.download =
      project.name +
      (episode ? " - Episode " + episode.number : "") +
      " - unsaved.txt";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  const leave = () => navigate(`/projects/${id}` + (episode ? "/script" : ""));
  const saveLabel =
    saveState === "local"
      ? "Saved offline"
      : saveState === "saving"
        ? "Saving"
        : saveState === "failed"
          ? "Save failed"
          : "Saved";

  return (
    <div
      className={
        "editor writer flex-1 min-h-0 flex flex-col " + (focus ? "zen" : "")
      }
    >
      <header className="h-16 bg-white border-b border-[#E8E2D8] flex items-center justify-between px-4 sm:px-6 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <button
            onClick={leave}
            className="w-9 h-9 rounded-lg hover:bg-[#F8F6F1] flex items-center justify-center text-[#6B6B6B]"
            aria-label="Back to project"
          >
            <FiArrowLeft size={19} />
          </button>
          <div className="min-w-0">
            <h1 className="font-semibold truncate">{project.name}</h1>
            {episode ? (
              <select
                aria-label="Switch episode"
                className="episode-switch"
                value={episode.id}
                onChange={(e) =>
                  navigate(
                    "/projects/" + id + "/script?episode=" + e.target.value,
                  )
                }
              >
                {episodesOf(project).map((e) => (
                  <option key={e.id} value={e.id}>
                    Episode {e.number} · {e.title}
                  </option>
                ))}
              </select>
            ) : (
              <button
                className="text-xs text-amber-200"
                onClick={() => navigate(shared ? "/" : "/script")}
              >
                {shared ? "Project feedback" : "Switch project"}
              </button>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span
            className={`flex items-center gap-1 text-xs mr-2 ${saveState === "failed" ? "text-red-500" : "text-[#8A8175]"}`}
          >
            {saveState === "saving" && <FiLoader className="animate-spin" />}
            {saveState === "saved" && <FiCheck />}
            {saveState === "failed" && <FiX />}
            {saveLabel}
          </span>
          <span className="hidden md:block text-xs text-[#8A8175] mr-2">
            {wordCount} words
          </span>
          <button
            onClick={() => save()}
            className="flex items-center gap-2 px-4 py-2 rounded-lg bg-[#B87518] text-white text-sm hover:bg-[#9E620F]"
          >
            <FiSave size={16} /> Save
          </button>
        </div>
      </header>
      {!online && (
        <div
          className="text-center text-sm py-2 bg-amber-950 text-amber-100"
          role="status"
        >
          Offline · Changes sync when you reconnect.
        </div>
      )}
      {notice && (
        <div
          className="flex items-center justify-center gap-3 py-2 text-sm"
          role="status"
        >
          Recovered your unsaved script from this browser.
          <button
            aria-label="Dismiss recovery message"
            onClick={() => setNotice(false)}
          >
            <FiX />
          </button>
        </div>
      )}
      {error && (
        <div className="saveError">
          <p role="alert">
            {error} {localStatus}
          </p>
          <button type="button" onClick={downloadBackup}>
            Download my text
          </button>
          {conflicts.length > 0 && (
            <section className="save-review">
              {conflicts.map((item, index) => (
                <fieldset key={item.path}>
                  <legend>{item.label}</legend>
                  {["mine", "saved"].map((key) => (
                    <label key={key}>
                      <input
                        type="radio"
                        name={"choice" + index}
                        checked={item.choice === key}
                        onChange={() =>
                          review(
                            conflicts.map((c) =>
                              c === item ? { ...c, choice: key } : c,
                            ),
                          )
                        }
                      />
                      {key === "mine" ? "My edit" : "Saved version"}
                      <span>{describeConflict(item[key])}</span>
                    </label>
                  ))}
                </fieldset>
              ))}
              <button
                className="gold"
                disabled={
                  saveState === "saving" || conflicts.some((c) => !c.choice)
                }
                onClick={() => save(scenes, activeSceneId, conflicts)}
              >
                Save selected changes
              </button>
            </section>
          )}
        </div>
      )}
      <div className="draft-tools">
        <button title="Undo" aria-label="Undo" onClick={() => travel(true)}>
          <FiRotateCcw />
        </button>
        <button title="Redo" aria-label="Redo" onClick={() => travel(false)}>
          <FiRotateCw />
        </button>
        <span title="Estimated at one minute per formatted page">
          {pages.length} {pages.length === 1 ? "page" : "pages"} · ~
          {pages.length} min
        </span>
        <button
          aria-label="Keyboard shortcuts"
          title="Keyboard shortcuts"
          onClick={() => setHelp(!help)}
        >
          <FiHelpCircle />
        </button>
        <button
          aria-label="Print"
          title="Print screenplay"
          onClick={() => window.print()}
        >
          <FiPrinter />
        </button>
        {!shared && (
          <button onClick={() => setExporting(true)} title="Download PDF">
            <FiDownload />
            PDF
          </button>
        )}
        <button
          title="Focus mode"
          aria-label="Focus mode"
          aria-pressed={focus}
          onClick={() => setFocus(!focus)}
        >
          {focus ? <FiMinimize /> : <FiMaximize />}
        </button>
      </div>
      {help && (
        <div className="keys">
          Ctrl or Cmd + S saves · Z undoes · Shift + Z redoes · 1–5 add elements
          in toolbar order · Enter adds the next element · Shift + Enter inserts
          a line · Esc exits focus
        </div>
      )}
      <div className="draft-body">
        <aside className="outline-list">
          <div className="outline-head">
            <b>Scenes · {scenes.length}</b>
            <button aria-label="Add scene" onClick={addScene}>
              <FiPlus />
            </button>
          </div>
          {scenes.map((s, i) => (
            <div
              key={s.id}
              draggable
              onDragStart={(e) => {
                drag.current = i;
                e.dataTransfer.setData("text/plain", s.id);
              }}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (drag.current !== null)
                  updateScenes(moveScene(scenes, drag.current, i));
              }}
              onDragEnd={() => (drag.current = null)}
              className={s === activeScene ? "chosen" : ""}
            >
              <button onClick={() => setActiveSceneId(s.id)}>
                {s.title}
                <small className="truncate">
                  {s.sceneTitle?.trim() || s.heading || "Untitled"}
                </small>
              </button>
              <button
                aria-label={"Move " + s.title + " up"}
                disabled={!i}
                onClick={() => updateScenes(moveScene(scenes, i, i - 1))}
              >
                <FiArrowUp />
              </button>
              <button
                aria-label={"Move " + s.title + " down"}
                disabled={i === scenes.length - 1}
                onClick={() => updateScenes(moveScene(scenes, i, i + 1))}
              >
                <FiArrowDown />
              </button>
            </div>
          ))}
          <button
            className="cut-scene"
            aria-label="Delete scene"
            onClick={deleteScene}
            disabled={scenes.length === 1}
          >
            <FiTrash2 /> Delete scene
          </button>
        </aside>
        <main key={activeSceneId} className="writing-area">
          <div className="elements">
            {screenplayTypes.map((type) => (
              <button key={type} onClick={() => addBlock(type)}>
                + {type}
              </button>
            ))}
          </div>
          <label className="scene-title-field">
            <span>Scene title</span>
            <input
              name="sceneTitle"
              autoComplete="off"
              value={activeScene.sceneTitle ?? ""}
              onChange={(e) => updateScene("sceneTitle", e.target.value)}
              onBlur={(e) => {
                const title = e.target.value.trim();
                if (title !== e.target.value) updateScene("sceneTitle", title);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  headingRef.current?.focus();
                }
              }}
            />
            <FiEdit3 aria-hidden="true" />
          </label>
          <article className="sheet">
            <div className="slug">
              <b>{scenes.indexOf(activeScene) + 1}</b>
              <textarea
                rows={1}
                ref={headingRef}
                aria-label="Scene heading"
                value={activeScene.heading}
                placeholder="INT. LOCATION - TIME"
                onChange={(e) => updateScene("heading", e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    if (activeScene.blocks.length)
                      textareaRefs.current[activeScene.blocks[0].id]?.focus();
                    else addBlock();
                  }
                }}
              />
            </div>
            {activeScene.blocks.map((block) => {
              const matches = names
                .filter(
                  (n) =>
                    n !== block.content.toUpperCase() &&
                    n.startsWith(block.content.toUpperCase()),
                )
                .slice(0, 6);
              const show =
                block.type === "character" &&
                suggest === block.id &&
                matches.length > 0;
              return (
                <div key={block.id} className={"element " + block.type}>
                  <select
                    aria-label="Element type"
                    value={block.type}
                    onChange={(e) =>
                      updateBlock(block.id, "type", e.target.value)
                    }
                  >
                    {screenplayTypes.map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                  </select>
                  <textarea
                    rows={1}
                    aria-label={block.type}
                    ref={(el) => {
                      textareaRefs.current[block.id] = el;
                    }}
                    value={block.content}
                    placeholder={"Enter " + block.type + "…"}
                    onFocus={() => setSuggest(block.id)}
                    onBlur={() => setSuggest(null)}
                    onChange={(e) => {
                      setSuggest(block.id);
                      updateBlock(block.id, "content", e.target.value);
                    }}
                    onKeyDown={(e) => {
                      if (e.nativeEvent.isComposing) return;
                      if (show && e.key === "Tab" && !e.shiftKey) {
                        e.preventDefault();
                        updateBlock(block.id, "content", matches[0]);
                        setSuggest(null);
                      }
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        addBlock(
                          ["character", "parenthetical"].includes(block.type)
                            ? "dialogue"
                            : "action",
                          block.id,
                        );
                      }
                    }}
                  />
                  {show && (
                    <div className="suggestions">
                      {matches.map((n) => (
                        <button
                          key={n}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => {
                            updateBlock(block.id, "content", n);
                            setSuggest(null);
                          }}
                        >
                          {n}
                        </button>
                      ))}
                    </div>
                  )}
                  <button
                    className="cut"
                    aria-label="Delete element"
                    onClick={() =>
                      updateScenes(
                        scenes.map((s) =>
                          s === activeScene
                            ? {
                                ...s,
                                blocks: s.blocks.filter((b) => b !== block),
                              }
                            : s,
                        ),
                      )
                    }
                  >
                    <FiTrash2 />
                  </button>
                </div>
              );
            })}
            {!activeScene.blocks.length && (
              <button onClick={() => addBlock()}>+ Add action</button>
            )}
          </article>
        </main>
      </div>
      {createPortal(
        <ScriptExport
          open={exporting}
          close={() => setExporting(false)}
          project={project}
          episodes={episode ? [{ ...episode, start: 0 }] : undefined}
          pages={pages}
        />,
        document.body,
      )}
      {createPortal(
        <div className="printed">
          {pages.map((rows, i) => (
            <section key={i}>
              {i > 0 && (
                <div style={{ left: "7.15in", top: ".5in" }}>{i + 1}.</div>
              )}
              {rows.map((r, j) => (
                <div
                  key={j}
                  style={{
                    left: r.x / 10 + "in",
                    top: 1 + j / 6 + "in",
                    fontWeight: r.bold ? 700 : 400,
                  }}
                >
                  {r.text}
                </div>
              ))}
            </section>
          ))}
        </div>,
        document.body,
      )}
    </div>
  );
}
export default ScriptEditorV2;
