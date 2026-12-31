import type { PagesFunction } from "@cloudflare/workers-types";
import { authenticateApiKey } from "../lib/apikeys";
import { openaiError } from "../lib/openai";
import { TEXT_MODELS } from "../lib/models";
import type { Env } from "../lib/types";

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await authenticateApiKey(request, env);
  if (auth instanceof Response) {
    // Convert plain error to OpenAI shape when possible
    try {
      const body = await auth.clone().json();
      const message =
        body && typeof body === "object" && "error" in body
          ? String((body as { error: unknown }).error)
          : "Unauthorized";
      return openaiError(message, auth.status, auth.status === 429 ? "rate_limit_error" : "invalid_request_error");
    } catch {
      return openaiError("Unauthorized", 401);
    }
  }

  const created = Math.floor(Date.now() / 1000);
  return new Response(
    JSON.stringify({
      object: "list",
      data: TEXT_MODELS.map((m) => ({
        id: m.id,
        object: "model",
        created,
        owned_by: m.provider,
      })),
    }),
    { headers: { "content-type": "application/json; charset=utf-8" } },
  );
};
