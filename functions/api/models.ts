import type { PagesFunction } from "@cloudflare/workers-types";
import { requireUser } from "../lib/auth";
import { json } from "../lib/http";
import { CAPTION_MODELS, IMAGE_MODELS, SPEECH_MODELS, TEXT_MODELS } from "../lib/models";
import type { Env } from "../lib/types";

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const user = await requireUser(request, env);
  if (user instanceof Response) return user;

  const freeOnly = new URL(request.url).searchParams.get("free") === "1";
  const models = freeOnly ? TEXT_MODELS.filter((m) => m.free) : TEXT_MODELS;
  const imageModels = freeOnly ? IMAGE_MODELS.filter((m) => m.free) : IMAGE_MODELS;
  const speechModels = freeOnly ? SPEECH_MODELS.filter((m) => m.free) : SPEECH_MODELS;
  const captionModels = freeOnly ? CAPTION_MODELS.filter((m) => m.free) : CAPTION_MODELS;
  return json({ models, imageModels, speechModels, captionModels });
};
