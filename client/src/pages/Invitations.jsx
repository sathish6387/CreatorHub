import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  FiBell,
  FiChevronLeft,
  FiChevronRight,
  FiArrowUpRight,
  FiX,
} from "react-icons/fi";
import { gsap } from "gsap";
import { useGSAP } from "@gsap/react";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { request } from "../api";
import "./invitations.css";

export default function Invitations() {
  const [pending, setPending] = useState([]);
  const [selected, select] = useState("");
  const [expanded, expand] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const known = useRef(new Set());
  const sequence = useRef({ ticket: 0 });
  const panel = useRef(null);
  const bell = useRef(null);
  const index = Math.max(
    0,
    pending.findIndex((g) => g.id === selected),
  );
  const invite = pending[index];
  const count = pending.length;
  const refresh = useCallback(async () => {
    if (document.hidden) return;
    const ticket = ++sequence.current.ticket;
    try {
      const rows = await request("team");
      if (ticket !== sequence.current.ticket) return;
      const next = rows.filter((g) => !g.accepted);
      const incoming = next.find((g) => !known.current.has(g.id));
      known.current = new Set(next.map((g) => g.id));
      setPending(next);
      setLoaded(true);
      setError("");
      if (incoming) {
        expand(true);
        select(incoming.id);
        setResult(null);
      }
    } catch (e) {
      if (ticket === sequence.current.ticket) setError(e.message);
    }
  }, []);
  useEffect(() => {
    if (busy) return;
    const current = sequence.current;
    const initial = setTimeout(refresh, 0);
    const timer = setInterval(refresh, 15000);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      current.ticket++;
      clearTimeout(initial);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [busy, refresh]);
  useGSAP(
    () => {
      ScrollTrigger.refresh();
      if (!expanded || !invite) return;
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        gsap.from(".invite-initial", {
          scale: 0.8,
          opacity: 0,
          duration: 0.25,
        });
        gsap.from(".invite-copy", { y: 4, opacity: 0, duration: 0.3 });
      });
      return () => mm.revert();
    },
    {
      scope: panel,
      dependencies: [expanded, invite?.id],
      revertOnUpdate: true,
    },
  );
  function close() {
    expand(false);
    setResult(null);
    bell.current?.focus();
  }
  async function respond(action) {
    if (busy || !invite) return;
    if (
      action === "decline" &&
      !window.confirm("Decline the invitation to “" + invite.project + "”?")
    )
      return;
    ++sequence.current.ticket;
    setBusy(true);
    setError("");
    try {
      await request("team/" + invite.id, "PATCH", { action });
      const remaining = pending.filter((g) => g.id !== invite.id);
      setPending(remaining);
      select(remaining[index % Math.max(1, remaining.length)]?.id || "");
      setResult({ ...invite, action });
    } catch (e) {
      setResult({ message: e.message });
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button
        ref={bell}
        className="invite-bell"
        aria-label={
          "Notifications, " +
          count +
          " pending invitation" +
          (count === 1 ? "" : "s")
        }
        aria-expanded={expanded}
        aria-controls="dashboard-invitations"
        onClick={() => {
          if (expanded) close();
          else {
            expand(true);
            if (!busy) refresh();
          }
        }}
      >
        <FiBell aria-hidden="true" />
        {count > 0 && <span>{count > 99 ? "99+" : count}</span>}
      </button>
      <section
        id="dashboard-invitations"
        ref={panel}
        hidden={!expanded}
        className="invite-panel grid-flow-dense"
        aria-label="Project invitations"
        onKeyDown={(e) => {
          if (e.key === "Escape") close();
        }}
      >
        <div role="status" className="invite-status">
          {error && (
            <p>
              {error} <button onClick={refresh}>Retry</button>
            </p>
          )}
          {result && (
            <p>
              {result.message ||
                (result.action === "accept" ? (
                  <>
                    You joined <strong>{result.project}</strong>.{" "}
                    <a href={"/shared/" + result.id + "/"}>
                      Open project <FiArrowUpRight />
                    </a>
                  </>
                ) : (
                  "Invitation declined."
                ))}
            </p>
          )}
          {!invite && !error && !result && (
            <p>
              {loaded ? "No pending invitations." : "Checking invitations…"}{" "}
              <Link to="/team">
                View team <FiArrowUpRight />
              </Link>
            </p>
          )}
        </div>
        {invite && (
          <div className="invite-row">
            <span className="invite-initial" aria-hidden="true">
              {Array.from(invite.owner)[0]?.toUpperCase()}
            </span>
            <div className="invite-copy" aria-live="polite" aria-atomic="true">
              <h3>{invite.project}</h3>
              <p>
                {invite.owner} invited you to join as{" "}
                {
                  {
                    editor: "an editor",
                    reviewer: "a reviewer",
                    ad: "an AD (Assistant Director)",
                    artist: "an artist",
                  }[invite.role]
                }
                .
              </p>
            </div>
            <div className="invite-actions">
              {count > 1 && (
                <div className="invite-pager">
                  <button
                    disabled={busy}
                    aria-label="Previous invitation"
                    onClick={() =>
                      select(pending[(index + count - 1) % count].id)
                    }
                  >
                    <FiChevronLeft />
                  </button>
                  <span>
                    {index + 1} / {count}
                  </span>
                  <button
                    disabled={busy}
                    aria-label="Next invitation"
                    onClick={() => select(pending[(index + 1) % count].id)}
                  >
                    <FiChevronRight />
                  </button>
                </div>
              )}
              <button disabled={busy} onClick={() => respond("decline")}>
                Decline
              </button>
              <button
                disabled={busy}
                className="gold"
                onClick={() => respond("accept")}
              >
                Accept
              </button>
            </div>
          </div>
        )}
        <button
          className="invite-close"
          aria-label="Hide notifications"
          disabled={busy}
          onClick={close}
        >
          <FiX />
        </button>
      </section>
    </>
  );
}
