import { useEffect, useRef, useState, lazy, Suspense } from "react";
import { Link, Routes, Route, useLocation } from "react-router-dom";
import {
  FiArrowLeft,
  FiArrowUpRight,
  FiRefreshCw,
  FiUserPlus,
} from "react-icons/fi";
import { access, request } from "../api";
import { projects, findProject, loadScenes } from "../store";
import ScriptEditorV2 from "./ScriptEditorV2";
import ScenesManagement from "./ScenesManagement";
import Revisions from "./Revisions";
import "./team.css";

const Prep = lazy(() => import("./Prep"));

function useRows(path) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [tick, reload] = useState(0);
  function refresh() {
    reload((n) => n + 1);
  }
  useEffect(() => {
    let active = true;
    request(path)
      .then((result) => {
        if (active) {
          setRows(result);
          setError("");
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [path, tick]);
  async function change(method, body, suffix = "") {
    if (busy) return false;
    setBusy(true);
    setError("");
    try {
      await request(path + suffix, method, body);
      refresh();
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  const status = error ? (
    <p role="alert">{error}</p>
  ) : !rows ? (
    <p>Loading…</p>
  ) : null;
  const retry = (
    <button
      className="team-refresh"
      disabled={busy}
      onClick={refresh}
      aria-label="Refresh list"
    >
      <FiRefreshCw />
      Refresh
    </button>
  );
  return { rows, change, busy, status, retry };
}

function Inbox() {
  const { rows, change, busy, status, retry } = useRows("team");
  return (
    <section className="team-page">
      <div className="team-title">
        <h1>Team</h1>
        {retry}
      </div>
      <h2>Shared with me</h2>
      {status}
      {rows?.length === 0 && <p>Project invitations will appear here.</p>}
      {rows?.map((g) => (
        <div className="team-row" key={g.id}>
          <div>
            <strong>{g.project}</strong>
            <p>
              {g.owner} · {g.role} {g.accepted ? "" : "· Invitation"}
            </p>
          </div>
          {g.accepted ? (
            <a className="gold" href={"/shared/" + g.id + "/"}>
              Open project <FiArrowUpRight />
            </a>
          ) : (
            <button
              className="gold"
              disabled={busy}
              onClick={() => change("PATCH", { action: "accept" }, "/" + g.id)}
            >
              Accept
            </button>
          )}
          <button
            disabled={busy}
            onClick={() => {
              if (
                window.confirm(
                  g.accepted
                    ? "Leave this shared project?"
                    : "Decline this invitation?",
                )
              )
                change(
                  "PATCH",
                  { action: g.accepted ? "leave" : "decline" },
                  "/" + g.id,
                );
            }}
          >
            {g.accepted ? "Leave" : "Decline"}
          </button>
        </div>
      ))}
      <h2>My projects</h2>
      {!projects().length && <p>Create a project to invite collaborators.</p>}
      {projects().map((p) => (
        <Link
          className="team-row"
          key={p.id}
          to={"/projects/" + p.id + "/team"}
        >
          <strong>{p.name}</strong>
          <span>
            Manage team <FiArrowUpRight />
          </span>
        </Link>
      ))}
    </section>
  );
}

function Roles() {
  return (
    <>
      <option value="reviewer">Reviewer</option>
      <option value="editor">Editor</option>
    </>
  );
}
function Members({ project }) {
  const { rows, change, busy, status, retry } = useRows(
    "projects/" + project.id + "/team",
  );
  async function invite(e) {
    e.preventDefault();
    const form = e.currentTarget;
    if (await change("POST", Object.fromEntries(new FormData(form))))
      form.reset();
  }
  return (
    <section className="team-members">
      <div className="team-title">
        <h2>Project access</h2>
        {retry}
      </div>
      <p>
        Reviewers can read the script and leave notes. Editors can also change
        the script, restore drafts and manage production plans, including
        contact details.
      </p>
      <form onSubmit={invite}>
        <label>
          Account email
          <input
            required
            type="email"
            name="email"
            maxLength={254}
            autoComplete="off"
          />
        </label>
        <label>
          Access
          <select name="role">
            <Roles />
          </select>
        </label>
        <button className="gold" disabled={busy}>
          <FiUserPlus />
          Invite
        </button>
      </form>
      <p>
        Registered users see invitations on their dashboard and in Team. No
        email is sent.
      </p>
      {status}
      {rows?.map((g) => (
        <div key={g.id} className="team-row">
          <div>
            <strong>{g.name}</strong>
            <p>
              {g.email} · {g.accepted ? "Active" : "Invited"}
            </p>
          </div>
          <select
            disabled={busy}
            aria-label={"Access for " + g.email}
            value={g.role}
            onChange={(e) =>
              change("PATCH", { role: e.target.value }, "/" + g.id)
            }
          >
            <Roles />
          </select>
          <button
            disabled={busy}
            onClick={() => {
              if (window.confirm("Remove access for " + g.name + "?"))
                change("PATCH", { role: "remove" }, "/" + g.id);
            }}
          >
            {g.accepted ? "Remove" : "Cancel invite"}
          </button>
        </div>
      ))}
    </section>
  );
}

function Notes({ project, role = "owner" }) {
  const { rows, change, busy, status, retry } = useRows(
    "projects/" + project.id + "/notes",
  );
  const scenes = loadScenes(project);
  const [scene, setScene] = useState("");
  const [open, filter] = useState(false);
  const visible = rows?.filter(
    (n) => (!scene || n.sceneId === scene) && (!open || !n.resolved),
  );
  async function post(e) {
    e.preventDefault();
    const field = e.currentTarget.elements.body;
    if (await change("POST", { sceneId: scene, body: field.value }))
      field.value = "";
  }
  return (
    <section className="team-notes">
      <div className="team-title">
        <h2>Feedback</h2>
        {retry}
      </div>
      <p>Everyone with project access can see these notes.</p>
      <form onSubmit={post}>
        <select
          aria-label="Feedback scene"
          value={scene}
          onChange={(e) => setScene(e.target.value)}
        >
          <option value="">Whole project</option>
          {scenes.map((s) => (
            <option key={s.id} value={s.id}>
              {s.title} · {s.heading || "Untitled scene"}
            </option>
          ))}
        </select>
        <textarea
          aria-label="Feedback note"
          name="body"
          disabled={busy}
          required
          maxLength={1500}
          placeholder="Leave a note for the team"
        />
        <div className="team-title">
          <label>
            <input
              type="checkbox"
              checked={open}
              onChange={(e) => filter(e.target.checked)}
            />{" "}
            Open only
          </label>
          <button className="gold" disabled={busy}>
            Post note
          </button>
        </div>
      </form>
      {status}
      {visible?.length === 0 && <p>No notes here yet.</p>}
      {visible
        ?.slice()
        .reverse()
        .map((n) => (
          <article key={n.id}>
            <strong>
              {n.author} ·{" "}
              {n.sceneId
                ? scenes.find((s) => s.id === n.sceneId)?.title ||
                  "Removed scene"
                : "Project"}
            </strong>
            <p>
              {new Date(n.at).toLocaleString()} ·{" "}
              {n.resolved ? "Resolved" : "Open"}
            </p>
            <div>{n.body}</div>
            {role !== "reviewer" && (
              <button
                disabled={busy}
                onClick={() =>
                  change("PATCH", { id: n.id, resolved: !n.resolved })
                }
              >
                {n.resolved ? "Reopen" : "Resolve"}
              </button>
            )}
            {(role === "owner" || n.mine) && (
              <button
                disabled={busy}
                onClick={() => {
                  if (window.confirm("Delete this note?"))
                    change("DELETE", { id: n.id });
                }}
              >
                Delete note
              </button>
            )}
          </article>
        ))}
    </section>
  );
}

function Shared() {
  const { role, projectId, owner } = access();
  const project = findProject(projectId);
  const base = "/projects/" + projectId;
  const { pathname } = useLocation();
  const editor = useRef(null);
  const editing = role === "editor" && pathname === base + "/script";
  const links =
    role === "editor"
      ? [
          ["Feedback", ""],
          ["Script", "/script"],
          ["Scenes", "/scenes"],
          ["Pre-production", "/prep"],
          ["Updates", "/updates"],
        ]
      : [];
  async function exit(e) {
    e.preventDefault();
    if (!editor.current || (await editor.current.flush()))
      window.location.assign("/team");
  }
  const overview = (
    <section className="team-page">
      <h1>{project.name}</h1>
      <p>
        Shared by {owner} · {role}
      </p>
      <div className="team-columns">
        {role === "editor" ? (
          <div>
            <h2>Project workspace</h2>
            <p>
              Edits save to the shared project. Reload to see the latest saved
              version before editing.
            </p>
            {links.slice(1).map(([name, path]) => (
              <Link key={path} className="team-row" to={base + path}>
                {name}
                <FiArrowUpRight />
              </Link>
            ))}
          </div>
        ) : (
          <div className="team-reader">
            <h2>Screenplay</h2>
            {loadScenes(project).map((s) => (
              <article key={s.id}>
                <h3>
                  {s.title} · {s.heading || "Untitled scene"}
                </h3>
                {s.blocks.map((b) => (
                  <p key={b.id} className={b.type}>
                    {b.content}
                  </p>
                ))}
              </article>
            ))}
          </div>
        )}
        <Notes project={project} role={role} />
      </div>
    </section>
  );
  return (
    <div className={editing ? "workspace writing" : "workspace"}>
      <header className="hub-header team-header">
        <a href="/team" onClick={exit}>
          <FiArrowLeft />
          Team
        </a>
        <div>
          {links.map(([name, path]) => (
            <Link
              key={path}
              aria-current={
                pathname === base + path || (!path && pathname === "/")
                  ? "page"
                  : undefined
              }
              to={base + path}
            >
              {name}
            </Link>
          ))}
        </div>
        <span>{role}</span>
      </header>
      {editing ? (
        <Routes>
          <Route
            path="/projects/:id/script"
            element={<ScriptEditorV2 ref={editor} shared />}
          />
        </Routes>
      ) : (
        <main className="shell">
          <div className="content">
            {role === "editor" && pathname.startsWith(base + "/") ? (
              <Routes>
                <Route
                  path="/projects/:id/scenes"
                  element={<ScenesManagement />}
                />
                <Route
                  path="/projects/:id/prep"
                  element={
                    <Suspense fallback={<p>Loading…</p>}>
                      <Prep project={project} />
                    </Suspense>
                  }
                />
                <Route
                  path="/projects/:id/updates"
                  element={<Revisions project={project} />}
                />
                <Route path="*" element={overview} />
              </Routes>
            ) : (
              overview
            )}
          </div>
        </main>
      )}
    </div>
  );
}

export default function Team({ project, shared }) {
  if (shared) return <Shared />;
  if (!project) return <Inbox />;
  return (
    <section className="team-page">
      <Link to={"/projects/" + project.id}>
        <FiArrowLeft />
        Back to project
      </Link>
      <h1>{project.name}</h1>
      <div className="team-columns">
        <Members project={project} />
        <Notes project={project} />
      </div>
    </section>
  );
}
