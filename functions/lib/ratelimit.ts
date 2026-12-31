/**
 * Atomic D1 rate limiter.
 * Prefer this over KV — Cloudflare KV has no atomic increment.
 */
export async function consumeRateLimit(
  db: D1Database,
  bucket: string,
  limit: number,
  ttlSeconds: number,
): Promise<{ ok: true } | { ok: false; retryAfter: number }> {
  const now = Math.floor(Date.now() / 1000);
  const expiresAt = now + Math.max(1, ttlSeconds);
  const key = `rl:${bucket}`;

  try {
    const row = await db
      .prepare(
        `INSERT INTO rate_limits (bucket, count, expires_at) VALUES (?1, 1, ?2)
         ON CONFLICT(bucket) DO UPDATE SET
           count = CASE WHEN expires_at < ?3 THEN 1 ELSE count + 1 END,
           expires_at = CASE WHEN expires_at < ?3 THEN ?2 ELSE expires_at END
         RETURNING count, expires_at`,
      )
      .bind(key, expiresAt, now)
      .first<{ count: number; expires_at: number }>();

    const count = row?.count ?? 1;
    if (count > limit) {
      const retryAfter = Math.max(1, Math.min(ttlSeconds, (row?.expires_at ?? expiresAt) - now));
      return { ok: false, retryAfter };
    }
    return { ok: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : "";
    if (message.includes("no such table")) {
      // Migration not applied yet — fail open lightly so the app still works,
      // but cap is best-effort only until 0006 is run.
      return { ok: true };
    }
    throw err;
  }
}

export async function consumeMultiWindow(
  db: D1Database,
  id: string,
  windows: Array<{ suffix: string; limit: number; ttlSeconds: number }>,
): Promise<{ ok: true } | { ok: false; retryAfter: number }> {
  for (const window of windows) {
    const result = await consumeRateLimit(db, `${id}:${window.suffix}`, window.limit, window.ttlSeconds);
    if (!result.ok) return result;
  }
  return { ok: true };
}
