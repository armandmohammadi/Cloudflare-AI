import type { PagesFunction } from "@cloudflare/workers-types";
import { requireUser } from "../../lib/auth";
import { clamp, error, json } from "../../lib/http";
import { deleteMediaForConversations } from "../../lib/media";
import { getImageModel, getModel } from "../../lib/models";
import type { Env } from "../../lib/types";

type ConvRow = {
  id: string;
  user_id: string;
  title: string;
  model_id: string;
  system_prompt: string;
  temperature: number;
  top_p: number;
  top_k: number;
  max_tokens: number;
  repetition_penalty: number;
  frequency_penalty: number;
  presence_penalty: number;
  seed: number | null;
  created_at: string;
  updated_at: string;
};

async function ownedConversation(env: Env, userId: string, conversationId: string) {
  return env.DB.prepare("SELECT * FROM conversations WHERE id = ? AND user_id = ?")
    .bind(conversationId, userId)
    .first<ConvRow>();
}

export const onRequestGet: PagesFunction<Env> = async ({ request, env, params }) => {
  const user = await requireUser(request, env);
  if (user instanceof Response) return user;

  const conversationId = String(params.id);
  const conversation = await ownedConversation(env, user.id, conversationId);
  if (!conversation) return error("Conversation not found", 404);

  const { results } = await env.DB.prepare(
    `SELECT id, role, content, model_id, media_key, media_type, created_at
     FROM messages
     WHERE conversation_id = ?
     ORDER BY created_at ASC`,
  )
    .bind(conversationId)
    .all();

  return json({ conversation, messages: results ?? [] });
};

export const onRequestPatch: PagesFunction<Env> = async ({ request, env, params }) => {
  const user = await requireUser(request, env);
  if (user instanceof Response) return user;

  const conversationId = String(params.id);
  const conversation = await ownedConversation(env, user.id, conversationId);
  if (!conversation) return error("Conversation not found", 404);

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return error("Invalid JSON body");
  }

  const title =
    typeof body.title === "string" ? body.title.trim().slice(0, 120) || conversation.title : conversation.title;
  const modelId =
    typeof body.modelId === "string" && (getModel(body.modelId) || getImageModel(body.modelId))
      ? body.modelId
      : conversation.model_id;
  const systemPrompt =
    typeof body.systemPrompt === "string" ? body.systemPrompt.slice(0, 8000) : conversation.system_prompt;

  const temperature =
    typeof body.temperature === "number" ? clamp(body.temperature, 0, 5) : conversation.temperature;
  const topP = typeof body.topP === "number" ? clamp(body.topP, 0.001, 1) : conversation.top_p;
  const topK = typeof body.topK === "number" ? Math.round(clamp(body.topK, 1, 50)) : conversation.top_k;
  const maxTokens =
    typeof body.maxTokens === "number" ? Math.round(clamp(body.maxTokens, 16, 8192)) : conversation.max_tokens;
  const repetitionPenalty =
    typeof body.repetitionPenalty === "number"
      ? clamp(body.repetitionPenalty, 0, 2)
      : conversation.repetition_penalty;
  const frequencyPenalty =
    typeof body.frequencyPenalty === "number"
      ? clamp(body.frequencyPenalty, -2, 2)
      : conversation.frequency_penalty;
  const presencePenalty =
    typeof body.presencePenalty === "number"
      ? clamp(body.presencePenalty, -2, 2)
      : conversation.presence_penalty;

  let seed = conversation.seed;
  if (body.seed === null) seed = null;
  else if (typeof body.seed === "number") seed = Math.round(clamp(body.seed, 1, 9999999999));

  await env.DB.prepare(
    `UPDATE conversations SET
      title = ?, model_id = ?, system_prompt = ?,
      temperature = ?, top_p = ?, top_k = ?, max_tokens = ?,
      repetition_penalty = ?, frequency_penalty = ?, presence_penalty = ?,
      seed = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     WHERE id = ? AND user_id = ?`,
  )
    .bind(
      title,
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

  const updated = await ownedConversation(env, user.id, conversationId);
  return json({ conversation: updated });
};

export const onRequestDelete: PagesFunction<Env> = async ({ request, env, params }) => {
  const user = await requireUser(request, env);
  if (user instanceof Response) return user;

  const conversationId = String(params.id);
  const conversation = await ownedConversation(env, user.id, conversationId);
  if (!conversation) return error("Conversation not found", 404);

  await deleteMediaForConversations(env, user.id, conversationId);
  await env.DB.prepare("DELETE FROM messages WHERE conversation_id = ?").bind(conversationId).run();
  await env.DB.prepare("DELETE FROM conversations WHERE id = ? AND user_id = ?")
    .bind(conversationId, user.id)
    .run();

  return json({ ok: true });
};
