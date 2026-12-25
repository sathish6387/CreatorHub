import "./pages/writing.css";
import Auth from "./Auth";
import "./access.css";
import { syncClosed } from "./syncClosed";
import { write, deleteProject, sharedBase, offlineLibrary } from "./api";
import { lazy, Suspense, useState, useEffect, useRef } from "react";
import {
  createBrowserRouter,
  RouterProvider,
  Routes,
  Route,
  Link,
  useNavigate,
  useLocation,
} from "react-router-dom";
import {
  FiPlus,
  FiSearch,
  FiX,
  FiFolder,
  FiTrash2,
  FiArrowRight,
  FiUsers,
} from "react-icons/fi";
import Navigation from "./components/Navigation";
import ProjectImage from "./components/ProjectImage";
import { setProjectImage } from "./store";
import CreateProjectModal from "./components/CreateProjectModal";
import { Gallery, Activity, Feature } from "./pages/Dashboard";
import Studio from "./pages/Studio";
import Episodes from "./pages/Episodes";
import { selectedEpisode, episodesOf } from "./store";
import ScriptEditorV2 from "./pages/ScriptEditorV2";
import ScenesManagement from "./pages/ScenesManagement";
import { projects, findProject, create, script, read } from "./store";

const Prep = lazy(() => import("./pages/Prep"));
const Team = lazy(() => import("./pages/Team"));
const Revisions = lazy(() => import("./pages/Revisions"));

function DeleteDialog({ project, close, done }) {
  const dialog = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const node = dialog.current;
    node.showModal();
    return () => node.close();
  }, []);
  async function remove() {
    setBusy(true);
    try {
      await deleteProject(project.id);
      done();
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }
  return (
    <dialog
      ref={dialog}
      className="delete-dialog"
      aria-labelledby="delete-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <h2 id="delete-title">Delete “{project.name}”?</h2>
      <p>
        This permanently deletes the project, budget, pre-production records,
        screenplay, scene plans and update history from your account. This
        cannot be undone.
      </p>
      {error && <p role="alert">{error}</p>}
      <div className="actions">
        <button className="glass" disabled={busy} onClick={close}>
          Cancel
        </button>
        <button className="gold" disabled={busy} onClick={remove}>
          {busy ? "Deleting…" : "Delete project"}
        </button>
      </div>
    </dialog>
  );
}
function Workspace() {
  const location = useLocation(),
    { pathname } = location,
    navigate = useNavigate();
  const [panel, set] = useState(""),
    [query, search] = useState("");
  const [target, askDelete] = useState(null);
  const [, refresh] = useState(0);
  const [format, setFormat] = useState("Short Film");
  const home = pathname === "/";
  const section = pathname.split("/").at(-1);
  const editor = useRef(null);
  const [favorites, fav] = useState(() =>
    read("creatorhub:stars", []).filter((id) => findProject(id)),
  );
  const items = projects(),
    current = findProject(pathname.split("/")[2]);
  const series = current?.type === "Web Series";
  const episode = series ? selectedEpisode(current, location) : undefined;
  const editing =
    /^\/projects\/[^/]+\/script$/.test(pathname) && (!series || episode);
  const close = () => {
    set("");
    search("");
  };
  useEffect(() => {
    const key = (e) => {
      if (e.key === "Escape") close();
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        set("search");
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  const toggle = async (id) => {
    const next = favorites.includes(id)
      ? favorites.filter((i) => i !== id)
      : [...favorites, id];
    try {
      await write("stars", next);
      fav(next);
    } catch (e) {
      window.alert(e.message);
    }
  };
  const props = { items, favorites, toggle, askDelete };
  const sections = {
    script: "Script editor",
    scenes: "Scenes",
    prep: "Pre-production",
    updates: "Script updates",
  };
  const title =
    section === "team"
      ? "Team"
      : sections[section] || (current ? "Project overview" : "Projects");
  const choosing = pathname === "/" + section && Boolean(sections[section]);
  const results = items
    .filter((p) =>
      [
        p.name,
        p.type,
        ...(script(p.id).scenes || []).flatMap((s) => [
          s.sceneTitle,
          s.heading,
          ...s.blocks.map((b) => b.content),
        ]),
      ]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
    )
    .map((p) => (
      <Link
        key={p.id}
        to={"/projects/" + p.id + (choosing ? "/" + section : "")}
        onClick={close}
      >
        <FiFolder />
        {p.name}
        <FiArrowRight />
      </Link>
    ));
  return (
    <div className={editing ? "workspace writing" : "workspace"}>
      <Navigation
        search={() => set("search")}
        hasProjects={items.length > 0}
        starred={items.filter((p) => favorites.includes(p.id))}
        editor={editor}
      />
      {editing ? (
        <Routes>
          <Route
            path="/projects/:id/script"
            element={
              <ScriptEditorV2
                ref={editor}
                episode={episode}
                key={pathname + (episode?.id || "")}
              />
            }
          />
        </Routes>
      ) : home ? (
        <Studio
          {...props}
          key={items.length}
          start={(type = "Short Film") => {
            setFormat(type);
            set("new");
          }}
        />
      ) : (
        <>
          <main className="shell overflow-x-hidden w-full max-w-full">
            <div className="content">
              {!!items.length && (
                <div className="page-tools">
                  {current && sections[section] ? (
                    <div className="section-crumb">
                      <Link to={"/" + section}>← {title}</Link>
                      <strong>
                        {current.name}
                        {episode
                          ? " · Episode " +
                            episode.number +
                            " · " +
                            episode.title
                          : ""}
                      </strong>
                    </div>
                  ) : (
                    <strong>{title}</strong>
                  )}
                  <button className="gold" onClick={() => set("new")}>
                    <FiPlus />
                    New project
                  </button>
                </div>
              )}
              {section === "team" ? (
                <Suspense fallback={<p>Opening team…</p>}>
                  <Team project={current} />
                </Suspense>
              ) : !items.length ? (
                <section className="feature welcome">
                  <img className="still" src="/screenplay.jpg" alt="" />
                  <div className="heroCopy">
                    <h1 className="w-full max-w-6xl">
                      Start your first project
                    </h1>
                    <p>
                      Write your script, plan scenes and track changes in one
                      place.
                    </p>
                    <div className="actions">
                      <button className="gold" onClick={() => set("new")}>
                        <FiPlus />
                        New project
                      </button>
                    </div>
                  </div>
                </section>
              ) : (
                <Routes>
                  <Route
                    path="/projects"
                    element={<Gallery {...props} all />}
                  />
                  {Object.keys(sections).map((key) => (
                    <Route
                      key={key}
                      path={"/" + key}
                      element={<Gallery {...props} all section={key} />}
                    />
                  ))}
                  <Route
                    path="/projects/:id/script"
                    element={series ? <Episodes project={current} /> : null}
                  />
                  <Route
                    path="/projects/:id/updates"
                    element={
                      <Suspense fallback={<p role="status">Loading drafts…</p>}>
                        <Revisions project={current} />
                      </Suspense>
                    }
                  />
                  <Route
                    path="/projects/:id"
                    element={
                      current ? (
                        <>
                          {series ? (
                            <Episodes project={current} />
                          ) : (
                            <Feature p={current} detail />
                          )}
                          <div className="actions flex-wrap">
                            {series && (
                              <>
                                <Link
                                  className="glass"
                                  to={"/projects/" + current.id + "/scenes"}
                                >
                                  Episode scenes
                                </Link>
                                <Link
                                  className="glass"
                                  to={"/projects/" + current.id + "/updates"}
                                >
                                  Script updates
                                </Link>
                                <Link
                                  className="glass"
                                  to={"/projects/" + current.id + "/prep"}
                                >
                                  Pre-production
                                </Link>
                              </>
                            )}
                            <Link
                              className="gold"
                              to={
                                "/projects/" + current.id + "/prep?view=budget"
                              }
                            >
                              Production budget
                            </Link>
                            <Link
                              className="glass"
                              to={"/projects/" + current.id + "/team"}
                            >
                              <FiUsers />
                              Team & feedback
                            </Link>
                          </div>
                          <section className="detail">
                            <div className="heading flex-wrap gap-3">
                              <h2>{current.name}</h2>
                              <button
                                className="remove-action"
                                onClick={() => askDelete(current)}
                              >
                                <FiTrash2 />
                                Delete project
                              </button>
                            </div>
                            <ProjectImage
                              image={current.image}
                              onChange={async (image) => {
                                await setProjectImage(current.id, image);
                                refresh((n) => n + 1);
                              }}
                            />
                            <p>{current.description}</p>
                            <p>
                              {[
                                current.status,
                                current.startDate,
                                current.targetDate,
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                            </p>
                          </section>
                          <Activity items={[current]} all />
                        </>
                      ) : (
                        <Link to="/projects">Return to projects</Link>
                      )
                    }
                  />
                  <Route
                    path="/projects/:id/scenes"
                    element={
                      series && !episode ? (
                        <Episodes project={current} planning />
                      ) : (
                        <ScenesManagement
                          key={pathname + (episode?.id || "")}
                          episode={episode}
                        />
                      )
                    }
                  />
                  <Route
                    path="/projects/:id/prep"
                    element={
                      <Suspense
                        fallback={<p role="status">Loading pre-production…</p>}
                      >
                        <Prep project={current} />
                      </Suspense>
                    }
                  />
                  <Route path="*" element={<Gallery {...props} all />} />
                </Routes>
              )}
            </div>
          </main>
        </>
      )}
      {target && (
        <DeleteDialog
          project={target}
          close={() => askDelete(null)}
          done={() => {
            fav(favorites.filter((id) => id !== target.id));
            askDelete(null);
            if (current || !projects().length)
              navigate(!projects().length ? "/" : "/projects", {
                replace: true,
              });
          }}
        />
      )}
      {panel === "new" && (
        <div className="shell">
          <CreateProjectModal
            initialType={format}
            onClose={close}
            onCreate={async (p) => {
              await create(p);
              navigate(
                "/projects/" +
                  p.id +
                  (choosing && p.type !== "Web Series" ? "/" + section : ""),
              );
            }}
          />
        </div>
      )}
      {panel === "search" && (
        <div className="shade" onClick={close}>
          <div
            className="lookup"
            role="dialog"
            aria-label="Search projects"
            onClick={(e) => e.stopPropagation()}
          >
            <label>
              <FiSearch />
              <input
                autoFocus
                value={query}
                onChange={(e) => search(e.target.value)}
                placeholder="Search projects or script text"
              />
              <button aria-label="Close" onClick={close}>
                <FiX />
              </button>
            </label>
            {results.length ? results : <p>No projects found</p>}
          </div>
        </div>
      )}
    </div>
  );
}
function PendingSync() {
  const { pathname, search } = useLocation();
  const [pending, setPending] = useState([]);
  useEffect(() => {
    let alive = true,
      timer;
    async function sync() {
      clearTimeout(timer);
      if (!navigator.onLine) return;
      const links = await syncClosed(
        new URL(pathname + search, location.origin),
      ).catch(() => []);
      if (!alive) return;
      setPending(links);
      if (links.length) timer = setTimeout(sync, 30000);
    }
    window.addEventListener("online", sync);
    sync();
    return () => {
      alive = false;
      clearTimeout(timer);
      window.removeEventListener("online", sync);
    };
  }, [pathname, search]);
  return pending.length ? (
    <Link
      className="fixed z-50 bottom-3 right-3 rounded bg-amber-200 p-3 text-black"
      to={pending[0]}
    >
      Offline edits pending · Open script
    </Link>
  ) : null;
}

function OfflineScripts() {
  useEffect(() => {
    const reload = () => window.location.reload();
    window.addEventListener("online", reload);
    return () => window.removeEventListener("online", reload);
  }, []);
  return (
    <main className="mx-auto max-w-2xl p-6">
      <h1 className="text-2xl font-semibold">Offline scripts</h1>
      <p className="my-4">
        Keep writing here. Changes sync when you reconnect.
      </p>
      {projects().map((project) => {
        const path = "/projects/" + project.id + "/script";
        return (
          <section key={project.id} className="my-4">
            {project.type === "Web Series" ? (
              <>
                <h2>{project.name}</h2>
                {episodesOf(project).map((ep) => (
                  <Link
                    className="block py-3 text-amber-200"
                    key={ep.id}
                    to={path + "?episode=" + ep.id}
                  >
                    Episode {ep.number} · {ep.title}
                  </Link>
                ))}
              </>
            ) : (
              <Link className="block py-3 text-amber-200" to={path}>
                {project.name}
              </Link>
            )}
          </section>
        );
      })}
      <a href="/" className="gold">
        Reconnect to dashboard
      </a>
    </main>
  );
}
function Screen() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  if (offlineLibrary()) {
    const project = findProject(pathname.split("/")[2]);
    if (
      !project ||
      !/^\/projects\/[^/]+\/script$/.test(pathname) ||
      (project.type === "Web Series" &&
        !selectedEpisode(project, window.location))
    )
      return <OfflineScripts />;
  }
  if (sharedBase)
    return (
      <Suspense
        fallback={<main className="access">Opening shared project…</main>}
      >
        <Team shared />
      </Suspense>
    );
  if (
    /^\/projects\/[^/]+\/(script|scenes|updates|prep)$/.test(pathname) &&
    !findProject(pathname.split("/")[2])
  )
    return (
      <div className="access">
        <Link className="gold" to="/">
          Project unavailable. Return to dashboard
        </Link>
      </div>
    );
  return <Workspace key={pathname} />;
}
const router = createBrowserRouter(
  [
    {
      path: "*",
      element: (
        <Auth>
          <PendingSync />
          <Screen />
        </Auth>
      ),
    },
  ],
  { basename: sharedBase || "/" },
);
export default function App() {
  return <RouterProvider router={router} />;
}
