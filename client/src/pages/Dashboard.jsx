import { useState } from "react";
import { Link } from "react-router-dom";
import {
  FiArrowRight,
  FiEdit3,
  FiClock,
  FiStar,
  FiChevronRight,
  FiLayers,
  FiPlus,
  FiTrash2,
  FiFilm,
  FiUsers,
} from "react-icons/fi";
import { ago, updates } from "../store";

export function Feature({ p, detail, children }) {
  const path = "/projects/" + p.id;
  return (
    <section className="feature">
      {p.image && <img key={p.id} className="still" src={p.image} alt="" />}
      <div className="heroCopy">
        <div className="kicker">
          {detail ? "Project overview" : "Continue writing"}
        </div>
        <h1 className="w-full max-w-6xl" title={p.name}>
          {p.name}
        </h1>
        <div className="meta">
          <span>
            <FiFilm />
            {p.type}
          </span>
          {p.genre && <span>{p.genre}</span>}
          <span>
            <FiClock />
            Edited {ago(p.time).toLowerCase()}
          </span>
        </div>
        <div className="actions flex-wrap">
          <Link className="gold" to={path + "/script"}>
            <FiEdit3 />
            {detail ? "Open script" : "Resume writing"}
          </Link>
          <Link className="glass" to={detail ? path + "/scenes" : path}>
            {detail ? (
              <>
                <FiLayers />
                Manage scenes
              </>
            ) : (
              <>
                View project
                <FiArrowRight />
              </>
            )}
          </Link>
          {detail && (
            <Link className="glass" to={path + "/prep"}>
              <FiUsers />
              Pre-production
            </Link>
          )}
        </div>
      </div>
      {children}
    </section>
  );
}
export function Gallery({ items, all, favorites, toggle, askDelete, section }) {
  const [filter, set] = useState("All");
  const visible = all
    ? items.filter(
        (p) =>
          filter === "All" ||
          (filter === "Starred"
            ? favorites.includes(p.id)
            : p.status === filter),
      )
    : items.slice(1, 4);
  return (
    <section className="gallery">
      <div className="heading">
        <h2>
          {section
            ? "Choose a project"
            : all
              ? "All projects"
              : "Recent projects"}
        </h2>
        {all ? (
          <select
            aria-label="Filter projects"
            value={filter}
            onChange={(e) => set(e.target.value)}
          >
            {["All", "Starred", ...new Set(items.map((p) => p.status))].map(
              (s) => (
                <option key={s}>{s}</option>
              ),
            )}
          </select>
        ) : (
          <Link to="/projects">
            View all <FiArrowRight />
          </Link>
        )}
      </div>
      <div className="cards grid-flow-dense">
        {visible.map((p) => (
          <article className="project group" key={p.id}>
            <Link to={"/projects/" + p.id + (section ? "/" + section : "")}>
              <div className={p.image ? "cover" : "cover no-image"}>
                {p.image && (
                  <img
                    className="group-hover:scale-105 transition-transform duration-700 ease-out"
                    src={p.image}
                    alt=""
                  />
                )}
                <span className="status" data-status={p.status}>
                  {p.status}
                </span>
              </div>
              <div className="cardBody">
                <h3 className="truncate">{p.name}</h3>
                <div>
                  {p.type}
                  <span>
                    <FiClock />
                    {ago(p.time)}
                  </span>
                </div>
              </div>
            </Link>
            <button
              className="delete-card"
              title="Delete project"
              aria-label={"Delete " + p.name}
              onClick={() => askDelete(p)}
            >
              <FiTrash2 />
            </button>
            <button
              aria-label={"Star " + p.name}
              aria-pressed={favorites.includes(p.id)}
              onClick={() => toggle(p.id)}
            >
              <FiStar />
            </button>
          </article>
        ))}
      </div>
      {!visible.length && <p>Use the star on a project to add it here.</p>}
    </section>
  );
}
export function Activity({ items, all, history, episode }) {
  const entries = history?.length ? history : updates(items);
  return (
    <section className="activity">
      <div className="heading">
        <h2>{all ? "Update history" : "Script updates"}</h2>
        {!all && (
          <Link to="/updates">
            View all <FiArrowRight />
          </Link>
        )}
      </div>
      <div className="feed">
        {entries
          .slice(0, all ? undefined : 3)
          .map(
            (
              { p, title, heading, excerpt, updatedAt, sceneId, author, role },
              i,
            ) => (
              <Link
                key={i}
                to={
                  "/projects/" +
                  p.id +
                  "/script" +
                  (episode ? "?episode=" + episode.id : "")
                }
                state={{ sceneId }}
              >
                <span className="event">
                  {title.includes("deleted") ? (
                    <FiTrash2 />
                  ) : title.includes("added") ? (
                    <FiPlus />
                  ) : (
                    <FiEdit3 />
                  )}
                </span>
                <div>
                  <b>{title}</b>
                  {author && (
                    <small>
                      By {author}
                      {role ? " · " + (role === "ad" ? "AD" : "Owner") : ""}
                    </small>
                  )}
                  <small>
                    {p.name}
                    {heading ? " · " + heading : ""}
                  </small>
                  {excerpt && <small className="excerpt">{excerpt}</small>}
                </div>
                <time
                  dateTime={updatedAt}
                  title={new Date(updatedAt).toLocaleString()}
                >
                  {updatedAt ? ago(updatedAt) : "Earlier draft"}
                </time>
                <FiChevronRight />
              </Link>
            ),
          )}
      </div>
    </section>
  );
}
