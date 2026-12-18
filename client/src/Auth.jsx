import { useEffect, useState } from "react";
import { authenticate, restore, legacy, sharedBase } from "./api";
import { FiArrowRight, FiEye, FiEyeOff, FiFilm } from "react-icons/fi";
export default function Auth({ children }) {
  const [user, setUser] = useState(null),
    [loading, setLoading] = useState(true),
    [register, setRegister] = useState(false),
    [visible, setVisible] = useState(false),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [hasDrafts] = useState(() => {
    try {
      return Object.keys(legacy()).length > 0;
    } catch {
      return true;
    }
  });
  useEffect(() => {
    let active = true;
    restore()
      .then((u) => {
        if (active) setUser(u);
      })
      .catch((e) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);
  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      setUser(await authenticate(register, new FormData(event.currentTarget)));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  if (user) return children;
  if (loading) return <main className="access">Opening CreatorHub…</main>;
  if (sharedBase && error && error.includes("Access unavailable"))
    return (
      <main className="access">
        <div>
          <p role="alert">{error}</p>
          <a href="/team" className="gold">
            Return to team
          </a>
        </div>
      </main>
    );
  return (
    <main className="access">
      <form onSubmit={submit}>
        <div className="brand">
          <FiFilm />
          CreatorHub
        </div>
        <h1>{register ? "Create your account" : "Welcome back"}</h1>
        <p>
          {register
            ? "Start your private writing workspace."
            : "Sign in to open your scripts and projects."}
        </p>
        {register && (
          <label>
            Name
            <input name="name" autoComplete="name" maxLength={80} required />
          </label>
        )}
        <label>
          Email
          <input
            name="email"
            type="email"
            autoComplete="email"
            required
            maxLength={254}
          />
        </label>
        <label htmlFor="password">Password</label>
        <div className="password-field">
          <input
            id="password"
            type={visible ? "text" : "password"}
            name="password"
            autoComplete={register ? "new-password" : "current-password"}
            minLength={8}
            maxLength={256}
            required
          />
          <button
            type="button"
            aria-label={visible ? "Hide password" : "Show password"}
            onClick={() => setVisible(!visible)}
          >
            {visible ? <FiEyeOff /> : <FiEye />}
          </button>
        </div>
        {register && hasDrafts && (
          <label className="import">
            <input type="checkbox" name="import" />
            Copy existing CreatorHub projects and drafts from this browser to my
            account. Local copies will remain.
          </label>
        )}
        {error && <p role="alert">{error}</p>}
        <button className="gold" disabled={busy}>
          {busy ? "Please wait…" : register ? "Create account" : "Sign in"}{" "}
          <FiArrowRight />
        </button>
        <button
          className="switch"
          type="button"
          disabled={busy}
          onClick={() => {
            setRegister(!register);
            setVisible(false);
            setError("");
          }}
        >
          {register
            ? "Already registered? Sign in"
            : "New to CreatorHub? Create account"}
        </button>
      </form>
    </main>
  );
}
