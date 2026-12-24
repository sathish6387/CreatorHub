import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { FiArrowRight, FiChevronDown } from "react-icons/fi";
import { updates } from "../store";
import { request } from "../api";
import Compare from "./Compare";
import { groupActivities, dateSection, types } from "./activity";
import "./activity.css";

function Changes({ item, episode }) {
  const [data, set] = useState(null);
  const [error, report] = useState("");
  const { draftId, previousId, p } = item;
  const episodeId = episode?.id;
  useEffect(() => {
    if (!draftId) return;
    const controller = new AbortController();
    const load = (id) =>
      id
        ? request(
            "projects/" +
              p.id +
              "/drafts/" +
              id +
              (episodeId ? "?episode=" + episodeId : ""),
            "GET",
            undefined,
            controller.signal,
          )
        : { scenes: [] };
    Promise.all([load(previousId), load(draftId)])
      .then((pair) => {
        if (!controller.signal.aborted) set(pair);
      })
      .catch((e) => {
        if (!controller.signal.aborted) report(e.message);
      });
    return () => controller.abort();
  }, [draftId, previousId, p.id, episodeId]);
  if (!draftId) return <p>{item.excerpt || item.heading || item.title}</p>;
  if (error) return <p role="alert">{error}</p>;
  return data ? (
    <Compare a={data[0]} b={data[1]} />
  ) : (
    <p role="status">Loading changes…</p>
  );
}

const clock = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});
function ActivityRow({ item, episode, all }) {
  const [open, toggle] = useState(false);
  const { author, role, p, sceneId, title, heading, updatedAt, excerpt } = item;
  const initials = author
    ?.trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => Array.from(word)[0])
    .join("")
    .toUpperCase();
  const episodeId = episode?.id || item.episodeId;
  const script =
    "/projects/" +
    p.id +
    "/script" +
    (episodeId ? "?episode=" + episodeId : "");
  return (
    <article className="activity-row">
      <Link to={script} state={{ sceneId }}>
        <span className="activity-avatar" aria-hidden="true">
          {initials || "–"}
        </span>
        <div className="activity-copy">
          <b>{title}</b>
          {(!all || heading) && (
            <small>
              {[!all && p.name, item.scenes.size <= 1 && heading]
                .filter(Boolean)
                .join(" · ")}
            </small>
          )}
          <div className="activity-meta">
            <small>
              {author
                ? "By " +
                  author +
                  (role ? " · " + (role === "ad" ? "AD" : "Owner") : "")
                : "Earlier activity"}
            </small>
            {updatedAt && (
              <time dateTime={updatedAt}>
                {clock.format(new Date(updatedAt))}
              </time>
            )}
          </div>
          {excerpt && <small className="excerpt">{excerpt}</small>}
        </div>
      </Link>
      {(item.draftId || excerpt) && (
        <details onToggle={(e) => toggle(e.currentTarget.open)}>
          <summary>
            View Changes <FiChevronDown />
          </summary>
          {open && <Changes item={item} episode={episode} />}
        </details>
      )}
    </article>
  );
}
export function Activity({ items, all, history, episode }) {
  const [member, chooseMember] = useState("");
  const [kind, chooseKind] = useState("");
  const [limit, show] = useState(15);
  const groups = groupActivities(history?.length ? history : updates(items));
  const people = new Map(
    groups
      .filter((row) => row.author)
      .map((row) => [
        row.member,
        row.author +
          (row.role ? " · " + (row.role === "ad" ? "AD" : "Owner") : ""),
      ]),
  );
  const matches = groups.filter(
    (row) =>
      (!member || row.member === member) && (!kind || row.kinds.includes(kind)),
  );
  const visible = matches.slice(0, all ? limit : 3);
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
      {all && groups.length > 0 && (
        <div className="activity-filters">
          <select
            aria-label="Team member"
            value={member}
            onChange={(e) => {
              chooseMember(e.target.value);
              show(15);
            }}
          >
            <option value="">All team members</option>
            {Array.from(people, ([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
          <select
            aria-label="Activity type"
            value={kind}
            onChange={(e) => {
              chooseKind(e.target.value);
              show(15);
            }}
          >
            <option value="">All activities</option>
            {Object.entries(types).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
          {(member || kind) && (
            <button
              onClick={() => {
                chooseMember("");
                chooseKind("");
              }}
            >
              Clear filters
            </button>
          )}
        </div>
      )}
      <div className="feed">
        {!visible.length && <p role="status">No matching activity.</p>}
        {["Today", "Yesterday", "Earlier"].map((label) => {
          const rows = visible.filter(
            (row) => dateSection(row.updatedAt) === label,
          );
          return rows.length ? (
            <div key={label} className="activity-day">
              <h3>{label}</h3>
              {rows.map((row) => (
                <ActivityRow
                  key={row.key}
                  item={row}
                  episode={episode}
                  all={all}
                />
              ))}
            </div>
          ) : null;
        })}
        {all && matches.length > limit && (
          <button className="more-events" onClick={() => show(limit + 15)}>
            Show earlier activities
          </button>
        )}
      </div>
    </section>
  );
}
