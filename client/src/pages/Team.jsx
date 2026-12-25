import { useEffect, useState, lazy, Suspense } from "react";
import {
  Link,
  Route,
  Routes,
  useLocation,
  useSearchParams,
} from "react-router-dom";
import ScriptEditorV2 from "./ScriptEditorV2";
import Episodes from "./Episodes";
import "./episodes.css";
import { selectedEpisode, episodesOf, episodeScenes } from "../store";
import {
  FiArrowLeft,
  FiArrowUpRight,
  FiRefreshCw,
  FiUserPlus,
} from "react-icons/fi";
import { access, request } from "../api";
import { projects, findProject } from "../store";
import "./team.css";
const roleLabel = {
  ad: "AD (Assistant Director)",
  artist: "Artist",
  editor: "Editor",
  reviewer: "Reviewer",
};

const Prep = lazy(() => import("./Prep"));
const Revisions = lazy(() => import("./Revisions"));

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
            {g.episodes && (
              <p>
                {g.episodes
                  .map((e) => "Ep. " + e.number + " · " + e.title)
                  .join(", ")}
              </p>
            )}
            <p>
              {g.owner} · {roleLabel[g.role]} {g.accepted ? "" : "· Invitation"}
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
                    ? ["ad", "artist"].includes(g.role)
                      ? "Leave this project? Your cast or crew entry and shoot-day assignments will also be removed."
                      : "Leave this shared project?"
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
      <option value="ad">AD (Assistant Director)</option>
      <option value="artist">Artist</option>
      <option value="editor">Editor</option>
    </>
  );
}
function EpisodeChecks({ episodes, checked }) {
  return (
    <fieldset className="team-choices">
      <legend>Episode access</legend>
      {episodes.map((e) => (
        <label key={e.id}>
          <input
            type="checkbox"
            name="episodes"
            value={e.id}
            defaultChecked={checked.includes(e.id)}
          />
          Episode {e.number} · {e.title}
        </label>
      ))}
    </fieldset>
  );
}
function Members({ project, episode }) {
  const episodes = episodesOf(project);
  const [all, showAll] = useState(false);
  const [warning, warn] = useState("");
  function chosen(form) {
    const ids = new FormData(form).getAll("episodes");
    warn(ids.length ? "" : "Choose at least one episode.");
    return ids.length ? ids : null;
  }
  const { rows, change, busy, status, retry } = useRows(
    "projects/" + project.id + "/team",
  );
  async function invite(e) {
    e.preventDefault();
    const form = e.currentTarget;
    const { email, role } = Object.fromEntries(new FormData(form));
    const episodeIds = episode ? chosen(form) : undefined;
    if (episodeIds === null) return;
    if (await change("POST", { email, role, episodeIds })) form.reset();
  }
  return (
    <section className="team-members">
      <div className="team-title">
        <h2>{episode ? "Episode access" : "Project access"}</h2>
        {retry}
      </div>
      <p>
        Owners and ADs can edit the script. Only the owner can restore drafts.
        Everyone can read and leave notes. ADs and Editors can manage
        pre-production, including contact details.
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
        {episode && (
          <EpisodeChecks episodes={episodes} checked={[episode.id]} />
        )}
        <button className="gold" disabled={busy}>
          <FiUserPlus />
          Invite
        </button>
      </form>
      <p>
        Registered users see invitations on their dashboard and in Team. No
        email is sent.
      </p>
      {warning && <p role="alert">{warning}</p>}
      {status}
      {episode && (
        <>
          <div className="team-title team-scope">
            <strong>{all ? "Series team" : "Episode team"}</strong>
            <button onClick={() => showAll(!all)}>
              {all ? "Show episode team" : "Manage all members"}
            </button>
          </div>
          <p>
            Each member has one role across their selected episodes. Edit their
            access to add or remove episodes.
          </p>
        </>
      )}
      {rows
        ?.filter((g) => !episode || all || g.episodeIds?.includes(episode.id))
        .map((g) => (
          <div key={g.id} className="team-row">
            <div>
              <strong>{g.name}</strong>
              <p>
                {g.email} · {g.accepted ? "Active" : "Invited"}
              </p>
              {episode && (
                <p>
                  {g.episodeIds.length
                    ? "Episodes " +
                      episodes
                        .filter((e) => g.episodeIds.includes(e.id))
                        .map((e) => e.number)
                        .join(", ")
                    : "No current episodes"}
                </p>
              )}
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
                if (
                  window.confirm(
                    "Remove access for " +
                      g.name +
                      (episode ? " across all episodes?" : "?") +
                      (g.accepted && ["ad", "artist"].includes(g.role)
                        ? " This also removes their cast or crew entry and shoot-day assignments."
                        : ""),
                  )
                )
                  change("PATCH", { role: "remove" }, "/" + g.id);
              }}
            >
              {g.accepted
                ? episode
                  ? "Remove from series"
                  : "Remove"
                : "Cancel invite"}
            </button>
            {episode && (
              <details className="team-edit" key={g.episodeIds.join(",")}>
                <summary>Edit episode access</summary>
                <form
                  onSubmit={async (event) => {
                    event.preventDefault();
                    const episodeIds = chosen(event.currentTarget);
                    if (episodeIds)
                      await change("PATCH", { episodeIds }, "/" + g.id);
                  }}
                >
                  <EpisodeChecks episodes={episodes} checked={g.episodeIds} />
                  {g.accepted && ["ad", "artist"].includes(g.role) && (
                    <p>
                      Removing episode access also removes this member from that
                      episode’s cast or crew and shoot days.
                    </p>
                  )}
                  <button className="gold" disabled={busy}>
                    Save access
                  </button>
                </form>
              </details>
            )}
          </div>
        ))}
    </section>
  );
}

function Notes({ project, role = "owner", episode }) {
  const archive = episode?.id === "legacy";
  const { rows, change, busy, status, retry } = useRows(
    "projects/" +
      project.id +
      "/notes" +
      (episode ? "?episode=" + episode.id : ""),
  );
  const scenes = episodeScenes(project, episode);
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
      <p>
        {archive
          ? "Earlier series notes without a current episode are visible only to you."
          : episode
            ? "Only people with access to this episode can see these notes."
            : "Everyone with project access can see these notes."}
      </p>
      {!archive && (
        <form onSubmit={post}>
          <select
            aria-label="Feedback scene"
            value={scene}
            onChange={(e) => setScene(e.target.value)}
          >
            <option value="">
              {episode ? "Whole episode" : "Whole project"}
            </option>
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
      )}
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
                : episode
                  ? archive
                    ? "Series"
                    : "Episode " + episode.number
                  : "Project"}
            </strong>
            <p>
              {new Date(n.at).toLocaleString()} ·{" "}
              {n.resolved ? "Resolved" : "Open"}
            </p>
            <div>{n.body}</div>
            {["owner", "ad", "editor"].includes(role) && (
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

function EpisodeMenu({ project, episode, owner }) {
  const [, setParams] = useSearchParams();
  return (
    <div className="episode-history">
      <label>
        Feedback episode
        <select
          value={episode?.id || ""}
          onChange={(e) => setParams({ episode: e.target.value })}
        >
          {!episode && (
            <option value="" disabled>
              Choose an episode
            </option>
          )}
          {episodesOf(project).map((e) => (
            <option key={e.id} value={e.id}>
              Episode {e.number} · {e.title}
            </option>
          ))}
          {owner && <option value="legacy">Previous series notes</option>}
        </select>
      </label>
    </div>
  );
}
function Shared() {
  const { role, projectId, owner } = access();
  const project = findProject(projectId);
  const base = "/projects/" + projectId;
  const location = useLocation(),
    { pathname } = location;
  const series = project.type === "Web Series";
  const episode = series ? selectedEpisode(project, location) : undefined;
  const reading =
    episode ||
    (!new URLSearchParams(location.search).has("episode")
      ? episodesOf(project)[0]
      : undefined);
  const planner = ["ad", "editor"].includes(role);
  const canWrite = role === "ad";
  if (canWrite && pathname === base + "/script" && (!series || episode))
    return (
      <div className="workspace writing">
        <Routes>
          <Route
            path="/projects/:id/script"
            element={
              <ScriptEditorV2 shared episode={episode} key={episode?.id} />
            }
          />
        </Routes>
      </div>
    );
  const links = planner
    ? [
        ["Script & feedback", ""],
        ...(canWrite
          ? [
              [series ? "Episodes" : "Edit script", "/script"],
              ["Script updates", "/updates"],
            ]
          : []),
        ["Pre-production", "/prep"],
      ]
    : [];
  const overview = (
    <section className="team-page">
      <h1>{project.name}</h1>
      <p>
        Shared by {owner} · {roleLabel[role]} ·{" "}
        {canWrite ? "Can edit script" : "Read-only script"}
      </p>
      {series && <EpisodeMenu project={project} episode={reading} />}
      {series && !reading ? (
        <p>Episode unavailable.</p>
      ) : (
        <div key={reading?.id} className="team-columns">
          <div className="team-reader">
            <h2>Screenplay</h2>
            {episodeScenes(project, reading).map((s) => (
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
          <Notes project={project} role={role} episode={reading} />
        </div>
      )}
    </section>
  );
  return (
    <div className="workspace">
      <header className="hub-header team-header">
        <a href="/team">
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
              to={
                base +
                path +
                (reading && path !== "/script" ? "?episode=" + reading.id : "")
              }
            >
              {name}
            </Link>
          ))}
        </div>
        <span>{roleLabel[role]}</span>
      </header>
      <main className="shell">
        <div className="content">
          {canWrite && series && pathname === base + "/script" ? (
            <Episodes project={project} shared />
          ) : canWrite && pathname === base + "/updates" ? (
            <Suspense fallback={<p>Loading drafts…</p>}>
              <Revisions project={project} shared />
            </Suspense>
          ) : planner && pathname === base + "/prep" ? (
            <Suspense fallback={<p>Loading…</p>}>
              <Prep project={project} />
            </Suspense>
          ) : (
            overview
          )}
        </div>
      </main>
    </div>
  );
}

export default function Team({ project, shared }) {
  const [params] = useSearchParams();
  if (shared) return <Shared />;
  if (!project) return <Inbox />;
  const series = project.type === "Web Series";
  const list = episodesOf(project);
  const archive = series && params.get("episode") === "legacy";
  const episode = archive
    ? { id: "legacy" }
    : params.has("episode")
      ? list.find((e) => e.id === params.get("episode"))
      : list[0];
  return (
    <section className="team-page">
      <Link to={"/projects/" + project.id}>
        <FiArrowLeft />
        Back to project
      </Link>
      <h1>{project.name}</h1>
      {series && <EpisodeMenu project={project} episode={episode} owner />}
      {series && !episode ? (
        <p>
          {list.length
            ? "Select an available episode."
            : "Add an episode before inviting your team."}
        </p>
      ) : (
        <div key={episode?.id || project.id} className="team-columns">
          {!archive && <Members project={project} episode={episode} />}
          <Notes project={project} episode={episode} />
        </div>
      )}
    </section>
  );
}
