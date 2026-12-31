import type { PagesFunction } from "@cloudflare/workers-types";
import { error } from "../../lib/http";
import type { Env } from "../../lib/types";

/** Public registration is disabled — single owner credentials live in Pages secrets. */
export const onRequest: PagesFunction<Env> = async () => {
  return error("Registration is disabled", 403);
};
