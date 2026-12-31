import type { PagesFunction } from "@cloudflare/workers-types";
import { requireUser } from "../../lib/auth";
import { error, json } from "../../lib/http";
import type { Env } from "../../lib/types";

export const onRequestPatch: PagesFunction<Env> = async ({ request, env, params }) => {
  const user = await requireUser(request, env);
  if (user instanceof Response) return user;

  const promptId = String(params.id || "");
  const existing = await env.DB.prepare(`SELECT id, title, body FROM saved_prompts WHERE id = ? AND user_id = ?`)
    .bind(promptId, user.id)
    .first<{ id: string; title: string; body: string }>();
  if (!existing) return error("Prompt not found", 404);

  let body: { title?: string; body?: string };
  try {
    body = await request.json();
  } catch {
    return error("Invalid JSON body");
  }

  const title = typeof body.title === "string" ? body.title.trim().slice(0, 80) || existing.title : existing.title;
  const text = typeof body.body === "string" ? body.body.trim().slice(0, 4000) || existing.body : existing.body;

  await env.DB.prepare(
    `UPDATE saved_prompts
     SET title = ?, body = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     WHERE id = ? AND user_id = ?`,
  )
    .bind(title, text, promptId, user.id)
    .run();

  const prompt = await env.DB.prepare(
    `SELECT id, title, body, created_at, updated_at FROM saved_prompts WHERE id = ? AND user_id = ?`,
  )
    .bind(promptId, user.id)
    .first();

  return json({ prompt });
};

export const onRequestDelete: PagesFunction<Env> = async ({ request, env, params }) => {
  const user = await requireUser(request, env);
  if (user instanceof Response) return user;

  const promptId = String(params.id || "");
  const existing = await env.DB.prepare(`SELECT id FROM saved_prompts WHERE id = ? AND user_id = ?`)
    .bind(promptId, user.id)
    .first();
  if (!existing) return error("Prompt not found", 404);

  await env.DB.prepare(`DELETE FROM saved_prompts WHERE id = ? AND user_id = ?`).bind(promptId, user.id).run();
  return json({ ok: true });
};
