import type { Env } from "./types";
import { id } from "./http";

const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
/** Stay under D1's ~100KB SQL statement limit. */
const CHUNK_CHARS = 32_000;
const MAX_BASE64_CHARS = 1_800_000;

export function stripDataUrl(input: string): { base64: string; mime: string } {
  const match = input.match(/^data:([^;]+);base64,(.+)$/s);
  if (match) return { mime: match[1].trim().toLowerCase(), base64: match[2] };
  return { mime: "application/octet-stream", base64: input };
}

export function assertSafeImageMime(mime: string): string {
  const normalized = mime.trim().toLowerCase();
  if (!ALLOWED_IMAGE_TYPES.has(normalized)) {
    throw new Error("Unsupported image type");
  }
  return normalized;
}

export function base64ToBytes(base64: string): Uint8Array {
  try {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    throw new Error("Invalid base64 payload");
  }
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x2000;
  for (let i = 0; i < bytes.length; i += chunk) {
    const slice = bytes.subarray(i, i + chunk);
    binary += String.fromCharCode.apply(null, Array.from(slice) as number[]);
  }
  return btoa(binary);
}

/** Persist image bytes in D1 (chunked). No R2 required. */
export async function saveMedia(
  env: Env,
  userId: string,
  bytes: ArrayBuffer | Uint8Array,
  contentType: string,
): Promise<{ key: string }> {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const payload = bytesToBase64(view);
  if (payload.length > MAX_BASE64_CHARS) {
    throw new Error("Image is too large to store");
  }

  const mediaId = id();
  await env.DB.prepare(`INSERT INTO media (id, user_id, content_type) VALUES (?, ?, ?)`).bind(mediaId, userId, contentType).run();

  let seq = 0;
  for (let offset = 0; offset < payload.length; offset += CHUNK_CHARS) {
    const piece = payload.slice(offset, offset + CHUNK_CHARS);
    await env.DB.prepare(`INSERT INTO media_chunks (media_id, seq, data) VALUES (?, ?, ?)`).bind(mediaId, seq, piece).run();
    seq += 1;
  }

  return { key: mediaId };
}

export async function loadMedia(
  env: Env,
  userId: string,
  mediaId: string,
): Promise<{ bytes: Uint8Array; contentType: string } | null> {
  const row = await env.DB.prepare(`SELECT content_type FROM media WHERE id = ? AND user_id = ?`)
    .bind(mediaId, userId)
    .first<{ content_type: string }>();
  if (!row) return null;

  const { results } = await env.DB.prepare(
    `SELECT data FROM media_chunks WHERE media_id = ? ORDER BY seq ASC`,
  )
    .bind(mediaId)
    .all<{ data: string }>();

  const payload = (results || []).map((chunk) => chunk.data).join("");
  if (!payload) return null;
  return { bytes: base64ToBytes(payload), contentType: row.content_type };
}

export async function deleteMediaKeys(env: Env, userId: string, keys: string[]): Promise<void> {
  for (const key of keys) {
    if (!key) continue;
    await env.DB.prepare(`DELETE FROM media_chunks WHERE media_id = ?`).bind(key).run();
    await env.DB.prepare(`DELETE FROM media WHERE id = ? AND user_id = ?`).bind(key, userId).run();
  }
}

export async function deleteMediaForConversations(
  env: Env,
  userId: string,
  conversationId?: string,
): Promise<void> {
  const query = conversationId
    ? `SELECT DISTINCT m.media_key AS key
       FROM messages m
       JOIN conversations c ON c.id = m.conversation_id
       WHERE c.user_id = ? AND c.id = ? AND m.media_key IS NOT NULL`
    : `SELECT DISTINCT m.media_key AS key
       FROM messages m
       JOIN conversations c ON c.id = m.conversation_id
       WHERE c.user_id = ? AND m.media_key IS NOT NULL`;
  const stmt = env.DB.prepare(query);
  const bound = conversationId ? stmt.bind(userId, conversationId) : stmt.bind(userId);
  const { results } = await bound.all<{ key: string }>();
  await deleteMediaKeys(
    env,
    userId,
    (results || []).map((row) => row.key),
  );
}
