import { account, logout } from "../api";
import { FiLogOut } from "react-icons/fi";
import { Link, useLocation } from "react-router-dom";
import {
  FiGrid,
  FiFolder,
  FiEdit3,
  FiLayers,
  FiClock,
  FiX,
  FiStar,
} from "react-icons/fi";
export default function Sidebar({ items, favorites, opened, close }) {
  const { pathname } = useLocation();
  const project =
    items.find((p) => String(p.id) === pathname.split("/")[2]) || items[0];
  const path = "/projects/" + project?.id;
  const links = [
    ["Dashboard", "/", FiGrid],
    ["Projects", "/projects", FiFolder],
    ...(project
      ? [
          ["Script editor", path + "/script", FiEdit3],
          ["Scenes", path + "/scenes", FiLayers],
        ]
      : []),
    ["Script updates", "/updates", FiClock],
  ];
  return (
    <>
      {opened && (
        <button
          className="shade"
          aria-label="Close navigation"
          onClick={close}
        />
      )}
      <aside className={"rail " + (opened ? "opened" : "")}>
        <Link to="/" className="brand" onClick={close}>
          <svg width="35" height="35" viewBox="0 0 36 36" fill="currentColor">
            <path d="M3 12 32 3l1.7 6-29 9zM4 20h29v9a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4Z" />
            <path
              stroke="#151515"
              strokeWidth="3"
              d="m10 9 6 7m4-10 6 7M14 19l-5 8m15-8-5 8m12-8-5 8"
            />
          </svg>
          CreatorHub
        </Link>
        <button className="mobile exit" onClick={close} aria-label="Close">
          <FiX />
        </button>
        <h3>Workspace</h3>
        <nav>
          {links.map(([label, url, Icon]) => (
            <Link
              onClick={close}
              key={url}
              to={url}
              className={
                pathname === url ||
                (label === "Projects" &&
                  /^\/projects\/[^/]+$/.test(pathname)) ||
                (label === "Scenes" && pathname === "/scenes")
                  ? "active"
                  : ""
              }
            >
              <Icon />
              {label}
            </Link>
          ))}
        </nav>
        {project && (
          <>
            <h3 className="starred">Starred</h3>
            <nav>
              {items
                .filter((p) => favorites.includes(p.id))
                .map((p) => (
                  <Link onClick={close} key={p.id} to={"/projects/" + p.id}>
                    <img src={p.image} alt="" />
                    <span className="truncate">{p.name}</span>
                  </Link>
                ))}
              {!favorites.length && (
                <Link to="/projects" onClick={close}>
                  <FiStar />
                  Star a project
                </Link>
              )}
            </nav>
          </>
        )}
        <div className="profile">
          <span className="avatar">{account().name[0].toUpperCase()}</span>
          <div className="truncate" title={account().email}>
            {account().name}
            <small>Director</small>
          </div>
          <button
            title="Sign out"
            aria-label="Sign out"
            onClick={() => logout().catch((e) => window.alert(e.message))}
          >
            <FiLogOut />
          </button>
        </div>
      </aside>
    </>
  );
}
