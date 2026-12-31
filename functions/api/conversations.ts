import type { PagesFunction } from "@cloudflare/workers-types";
import { requireUser } from "../lib/auth";
import { error, id, json } from "../lib/http";
import { deleteMediaForConversations } from "../lib/media";
import { DEFAULT_MODEL_ID, getModel } from "../lib/models";
import type { Env } from "../lib/types";

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const user = await requireUser(request, env);
  if (user instanceof Response) return user;

  const { results } = await env.DB.prepare(
    `SELECT id, title, model_id, updated_at, created_at
     FROM conversations
     WHERE user_id = ?
     ORDER BY updated_at DESC
     LIMIT 100`,
  )
    .bind(user.id)
    .all();

  return json({ conversations: results ?? [] });
};

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const user = await requireUser(request, env);
  if (user instanceof Response) return user;

  let body: { title?: string; modelId?: string } = {};
  try {
    body = await request.json();
  } catch {
    /* empty body ok */
  }

  const modelId = body.modelId || DEFAULT_MODEL_ID;
  if (!getModel(modelId)) return error("Unknown model");

  const conversationId = id();
  const title = (body.title || "New chat").trim().slice(0, 120) || "New chat";

  await env.DB.prepare(
    `INSERT INTO conversations (id, user_id, title, model_id)
     VALUES (?, ?, ?, ?)`,
  )
    .bind(conversationId, user.id, title, modelId)
    .run();

  const conversation = await env.DB.prepare("SELECT * FROM conversations WHERE id = ?")
    .bind(conversationId)
    .first();

  return json({ conversation }, 201);
};

export const onRequestDelete: PagesFunction<Env> = async ({ request, env }) => {
  const user = await requireUser(request, env);
  if (user instanceof Response) return user;

  await deleteMediaForConversations(env, user.id);

  await env.DB.prepare(
    `DELETE FROM messages
     WHERE conversation_id IN (
       SELECT id FROM conversations WHERE user_id = ?
     )`,
  )
    .bind(user.id)
    .run();

  await env.DB.prepare(`DELETE FROM conversations WHERE user_id = ?`).bind(user.id).run();

  return json({ ok: true });
};
