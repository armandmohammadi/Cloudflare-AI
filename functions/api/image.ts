import type { PagesFunction } from "@cloudflare/workers-types";
import { requireUserForAi } from "../lib/auth";
import { clamp, error, id, json } from "../lib/http";
import { base64ToBytes, bytesToBase64, saveMedia } from "../lib/media";
import { DEFAULT_IMAGE_MODEL_ID, getImageModel, type ImageModel } from "../lib/models";
import type { Env } from "../lib/types";

type GenInput = {
  prompt: string;
  steps: number;
  seed: number;
  guidance?: number;
  width?: number;
  height?: number;
  negativePrompt?: string;
};

function snap64(value: number, min: number, max: number): number {
  const snapped = Math.round(clamp(value, min, max) / 64) * 64;
  return Math.round(clamp(snapped, min, max));
}

function buildImageFields(model: ImageModel, input: GenInput): Record<string, string | number> {
  const controls = model.controls;
  const steps = Math.round(clamp(input.steps, controls.steps.min, controls.steps.max));
  const fields: Record<string, string | number> = {
    prompt: input.prompt,
    seed: input.seed,
    [controls.steps.key]: steps,
  };
  if (controls.alsoSteps && controls.steps.key !== "steps") fields.steps = steps;
  if (controls.guidance && typeof input.guidance === "number") {
    fields.guidance = Math.round(clamp(input.guidance, controls.guidance.min, controls.guidance.max) * 100) / 100;
  }
  if (controls.size) {
    fields.width = snap64(input.width ?? controls.size.defaultWidth, controls.size.min, controls.size.max);
    fields.height = snap64(input.height ?? controls.size.defaultHeight, controls.size.min, controls.size.max);
  }
  if (controls.negativePrompt && input.negativePrompt) {
    fields.negative_prompt = input.negativePrompt.slice(0, 1024);
  }
  return fields;
}

function titleFromPrompt(prompt: string): string {
  const cleaned = prompt.replace(/\s+/g, " ").trim();
  if (!cleaned) return "Image";
  return cleaned.length > 48 ? `${cleaned.slice(0, 48)}…` : cleaned;
}

async function runMultipartImage(env: Env, modelId: string, fields: Record<string, string | number>) {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    form.append(key, String(value));
  }
  const formResponse = new Response(form);
  return env.AI.run(modelId as Parameters<Ai["run"]>[0], {
    multipart: {
      body: formResponse.body,
      contentType: formResponse.headers.get("content-type") || "multipart/form-data",
    },
  });
}

function sniffImageType(bytes: Uint8Array): string {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return "image/png";
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  return "image/jpeg";
}

async function readImageResult(result: unknown): Promise<{ bytes: Uint8Array; rawBase64: string | null } | null> {
  if (result instanceof Response) {
    const buf = await result.arrayBuffer();
    return { bytes: new Uint8Array(buf), rawBase64: null };
  }
  if (result instanceof ReadableStream) {
    const buf = await new Response(result).arrayBuffer();
    return { bytes: new Uint8Array(buf), rawBase64: null };
  }
  if (result instanceof Uint8Array) return { bytes: result, rawBase64: null };
  if (result instanceof ArrayBuffer) return { bytes: new Uint8Array(result), rawBase64: null };
  if (result && typeof result === "object" && typeof (result as { image?: unknown }).image === "string") {
    const image = (result as { image: string }).image;
    const base64 = image.includes(",") ? image.slice(image.indexOf(",") + 1) : image;
    return { bytes: base64ToBytes(base64), rawBase64: base64 };
  }
  return null;
}

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const user = await requireUserForAi(request, env);
  if (user instanceof Response) return user;

  let body: {
    prompt?: string;
    modelId?: string;
    conversationId?: string;
    steps?: number;
    seed?: number | null;
    guidance?: number;
    width?: number;
    height?: number;
    negativePrompt?: string;
  };
  try {
    body = await request.json();
  } catch {
    return error("Invalid JSON body");
  }

  const prompt = (body.prompt || "").trim();
  if (!prompt) return error("Prompt is required");
  if (prompt.length > 2048) return error("Prompt is too long");

  const modelId = body.modelId || DEFAULT_IMAGE_MODEL_ID;
  const imageModel = getImageModel(modelId);
  if (!imageModel) return error("Unknown image model");

  let conversationId = body.conversationId;
  if (conversationId) {
    const owned = await env.DB.prepare("SELECT id FROM conversations WHERE id = ? AND user_id = ?")
      .bind(conversationId, user.id)
      .first();
    if (!owned) return error("Conversation not found", 404);
  } else {
    conversationId = id();
    await env.DB.prepare(
      `INSERT INTO conversations (id, user_id, title, model_id) VALUES (?, ?, ?, ?)`,
    )
      .bind(conversationId, user.id, titleFromPrompt(prompt), modelId)
      .run();
  }

  const userMessageId = id();
  await env.DB.prepare(
    `INSERT INTO messages (id, conversation_id, role, content, model_id)
     VALUES (?, ?, 'user', ?, ?)`,
  )
    .bind(userMessageId, conversationId, prompt, modelId)
    .run();

  const steps =
    typeof body.steps === "number" ? body.steps : imageModel.controls.steps.default;
  const seed =
    typeof body.seed === "number" && Number.isFinite(body.seed)
      ? Math.round(clamp(body.seed, 0, 2147483647))
      : Math.floor(Math.random() * 1_000_000);
  const fields = buildImageFields(imageModel, {
    prompt,
    steps,
    seed,
    guidance: typeof body.guidance === "number" ? body.guidance : undefined,
    width: typeof body.width === "number" ? body.width : undefined,
    height: typeof body.height === "number" ? body.height : undefined,
    negativePrompt: typeof body.negativePrompt === "string" ? body.negativePrompt.trim() : undefined,
  });

  try {
    let result: unknown;
    try {
      result = imageModel.multipart
        ? await runMultipartImage(env, modelId, fields)
        : await env.AI.run(modelId as Parameters<Ai["run"]>[0], fields);
    } catch (err) {
      const message = err instanceof Error ? err.message : "";
      if (!imageModel.multipart && message.toLowerCase().includes("multipart")) {
        result = await runMultipartImage(env, modelId, fields);
      } else {
        throw err;
      }
    }

    let decoded: { bytes: Uint8Array; rawBase64: string | null } | null;
    try {
      decoded = await readImageResult(result);
    } catch {
      return error("Invalid image payload from model", 502);
    }
    if (!decoded || decoded.bytes.byteLength < 32) return error("Unexpected image model response", 502);
    const bytes = decoded.bytes;
    const rawBase64 = decoded.rawBase64;
    const contentType = sniffImageType(bytes);

    let mediaKey: string | null = null;
    let mediaDataUrl: string | null = null;
    let persisted = false;
    let warning: string | null = null;

    try {
      const stored = await saveMedia(env, user.id, bytes, contentType);
      mediaKey = stored.key;
      persisted = true;
    } catch {
      warning = "Image could not be stored. Showing once only.";
      const b64 = rawBase64 || bytesToBase64(bytes);
      mediaDataUrl = `data:${contentType};base64,${b64}`;
    }

    const assistantId = id();
    const savedNote = persisted
      ? prompt
      : `${prompt}\n\n[Image not saved — ephemeral preview only]`;

    await env.DB.prepare(
      `INSERT INTO messages (id, conversation_id, role, content, model_id, media_key, media_type)
       VALUES (?, ?, 'assistant', ?, ?, ?, ?)`,
    )
      .bind(assistantId, conversationId, savedNote, modelId, mediaKey, persisted ? contentType : null)
      .run();

    await env.DB.prepare(
      `UPDATE conversations SET model_id = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?`,
    )
      .bind(modelId, conversationId)
      .run();

    return json({
      conversationId,
      persisted,
      warning,
      userMessage: { id: userMessageId, role: "user", content: prompt, model_id: modelId },
      message: {
        id: assistantId,
        role: "assistant",
        content: prompt,
        model_id: modelId,
        media_key: mediaKey,
        media_type: contentType,
        media_data_url: mediaDataUrl,
      },
    });
  } catch (err) {
    try {
      await env.DB.prepare(`DELETE FROM messages WHERE id = ?`).bind(userMessageId).run();
      if (!body.conversationId) {
        await env.DB.prepare(`DELETE FROM conversations WHERE id = ? AND user_id = ?`)
          .bind(conversationId, user.id)
          .run();
      }
    } catch {
      /* best-effort cleanup */
    }
    const message = err instanceof Error ? err.message : "Image generation failed";
    return error(message, 502);
  }
};
