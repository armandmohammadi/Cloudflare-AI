import type { PagesFunction } from "@cloudflare/workers-types";
import { requireUser } from "../../lib/auth";
import { error } from "../../lib/http";
import { loadMedia } from "../../lib/media";
import type { Env } from "../../lib/types";

const MEDIA_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SAFE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

export const onRequestGet: PagesFunction<Env> = async ({ request, env, params }) => {
  const user = await requireUser(request, env);
  if (user instanceof Response) return user;

  const key = decodeURIComponent(String(params.key || ""));
  if (!MEDIA_ID_RE.test(key)) return error("Invalid key", 400);

  const media = await loadMedia(env, user.id, key);
  if (!media) return error("Not found", 404);

  const contentType = SAFE_TYPES.has(media.contentType) ? media.contentType : "application/octet-stream";
  const headers = new Headers();
  headers.set("cache-control", "private, max-age=3600");
  headers.set("content-type", contentType);
  headers.set("x-content-type-options", "nosniff");
  if (!SAFE_TYPES.has(media.contentType)) {
    headers.set("content-disposition", "attachment");
  }

  return new Response(media.bytes, { headers });
};
