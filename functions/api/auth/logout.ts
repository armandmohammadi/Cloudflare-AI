import type { PagesFunction } from "@cloudflare/workers-types";
import { clearSessionCookie, deleteSession, readSessionId } from "../../lib/auth";
import { json } from "../../lib/http";
import type { Env } from "../../lib/types";

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const sessionId = readSessionId(request);
  if (sessionId && env.SESSIONS) {
    await deleteSession(env.SESSIONS, sessionId);
  }
  return json({ ok: true }, 200, { "Set-Cookie": clearSessionCookie() });
};
