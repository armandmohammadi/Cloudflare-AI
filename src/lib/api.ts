import type {
  ApiKey,
  CaptionModel,
  ChatSettings,
  Conversation,
  ImageModel,
  Message,
  SavedPrompt,
  SpeechModel,
  TextModel,
  User,
} from "./types";

async function parseJson<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message = (data as { error?: string }).error || res.statusText || "Request failed";
    throw new Error(message);
  }
  return data as T;
}

export async function apiMe(): Promise<User> {
  const res = await fetch("/api/auth/me", { credentials: "include" });
  const data = await parseJson<{ user: User }>(res);
  return data.user;
}

export async function apiLogin(input: { username: string; password: string }): Promise<User> {
  const res = await fetch("/api/auth/login", {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
  const data = await parseJson<{ user: User }>(res);
  return data.user;
}

export async function apiLogout(): Promise<void> {
  await fetch("/api/auth/logout", { method: "POST", credentials: "include" });
}

export type SetupStatus = {
  ok: boolean;
  db: boolean;
  kv: boolean;
  ai: boolean;
  secrets: boolean;
  migrations: boolean;
};

export async function apiSetup(): Promise<SetupStatus> {
  const res = await fetch("/api/setup", { credentials: "include" });
  return parseJson<SetupStatus>(res);
}

export async function apiModels(
  freeOnly = false,
): Promise<{ models: TextModel[]; imageModels: ImageModel[]; speechModels: SpeechModel[]; captionModels: CaptionModel[] }> {
  const res = await fetch(`/api/models${freeOnly ? "?free=1" : ""}`, { credentials: "include" });
  return parseJson(res);
}

export async function apiConversations(): Promise<Conversation[]> {
  const res = await fetch("/api/conversations", { credentials: "include" });
  const data = await parseJson<{ conversations: Conversation[] }>(res);
  return data.conversations;
}

export async function apiGetConversation(
  id: string,
): Promise<{ conversation: Conversation; messages: Message[] }> {
  const res = await fetch(`/api/conversations/${id}`, { credentials: "include" });
  return parseJson(res);
}

export async function apiUpdateConversation(
  id: string,
  patch: Partial<{
    title: string;
    modelId: string;
    systemPrompt: string;
    temperature: number;
    topP: number;
    topK: number;
    maxTokens: number;
    repetitionPenalty: number;
    frequencyPenalty: number;
    presencePenalty: number;
    seed: number | null;
  }>,
): Promise<Conversation> {
  const res = await fetch(`/api/conversations/${id}`, {
    method: "PATCH",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(patch),
  });
  const data = await parseJson<{ conversation: Conversation }>(res);
  return data.conversation;
}

export async function apiDeleteConversation(id: string): Promise<void> {
  const res = await fetch(`/api/conversations/${id}`, {
    method: "DELETE",
    credentials: "include",
  });
  await parseJson(res);
}

export async function apiPrompts(): Promise<SavedPrompt[]> {
  const res = await fetch("/api/prompts", { credentials: "include" });
  const data = await parseJson<{ prompts: SavedPrompt[] }>(res);
  return data.prompts;
}

export async function apiCreatePrompt(input: { title: string; body: string }): Promise<SavedPrompt> {
  const res = await fetch("/api/prompts", {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
  const data = await parseJson<{ prompt: SavedPrompt }>(res);
  return data.prompt;
}

export async function apiDeletePrompt(id: string): Promise<void> {
  const res = await fetch(`/api/prompts/${id}`, { method: "DELETE", credentials: "include" });
  await parseJson(res);
}

export async function apiListKeys(): Promise<ApiKey[]> {
  const res = await fetch("/api/keys", { credentials: "include" });
  const data = await parseJson<{ keys: ApiKey[] }>(res);
  return data.keys;
}

export async function apiCreateKey(name: string): Promise<{ key: ApiKey; secret: string; warning: string }> {
  const res = await fetch("/api/keys", {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name }),
  });
  return parseJson(res);
}

export async function apiPatchKey(
  id: string,
  patch: { enabled?: boolean; name?: string },
): Promise<ApiKey> {
  const res = await fetch(`/api/keys/${id}`, {
    method: "PATCH",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(patch),
  });
  const data = await parseJson<{ key: ApiKey }>(res);
  return data.key;
}

export async function apiDeleteKey(id: string): Promise<void> {
  const res = await fetch(`/api/keys/${id}`, { method: "DELETE", credentials: "include" });
  await parseJson(res);
}

export async function apiDeleteAllConversations(): Promise<void> {
  const res = await fetch("/api/conversations", {
    method: "DELETE",
    credentials: "include",
  });
  await parseJson(res);
}

export async function apiTranscribe(audioDataUrl: string, language?: string, modelId?: string): Promise<string> {
  const res = await fetch("/api/transcribe", {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ audio: audioDataUrl, language, modelId }),
    signal: AbortSignal.timeout(110_000),
  });
  const data = await parseJson<{ text: string }>(res);
  return data.text;
}

export async function apiGenerateImage(input: {
  prompt: string;
  modelId: string;
  conversationId?: string;
  steps?: number;
  seed?: number | null;
  guidance?: number;
  width?: number;
  height?: number;
  negativePrompt?: string;
}): Promise<{
  conversationId: string;
  userMessage: Message;
  message: Message;
  persisted: boolean;
  warning: string | null;
}> {
  const res = await fetch("/api/image", {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
  return parseJson(res);
}

export type StreamHandlers = {
  onMeta?: (meta: {
    conversationId: string;
    userMessageId: string;
    assistantMessageId: string;
    modelId: string;
    mediaKey?: string | null;
    mediaType?: string | null;
  }) => void;
  onToken?: (text: string) => void;
  onDone?: (payload: { conversationId: string; assistantMessageId: string }) => void;
  onError?: (message: string) => void;
};

export async function apiChatStream(
  input: {
    conversationId?: string;
    message: string;
    modelId: string;
    settings: ChatSettings;
    image?: string;
    document?: { name: string; data: string };
    editMessageId?: string;
    captionModelId?: string;
  },
  handlers: StreamHandlers,
): Promise<void> {
  const res = await fetch("/api/chat", {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });

  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error((data as { error?: string }).error || "Chat failed");
  }

  const contentType = res.headers.get("content-type") || "";
  if (!contentType.includes("text/event-stream")) {
    const data = await parseJson<{
      conversationId: string;
      userMessage?: Message;
      message: Message;
    }>(res);
    handlers.onMeta?.({
      conversationId: data.conversationId,
      userMessageId: data.userMessage?.id || "",
      assistantMessageId: data.message.id,
      modelId: input.modelId,
      mediaKey: data.userMessage?.media_key,
      mediaType: data.userMessage?.media_type,
    });
    handlers.onToken?.(data.message.content);
    handlers.onDone?.({
      conversationId: data.conversationId,
      assistantMessageId: data.message.id,
    });
    return;
  }

  if (!res.body) throw new Error("No response body");

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let eventName = "message";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() || "";

    for (const line of lines) {
      if (line.startsWith("event:")) {
        eventName = line.slice(6).trim();
        continue;
      }
      if (!line.startsWith("data:")) continue;
      const raw = line.slice(5).trim();
      if (!raw) continue;
      try {
        const payload = JSON.parse(raw);
        if (eventName === "meta") handlers.onMeta?.(payload);
        else if (eventName === "token") handlers.onToken?.(payload.text || "");
        else if (eventName === "done") handlers.onDone?.(payload);
        else if (eventName === "error") handlers.onError?.(payload.error || "Stream error");
      } catch {
        /* ignore */
      }
      eventName = "message";
    }
  }
}

export function fileToDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Failed to read file"));
    reader.readAsDataURL(file);
  });
}
