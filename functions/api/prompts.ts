import type { PagesFunction } from "@cloudflare/workers-types";
import { requireUser } from "../lib/auth";
import { error, id, json } from "../lib/http";
import type { Env } from "../lib/types";

const MAX_PROMPTS = 100;

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const user = await requireUser(request, env);
  if (user instanceof Response) return user;

  const { results } = await env.DB.prepare(
    `SELECT id, title, body, created_at, updated_at
     FROM saved_prompts
     WHERE user_id = ?
     ORDER BY updated_at DESC
     LIMIT ?`,
  )
    .bind(user.id, MAX_PROMPTS)
    .all();

  return json({ prompts: results ?? [] });
};

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const user = await requireUser(request, env);
  if (user instanceof Response) return user;

  let body: { title?: string; body?: string };
  try {
    body = await request.json();
  } catch {
    return error("Invalid JSON body");
  }

  const title = (body.title || "").trim().slice(0, 80);
  const text = (body.body || "").trim().slice(0, 4000);
  if (!title || !text) return error("Title and prompt are required");

  const count = await env.DB.prepare(`SELECT COUNT(*) AS c FROM saved_prompts WHERE user_id = ?`)
    .bind(user.id)
    .first<{ c: number }>();
  if ((count?.c ?? 0) >= MAX_PROMPTS) return error("Prompt library is full", 400);

  const promptId = id();
  await env.DB.prepare(
    `INSERT INTO saved_prompts (id, user_id, title, body) VALUES (?, ?, ?, ?)`,
  )
    .bind(promptId, user.id, title, text)
    .run();

  const prompt = await env.DB.prepare(
    `SELECT id, title, body, created_at, updated_at FROM saved_prompts WHERE id = ? AND user_id = ?`,
  )
    .bind(promptId, user.id)
    .first();

  return json({ prompt }, 201);
};
