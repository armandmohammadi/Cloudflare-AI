import { useState, type FormEvent } from "react";
import { useAuth } from "@/context/AuthContext";
import { useLocale } from "@/context/LocaleContext";

export function AuthPage() {
  const { login } = useAuth();
  const { tr, locale, setLocale } = useLocale();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await login(username, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : tr("errorGeneric"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-page">
      <div className="lang-toggle" aria-label={tr("language")}>
        <button type="button" className={locale === "en" ? "active" : ""} onClick={() => setLocale("en")}>
          EN
        </button>
        <button type="button" className={locale === "fa" ? "active" : ""} onClick={() => setLocale("fa")}>
          FA
        </button>
      </div>

      <form className="auth-card" onSubmit={onSubmit} autoComplete="on">
        <div className="brand-mark">
          <span className="brand-orb" aria-hidden />
          <strong>{tr("brand")}</strong>
        </div>
        <h1>{tr("tagline")}</h1>
        <p>{tr("authSubtitle")}</p>

        {error ? <div className="error-banner">{error}</div> : null}

        <div className="field">
          <label htmlFor="username">{tr("username")}</label>
          <input
            id="username"
            name="username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="username"
            required
            maxLength={64}
            spellCheck={false}
          />
        </div>

        <div className="field">
          <label htmlFor="password">{tr("password")}</label>
          <input
            id="password"
            name="password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            required
            maxLength={256}
          />
        </div>

        <button className="btn btn-primary" type="submit" disabled={busy}>
          {busy ? tr("loading") : tr("login")}
        </button>

        <p className="auth-switch">{tr("authLockedHint")}</p>
      </form>
    </div>
  );
}
