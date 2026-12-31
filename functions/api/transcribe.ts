import type { PagesFunction } from "@cloudflare/workers-types";
import { requireUserForAi } from "../lib/auth";
import { error, json } from "../lib/http";
import { base64ToBytes, stripDataUrl } from "../lib/media";
import { DEFAULT_SPEECH_MODEL_ID, getSpeechModel } from "../lib/models";
import type { Env } from "../lib/types";

const MAX_AUDIO_CHARS = 12_000_000; // ~9MB base64
/** Classic Whisper wants a number[] and chokes on long clips. */
const MAX_BYTE_AUDIO = 750_000;
const LANG_RE = /^[a-z]{2}(-[a-z]{2})?$/i;

/**
 * Parse Whisper / ASR responses per Cloudflare Workers AI docs.
 * @see https://developers.cloudflare.com/workers-ai/models/whisper-large-v3-turbo/
 */
function extractTranscript(result: unknown): string {
  if (typeof result === "string") return result.trim();
  if (!result || typeof result !== "object") return "";
  const obj = result as Record<string, unknown>;
  for (const key of ["text", "transcription", "transcript"]) {
    const value = obj[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  if (obj.result) {
    const nested = extractTranscript(obj.result);
    if (nested) return nested;
  }
  // Deepgram-style nested results (if ever used)
  const results = obj.results as { channels?: Array<{ alternatives?: Array<{ transcript?: string }> }> } | undefined;
  const alt = results?.channels?.[0]?.alternatives?.[0]?.transcript;
  if (typeof alt === "string" && alt.trim()) return alt.trim();

  if (Array.isArray(obj.segments)) {
    const text = obj.segments
      .map((seg) =>
        seg && typeof seg === "object" && typeof (seg as { text?: unknown }).text === "string"
          ? (seg as { text: string }).text
          : "",
      )
      .join("")
      .trim();
    if (text) return text;
  }
  if (Array.isArray(obj.words)) {
    const text = obj.words
      .map((word) =>
        word && typeof word === "object" && typeof (word as { word?: unknown }).word === "string"
          ? (word as { word: string }).word
          : "",
      )
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
    if (text) return text;
  }
  return "";
}

async function materialize(result: unknown): Promise<unknown> {
  if (result instanceof ReadableStream) {
    const text = await new Response(result).text();
    try {
      return JSON.parse(text) as unknown;
    } catch {
      return text;
    }
  }
  if (result instanceof Response) {
    const text = await result.text();
    try {
      return JSON.parse(text) as unknown;
    } catch {
      return text;
    }
  }
  return result;
}

function toNumberArray(bytes: Uint8Array): number[] {
  const numbers = new Array<number>(bytes.length);
  for (let i = 0; i < bytes.length; i++) numbers[i] = bytes[i];
  return numbers;
}

/**
 * Speech → text using Cloudflare Workers AI.
 * Turbo docs: https://developers.cloudflare.com/workers-ai/models/whisper-large-v3-turbo/
 * Tutorial: https://developers.cloudflare.com/workers-ai/guides/tutorials/build-a-workers-ai-whisper-with-chunking/
 */
export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const user = await requireUserForAi(request, env);
  if (user instanceof Response) return user;

  let body: { audio?: string; language?: string; modelId?: string };
  try {
    body = await request.json();
  } catch {
    return error("Invalid JSON body");
  }

  if (!body.audio || typeof body.audio !== "string") {
    return error("audio (base64) is required");
  }
  if (body.audio.length > MAX_AUDIO_CHARS) {
    return error("Audio file is too large", 413);
  }

  const modelId = body.modelId || DEFAULT_SPEECH_MODEL_ID;
  const speech = getSpeechModel(modelId);
  if (!speech) return error("Unknown speech model");

  let language: string | undefined;
  if (!speech.englishOnly && typeof body.language === "string" && body.language.trim()) {
    const lang = body.language.trim();
    if (!LANG_RE.test(lang)) return error("Invalid language code");
    language = lang.toLowerCase();
  }

  const { base64 } = stripDataUrl(body.audio);
  if (!base64) return error("audio (base64) is required");

  let bytes: Uint8Array;
  try {
    bytes = base64ToBytes(base64);
  } catch {
    return error("Invalid audio payload");
  }
  if (bytes.byteLength < 64) return error("Audio is too short", 400);

  const payloads: Record<string, unknown>[] = [];

  if (speech.audioInput === "base64") {
    // Official Whisper Large v3 Turbo shape (docs + CF tutorial).
    payloads.push({
      audio: base64,
      task: "transcribe",
      ...(language ? { language } : {}),
    });
    // Minimal fallback from the same docs (audio only).
    payloads.push({ audio: base64 });
  } else {
    if (bytes.byteLength > MAX_BYTE_AUDIO) {
      return error(
        "This speech model only accepts short clips. Use Whisper Large v3 Turbo for longer audio.",
        413,
      );
    }
    // Classic Whisper: array of byte values.
    payloads.push({ audio: toNumberArray(bytes) });
    payloads.push({ audio: base64 });
  }

  let lastError = "Transcription failed";
  for (const payload of payloads) {
    try {
      const result = await materialize(
        await env.AI.run(modelId as Parameters<Ai["run"]>[0], payload),
      );
      const text = extractTranscript(result);
      if (text) return json({ text, modelId });
      lastError = "Could not transcribe audio";
    } catch (err) {
      lastError = err instanceof Error ? err.message : "Transcription failed";
    }
  }
  return error(lastError, 502);
};
