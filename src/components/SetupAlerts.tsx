import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocale } from "@/context/LocaleContext";
import { apiSetup, type SetupStatus } from "@/lib/api";
import type { DictKey } from "@/i18n";

type AlertKey = "db" | "kv" | "ai" | "secrets" | "migrations";

const DISMISS_KEY = "clai_setup_dismissed";

function loadDismissed(): Set<string> {
  try {
    const raw = sessionStorage.getItem(DISMISS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as string[];
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch {
    return new Set();
  }
}

function saveDismissed(set: Set<string>) {
  sessionStorage.setItem(DISMISS_KEY, JSON.stringify([...set]));
}

export function SetupAlerts() {
  const { tr } = useLocale();
  const [setup, setSetup] = useState<SetupStatus | null>(null);
  const [dismissed, setDismissed] = useState<Set<string>>(() => loadDismissed());

  useEffect(() => {
    let cancelled = false;
    apiSetup()
      .then((status) => {
        if (!cancelled) setSetup(status);
      })
      .catch(() => {
        if (!cancelled) {
          setSetup({
            ok: false,
            db: false,
            kv: false,
            ai: false,
            secrets: false,
            migrations: false,
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const dismiss = useCallback((key: AlertKey) => {
    setDismissed((prev) => {
      const next = new Set(prev);
      next.add(key);
      saveDismissed(next);
      return next;
    });
  }, []);

  const alerts = useMemo(() => {
    if (!setup || setup.ok) return [];
    const items: { key: AlertKey; text: DictKey }[] = [];
    if (!setup.db) items.push({ key: "db", text: "setupMissingDb" });
    else if (!setup.migrations) items.push({ key: "migrations", text: "setupMissingMigrations" });
    if (!setup.kv) items.push({ key: "kv", text: "setupMissingKv" });
    if (!setup.ai) items.push({ key: "ai", text: "setupMissingAi" });
    if (!setup.secrets) items.push({ key: "secrets", text: "setupMissingSecrets" });
    return items.filter((item) => !dismissed.has(item.key));
  }, [setup, dismissed]);

  if (alerts.length === 0) return null;

  return (
    <div className="setup-alerts" role="region" aria-label={tr("setupAlerts")}>
      {alerts.map((item) => (
        <div key={item.key} className="setup-alert">
          <p>{tr(item.text)}</p>
          <button type="button" className="setup-alert-close" onClick={() => dismiss(item.key)} aria-label={tr("dismiss")}>
            ×
          </button>
        </div>
      ))}
    </div>
  );
}
