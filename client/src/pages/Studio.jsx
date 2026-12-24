import { lazy, Suspense, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  FiArrowRight,
  FiArrowUpRight,
  FiCalendar,
  FiChevronLeft,
  FiChevronRight,
  FiEdit3,
  FiPlus,
  FiStar,
  FiTrash2,
} from "react-icons/fi";
import { account } from "../api";
import { ago, script } from "../store";
import { Activity } from "./Dashboard";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";
import "./studio.css";

gsap.registerPlugin(ScrollTrigger, useGSAP);
const Invitations = lazy(() => import("./Invitations"));
const formats = [
  ["Short Film", "screenplay"],
  ["Feature Film", "1500530855697-b586d89ba3ee"],
  ["Web Series", "1519608487953-e999c86e7455"],
  ["Documentary", "frame"],
  ["Music Video", "drama"],
  ["Advertisement", "1500530855697-b586d89ba3ee"],
];
function Slate() {
  return (
    <div className="slate-art" aria-hidden="true">
      <div className="paper-stack">
        <div>FADE IN:</div>
        <b>EXT. FOREST — MORNING</b>
        <div className="lines" />
        <center>DIRECTOR</center>
        <div className="lines narrow" />
      </div>
      <div className="slate">
        <div className="stick top-stick" />
        <div className="stick" />
        <div className="hinge">
          <i />
          <i />
          <i />
        </div>
        <div className="board">
          <div className="production">PRODUCTION</div>
          <div className="takes">
            {["ROLL", "SCENE", "TAKE"].map((label, i) => (
              <div key={label}>
                {label}
                <strong>{["A", "01", "1"][i]}</strong>
              </div>
            ))}
          </div>
          <div>DIRECTOR</div>
          <div>CAMERA</div>
          <div>
            DATE <span>DAY &nbsp; NIGHT &nbsp; INT &nbsp; EXT</span>
          </div>
        </div>
      </div>
    </div>
  );
}
function Formats({ start }) {
  const [page, flip] = useState(0);
  return (
    <section className="formats">
      <div className="heading">
        <h2>Start by format</h2>
        <div className="pair">
          {[FiChevronLeft, FiChevronRight].map((Arrow, i) => (
            <button
              aria-label={i ? "Next formats" : "Previous formats"}
              key={i}
              onClick={() => flip(1 - page)}
            >
              <Arrow />
            </button>
          ))}
        </div>
      </div>
      <div className="format-grid grid-flow-dense" aria-live="polite">
        {formats.slice(page * 3, page * 3 + 3).map(([name, image]) => (
          <button
            key={name}
            className="format group"
            onClick={() => start(name)}
          >
            <img
              src={"/" + image + ".jpg"}
              alt=""
              className="transition-transform duration-700 ease-out group-hover:scale-105"
            />
            <strong>{name}</strong>
            <FiArrowUpRight />
          </button>
        ))}
      </div>
    </section>
  );
}
export default function Studio({ items, start, favorites, toggle, askDelete }) {
  const root = useRef(null);
  const [now] = useState(() => new Date());
  const hour = now.getHours();
  const project = items[0];
  const path = project ? "/projects/" + project.id : "";
  const draft = project && script(project.id);
  const scene = draft?.scenes?.find((s) => s.id === draft.activeSceneId);
  const recent = items.slice(0, 3);
  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        gsap.from(".top-stick", {
          rotation: 0,
          duration: 0.85,
          ease: "power3.out",
        });
        gsap.from(".studio-footer span", {
          opacity: 0.1,
          stagger: 0.2,
          scrollTrigger: {
            trigger: ".studio-footer",
            start: "top bottom",
            end: "bottom 95%",
            scrub: true,
          },
        });
        if (root.current.querySelector(".studio-footer img"))
          gsap.fromTo(
            ".studio-footer img",
            { scale: 0.8 },
            {
              scale: 1,
              scrollTrigger: {
                trigger: ".studio-footer",
                start: "top bottom",
                end: "center 90%",
                scrub: true,
              },
            },
          );
        gsap.to(".studio-hero", {
          opacity: 0.2,
          scrollTrigger: {
            trigger: ".studio-hero",
            start: "center top",
            end: "bottom top",
            scrub: true,
          },
        });
      });
      return () => mm.revert();
    },
    { scope: root },
  );
  return (
    <main ref={root} className="studio overflow-x-hidden w-full max-w-full">
      <div className="desk-width">
        <div className="salute">
          <h2>
            Good {hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening"},{" "}
            {account().name.split(/\s+/)[0]}
          </h2>
          <Suspense fallback={null}>
            <Invitations />
          </Suspense>
          <div>
            <time>
              <FiCalendar />
              {now.toLocaleDateString("en-US", {
                weekday: "long",
                month: "short",
                day: "numeric",
                year: "numeric",
              })}
            </time>
            {project && (
              <button className="gold" onClick={() => start()}>
                <FiPlus />
                New project
              </button>
            )}
          </div>
        </div>
        <section className="studio-hero">
          <div className="desk-copy">
            {project && (
              <div className="desk-type">
                {project.type} · {ago(project.time)}
              </div>
            )}
            <h1 className="w-full max-w-6xl" title={project?.name}>
              {project?.name || (
                <>
                  Start your first <em>project</em>
                </>
              )}
            </h1>
            <p>
              {project
                ? scene?.heading ||
                  scene?.blocks.find((block) => block.content.trim())
                    ?.content ||
                  project.description ||
                  "Your screenplay is ready to write."
                : "Write your screenplay, plan scenes and track every revision in one workspace."}
            </p>
            <div>
              <button
                className="ink"
                onClick={() => start()}
                hidden={!!project}
              >
                <FiPlus />
                New project
              </button>
              {project && (
                <>
                  <Link className="ink" to={path + "/script"}>
                    <FiEdit3 />
                    {project.type === "Web Series"
                      ? "Open episodes"
                      : "Resume writing"}
                  </Link>
                  <Link className="more" to={path}>
                    View project
                    <FiArrowRight />
                  </Link>
                </>
              )}
            </div>
          </div>
          <Slate />
        </section>
        {!project ? (
          <Formats start={start} />
        ) : (
          <>
            <section className="formats">
              <div className="heading">
                <h2>Recent projects</h2>
                <Link to="/projects">
                  View all <FiArrowRight />
                </Link>
              </div>
              <div
                className="desk-projects grid-flow-dense"
                style={{ "--count": recent.length }}
              >
                {recent.map((p) => (
                  <article key={p.id}>
                    <Link to={"/projects/" + p.id}>
                      {p.image && <img src={p.image} alt="" />}
                      <div>
                        <strong>{p.name}</strong>
                        <small>
                          {p.type} · {ago(p.time)}
                        </small>
                      </div>
                    </Link>
                    <button
                      aria-label={"Star " + p.name}
                      aria-pressed={favorites.includes(p.id)}
                      onClick={() => toggle(p.id)}
                    >
                      <FiStar />
                    </button>
                    <button
                      aria-label={"Delete " + p.name}
                      onClick={() => askDelete(p)}
                    >
                      <FiTrash2 />
                    </button>
                  </article>
                ))}
              </div>
            </section>
            <Activity items={items} />
          </>
        )}
        <footer className="studio-footer">
          <div className="strips">
            {(project ? items.slice(0, 4) : formats.slice(3)).map((item) =>
              project ? (
                <Link
                  to={"/projects/" + item.id + "/scenes"}
                  key={item.id}
                  aria-label={"Scenes for " + item.name}
                >
                  {item.image && <img src={item.image} alt="" />}
                  <strong>{item.name}</strong>
                </Link>
              ) : (
                <button key={item[0]} onClick={() => start(item[0])}>
                  <img src={"/" + item[1] + ".jpg"} alt="" />
                  {item[0]}
                </button>
              ),
            )}
          </div>
          <button onClick={() => start()}>
            <span>Start</span> <span>a new</span> <span>project</span>
            <FiArrowRight />
          </button>
        </footer>
      </div>
    </main>
  );
}
