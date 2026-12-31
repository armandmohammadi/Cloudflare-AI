import type { PagesFunction } from "@cloudflare/workers-types";
import {
  clearFailedLoginAttempts,
  clientIp,
  createSession,
  credentialsConfigured,
  ensureOwnerUser,
  hashIp,
  isLoginRateLimited,
  pruneLoginAttempts,
  recordFailedLoginAttempt,
  verifyOwnerCredentials,
} from "../../lib/auth";
import { error, json } from "../../lib/http";
import type { Env } from "../../lib/types";

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  if (!credentialsConfigured(env)) {
    return error("Login is not configured. Set CLAI_USERNAME and CLAI_PASSWORD secrets.", 503);
  }

  if (!env.SESSIONS) {
    return error("KV binding SESSIONS is not configured.", 503);
  }
  if (!env.DB) {
    return error("D1 binding DB is not configured.", 503);
  }

  const ipHash = await hashIp(clientIp(request));

  // Record failure slot first so parallel guesses cannot skip the lockout.
  await recordFailedLoginAttempt(env.DB, ipHash);
  if (await isLoginRateLimited(env.DB, ipHash)) {
    return error("Too many failed attempts. Try again in 15 minutes.", 429);
  }

  let body: { username?: string; password?: string };
  try {
    body = await request.json();
  } catch {
    return error("Invalid JSON body");
  }

  const username = (body.username || "").trim();
  const password = body.password || "";
  if (!username || !password) {
    return error("Username and password are required");
  }
  if (username.length > 64 || password.length > 256) {
    return error("Invalid credentials", 401);
  }

  const ok = await verifyOwnerCredentials(env, username, password);
  if (!ok) {
    return error("Invalid username or password", 401);
  }

  await clearFailedLoginAttempts(env.DB, ipHash);
  void pruneLoginAttempts(env.DB);

  const user = await ensureOwnerUser(env.DB, env.CLAI_USERNAME.trim());
  const session = await createSession(env.SESSIONS, user, env);

  return json({ user }, 200, { "Set-Cookie": session.cookie });
};
