import type { PagesFunction } from "@cloudflare/workers-types";
import { credentialsFingerprint, requireUser } from "../lib/auth";
import { createApiKey, listApiKeys } from "../lib/apikeys";
import { error, json } from "../lib/http";
import type { Env } from "../lib/types";

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const user = await requireUser(request, env);
  if (user instanceof Response) return user;
  try {
    const keys = await listApiKeys(env.DB, user.id);
    return json({ keys });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to list keys";
    if (message.includes("no such table")) {
      return error("API keys table missing. Run migrations/0004_api_keys.sql in D1.", 503);
    }
    return error(message, 500);
  }
};

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const user = await requireUser(request, env);
  if (user instanceof Response) return user;

  let body: { name?: string };
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  try {
    const credFp = await credentialsFingerprint(env);
    const created = await createApiKey(env.DB, user.id, body.name || "Default", credFp);
    return json({
      key: created.key,
      secret: created.secret,
      warning: "Copy this secret now. It will not be shown again.",
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to create key";
    if (message.includes("no such table")) {
      return error("API keys table missing. Run migrations/0004_api_keys.sql in D1.", 503);
    }
    if (message.includes("no such column: cred_fp")) {
      return error("Run migrations/0005_api_keys_cred_fp.sql in D1.", 503);
    }
    return error(message, 400);
  }
};
