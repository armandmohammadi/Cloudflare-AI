import type { PagesFunction } from "@cloudflare/workers-types";
import { json } from "../lib/http";
import { checkSetup } from "../lib/setup";
import type { Env } from "../lib/types";

/** Public binding health — booleans only, no secrets. */
export const onRequestGet: PagesFunction<Env> = async ({ env }) => {
  const setup = await checkSetup(env);
  return json(setup);
};
