import { credentialsConfigured, credentialsFingerprint, timingSafeEqual } from "./auth";
import { error, id } from "./http";
import { consumeMultiWindow } from "./ratelimit";
import type { AuthUser, Env } from "./types";
import { OWNER_USER_ID } from "./types";

const KEY_PREFIX = "sk-clai-";
const MAX_KEYS = 10;
const RATE_PER_MINUTE = 60;
const RATE_PER_DAY = 2_000;

export type ApiKeyRow = {
  id: string;
  user_id: string;
  name: string;
  prefix: string;
  key_hash: string;
  cred_fp?: string;
  enabled: number;
  last_used_at: string | null;
  created_at: string;
};

export type ApiKeyPublic = {
  id: string;
  name: string;
  prefix: string;
  enabled: boolean;
  last_used_at: string | null;
  created_at: string;
};

function toHex(bytes: ArrayBuffer | Uint8Array): string {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  return [...arr].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function hashApiKey(raw: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw));
  return toHex(digest);
}

export function generateApiKey(): { raw: string; prefix: string } {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const raw = `${KEY_PREFIX}${toHex(bytes)}`;
  return { raw, prefix: raw.slice(0, 14) };
}

export function readBearerToken(request: Request): string | null {
  const header = request.headers.get("Authorization") || "";
  const match = header.match(/^Bearer\s+(\S+)$/i);
  if (!match) return null;
  const token = match[1].trim();
  if (!token.startsWith(KEY_PREFIX) || token.length < KEY_PREFIX.length + 32) return null;
  if (token.length > KEY_PREFIX.length + 128) return null;
  return token;
}

export function publicKey(row: ApiKeyRow): ApiKeyPublic {
  return {
    id: row.id,
    name: row.name,
    prefix: row.prefix,
    enabled: row.enabled === 1,
    last_used_at: row.last_used_at,
    created_at: row.created_at,
  };
}

export async function listApiKeys(db: D1Database, userId: string): Promise<ApiKeyPublic[]> {
  const rows = await db
    .prepare(
      `SELECT id, user_id, name, prefix, key_hash, cred_fp, enabled, last_used_at, created_at
       FROM api_keys WHERE user_id = ? ORDER BY created_at DESC`,
    )
    .bind(userId)
    .all<ApiKeyRow>();
  return (rows.results || []).map(publicKey);
}

export async function createApiKey(
  db: D1Database,
  userId: string,
  name: string,
  credFp: string,
): Promise<{ key: ApiKeyPublic; secret: string }> {
  const count = await db
    .prepare(`SELECT COUNT(*) AS c FROM api_keys WHERE user_id = ?`)
    .bind(userId)
    .first<{ c: number }>();
  if ((count?.c || 0) >= MAX_KEYS) {
    throw new Error(`At most ${MAX_KEYS} API keys are allowed`);
  }

  const label = name.trim().slice(0, 64) || "Default";
  const { raw, prefix } = generateApiKey();
  const keyHash = await hashApiKey(raw);
  const keyId = id();
  await db
    .prepare(
      `INSERT INTO api_keys (id, user_id, name, prefix, key_hash, cred_fp, enabled)
       VALUES (?, ?, ?, ?, ?, ?, 1)`,
    )
    .bind(keyId, userId, label, prefix, keyHash, credFp)
    .run();

  return {
    secret: raw,
    key: {
      id: keyId,
      name: label,
      prefix,
      enabled: true,
      last_used_at: null,
      created_at: new Date().toISOString(),
    },
  };
}

export async function setApiKeyEnabled(
  db: D1Database,
  userId: string,
  keyId: string,
  enabled: boolean,
): Promise<ApiKeyPublic | null> {
  const existing = await db
    .prepare(`SELECT id FROM api_keys WHERE id = ? AND user_id = ?`)
    .bind(keyId, userId)
    .first();
  if (!existing) return null;
  await db
    .prepare(`UPDATE api_keys SET enabled = ? WHERE id = ? AND user_id = ?`)
    .bind(enabled ? 1 : 0, keyId, userId)
    .run();
  const row = await db
    .prepare(
      `SELECT id, user_id, name, prefix, key_hash, cred_fp, enabled, last_used_at, created_at
       FROM api_keys WHERE id = ?`,
    )
    .bind(keyId)
    .first<ApiKeyRow>();
  return row ? publicKey(row) : null;
}

export async function renameApiKey(
  db: D1Database,
  userId: string,
  keyId: string,
  name: string,
): Promise<ApiKeyPublic | null> {
  const label = name.trim().slice(0, 64);
  if (!label) return null;
  const existing = await db
    .prepare(`SELECT id FROM api_keys WHERE id = ? AND user_id = ?`)
    .bind(keyId, userId)
    .first();
  if (!existing) return null;
  await db
    .prepare(`UPDATE api_keys SET name = ? WHERE id = ? AND user_id = ?`)
    .bind(label, keyId, userId)
    .run();
  const row = await db
    .prepare(
      `SELECT id, user_id, name, prefix, key_hash, cred_fp, enabled, last_used_at, created_at
       FROM api_keys WHERE id = ?`,
    )
    .bind(keyId)
    .first<ApiKeyRow>();
  return row ? publicKey(row) : null;
}

export async function deleteApiKey(db: D1Database, userId: string, keyId: string): Promise<boolean> {
  const result = await db
    .prepare(`DELETE FROM api_keys WHERE id = ? AND user_id = ?`)
    .bind(keyId, userId)
    .run();
  return (result.meta?.changes || 0) > 0;
}

export async function authenticateApiKey(
  request: Request,
  env: Env,
): Promise<{ user: AuthUser; key: ApiKeyRow } | Response> {
  if (!env.DB) return error("D1 binding DB is not configured.", 503);
  if (!credentialsConfigured(env)) {
    return error("Login secrets are not configured", 503);
  }

  const token = readBearerToken(request);
  if (!token) return error("Missing or invalid Authorization Bearer token", 401);

  const keyHash = await hashApiKey(token);
  let row: ApiKeyRow | null;
  try {
    row = await env.DB.prepare(
      `SELECT id, user_id, name, prefix, key_hash, cred_fp, enabled, last_used_at, created_at
       FROM api_keys WHERE key_hash = ?`,
    )
      .bind(keyHash)
      .first<ApiKeyRow>();
  } catch (err) {
    const message = err instanceof Error ? err.message : "";
    if (message.includes("no such table")) {
      return error("API keys are not configured. Run migrations/0004_api_keys.sql in D1.", 503);
    }
    if (message.includes("no such column: cred_fp")) {
      return error("Run migrations/0005_api_keys_cred_fp.sql in D1.", 503);
    }
    return error("Authentication failed", 500);
  }

  if (!row || !(await timingSafeEqual(row.key_hash, keyHash))) {
    return error("Invalid API key", 401);
  }
  if (row.enabled !== 1) return error("API key is disabled", 403);

  const expectedFp = await credentialsFingerprint(env);
  const storedFp = row.cred_fp || "";
  // Never auto-stamp empty fingerprints — that would revive leaked pre-rotation keys.
  if (!storedFp || !(await timingSafeEqual(storedFp, expectedFp))) {
    return error("API key invalidated after credential rotation. Create a new key in Settings.", 401);
  }

  const minute = Math.floor(Date.now() / 60_000);
  const day = new Date().toISOString().slice(0, 10);
  const rate = await consumeMultiWindow(env.DB, `api:${row.id}`, [
    { suffix: `m:${minute}`, limit: RATE_PER_MINUTE, ttlSeconds: 120 },
    { suffix: `d:${day}`, limit: RATE_PER_DAY, ttlSeconds: 86_400 },
  ]);
  if (!rate.ok) {
    return new Response(
      JSON.stringify({ error: { message: "Rate limit exceeded", type: "rate_limit_error" } }),
      {
        status: 429,
        headers: {
          "content-type": "application/json; charset=utf-8",
          "retry-after": String(rate.retryAfter),
        },
      },
    );
  }

  void env.DB.prepare(
    `UPDATE api_keys SET last_used_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?`,
  )
    .bind(row.id)
    .run();

  return {
    user: { id: row.user_id || OWNER_USER_ID, username: "owner", name: "owner" },
    key: row,
  };
}
