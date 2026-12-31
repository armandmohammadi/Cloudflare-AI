import type { PagesFunction } from "@cloudflare/workers-types";
import { authenticateApiKey } from "../../lib/apikeys";
import { normalizeMessages, openaiError, resolveChatModel, runChatCompletion } from "../../lib/openai";
import type { Env } from "../../lib/types";

function authError(res: Response): Promise<Response> {
  return res
    .clone()
    .json()
    .then((body) => {
      const message =
        body && typeof body === "object" && "error" in body
          ? typeof (body as { error: unknown }).error === "string"
            ? String((body as { error: string }).error)
            : String(((body as { error?: { message?: string } }).error?.message) || "Unauthorized")
          : "Unauthorized";
      const type = res.status === 429 ? "rate_limit_error" : "invalid_request_error";
      return openaiError(message, res.status, type);
    })
    .catch(() => openaiError("Unauthorized", 401));
}

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await authenticateApiKey(request, env);
  if (auth instanceof Response) return authError(auth);

  let body: {
    model?: string;
    messages?: unknown;
    stream?: boolean;
    temperature?: number;
    top_p?: number;
    max_tokens?: number;
    presence_penalty?: number;
    frequency_penalty?: number;
    seed?: number;
  };
  try {
    body = await request.json();
  } catch {
    return openaiError("Invalid JSON body");
  }

  const model = resolveChatModel(body.model);
  if (model instanceof Response) return model;

  const messages = normalizeMessages(body.messages);
  if (messages instanceof Response) return messages;

  return runChatCompletion(env, model, messages, {
    stream: Boolean(body.stream),
    temperature: body.temperature,
    top_p: body.top_p,
    max_tokens: body.max_tokens,
    presence_penalty: body.presence_penalty,
    frequency_penalty: body.frequency_penalty,
    seed: body.seed,
  });
};
