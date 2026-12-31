import { credentialsConfigured } from "./auth";
import type { Env } from "./types";

export type SetupStatus = {
  ok: boolean;
  db: boolean;
  kv: boolean;
  ai: boolean;
  secrets: boolean;
  /** D1 is bound and core tables exist (migrations applied). */
  migrations: boolean;
};

function hasBinding(value: unknown): boolean {
  return value !== undefined && value !== null;
}

/** Probe Cloudflare bindings without leaking secrets or internals. */
export async function checkSetup(env: Env): Promise<SetupStatus> {
  const kv = hasBinding(env.SESSIONS);
  const ai = hasBinding(env.AI) && typeof (env.AI as Ai | undefined)?.run === "function";
  const secrets = credentialsConfigured(env);

  let db = hasBinding(env.DB);
  let migrations = false;

  if (db && env.DB) {
    try {
      await env.DB.prepare("SELECT 1 AS ok FROM users LIMIT 1").first();
      migrations = true;
    } catch {
      // Binding may exist while migrations were never run.
      migrations = false;
      try {
        await env.DB.prepare("SELECT 1").first();
      } catch {
        db = false;
      }
    }
  }

  return {
    ok: db && kv && ai && secrets && migrations,
    db,
    kv,
    ai,
    secrets,
    migrations,
  };
}
