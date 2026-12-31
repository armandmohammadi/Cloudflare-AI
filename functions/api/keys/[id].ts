import type { PagesFunction } from "@cloudflare/workers-types";
import { requireUser } from "../../lib/auth";
import { deleteApiKey, renameApiKey, setApiKeyEnabled } from "../../lib/apikeys";
import { error, json } from "../../lib/http";
import type { Env } from "../../lib/types";

const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const onRequestPatch: PagesFunction<Env> = async ({ request, env, params }) => {
  const user = await requireUser(request, env);
  if (user instanceof Response) return user;

  const keyId = String(params.id || "");
  if (!ID_RE.test(keyId)) return error("Invalid key id", 400);

  let body: { enabled?: boolean; name?: string };
  try {
    body = await request.json();
  } catch {
    return error("Invalid JSON body");
  }

  try {
    if (typeof body.enabled === "boolean") {
      const key = await setApiKeyEnabled(env.DB, user.id, keyId, body.enabled);
      if (!key) return error("Key not found", 404);
      return json({ key });
    }
    if (typeof body.name === "string") {
      const key = await renameApiKey(env.DB, user.id, keyId, body.name);
      if (!key) return error("Key not found", 404);
      return json({ key });
    }
    return error("Provide enabled or name");
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to update key";
    if (message.includes("no such table")) {
      return error("API keys table missing. Run migrations/0004_api_keys.sql in D1.", 503);
    }
    return error(message, 500);
  }
};

export const onRequestDelete: PagesFunction<Env> = async ({ request, env, params }) => {
  const user = await requireUser(request, env);
  if (user instanceof Response) return user;

  const keyId = String(params.id || "");
  if (!ID_RE.test(keyId)) return error("Invalid key id", 400);

  try {
    const ok = await deleteApiKey(env.DB, user.id, keyId);
    if (!ok) return error("Key not found", 404);
    return json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to delete key";
    if (message.includes("no such table")) {
      return error("API keys table missing. Run migrations/0004_api_keys.sql in D1.", 503);
    }
    return error(message, 500);
  }
};
