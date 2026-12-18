import { useEffect, useRef } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  FiGrid,
  FiUsers,
  FiFolder,
  FiClock,
  FiEdit3,
  FiLayers,
  FiSearch,
  FiLogOut,
  FiStar,
  FiChevronDown,
} from "react-icons/fi";
import { LuClapperboard } from "react-icons/lu";
import { account, logout } from "../api";
import "./navigation.css";

export default function Navigation({ search, hasProjects, starred, editor }) {
  const { pathname } = useLocation();
  const links = [
    ["Dashboard", "/", FiGrid, "Home"],
    ["Projects", "/projects", FiFolder],
    ...(hasProjects
      ? [
          ["Script editor", "/script", FiEdit3, "Editor"],
          ["Scenes", "/scenes", FiLayers],
          ["Pre-production", "/prep", FiUsers, "Prep"],
        ]
      : []),
    ["Script updates", "/updates", FiClock, "Updates"],
  ];
  const active = pathname.replace(
    /^\/projects\/[^/]+(\/\w+)?$/,
    (_, section) => section || "/projects",
  );
  async function signOut() {
    menu.current.open = false;
    if (editor.current && !(await editor.current.flush())) return;
    try {
      await logout();
    } catch (e) {
      window.alert(e.message);
    }
  }
  const user = account();
  const menu = useRef(null);
  useEffect(() => {
    const close = (e) => {
      if (
        e.key === "Escape" ||
        (e.type === "pointerdown" && !menu.current?.contains(e.target))
      )
        menu.current.open = false;
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, []);
  return (
    <header className="hub-header">
      <div className="hub-row">
        <Link className="brand" to="/">
          <LuClapperboard />
          CreatorHub
        </Link>
        <nav aria-label="Workspace">
          {links.map(([name, url, Icon, short]) => (
            <Link
              key={name}
              to={url}
              aria-label={name}
              aria-current={active === url ? "page" : undefined}
            >
              <Icon aria-hidden="true" />
              <span>{name}</span>
              {short && <span className="compact">{short}</span>}
            </Link>
          ))}
        </nav>
        <div className="desk-tools">
          <Link
            to="/team"
            className="team-shortcut"
            aria-label="Team"
            title="Team and invitations"
          >
            <FiUsers />
          </Link>
          <button onClick={search} aria-label="Search projects">
            <FiSearch />
            <kbd>Ctrl K</kbd>
          </button>
          <details ref={menu}>
            <summary aria-label="Account">
              <span>{user.name[0].toUpperCase()}</span>
              <FiChevronDown />
            </summary>
            <div>
              <strong>{user.name}</strong>
              <small>{user.email}</small>
              {starred.map((p) => (
                <Link
                  className="star-link"
                  key={p.id}
                  to={"/projects/" + p.id}
                  onClick={() => (menu.current.open = false)}
                >
                  <FiStar />
                  <span className="truncate">{p.name}</span>
                </Link>
              ))}
              <button onClick={signOut}>
                <FiLogOut />
                Sign out
              </button>
            </div>
          </details>
        </div>
      </div>
    </header>
  );
}
