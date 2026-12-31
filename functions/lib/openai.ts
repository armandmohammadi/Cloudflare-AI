import { clamp, id } from "./http";
import { DEFAULT_MODEL_ID, resolveTextModelId, type TextModel } from "./models";
import type { Env } from "./types";

export type ChatMessage = {
  role: string;
  content: string;
};

export function openaiError(message: string, status = 400, type = "invalid_request_error"): Response {
  return new Response(JSON.stringify({ error: { message, type, code: null, param: null } }), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

function contentToString(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part === "object" && (part as { type?: string }).type === "text") {
          return String((part as { text?: string }).text || "");
        }
        return "";
      })
      .join("");
  }
  if (content == null) return "";
  return String(content);
}

export function normalizeMessages(raw: unknown): ChatMessage[] | Response {
  if (!Array.isArray(raw) || raw.length === 0) {
    return openaiError("messages must be a non-empty array");
  }
  if (raw.length > 64) return openaiError("Too many messages (max 64)");

  const out: ChatMessage[] = [];
  let total = 0;
  for (const item of raw) {
    if (!item || typeof item !== "object") return openaiError("Each message must be an object");
    const role = String((item as { role?: unknown }).role || "").toLowerCase();
    if (!["system", "user", "assistant"].includes(role)) {
      return openaiError(`Unsupported role: ${role}`);
    }
    const content = contentToString((item as { content?: unknown }).content).trim();
    if (!content && role !== "assistant") continue;
    total += content.length;
    if (total > 120_000) return openaiError("Messages are too long", 413);
    out.push({ role, content });
  }
  if (!out.some((m) => m.role === "user")) return openaiError("At least one user message is required");
  return out;
}

export function extractStreamText(payload: unknown): string {
  if (!payload || typeof payload !== "object") return "";
  const obj = payload as Record<string, unknown>;
  if (typeof obj.response === "string") return obj.response;
  const choices = obj.choices;
  if (Array.isArray(choices) && choices[0] && typeof choices[0] === "object") {
    const choice = choices[0] as Record<string, unknown>;
    const delta = choice.delta as Record<string, unknown> | undefined;
    if (delta && typeof delta.content === "string") return delta.content;
    const message = choice.message as Record<string, unknown> | undefined;
    if (message && typeof message.content === "string") return message.content;
    if (typeof choice.text === "string") return choice.text;
  }
  return "";
}

export function textFromAi(result: unknown): string {
  if (typeof result === "string") return result;
  if (!result || typeof result !== "object") return "";
  const obj = result as Record<string, unknown>;
  if (typeof obj.response === "string") return obj.response;
  if (typeof obj.text === "string") return obj.text;
  const choices = obj.choices;
  if (Array.isArray(choices) && choices[0] && typeof choices[0] === "object") {
    const choice = choices[0] as Record<string, unknown>;
    const message = choice.message as Record<string, unknown> | undefined;
    if (message && typeof message.content === "string") return message.content;
  }
  return "";
}

export function resolveChatModel(modelId: string | undefined): TextModel | Response {
  const model = resolveTextModelId(modelId || DEFAULT_MODEL_ID);
  if (!model) return openaiError(`Unknown model: ${modelId || ""}`, 404);
  return model;
}

export function buildAiInput(
  messages: ChatMessage[],
  opts: {
    stream: boolean;
    temperature?: number;
    top_p?: number;
    max_tokens?: number;
    presence_penalty?: number;
    frequency_penalty?: number;
    seed?: number;
  },
): Record<string, unknown> {
  const input: Record<string, unknown> = {
    messages,
    stream: opts.stream,
    temperature: typeof opts.temperature === "number" ? clamp(opts.temperature, 0, 2) : 0.7,
    top_p: typeof opts.top_p === "number" ? clamp(opts.top_p, 0.05, 1) : 0.9,
    max_tokens: typeof opts.max_tokens === "number" ? Math.round(clamp(opts.max_tokens, 16, 4096)) : 1024,
  };
  if (typeof opts.presence_penalty === "number") {
    input.presence_penalty = clamp(opts.presence_penalty, -2, 2);
  }
  if (typeof opts.frequency_penalty === "number") {
    input.frequency_penalty = clamp(opts.frequency_penalty, -2, 2);
  }
  if (typeof opts.seed === "number" && Number.isFinite(opts.seed)) {
    input.seed = Math.round(clamp(opts.seed, 1, 9999999999));
  }
  return input;
}

export async function runChatCompletion(
  env: Env,
  model: TextModel,
  messages: ChatMessage[],
  opts: {
    stream: boolean;
    temperature?: number;
    top_p?: number;
    max_tokens?: number;
    presence_penalty?: number;
    frequency_penalty?: number;
    seed?: number;
  },
): Promise<Response> {
  const completionId = `chatcmpl-${id().replace(/-/g, "").slice(0, 24)}`;
  const created = Math.floor(Date.now() / 1000);
  const aiInput = buildAiInput(messages, opts);

  let result: unknown;
  try {
    result = await env.AI.run(model.id as Parameters<Ai["run"]>[0], aiInput);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Model inference failed";
    return openaiError(message, 502, "server_error");
  }

  if (opts.stream) {
    if (!(result instanceof ReadableStream)) {
      const text = textFromAi(result) || "";
      const encoder = new TextEncoder();
      const stream = new ReadableStream({
        start(controller) {
          const chunk = {
            id: completionId,
            object: "chat.completion.chunk",
            created,
            model: model.id,
            choices: [{ index: 0, delta: { role: "assistant", content: text }, finish_reason: null }],
          };
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(chunk)}\n\n`));
          const done = {
            id: completionId,
            object: "chat.completion.chunk",
            created,
            model: model.id,
            choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
          };
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(done)}\n\n`));
          controller.enqueue(encoder.encode("data: [DONE]\n\n"));
          controller.close();
        },
      });
      return new Response(stream, {
        headers: {
          "content-type": "text/event-stream; charset=utf-8",
          "cache-control": "no-cache",
          connection: "keep-alive",
        },
      });
    }

    const upstream = result;
    const encoder = new TextEncoder();
    const decoder = new TextDecoder();
    const stream = new ReadableStream({
      async start(controller) {
        const send = (payload: unknown) => {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
        };
        send({
          id: completionId,
          object: "chat.completion.chunk",
          created,
          model: model.id,
          choices: [{ index: 0, delta: { role: "assistant" }, finish_reason: null }],
        });

        const reader = upstream.getReader();
        let buffer = "";
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const parts = buffer.split("\n");
            buffer = parts.pop() || "";
            for (const line of parts) {
              const trimmed = line.trim();
              if (!trimmed.startsWith("data:")) continue;
              const raw = trimmed.slice(5).trim();
              if (!raw || raw === "[DONE]") continue;
              try {
                const parsed = JSON.parse(raw);
                const chunk = extractStreamText(parsed);
                if (chunk) {
                  send({
                    id: completionId,
                    object: "chat.completion.chunk",
                    created,
                    model: model.id,
                    choices: [{ index: 0, delta: { content: chunk }, finish_reason: null }],
                  });
                }
              } catch {
                /* ignore */
              }
            }
          }
          send({
            id: completionId,
            object: "chat.completion.chunk",
            created,
            model: model.id,
            choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
          });
          controller.enqueue(encoder.encode("data: [DONE]\n\n"));
          controller.close();
        } catch (err) {
          const message = err instanceof Error ? err.message : "Stream failed";
          send({ error: { message, type: "server_error" } });
          controller.close();
        }
      },
    });

    return new Response(stream, {
      headers: {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-cache",
        connection: "keep-alive",
      },
    });
  }

  const text = textFromAi(result) || "";
  return new Response(
    JSON.stringify({
      id: completionId,
      object: "chat.completion",
      created,
      model: model.id,
      choices: [
        {
          index: 0,
          message: { role: "assistant", content: text },
          finish_reason: "stop",
          logprobs: null,
        },
      ],
      usage: {
        prompt_tokens: 0,
        completion_tokens: 0,
        total_tokens: 0,
      },
    }),
    { headers: { "content-type": "application/json; charset=utf-8" } },
  );
}
