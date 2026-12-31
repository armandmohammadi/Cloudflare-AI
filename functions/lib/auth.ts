import type { AuthUser, Env } from "./types";
import { OWNER_USER_ID } from "./types";
import { error, id } from "./http";
import { consumeMultiWindow } from "./ratelimit";

const SESSION_COOKIE = "clai_session";
const SESSION_DAYS = 14;
const SESSION_TTL_SECONDS = SESSION_DAYS * 24 * 60 * 60;
const MAX_FAILED_LOGINS = 5;
const LOCKOUT_SECONDS = 15 * 60;
/** Soft cap for cookie-authenticated AI calls (chat / image / transcribe). */
const SESSION_AI_PER_MINUTE = 30;
const SESSION_AI_PER_DAY = 1_500;

type SessionPayload = AuthUser & { credFp: string };

function sessionKey(sessionId: string): string {
  return `session:${sessionId}`;
}

function ownerSessionKey(userId: string): string {
  return `owner-session:${userId}`;
}

function toHex(bytes: ArrayBuffer | Uint8Array): string {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  return [...arr].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Constant-time string compare via SHA-256 digests (avoids early-exit leaks). */
export async function timingSafeEqual(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [ha, hb] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(a)),
    crypto.subtle.digest("SHA-256", enc.encode(b)),
  ]);
  const aa = new Uint8Array(ha);
  const bb = new Uint8Array(hb);
  let diff = 0;
  for (let i = 0; i < aa.length; i++) diff |= aa[i] ^ bb[i];
  diff |= a.length === b.length ? 0 : 1;
  return diff === 0;
}

/**
 * Changes when CLAI_USERNAME / CLAI_PASSWORD (or CLAI_FP_SECRET) change — invalidates sessions/keys.
 * HMAC so a D1/KV dump is not a raw unsalted password hash.
 */
export async function credentialsFingerprint(env: Env): Promise<string> {
  const material = `${(env.CLAI_USERNAME || "").trim()}\0${env.CLAI_PASSWORD || ""}`;
  const pepper = (env.CLAI_FP_SECRET || "").trim() || "clai-fp-v1-static-pepper";
  const enc = new TextEncoder();
  const keyBytes = await crypto.subtle.digest("SHA-256", enc.encode(pepper));
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
  ]);
  return toHex(await crypto.subtle.sign("HMAC", key, enc.encode(material)));
}

export function sessionCookie(sessionId: string, expiresAt: Date): string {
  return [
    `${SESSION_COOKIE}=${sessionId}`,
    "Path=/",
    "HttpOnly",
    "Secure",
    "SameSite=Strict",
    `Expires=${expiresAt.toUTCString()}`,
  ].join("; ");
}

export function clearSessionCookie(): string {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;
}

export function readSessionId(request: Request): string | null {
  const cookie = request.headers.get("Cookie") || "";
  const match = cookie.match(new RegExp(`(?:^|;\\s*)${SESSION_COOKIE}=([0-9a-fA-F-]{36})`));
  return match?.[1] ?? null;
}

export function clientIp(request: Request): string {
  return (
    request.headers.get("CF-Connecting-IP") ||
    request.headers.get("X-Forwarded-For")?.split(",")[0]?.trim() ||
    "unknown"
  );
}

export async function hashIp(ip: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ip));
  return toHex(digest);
}

/** Global failed-login ceiling across all IPs (botnet / IPv6 spray). */
const MAX_FAILED_LOGINS_GLOBAL = 80;

export async function isLoginRateLimited(db: D1Database, ipHash: string): Promise<boolean> {
  const since = new Date(Date.now() - LOCKOUT_SECONDS * 1000).toISOString();
  try {
    const row = await db
      .prepare(
        `SELECT
           SUM(CASE WHEN ip_hash = ?1 THEN 1 ELSE 0 END) AS ip_count,
           COUNT(*) AS total_count
         FROM login_attempts
         WHERE success = 0 AND attempted_at > ?2`,
      )
      .bind(ipHash, since)
      .first<{ ip_count: number | null; total_count: number | null }>();
    return (row?.ip_count || 0) >= MAX_FAILED_LOGINS || (row?.total_count || 0) >= MAX_FAILED_LOGINS_GLOBAL;
  } catch {
    // Table missing — do not block login forever; setup banner will warn.
    return false;
  }
}

/** Record a failed attempt before verifying credentials (atomic under concurrency). */
export async function recordFailedLoginAttempt(db: D1Database, ipHash: string): Promise<void> {
  try {
    await db
      .prepare(`INSERT INTO login_attempts (id, ip_hash, attempted_at, success) VALUES (?, ?, ?, 0)`)
      .bind(id(), ipHash, new Date().toISOString())
      .run();
  } catch {
    // ignore if migrations missing
  }
}

export async function clearFailedLoginAttempts(db: D1Database, ipHash: string): Promise<void> {
  try {
    await db.prepare(`DELETE FROM login_attempts WHERE ip_hash = ?`).bind(ipHash).run();
  } catch {
    // ignore
  }
}

/** Best-effort cleanup of old rows. */
export async function pruneLoginAttempts(db: D1Database): Promise<void> {
  const since = new Date(Date.now() - LOCKOUT_SECONDS * 1000).toISOString();
  try {
    await db.prepare(`DELETE FROM login_attempts WHERE attempted_at < ?`).bind(since).run();
  } catch {
    // ignore
  }
}

export function credentialsConfigured(env: Env): boolean {
  return Boolean(env.CLAI_USERNAME?.trim() && env.CLAI_PASSWORD);
}

export async function verifyOwnerCredentials(
  env: Env,
  username: string,
  password: string,
): Promise<boolean> {
  if (!credentialsConfigured(env)) return false;
  const userOk = await timingSafeEqual(username.trim(), env.CLAI_USERNAME.trim());
  const passOk = await timingSafeEqual(password, env.CLAI_PASSWORD);
  return userOk && passOk;
}

export async function ensureOwnerUser(db: D1Database, username: string): Promise<AuthUser> {
  const name = username.trim();
  await db
    .prepare(
      `INSERT INTO users (id, username, name) VALUES (?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET username = excluded.username, name = excluded.name`,
    )
    .bind(OWNER_USER_ID, name, name)
    .run();

  return { id: OWNER_USER_ID, username: name, name };
}

export async function createSession(
  kv: KVNamespace,
  user: AuthUser,
  env: Env,
): Promise<{ id: string; cookie: string }> {
  const previous = await kv.get(ownerSessionKey(user.id));
  if (previous) await kv.delete(sessionKey(previous));

  const sessionId = id();
  const expires = new Date(Date.now() + SESSION_TTL_SECONDS * 1000);
  const payload: SessionPayload = {
    ...user,
    credFp: await credentialsFingerprint(env),
  };
  await kv.put(sessionKey(sessionId), JSON.stringify(payload), { expirationTtl: SESSION_TTL_SECONDS });
  await kv.put(ownerSessionKey(user.id), sessionId, { expirationTtl: SESSION_TTL_SECONDS });
  return { id: sessionId, cookie: sessionCookie(sessionId, expires) };
}

export async function deleteSession(kv: KVNamespace, sessionId: string): Promise<void> {
  await kv.delete(sessionKey(sessionId));
}

export async function getUserFromRequest(request: Request, env: Env): Promise<AuthUser | null> {
  const sessionId = readSessionId(request);
  if (!sessionId || !env.SESSIONS) return null;
  if (!credentialsConfigured(env)) return null;

  const raw = await env.SESSIONS.get(sessionKey(sessionId));
  if (!raw) return null;

  let row: SessionPayload;
  try {
    row = JSON.parse(raw) as SessionPayload;
  } catch {
    await env.SESSIONS.delete(sessionKey(sessionId));
    return null;
  }

  if (!row?.id || !row.username) {
    await env.SESSIONS.delete(sessionKey(sessionId));
    return null;
  }

  const expectedUser = env.CLAI_USERNAME.trim();
  if (!(await timingSafeEqual(row.username, expectedUser))) {
    await env.SESSIONS.delete(sessionKey(sessionId));
    return null;
  }

  const expectedFp = await credentialsFingerprint(env);
  if (!(await timingSafeEqual(row.credFp || "", expectedFp))) {
    // Password/username secret rotated — kill stolen or stale cookies.
    await env.SESSIONS.delete(sessionKey(sessionId));
    return null;
  }

  return { id: row.id, username: row.username, name: row.name };
}

export async function requireUser(request: Request, env: Env): Promise<AuthUser | Response> {
  const user = await getUserFromRequest(request, env);
  if (!user) return error("Unauthorized", 401);
  return user;
}

/** Auth + soft rate limit for expensive AI routes used by the web UI. */
export async function requireUserForAi(request: Request, env: Env): Promise<AuthUser | Response> {
  const user = await requireUser(request, env);
  if (user instanceof Response) return user;
  if (!env.DB) return error("D1 binding DB is not configured.", 503);
  if (!env.AI) return error("Workers AI binding AI is not configured.", 503);

  const minute = Math.floor(Date.now() / 60_000);
  const day = new Date().toISOString().slice(0, 10);
  const limited = await consumeMultiWindow(env.DB, `ai:${user.id}`, [
    { suffix: `m:${minute}`, limit: SESSION_AI_PER_MINUTE, ttlSeconds: 120 },
    { suffix: `d:${day}`, limit: SESSION_AI_PER_DAY, ttlSeconds: 86_400 },
  ]);
  if (!limited.ok) {
    return error("Too many requests. Slow down and try again.", 429);
  }
  return user;
}
