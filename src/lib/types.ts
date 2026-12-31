export type User = {
  id: string;
  username: string;
  name: string;
};

export type TextModel = {
  id: string;
  name: string;
  provider: string;
  description: string;
  descriptionFa: string;
  contextWindow: number;
  free: boolean;
  reasoning?: boolean;
  vision?: boolean;
  recommended?: boolean;
};

export type ImageControls = {
  steps: { min: number; max: number; default: number; key: "steps" | "num_steps" };
  alsoSteps?: boolean;
  guidance?: { min: number; max: number; default: number };
  size?: { min: number; max: number; defaultWidth: number; defaultHeight: number };
  negativePrompt?: boolean;
};

export type ImageModel = {
  id: string;
  name: string;
  provider: string;
  description: string;
  descriptionFa: string;
  free: boolean;
  recommended?: boolean;
  controls?: ImageControls;
};

export type SpeechModel = {
  id: string;
  name: string;
  provider: string;
  description: string;
  descriptionFa: string;
  free: boolean;
  recommended?: boolean;
  englishOnly?: boolean;
};

export type CaptionModel = {
  id: string;
  name: string;
  provider: string;
  description: string;
  descriptionFa: string;
  free: boolean;
  recommended?: boolean;
  style: "moondream" | "llava" | "vision" | "caption";
};

export const IMAGE_CAPTION_MARK = "\n\n[image-caption]\n";
export const DOCUMENT_MARK_PREFIX = "\n\n[document:";

export function visibleMessage(content: string): string {
  let out = content;
  const imgIdx = out.indexOf(IMAGE_CAPTION_MARK);
  if (imgIdx !== -1) out = out.slice(0, imgIdx).trimEnd();

  const docIdx = out.indexOf(DOCUMENT_MARK_PREFIX);
  if (docIdx !== -1) {
    const after = out.slice(docIdx + DOCUMENT_MARK_PREFIX.length);
    const close = after.indexOf("]\n");
    const name = close >= 0 ? after.slice(0, close) : "document";
    const head = out.slice(0, docIdx).trimEnd();
    out = head ? `${head}\n\n📎 ${name}` : `📎 ${name}`;
  }
  return out;
}

export type ChatSettings = {
  temperature: number;
  topP: number;
  topK: number;
  maxTokens: number;
  repetitionPenalty: number;
  frequencyPenalty: number;
  presencePenalty: number;
  seed: number | null;
  systemPrompt: string;
};

export type Conversation = {
  id: string;
  title: string;
  model_id: string;
  system_prompt?: string;
  temperature?: number;
  top_p?: number;
  top_k?: number;
  max_tokens?: number;
  repetition_penalty?: number;
  frequency_penalty?: number;
  presence_penalty?: number;
  seed?: number | null;
  created_at: string;
  updated_at: string;
};

export type SavedPrompt = {
  id: string;
  title: string;
  body: string;
  created_at: string;
  updated_at: string;
};

export type ApiKey = {
  id: string;
  name: string;
  prefix: string;
  enabled: boolean;
  last_used_at: string | null;
  created_at: string;
};

export type Message = {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  model_id?: string | null;
  media_key?: string | null;
  media_type?: string | null;
  /** Preview only when the image could not be stored in D1 */
  media_data_url?: string | null;
  created_at?: string;
};

export const DEFAULT_SETTINGS: ChatSettings = {
  temperature: 0.7,
  topP: 0.9,
  topK: 40,
  maxTokens: 1024,
  repetitionPenalty: 1,
  frequencyPenalty: 0,
  presencePenalty: 0,
  seed: null,
  systemPrompt: "",
};

export function mediaUrl(key: string): string {
  return `/api/media/${encodeURIComponent(key)}`;
}
