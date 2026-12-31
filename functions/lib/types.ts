export type Env = {
  AI: Ai;
  DB: D1Database;
  /** Login sessions (cookies). Rate limits + login lockout use D1. */
  SESSIONS: KVNamespace;
  /** Unused. Images are stored in D1. */
  MEDIA?: R2Bucket;
  /** Single allowed username — set as Pages secret */
  CLAI_USERNAME: string;
  /** Single allowed password — set as Pages secret */
  CLAI_PASSWORD: string;
  /**
   * Optional HMAC pepper for session/API-key credential fingerprints.
   * Recommended: set a long random secret in Pages so D1/KV leaks cannot offline-crack the login password.
   */
  CLAI_FP_SECRET?: string;
};

export type PagesContext = EventContext<Env, string, Record<string, unknown>>;

export type AuthUser = {
  id: string;
  username: string;
  name: string;
};

export type ChatSettings = {
  temperature: number;
  top_p: number;
  top_k: number;
  max_tokens: number;
  repetition_penalty: number;
  frequency_penalty: number;
  presence_penalty: number;
  seed: number | null;
  system_prompt: string;
};

export const OWNER_USER_ID = "owner";
