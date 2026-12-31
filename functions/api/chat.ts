import type { PagesFunction } from "@cloudflare/workers-types";
import { requireUserForAi } from "../lib/auth";
import { clamp, error, id, json } from "../lib/http";
import { DOCUMENT_MARK_PREFIX, documentToMarkdown } from "../lib/document";
import { assertSafeImageMime, base64ToBytes, deleteMediaKeys, saveMedia, stripDataUrl } from "../lib/media";
import {
  DEFAULT_CAPTION_MODEL_ID,
  DEFAULT_MODEL_ID,
  getCaptionModel,
  getModel,
  IMAGE_CAPTION_MARK,
} from "../lib/models";
import type { Env } from "../lib/types";

type Msg = { role: string; content: string };

function extractStreamText(payload: unknown): string {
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

function titleFromPrompt(prompt: string): string {
  let marked = prompt.split(IMAGE_CAPTION_MARK)[0] || prompt;
  const docIdx = marked.indexOf(DOCUMENT_MARK_PREFIX);
  if (docIdx !== -1) marked = marked.slice(0, docIdx);
  const cleaned = marked.replace(/\s+/g, " ").trim();
  if (!cleaned) return "New chat";
  return cleaned.length > 48 ? `${cleaned.slice(0, 48)}…` : cleaned;
}

function textFromAi(result: unknown): string {
  if (typeof result === "string") return result;
  if (!result || typeof result !== "object") return "";
  const obj = result as Record<string, unknown>;
  // Moondream: caption / answer. LLaVA: description. Chat vision: response.
  for (const key of ["caption", "answer", "description", "response", "text"]) {
    const value = obj[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  const choices = obj.choices;
  if (Array.isArray(choices) && choices[0] && typeof choices[0] === "object") {
    const choice = choices[0] as Record<string, unknown>;
    const message = choice.message as Record<string, unknown> | undefined;
    if (message && typeof message.content === "string") return message.content;
  }
  return "";
}

const LLAMA_VISION_ID = "@cf/meta/llama-3.2-11b-vision-instruct";

function isLicenseGate(value: unknown): boolean {
  const message =
    value instanceof Error ? value.message : typeof value === "string" ? value : JSON.stringify(value ?? "");
  return message.includes("5016") || /prompt ['']agree['']/i.test(message);
}

/** Llama 3.2 Vision stays locked until the account sends prompt "agree" once. */
async function runAi(env: Env, modelId: string, input: Record<string, unknown>) {
  const run = () => env.AI.run(modelId as Parameters<Ai["run"]>[0], input);
  try {
    const result = await run();
    if (modelId !== LLAMA_VISION_ID || !isLicenseGate(result)) return result;
  } catch (err) {
    if (modelId !== LLAMA_VISION_ID || !isLicenseGate(err)) throw err;
  }
  await env.AI.run(LLAMA_VISION_ID as Parameters<Ai["run"]>[0], { prompt: "agree" });
  return run();
}

function imageDataUri(base64: string, mime = "image/jpeg"): string {
  if (base64.startsWith("data:")) return base64;
  return `data:${mime};base64,${base64}`;
}

/**
 * Image → text for non-vision chat models.
 * Formats follow Cloudflare Workers AI docs:
 * - Moondream: https://developers.cloudflare.com/workers-ai/models/moondream3.1-9B-A2B/
 * - Llama Vision: https://developers.cloudflare.com/workers-ai/models/llama-3.2-11b-vision-instruct/
 */
async function describeImage(env: Env, modelId: string, base64: string, mime = "image/jpeg"): Promise<string> {
  const caption = getCaptionModel(modelId);
  if (!caption) throw new Error("Unknown caption model");
  const prompt =
    "Describe this image in detail so a text-only assistant can answer questions about it. Be factual and concise.";

  let input: Record<string, unknown>;
  if (caption.style === "moondream") {
    input = {
      task: "query",
      image: imageDataUri(base64, mime),
      question: prompt,
      reasoning: false,
      max_tokens: 512,
    };
  } else if (caption.style === "llava") {
    const bytes = base64ToBytes(base64);
    input = { image: Array.from(bytes), prompt, max_tokens: 512 };
  } else {
    // Llama / Scout vision instruct — image + messages (or prompt).
    input = {
      messages: [{ role: "user", content: prompt }],
      image: base64,
      max_tokens: 512,
    };
  }

  const result = await runAi(env, modelId, input);
  let text = textFromAi(result).trim();

  // Moondream caption fallback if query returned empty.
  if (!text && caption.style === "moondream") {
    const captionResult = await runAi(env, modelId, {
      task: "caption",
      image: imageDataUri(base64, mime),
      length: "long",
      max_tokens: 512,
    });
    text = textFromAi(captionResult).trim();
  }

  return text;
}

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const user = await requireUserForAi(request, env);
  if (user instanceof Response) return user;

  // Accept JSON with optional image (base64 or data URL) for vision models
  let body: {
    conversationId?: string;
    message?: string;
    modelId?: string;
    image?: string;
    document?: { name?: string; data?: string };
    editMessageId?: string;
    captionModelId?: string;
    settings?: Partial<{
      temperature: number;
      topP: number;
      topK: number;
      maxTokens: number;
      repetitionPenalty: number;
      frequencyPenalty: number;
      presencePenalty: number;
      seed: number | null;
      systemPrompt: string;
    }>;
  };

  try {
    body = await request.json();
  } catch {
    return error("Invalid JSON body");
  }

  const content = (body.message || "").trim();
  const hasImage = Boolean(body.image && body.image.length > 0);
  const hasDocument = Boolean(body.document?.data && body.document.data.length > 0);
  const editMessageId = typeof body.editMessageId === "string" ? body.editMessageId : "";
  if (!content && !hasImage && !hasDocument) return error("Message, image, or document is required");
  if (content.length > 32000) return error("Message is too long");
  if (hasImage && (body.image?.length || 0) > 8_000_000) return error("Image is too large", 413);
  if (hasDocument && (body.document?.data?.length || 0) > 12_000_000) return error("Document is too large", 413);
  if (editMessageId && !body.conversationId) return error("Conversation is required to edit a message");

  let conversationId = body.conversationId;
  let conversation = conversationId
    ? await env.DB.prepare("SELECT * FROM conversations WHERE id = ? AND user_id = ?")
        .bind(conversationId, user.id)
        .first<Record<string, unknown>>()
    : null;

  if (conversationId && !conversation) return error("Conversation not found", 404);

  let editCutoff: string | null = null;
  if (editMessageId) {
    const target = await env.DB.prepare(
      `SELECT id, role, created_at FROM messages WHERE id = ? AND conversation_id = ?`,
    )
      .bind(editMessageId, conversationId)
      .first<{ id: string; role: string; created_at: string }>();
    if (!target || target.role !== "user") return error("Message not found", 404);
    editCutoff = target.created_at;
  }

  const modelId =
    (typeof body.modelId === "string" && body.modelId) ||
    (conversation?.model_id as string | undefined) ||
    DEFAULT_MODEL_ID;

  if (!getModel(modelId)) return error("Unknown model");
  const modelMeta = getModel(modelId)!;

  const settings = body.settings || {};
  let userText =
    content ||
    (hasImage ? "Describe this image." : hasDocument ? "Summarize this document." : "");

  if (!conversation) {
    conversationId = id();
    await env.DB.prepare(
      `INSERT INTO conversations (
        id, user_id, title, model_id, system_prompt,
        temperature, top_p, top_k, max_tokens,
        repetition_penalty, frequency_penalty, presence_penalty, seed
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        conversationId,
        user.id,
        titleFromPrompt(userText),
        modelId,
        typeof settings.systemPrompt === "string" ? settings.systemPrompt.slice(0, 8000) : "",
        typeof settings.temperature === "number" ? clamp(settings.temperature, 0, 5) : 0.7,
        typeof settings.topP === "number" ? clamp(settings.topP, 0.001, 1) : 0.9,
        typeof settings.topK === "number" ? Math.round(clamp(settings.topK, 1, 50)) : 40,
        typeof settings.maxTokens === "number" ? Math.round(clamp(settings.maxTokens, 16, 8192)) : 1024,
        typeof settings.repetitionPenalty === "number" ? clamp(settings.repetitionPenalty, 0, 2) : 1,
        typeof settings.frequencyPenalty === "number" ? clamp(settings.frequencyPenalty, -2, 2) : 0,
        typeof settings.presencePenalty === "number" ? clamp(settings.presencePenalty, -2, 2) : 0,
        typeof settings.seed === "number" ? Math.round(clamp(settings.seed, 1, 9999999999)) : null,
      )
      .run();

    conversation = await env.DB.prepare("SELECT * FROM conversations WHERE id = ?")
      .bind(conversationId)
      .first<Record<string, unknown>>();
  } else {
    const temperature =
      typeof settings.temperature === "number"
        ? clamp(settings.temperature, 0, 5)
        : Number(conversation.temperature);
    const topP =
      typeof settings.topP === "number" ? clamp(settings.topP, 0.001, 1) : Number(conversation.top_p);
    const topK =
      typeof settings.topK === "number"
        ? Math.round(clamp(settings.topK, 1, 50))
        : Number(conversation.top_k);
    const maxTokens =
      typeof settings.maxTokens === "number"
        ? Math.round(clamp(settings.maxTokens, 16, 8192))
        : Number(conversation.max_tokens);
    const repetitionPenalty =
      typeof settings.repetitionPenalty === "number"
        ? clamp(settings.repetitionPenalty, 0, 2)
        : Number(conversation.repetition_penalty);
    const frequencyPenalty =
      typeof settings.frequencyPenalty === "number"
        ? clamp(settings.frequencyPenalty, -2, 2)
        : Number(conversation.frequency_penalty);
    const presencePenalty =
      typeof settings.presencePenalty === "number"
        ? clamp(settings.presencePenalty, -2, 2)
        : Number(conversation.presence_penalty);
    const systemPrompt =
      typeof settings.systemPrompt === "string"
        ? settings.systemPrompt.slice(0, 8000)
        : String(conversation.system_prompt || "");
    let seed = (conversation.seed as number | null) ?? null;
    if (settings.seed === null) seed = null;
    else if (typeof settings.seed === "number") seed = Math.round(clamp(settings.seed, 1, 9999999999));

    await env.DB.prepare(
      `UPDATE conversations SET
        model_id = ?, system_prompt = ?,
        temperature = ?, top_p = ?, top_k = ?, max_tokens = ?,
        repetition_penalty = ?, frequency_penalty = ?, presence_penalty = ?,
        seed = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE id = ? AND user_id = ?`,
    )
      .bind(
        modelId,
        systemPrompt,
        temperature,
        topP,
        topK,
        maxTokens,
        repetitionPenalty,
        frequencyPenalty,
        presencePenalty,
        seed,
        conversationId,
        user.id,
      )
      .run();

    conversation = await env.DB.prepare("SELECT * FROM conversations WHERE id = ?")
      .bind(conversationId)
      .first<Record<string, unknown>>();
  }

  const userMessageId = id();
  let mediaKey: string | null = null;
  let mediaType: string | null = null;
  let imageBase64: string | undefined;

  if (hasImage && body.image) {
    const parsed = stripDataUrl(body.image);
    try {
      mediaType = assertSafeImageMime(
        parsed.mime.startsWith("image/") ? parsed.mime : "image/jpeg",
      );
      imageBase64 = parsed.base64;
      try {
        const bytes = base64ToBytes(parsed.base64);
        if (bytes.byteLength > 6_000_000) return error("Image is too large", 413);
        const stored = await saveMedia(env, user.id, bytes, mediaType);
        mediaKey = stored.key;
      } catch (err) {
        if (err instanceof Error && err.message === "Invalid base64 payload") {
          return error("Invalid image payload", 400);
        }
        mediaKey = null;
      }
    } catch {
      return error("Unsupported image type", 415);
    }

    if (!modelMeta.vision) {
      const captionModelId =
        (typeof body.captionModelId === "string" && body.captionModelId) || DEFAULT_CAPTION_MODEL_ID;
      if (!getCaptionModel(captionModelId)) return error("Unknown caption model");
      try {
        const caption = await describeImage(env, captionModelId, imageBase64!, mediaType || "image/jpeg");
        if (!caption) return error("Could not describe the image", 502);
        userText = `${userText}${IMAGE_CAPTION_MARK}${caption}`;
        imageBase64 = undefined;
      } catch (err) {
        const message = err instanceof Error ? err.message : "Image description failed";
        return error(message, 502);
      }
    }
  }

  if (hasDocument && body.document?.data) {
    try {
      const parsed = stripDataUrl(body.document.data);
      const docName = typeof body.document.name === "string" ? body.document.name : "document.pdf";
      const mime = parsed.mime || "application/octet-stream";
      const bytes = base64ToBytes(parsed.base64);
      const converted = await documentToMarkdown(env, docName, bytes, mime);
      userText = `${userText}${DOCUMENT_MARK_PREFIX}${converted.name}]\n${converted.markdown}`;
    } catch (err) {
      const message = err instanceof Error ? err.message : "Document conversion failed";
      const status =
        message.includes("Unsupported") || message.includes("too large") || message.includes("Invalid")
          ? 415
          : 502;
      return error(message, status);
    }
  }

  const historyQuery = editCutoff
    ? env.DB.prepare(
        `SELECT role, content FROM messages
         WHERE conversation_id = ? AND created_at < ?
         ORDER BY created_at ASC
         LIMIT 40`,
      ).bind(conversationId, editCutoff)
    : env.DB.prepare(
        `SELECT role, content FROM messages
         WHERE conversation_id = ?
         ORDER BY created_at ASC
         LIMIT 40`,
      ).bind(conversationId);
  const history = await historyQuery.all<Msg>();

  const messages: Msg[] = [];
  const systemPrompt = String(conversation?.system_prompt || "").trim();
  if (systemPrompt) messages.push({ role: "system", content: systemPrompt });
  for (const row of history.results || []) {
    if (row.role === "user" || row.role === "assistant") {
      messages.push({ role: row.role, content: row.content });
    }
  }
  messages.push({ role: "user", content: userText });

  async function persistExchange(assistantText: string, assistantMessageId: string) {
    if (editCutoff) {
      const doomed = await env.DB.prepare(
        `SELECT media_key FROM messages
         WHERE conversation_id = ? AND created_at >= ? AND media_key IS NOT NULL`,
      )
        .bind(conversationId, editCutoff)
        .all<{ media_key: string }>();
      await deleteMediaKeys(
        env,
        user.id,
        (doomed.results || []).map((row) => row.media_key),
      );
      await env.DB.prepare(`DELETE FROM messages WHERE conversation_id = ? AND created_at >= ?`)
        .bind(conversationId, editCutoff)
        .run();
    }

    await env.DB.prepare(
      `INSERT INTO messages (id, conversation_id, role, content, model_id, media_key, media_type)
       VALUES (?, ?, 'user', ?, ?, ?, ?)`,
    )
      .bind(userMessageId, conversationId, userText, modelId, mediaKey, mediaType)
      .run();

    await env.DB.prepare(
      `INSERT INTO messages (id, conversation_id, role, content, model_id)
       VALUES (?, ?, 'assistant', ?, ?)`,
    )
      .bind(assistantMessageId, conversationId, assistantText, modelId)
      .run();

    const title = String(conversation?.title || "New chat");
    if (title === "New chat" || title === "Image") {
      await env.DB.prepare(
        `UPDATE conversations
         SET title = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ? AND user_id = ?`,
      )
        .bind(titleFromPrompt(userText), conversationId, user.id)
        .run();
    } else {
      await env.DB.prepare(
        `UPDATE conversations SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ? AND user_id = ?`,
      )
        .bind(conversationId, user.id)
        .run();
    }
  }

  const useStream = !imageBase64;
  const aiInput: Record<string, unknown> = {
    messages,
    stream: useStream,
    temperature: Number(conversation?.temperature ?? 0.7),
    top_p: Number(conversation?.top_p ?? 0.9),
    top_k: Number(conversation?.top_k ?? 40),
    max_tokens: Number(conversation?.max_tokens ?? 1024),
    repetition_penalty: Number(conversation?.repetition_penalty ?? 1),
    frequency_penalty: Number(conversation?.frequency_penalty ?? 0),
    presence_penalty: Number(conversation?.presence_penalty ?? 0),
  };
  if (conversation?.seed != null) aiInput.seed = Number(conversation.seed);
  if (imageBase64) aiInput.image = imageBase64;

  let upstream: ReadableStream;
  try {
    const result = await runAi(env, modelId, aiInput);
    if (!(result instanceof ReadableStream)) {
      const text =
        typeof result === "object" && result && "response" in result
          ? String((result as { response: string }).response || "")
          : typeof result === "string"
            ? result
            : JSON.stringify(result);
      const assistantId = id();
      await persistExchange(text, assistantId);
      return json({
        conversationId,
        userMessage: {
          id: userMessageId,
          role: "user",
          content: userText,
          model_id: modelId,
          media_key: mediaKey,
          media_type: mediaType,
        },
        message: { id: assistantId, role: "assistant", content: text, model_id: modelId },
      });
    }
    upstream = result;
  } catch (err) {
    if (mediaKey) await deleteMediaKeys(env, user.id, [mediaKey]);
    const message = err instanceof Error ? err.message : "Model inference failed";
    return error(message, 502);
  }

  const assistantId = id();
  let fullText = "";
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();

  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      };

      send("meta", {
        conversationId,
        userMessageId,
        assistantMessageId: assistantId,
        modelId,
        mediaKey,
        mediaType,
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
                fullText += chunk;
                send("token", { text: chunk });
              }
            } catch {
              /* ignore partial JSON */
            }
          }
        }

        if (!fullText.trim()) {
          fullText = "No response from model.";
          send("token", { text: fullText });
        }

        await persistExchange(fullText, assistantId);

        send("done", { conversationId, assistantMessageId: assistantId });
        controller.close();
      } catch (err) {
        const message = err instanceof Error ? err.message : "Stream failed";
        send("error", { error: message });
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
};
