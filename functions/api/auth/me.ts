import type { PagesFunction } from "@cloudflare/workers-types";
import { getUserFromRequest } from "../../lib/auth";
import { error, json } from "../../lib/http";
import type { Env } from "../../lib/types";

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const user = await getUserFromRequest(request, env);
  if (!user) return error("Unauthorized", 401);
  return json({ user });
};
