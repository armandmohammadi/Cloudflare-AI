import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type MouseEvent } from "react";
import { useAuth } from "@/context/AuthContext";
import { useLocale } from "@/context/LocaleContext";
import type { DictKey } from "@/i18n";
import {
  apiChatStream,
  apiConversations,
  apiCreateKey,
  apiCreatePrompt,
  apiDeleteKey,
  apiDeletePrompt,
  apiDeleteAllConversations,
  apiDeleteConversation,
  apiGenerateImage,
  apiGetConversation,
  apiListKeys,
  apiModels,
  apiPatchKey,
  apiPrompts,
  apiTranscribe,
  apiUpdateConversation,
  fileToDataUrl,
} from "@/lib/api";
import { audioBlobToWavDataUrl } from "@/lib/audio";
import {
  DEFAULT_SETTINGS,
  mediaUrl,
  visibleMessage,
  type ApiKey,
  type CaptionModel,
  type ChatSettings,
  type Conversation,
  type ImageControls,
  type ImageModel,
  type Message,
  type SavedPrompt,
  type SpeechModel,
  type TextModel,
} from "@/lib/types";

function settingsFromConversation(c: Conversation | null): ChatSettings {
  if (!c) return { ...DEFAULT_SETTINGS };
  return {
    temperature: c.temperature ?? DEFAULT_SETTINGS.temperature,
    topP: c.top_p ?? DEFAULT_SETTINGS.topP,
    topK: c.top_k ?? DEFAULT_SETTINGS.topK,
    maxTokens: c.max_tokens ?? DEFAULT_SETTINGS.maxTokens,
    repetitionPenalty: c.repetition_penalty ?? DEFAULT_SETTINGS.repetitionPenalty,
    frequencyPenalty: c.frequency_penalty ?? DEFAULT_SETTINGS.frequencyPenalty,
    presencePenalty: c.presence_penalty ?? DEFAULT_SETTINGS.presencePenalty,
    seed: c.seed ?? null,
    systemPrompt: c.system_prompt || "",
  };
}

type HistoryGroup = { key: DictKey; items: Conversation[] };

function startOfDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

function groupConversations(list: Conversation[]): HistoryGroup[] {
  const now = new Date();
  const today = startOfDay(now);
  const yesterday = today - 86_400_000;
  const week = today - 7 * 86_400_000;

  const buckets: Record<"today" | "yesterday" | "week" | "older", Conversation[]> = {
    today: [],
    yesterday: [],
    week: [],
    older: [],
  };

  for (const c of list) {
    const t = startOfDay(new Date(c.updated_at || c.created_at));
    if (t >= today) buckets.today.push(c);
    else if (t >= yesterday) buckets.yesterday.push(c);
    else if (t >= week) buckets.week.push(c);
    else buckets.older.push(c);
  }

  const order: Array<{ key: DictKey; bucket: keyof typeof buckets }> = [
    { key: "groupToday", bucket: "today" },
    { key: "groupYesterday", bucket: "yesterday" },
    { key: "groupWeek", bucket: "week" },
    { key: "groupOlder", bucket: "older" },
  ];

  return order
    .map(({ key, bucket }) => ({ key, items: buckets[bucket] }))
    .filter((g) => g.items.length > 0);
}

function shortModel(id: string): string {
  return id.replace(/^@cf\//, "").split("/").pop() || id;
}

export function ChatPage() {
  const { user, logout } = useAuth();
  const { tr, locale, setLocale } = useLocale();

  const [models, setModels] = useState<TextModel[]>([]);
  const [imageModels, setImageModels] = useState<ImageModel[]>([]);
  const [speechModels, setSpeechModels] = useState<SpeechModel[]>([]);
  const [captionModels, setCaptionModels] = useState<CaptionModel[]>([]);
  const [sttModelId, setSttModelId] = useState(
    () => localStorage.getItem("clai_stt") || "@cf/openai/whisper-large-v3-turbo",
  );
  const [captionModelId, setCaptionModelId] = useState(() => {
    const saved = localStorage.getItem("clai_caption") || "";
    // Migrate away from deprecated / removed caption models.
    if (!saved || saved.includes("llava") || saved.includes("uform")) {
      return "@cf/moondream/moondream3.1-9B-A2B";
    }
    return saved;
  });
  const [mode, setMode] = useState<"chat" | "image">("chat");
  const [freeOnly, setFreeOnly] = useState(true);
  const [providerFilter, setProviderFilter] = useState<string>("all");
  const [capabilityFilter, setCapabilityFilter] = useState<"all" | "reasoning" | "vision">("all");
  const [modelQuery, setModelQuery] = useState("");
  const [modelId, setModelId] = useState("@cf/openai/gpt-oss-120b");
  const [imageModelId, setImageModelId] = useState("@cf/black-forest-labs/flux-2-klein-4b");
  const [settings, setSettings] = useState<ChatSettings>({ ...DEFAULT_SETTINGS });
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState<string | undefined>();
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [pendingImage, setPendingImage] = useState<string | null>(null);
  const [pendingDocument, setPendingDocument] = useState<{ name: string; dataUrl: string } | null>(null);
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [imageSteps, setImageSteps] = useState(4);
  const [imageGuidance, setImageGuidance] = useState(7.5);
  const [imageWidth, setImageWidth] = useState(1024);
  const [imageHeight, setImageHeight] = useState(1024);
  const [imageSeed, setImageSeed] = useState<number | null>(null);
  const [negativePrompt, setNegativePrompt] = useState("");
  const [error, setError] = useState("");
  const [warning, setWarning] = useState("");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [promptsOpen, setPromptsOpen] = useState(false);
  const [prompts, setPrompts] = useState<SavedPrompt[]>([]);
  const [promptTitle, setPromptTitle] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [editingMessageText, setEditingMessageText] = useState("");
  const [previewMediaId, setPreviewMediaId] = useState<string | null>(null);
  const [apiKeys, setApiKeys] = useState<ApiKey[]>([]);
  const [apiKeyName, setApiKeyName] = useState("");
  const [apiSecret, setApiSecret] = useState("");
  const [apiCopied, setApiCopied] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const editInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const documentInputRef = useRef<HTMLInputElement>(null);
  const audioInputRef = useRef<HTMLInputElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  const loadModels = useCallback(async () => {
    const data = await apiModels(false);
    setModels(data.models);
    setImageModels(data.imageModels || []);
    setSpeechModels(data.speechModels || []);
    setCaptionModels(data.captionModels || []);
    const preferred = data.models.find((m) => m.recommended && m.free) || data.models.find((m) => m.free) || data.models[0];
    if (preferred) setModelId((current) => (data.models.some((m) => m.id === current) ? current : preferred.id));
    const preferredImage =
      data.imageModels.find((m) => m.recommended && m.free) || data.imageModels.find((m) => m.free) || data.imageModels[0];
    if (preferredImage) {
      setImageModelId((current) => (data.imageModels.some((m) => m.id === current) ? current : preferredImage.id));
    }
    if (data.speechModels?.length) {
      const preferredSpeech =
        data.speechModels.find((m) => m.recommended) || data.speechModels[0];
      setSttModelId((current) =>
        data.speechModels.some((m) => m.id === current) ? current : preferredSpeech.id,
      );
    }
    if (data.captionModels?.length) {
      const preferredCaption =
        data.captionModels.find((m) => m.recommended) || data.captionModels[0];
      setCaptionModelId((current) =>
        data.captionModels.some((m) => m.id === current) ? current : preferredCaption.id,
      );
    }
  }, []);

  const loadConversations = useCallback(async () => {
    const list = await apiConversations();
    setConversations(list);
  }, []);

  const loadPrompts = useCallback(async () => {
    const list = await apiPrompts();
    setPrompts(list);
  }, []);

  const loadApiKeys = useCallback(async () => {
    try {
      const list = await apiListKeys();
      setApiKeys(list);
    } catch {
      setApiKeys([]);
    }
  }, []);

  useEffect(() => {
    Promise.all([loadModels(), loadConversations(), loadPrompts()]).catch((err) => {
      setError(err instanceof Error ? err.message : tr("errorGeneric"));
    });
  }, [loadModels, loadConversations, loadPrompts, tr]);

  useEffect(() => {
    if (settingsOpen) void loadApiKeys();
  }, [settingsOpen, loadApiKeys]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, busy]);

  useEffect(() => {
    if (editingId) editInputRef.current?.focus();
  }, [editingId]);

  useEffect(() => {
    localStorage.setItem("clai_stt", sttModelId);
  }, [sttModelId]);

  useEffect(() => {
    localStorage.setItem("clai_caption", captionModelId);
  }, [captionModelId]);

  const historyGroups = useMemo(() => {
    const imageIds = new Set(imageModels.map((m) => m.id));
    imageIds.add("@cf/black-forest-labs/flux-1-schnell");
    const filtered =
      mode === "image"
        ? conversations.filter((c) => imageIds.has(c.model_id))
        : conversations.filter((c) => !imageIds.has(c.model_id));
    return groupConversations(filtered);
  }, [conversations, imageModels, mode]);
  const activeConversation = conversations.find((c) => c.id === activeId);

  const galleryImages = useMemo(() => {
    return messages.filter(
      (m) => m.role === "assistant" && (m.media_data_url || (m.media_key && m.media_key !== "pending")),
    );
  }, [messages]);

  const latestStudioImage =
    galleryImages.find((m) => m.id === previewMediaId) || galleryImages[galleryImages.length - 1];

  const providers = useMemo(() => {
    const set = new Set(models.map((m) => m.provider));
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [models]);

  const visibleModels = useMemo(() => {
    const q = modelQuery.trim().toLowerCase();
    return models.filter((m) => {
      if (freeOnly && !m.free) return false;
      if (providerFilter !== "all" && m.provider !== providerFilter) return false;
      if (capabilityFilter === "reasoning" && !m.reasoning) return false;
      if (capabilityFilter === "vision" && !m.vision) return false;
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.provider.toLowerCase().includes(q) ||
        m.id.toLowerCase().includes(q)
      );
    });
  }, [models, freeOnly, modelQuery, providerFilter, capabilityFilter]);

  const selectModels = useMemo(() => {
    const filtered = models.filter((m) => {
      if (freeOnly && !m.free) return false;
      if (providerFilter !== "all" && m.provider !== providerFilter) return false;
      if (capabilityFilter === "reasoning" && !m.reasoning) return false;
      if (capabilityFilter === "vision" && !m.vision) return false;
      return true;
    });
    if (!filtered.some((m) => m.id === modelId)) {
      const current = models.find((m) => m.id === modelId);
      if (current) return [current, ...filtered];
    }
    return filtered;
  }, [models, freeOnly, providerFilter, capabilityFilter, modelId]);

  const activeModel = models.find((m) => m.id === modelId);
  const activeImageModel = imageModels.find((m) => m.id === imageModelId);

  useEffect(() => {
    const controls = activeImageModel?.controls;
    if (!controls) return;
    setImageSteps(controls.steps.default);
    if (controls.guidance) setImageGuidance(controls.guidance.default);
    if (controls.size) {
      setImageWidth(controls.size.defaultWidth);
      setImageHeight(controls.size.defaultHeight);
    }
  }, [activeImageModel?.id, activeImageModel?.controls]);

  async function handleAudioBlob(blob: Blob) {
    if (busy || transcribing) return;
    setError("");
    if (blob.size < 64) {
      setError(tr("audioEmpty"));
      return;
    }
    if (blob.size > 12 * 1024 * 1024) {
      setError(tr("audioTooLarge"));
      return;
    }
    setTranscribing(true);
    setBusy(true);
    try {
      let dataUrl: string;
      try {
        dataUrl = await audioBlobToWavDataUrl(blob);
      } catch {
        dataUrl = await fileToDataUrl(blob);
      }
      const text = await apiTranscribe(dataUrl, locale === "fa" ? "fa" : "en", sttModelId);
      const transcript = text.trim();
      if (!transcript) throw new Error(tr("audioEmpty"));
      setTranscribing(false);
      // Keep an attached image so voice + photo can go together.
      await sendChat(transcript, pendingImage, pendingDocument);
    } catch (err) {
      setTranscribing(false);
      setBusy(false);
      const timedOut = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
      setError(timedOut ? tr("audioTimeout") : err instanceof Error ? err.message : tr("errorGeneric"));
    }
  }

  async function toggleRecording() {
    if (recording && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || "audio/webm" });
        void handleAudioBlob(blob);
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : tr("errorGeneric"));
    }
  }

  async function onPickImage(file: File | null) {
    if (!file) return;
    const dataUrl = await fileToDataUrl(file);
    setPendingImage(dataUrl);
    setPendingDocument(null);
    setError("");
  }

  async function onPickDocument(file: File | null) {
    if (!file) return;
    if (file.size > 8_000_000) {
      setError(tr("documentTooLarge"));
      return;
    }
    const dataUrl = await fileToDataUrl(file);
    setPendingDocument({ name: file.name || "document.pdf", dataUrl });
    setPendingImage(null);
    setError("");
  }

  async function openConversation(id: string) {
    if (editingId === id) return;
    setError("");
    setWarning("");
    setSidebarOpen(false);
    setEditingMessageId(null);
    setPreviewMediaId(null);
    const data = await apiGetConversation(id);
    setActiveId(data.conversation.id);
    setMessages(data.messages);
    const mid = data.conversation.model_id;
    const studioModel = imageModels.some((m) => m.id === mid) || mid === "@cf/black-forest-labs/flux-1-schnell";
    if (studioModel) {
      setMode("image");
      if (imageModels.some((m) => m.id === mid)) setImageModelId(mid);
    } else {
      setMode("chat");
      setModelId(mid);
      setSettings(settingsFromConversation(data.conversation));
    }
  }

  function startNewChat() {
    setActiveId(undefined);
    setMessages([]);
    setSettings({ ...DEFAULT_SETTINGS });
    setEditingId(null);
    setEditingMessageId(null);
    setPendingImage(null);
    setPendingDocument(null);
    setWarning("");
    setPreviewMediaId(null);
    setSidebarOpen(false);
  }

  async function persistSettings(next: ChatSettings, nextModelId = modelId) {
    setSettings(next);
    setModelId(nextModelId);
    if (!activeId) return;
    const updated = await apiUpdateConversation(activeId, {
      modelId: nextModelId,
      systemPrompt: next.systemPrompt,
      temperature: next.temperature,
      topP: next.topP,
      topK: next.topK,
      maxTokens: next.maxTokens,
      repetitionPenalty: next.repetitionPenalty,
      frequencyPenalty: next.frequencyPenalty,
      presencePenalty: next.presencePenalty,
      seed: next.seed,
    });
    setConversations((prev) => prev.map((c) => (c.id === updated.id ? { ...c, ...updated } : c)));
  }

  function patchSettings(patch: Partial<ChatSettings>) {
    setSettings((prev) => ({ ...prev, ...patch }));
  }

  function commitSettings(patch: Partial<ChatSettings> = {}) {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      void persistSettings(next);
      return next;
    });
  }

  function beginRename(c: Conversation, e?: MouseEvent) {
    e?.stopPropagation();
    setEditingId(c.id);
    setEditTitle(c.title === "New chat" ? "" : c.title);
  }

  async function saveRename(id: string) {
    const title = editTitle.trim().slice(0, 120) || tr("untitled");
    setEditingId(null);
    try {
      const updated = await apiUpdateConversation(id, { title });
      setConversations((prev) => prev.map((c) => (c.id === updated.id ? { ...c, ...updated } : c)));
    } catch (err) {
      setError(err instanceof Error ? err.message : tr("errorGeneric"));
    }
  }

  async function saveCurrentPrompt() {
    const text = draft.trim();
    const title = promptTitle.trim().slice(0, 80);
    if (!text || !title) return;
    try {
      const created = await apiCreatePrompt({ title, body: text });
      setPrompts((prev) => [created, ...prev.filter((item) => item.id !== created.id)]);
      setPromptTitle("");
    } catch (err) {
      setError(err instanceof Error ? err.message : tr("errorGeneric"));
    }
  }

  async function removePrompt(promptId: string) {
    try {
      await apiDeletePrompt(promptId);
      setPrompts((prev) => prev.filter((item) => item.id !== promptId));
    } catch (err) {
      setError(err instanceof Error ? err.message : tr("errorGeneric"));
    }
  }

  function applyPrompt(body: string) {
    setDraft(body);
    setPromptsOpen(false);
    setSidebarOpen(false);
  }

  async function removeConversation(id: string, e?: MouseEvent) {
    e?.stopPropagation();
    if (!window.confirm(tr("deleteConfirm"))) return;
    try {
      await apiDeleteConversation(id);
      if (activeId === id) startNewChat();
      if (editingId === id) setEditingId(null);
      await loadConversations();
    } catch (err) {
      setError(err instanceof Error ? err.message : tr("errorGeneric"));
    }
  }

  async function removeAllConversations() {
    const ids = historyGroups.flatMap((g) => g.items.map((c) => c.id));
    if (!ids.length) return;
    if (!window.confirm(tr("deleteAllConfirm"))) return;
    try {
      if (ids.length === conversations.length) {
        await apiDeleteAllConversations();
        startNewChat();
        setConversations([]);
      } else {
        for (const id of ids) {
          await apiDeleteConversation(id);
        }
        if (activeId && ids.includes(activeId)) startNewChat();
        await loadConversations();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : tr("errorGeneric"));
    }
  }

  async function sendChat(
    text: string,
    image: string | null,
    document: { name: string; dataUrl: string } | null = null,
    editMessageId?: string,
  ) {
    if (!text && !image && !document) return;

    setBusy(true);
    setError("");
    setDraft("");
    setPendingImage(null);
    setPendingDocument(null);
    setEditingMessageId(null);

    const tempUser: Message = {
      id: `local-user-${Date.now()}`,
      role: "user",
      content: text || (document ? `📎 ${document.name}` : "📷"),
      media_key: image ? "pending" : null,
      media_data_url: image,
    };
    const tempAssistant: Message = {
      id: `local-assistant-${Date.now()}`,
      role: "assistant",
      content: "",
    };
    setMessages((prev) => {
      if (!editMessageId) return [...prev, tempUser, tempAssistant];
      const index = prev.findIndex((m) => m.id === editMessageId);
      const base = index >= 0 ? prev.slice(0, index) : prev;
      return [...base, tempUser, tempAssistant];
    });

    let conversationId = activeId;
    try {
      await apiChatStream(
        {
          conversationId,
          message: text,
          modelId,
          settings,
          image: image || undefined,
          document: document ? { name: document.name, data: document.dataUrl } : undefined,
          editMessageId,
          captionModelId,
        },
        {
          onMeta: (meta) => {
            conversationId = meta.conversationId;
            setActiveId(meta.conversationId);
            setMessages((prev) =>
              prev.map((m) =>
                m.id === tempAssistant.id
                  ? { ...m, id: meta.assistantMessageId, model_id: meta.modelId }
                  : m.id === tempUser.id
                    ? {
                        ...m,
                        id: meta.userMessageId || m.id,
                        media_key: meta.mediaKey && meta.mediaKey !== "pending" ? meta.mediaKey : m.media_key === "pending" ? null : m.media_key,
                        media_type: meta.mediaType || null,
                      }
                    : m,
              ),
            );
          },
          onToken: (chunk) => {
            setMessages((prev) => {
              const copy = [...prev];
              const lastIdx = copy.length - 1;
              const last = copy[lastIdx];
              if (last?.role === "assistant") {
                copy[lastIdx] = { ...last, content: last.content + chunk };
              }
              return copy;
            });
          },
          onDone: async () => {
            await loadConversations();
          },
          onError: (message) => {
            setError(message);
            if (conversationId) void openConversation(conversationId);
          },
        },
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : tr("errorGeneric"));
      if (activeId || conversationId) {
        void openConversation((conversationId || activeId) as string);
      } else {
        setMessages((prev) => prev.filter((m) => m.id !== tempAssistant.id && m.id !== tempUser.id));
      }
    } finally {
      setBusy(false);
    }
  }

  async function sendImageGen(prompt: string) {
    if (!prompt || busy) return;
    setBusy(true);
    setError("");
    setWarning("");
    setDraft("");

    const tempUser: Message = {
      id: `local-user-${Date.now()}`,
      role: "user",
      content: prompt,
      model_id: imageModelId,
    };
    const tempAssistant: Message = {
      id: `local-assistant-${Date.now()}`,
      role: "assistant",
      content: tr("thinking"),
      model_id: imageModelId,
    };
    setMessages((prev) => [...prev, tempUser, tempAssistant]);

    try {
      const result = await apiGenerateImage({
        prompt,
        modelId: imageModelId,
        conversationId: activeId,
        steps: imageSteps,
        guidance: activeImageModel?.controls?.guidance ? imageGuidance : undefined,
        width: activeImageModel?.controls?.size ? imageWidth : undefined,
        height: activeImageModel?.controls?.size ? imageHeight : undefined,
        seed: imageSeed,
        negativePrompt: activeImageModel?.controls?.negativePrompt ? negativePrompt.trim() || undefined : undefined,
      });
      setActiveId(result.conversationId);
      setPreviewMediaId(result.message.id);
      setMessages((prev) =>
        prev.map((m) =>
          m.id === tempUser.id ? result.userMessage : m.id === tempAssistant.id ? result.message : m,
        ),
      );
      if (result.warning || !result.persisted) {
        setWarning(tr("imageNotSaved"));
      } else {
        setWarning("");
      }
      await loadConversations();
    } catch (err) {
      setError(err instanceof Error ? err.message : tr("errorGeneric"));
      setMessages((prev) => prev.filter((m) => m.id !== tempAssistant.id && m.id !== tempUser.id));
    } finally {
      setBusy(false);
    }
  }

  async function createApiAccessKey() {
    setError("");
    try {
      const result = await apiCreateKey(apiKeyName.trim() || "Default");
      setApiSecret(result.secret);
      setApiKeyName("");
      setApiCopied(false);
      await loadApiKeys();
    } catch (err) {
      setError(err instanceof Error ? err.message : tr("errorGeneric"));
    }
  }

  async function toggleApiKey(key: ApiKey) {
    try {
      await apiPatchKey(key.id, { enabled: !key.enabled });
      await loadApiKeys();
    } catch (err) {
      setError(err instanceof Error ? err.message : tr("errorGeneric"));
    }
  }

  async function revokeApiKey(key: ApiKey) {
    if (!window.confirm(tr("apiRevokeConfirm"))) return;
    try {
      await apiDeleteKey(key.id);
      if (apiSecret.startsWith(key.prefix)) setApiSecret("");
      await loadApiKeys();
    } catch (err) {
      setError(err instanceof Error ? err.message : tr("errorGeneric"));
    }
  }

  async function copyText(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setApiCopied(true);
      window.setTimeout(() => setApiCopied(false), 1600);
    } catch {
      setError(tr("errorGeneric"));
    }
  }

  async function downloadImage(message: Message) {
    const src = message.media_data_url || (message.media_key ? mediaUrl(message.media_key) : "");
    if (!src) return;
    try {
      const res = await fetch(src, { credentials: "include" });
      if (!res.ok) throw new Error(tr("errorGeneric"));
      const blob = await res.blob();
      const type = blob.type || message.media_type || "image/jpeg";
      const ext = type.includes("png") ? "png" : type.includes("webp") ? "webp" : type.includes("gif") ? "gif" : "jpg";
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `clai-${message.id.slice(0, 8)}.${ext}`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : tr("errorGeneric"));
    }
  }

  async function onSend(e?: FormEvent) {
    e?.preventDefault();
    const text = draft.trim();
    if (mode === "image") {
      await sendImageGen(text);
      return;
    }
    if ((!text && !pendingImage && !pendingDocument) || busy) return;
    await sendChat(text, pendingImage, pendingDocument);
  }

  function onComposerKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void onSend();
    }
  }

  function switchMode(next: "chat" | "image") {
    if (next === mode) return;
    setMode(next);
    setActiveId(undefined);
    setMessages([]);
    setPendingImage(null);
    setPendingDocument(null);
    setWarning("");
    setError("");
    setEditingId(null);
    setEditingMessageId(null);
    setPreviewMediaId(null);
    setSidebarOpen(false);
    setSettingsOpen(false);
    setPromptsOpen(false);
    setDraft("");
  }

  const isStudio = mode === "image";

  return (
    <div className={`chat-layout ${isStudio ? "mode-image" : "mode-chat"}`}>
      <aside className={`sidebar ${sidebarOpen ? "open" : ""} ${isStudio ? "studio-sidebar" : ""}`}>
        <div className="sidebar-head">
          <div className="brand-mark">
            <span className="brand-orb" aria-hidden />
            <strong>{tr("brand")}</strong>
          </div>
        </div>

        <div className="sidebar-mode-nav" role="tablist" aria-label="Mode">
          <button
            type="button"
            role="tab"
            aria-selected={!isStudio}
            className={!isStudio ? "active" : ""}
            onClick={() => switchMode("chat")}
          >
            {tr("navChat")}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={isStudio}
            className={isStudio ? "active" : ""}
            onClick={() => switchMode("image")}
          >
            {tr("navStudio")}
          </button>
        </div>

        <div className="sidebar-actions">
          <button type="button" className="btn btn-primary" onClick={startNewChat}>
            {isStudio ? tr("newStudio") : tr("newChat")}
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              setSidebarOpen(false);
              setSettingsOpen(false);
              setPromptsOpen(true);
            }}
          >
            {tr("savedPrompts")}
          </button>
          {historyGroups.some((g) => g.items.length) ? (
            <button type="button" className="btn btn-danger btn-sm" onClick={() => void removeAllConversations()}>
              {tr("deleteAll")}
            </button>
          ) : null}
        </div>

        <div className="history-list" aria-label={tr("history")}>
          {historyGroups.length === 0 ? (
            <p className="history-empty">{tr("noChats")}</p>
          ) : (
            historyGroups.map((group) => (
              <section key={group.key} className="history-group">
                <header className="history-group-label">{tr(group.key)}</header>
                <div className="history-group-items">
                  {group.items.map((c) => (
                    <div
                      key={c.id}
                      className={`history-item ${activeId === c.id ? "active" : ""}`}
                      role="button"
                      tabIndex={0}
                      onClick={() => void openConversation(c.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          void openConversation(c.id);
                        }
                      }}
                    >
                      {editingId === c.id ? (
                        <form
                          className="history-edit"
                          onClick={(e) => e.stopPropagation()}
                          onSubmit={(e) => {
                            e.preventDefault();
                            void saveRename(c.id);
                          }}
                        >
                          <input
                            ref={editInputRef}
                            value={editTitle}
                            onChange={(e) => setEditTitle(e.target.value)}
                            maxLength={120}
                            onKeyDown={(e) => {
                              if (e.key === "Escape") setEditingId(null);
                            }}
                          />
                          <button type="submit" className="icon-btn" title={tr("saveTitle")}>
                            ✓
                          </button>
                          <button
                            type="button"
                            className="icon-btn"
                            title={tr("cancel")}
                            onClick={() => setEditingId(null)}
                          >
                            ✕
                          </button>
                        </form>
                      ) : (
                        <>
                          <div className="history-item-main">
                            <strong>{c.title || tr("untitled")}</strong>
                            <span>{shortModel(c.model_id)}</span>
                          </div>
                          <div className="history-item-actions">
                            <button
                              type="button"
                              className="history-mini"
                              title={tr("editTitle")}
                              onClick={(e) => beginRename(c, e)}
                            >
                              {tr("editTitle")}
                            </button>
                            <button
                              type="button"
                              className="history-mini danger"
                              title={tr("deleteChat")}
                              onClick={(e) => void removeConversation(c.id, e)}
                            >
                              {tr("deleteChat")}
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            ))
          )}
        </div>

        <div className="sidebar-foot">
          <div className="user-chip">
            <strong>{user?.name}</strong>
            <span>@{user?.username}</span>
          </div>
          <button type="button" className="btn btn-ghost" onClick={() => void logout()}>
            {tr("logout")}
          </button>
        </div>
      </aside>

      {!isStudio ? (
        <main className="chat-main">
          <header className="chat-top">
            <div className="chat-title-bar">
              {activeConversation ? (
                editingId === activeConversation.id ? (
                  <form
                    className="history-edit inline"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void saveRename(activeConversation.id);
                    }}
                  >
                    <input
                      ref={editInputRef}
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      maxLength={120}
                    />
                    <button type="submit" className="btn btn-ghost btn-sm">
                      {tr("saveTitle")}
                    </button>
                  </form>
                ) : (
                  <>
                    <h2 className="active-chat-title">{activeConversation.title || tr("untitled")}</h2>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => beginRename(activeConversation)}
                    >
                      {tr("editTitle")}
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      onClick={() => void removeConversation(activeConversation.id)}
                    >
                      {tr("deleteChat")}
                    </button>
                  </>
                )
              ) : (
                <h2 className="active-chat-title">{tr("newChat")}</h2>
              )}
            </div>

            <div className="chat-top-tools">
              <div className="model-select">
                <select
                  value={modelId}
                  onChange={(e) => void persistSettings(settings, e.target.value)}
                  aria-label={tr("models")}
                >
                  {selectModels.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} · {m.provider}
                      {m.vision ? ` · ${tr("vision")}` : ""}
                      {!m.free ? ` (${tr("paid")})` : ""}
                    </option>
                  ))}
                </select>
                <div className="pill-row">
                  {activeModel?.free ? <span className="pill free">{tr("free")}</span> : <span className="pill paid">{tr("paid")}</span>}
                  {activeModel?.reasoning ? <span className="pill">{tr("reasoning")}</span> : null}
                  {activeModel?.vision ? <span className="pill">{tr("vision")}</span> : null}
                </div>
              </div>
              <div className="lang-toggle" style={{ position: "static" }}>
                <button type="button" className={locale === "en" ? "active" : ""} onClick={() => setLocale("en")}>
                  EN
                </button>
                <button type="button" className={locale === "fa" ? "active" : ""} onClick={() => setLocale("fa")}>
                  FA
                </button>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  setPromptsOpen(false);
                  setSettingsOpen(true);
                }}
              >
                {tr("settings")}
              </button>
            </div>
          </header>

          <div className="messages">
            {error ? <div className="error-banner">{error}</div> : null}
            <div className="thread">
            {messages.length === 0 ? (
              <div className="empty-state">
                <span className="brand-orb" aria-hidden />
                <h2>{tr("emptyTitle")}</h2>
                <p>{tr("emptyBody")}</p>
              </div>
            ) : (
              messages.map((m) => {
                const lastUser = [...messages].reverse().find((item) => item.role === "user");
                const canEdit = m.role === "user" && m.id === lastUser?.id && !m.id.startsWith("local-") && !busy;
                const shown = visibleMessage(m.content);
                return (
                  <article key={m.id} className={`message ${m.role}`}>
                    <div className="meta">
                      <span>{m.role === "user" ? tr("you") : tr("assistant")}</span>
                      {m.model_id ? <span>{shortModel(m.model_id)}</span> : null}
                    </div>
                    {m.media_data_url ? (
                      <img className="msg-media" src={m.media_data_url} alt="" />
                    ) : m.media_key && m.media_key !== "pending" ? (
                      <img className="msg-media" src={mediaUrl(m.media_key)} alt="" />
                    ) : null}
                    {editingMessageId === m.id ? (
                      <form
                        className="message-edit"
                        onSubmit={(e) => {
                          e.preventDefault();
                          const next = editingMessageText.trim();
                          if (!next) return;
                          void sendChat(next, null, null, m.id);
                        }}
                      >
                        <textarea
                          value={editingMessageText}
                          onChange={(e) => setEditingMessageText(e.target.value)}
                          rows={3}
                        />
                        <div className="message-edit-actions">
                          <button type="submit" className="btn btn-primary btn-sm" disabled={!editingMessageText.trim()}>
                            {tr("saveEdit")}
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => setEditingMessageId(null)}
                          >
                            {tr("cancel")}
                          </button>
                        </div>
                      </form>
                    ) : (
                      shown ? (
                        <div className="message-body">{shown}</div>
                      ) : busy && m.role === "assistant" ? (
                        <div className="typing" aria-label={tr("thinking")}>
                          <span />
                          <span />
                          <span />
                        </div>
                      ) : null
                    )}
                    {canEdit && editingMessageId !== m.id ? (
                      <div className="message-actions">
                        <button
                          type="button"
                          className="history-mini"
                          onClick={() => {
                            setEditingMessageId(m.id);
                            setEditingMessageText(shown);
                          }}
                        >
                          {tr("editMessage")}
                        </button>
                      </div>
                    ) : null}
                  </article>
                );
              })
            )}
            <div ref={bottomRef} />
            </div>
          </div>

          <form className="composer" onSubmit={(e) => void onSend(e)}>
            {pendingImage ? (
              <div className="pending-attach">
                <img src={pendingImage} alt="" />
                {!activeModel?.vision ? <span className="pending-note">{tr("imageWillBeDescribed")}</span> : null}
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPendingImage(null)}>
                  {tr("removeImage")}
                </button>
              </div>
            ) : null}
            {pendingDocument ? (
              <div className="pending-attach">
                <span className="pending-doc">📎 {pendingDocument.name}</span>
                <span className="pending-note">{tr("documentWillBeRead")}</span>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPendingDocument(null)}>
                  {tr("removeImage")}
                </button>
              </div>
            ) : null}
            <div className="composer-box">
              <textarea
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={onComposerKey}
                placeholder={tr("placeholder")}
                rows={2}
                disabled={busy}
              />
              <div className="composer-bar">
                <div className="composer-tools">
                  <button
                    type="button"
                    className="icon-btn tool"
                    title={tr("savedPrompts")}
                    onClick={() => {
                      setSettingsOpen(false);
                      setPromptsOpen(true);
                    }}
                    disabled={busy}
                  >
                    ✦
                  </button>
                  <button
                    type="button"
                    className={`icon-btn tool ${recording ? "danger" : ""}`}
                    title={recording ? tr("stopRecording") : tr("recordVoice")}
                    onClick={() => void toggleRecording()}
                    disabled={busy}
                  >
                    {recording ? "■" : "🎙"}
                  </button>
                  <button
                    type="button"
                    className="icon-btn tool"
                    title={tr("uploadVoice")}
                    onClick={() => audioInputRef.current?.click()}
                    disabled={busy}
                  >
                    ♫
                  </button>
                  <button
                    type="button"
                    className="icon-btn tool"
                    title={tr("attachImage")}
                    onClick={() => imageInputRef.current?.click()}
                    disabled={busy}
                  >
                    🖼
                  </button>
                  <button
                    type="button"
                    className="icon-btn tool"
                    title={tr("attachDocument")}
                    onClick={() => documentInputRef.current?.click()}
                    disabled={busy}
                  >
                    📄
                  </button>
                </div>
                <button
                  className="btn btn-primary"
                  type="submit"
                  disabled={busy || (!draft.trim() && !pendingImage && !pendingDocument)}
                >
                  {transcribing || recording ? tr("transcribing") : busy ? tr("thinking") : tr("send")}
                </button>
              </div>
            </div>
            <input
              ref={imageInputRef}
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => {
                void onPickImage(e.target.files?.[0] || null);
                e.target.value = "";
              }}
            />
            <input
              ref={documentInputRef}
              type="file"
              accept=".pdf,.docx,.xlsx,.odt,.csv,.html,.htm,.xml,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              hidden
              onChange={(e) => {
                void onPickDocument(e.target.files?.[0] || null);
                e.target.value = "";
              }}
            />
            <input
              ref={audioInputRef}
              type="file"
              accept="audio/*,video/webm"
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleAudioBlob(file);
                e.target.value = "";
              }}
            />
          </form>
        </main>
      ) : (
        <main className="studio-main">
          <header className="studio-top">
            <div className="studio-brand-line">
              <span className="studio-badge">{tr("studioTitle")}</span>
              {activeConversation ? (
                <h2 className="studio-session-title">{activeConversation.title || tr("untitled")}</h2>
              ) : (
                <h2 className="studio-session-title">{tr("newStudio")}</h2>
              )}
            </div>
            <div className="studio-model-row">
              <select
                value={imageModelId}
                onChange={(e) => setImageModelId(e.target.value)}
                aria-label={tr("models")}
              >
                {(freeOnly ? imageModels.filter((m) => m.free) : imageModels).map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} · {m.provider}
                    {!m.free ? ` (${tr("paid")})` : ""}
                  </option>
                ))}
              </select>
              {activeImageModel?.free ? <span className="pill free">{tr("free")}</span> : <span className="pill paid">{tr("paid")}</span>}
              <div className="lang-toggle" style={{ position: "static" }}>
                <button type="button" className={locale === "en" ? "active" : ""} onClick={() => setLocale("en")}>
                  EN
                </button>
                <button type="button" className={locale === "fa" ? "active" : ""} onClick={() => setLocale("fa")}>
                  FA
                </button>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  setPromptsOpen(false);
                  setSettingsOpen(true);
                }}
              >
                {tr("settings")}
              </button>
            </div>
          </header>

          <div className="studio-body">
            {error ? <div className="error-banner">{error}</div> : null}
            {warning ? <div className="warning-banner">{warning}</div> : null}

            <div className="studio-canvas">
              {latestStudioImage ? (
                <figure className="studio-frame">
                  <img
                    src={
                      latestStudioImage.media_data_url ||
                      (latestStudioImage.media_key ? mediaUrl(latestStudioImage.media_key) : "")
                    }
                    alt=""
                  />
                  <button
                    type="button"
                    className="btn btn-primary btn-sm studio-download"
                    onClick={() => void downloadImage(latestStudioImage)}
                  >
                    {tr("downloadImage")}
                  </button>
                  {latestStudioImage.media_data_url ? (
                    <figcaption className="pill paid">{tr("ephemeralImage")}</figcaption>
                  ) : null}
                </figure>
              ) : (
                <div className="studio-empty">
                  <div className="studio-empty-orb" aria-hidden />
                  <h2>{tr("studioTitle")}</h2>
                  <p>{tr("studioEmpty")}</p>
                </div>
              )}
              {busy ? <div className="studio-busy">{tr("thinking")}</div> : null}
            </div>

            <aside className="studio-prompts">
              <header>{tr("history")}</header>
              {messages.length === 0 ? (
                <p className="studio-prompts-empty">{tr("noChats")}</p>
              ) : (
                <ul>
                  {messages
                    .filter((m) => m.role === "user")
                    .map((m) => (
                      <li key={m.id}>
                        <button type="button" onClick={() => setDraft(m.content)} title={m.content}>
                          {m.content}
                        </button>
                      </li>
                    ))}
                </ul>
              )}
            </aside>
          </div>

          {galleryImages.length > 1 ? (
            <div className="studio-gallery" aria-label={tr("studioGallery")}>
              {galleryImages.map((m) => {
                const src = m.media_data_url || (m.media_key ? mediaUrl(m.media_key) : "");
                return (
                  <button
                    key={m.id}
                    type="button"
                    className={`studio-thumb ${m.id === latestStudioImage?.id ? "active" : ""}`}
                    onClick={() => setPreviewMediaId(m.id)}
                  >
                    <img src={src} alt="" />
                  </button>
                );
              })}
            </div>
          ) : null}

          <form className="studio-composer" onSubmit={(e) => void onSend(e)}>
            <StudioControls
              controls={activeImageModel?.controls}
              steps={imageSteps}
              guidance={imageGuidance}
              width={imageWidth}
              height={imageHeight}
              seed={imageSeed}
              negativePrompt={negativePrompt}
              disabled={busy}
              tr={tr}
              onSteps={setImageSteps}
              onGuidance={setImageGuidance}
              onWidth={setImageWidth}
              onHeight={setImageHeight}
              onSeed={setImageSeed}
              onNegative={setNegativePrompt}
            />
            <button
              type="button"
              className="btn btn-ghost btn-sm studio-prompts-btn"
              onClick={() => setPromptsOpen(true)}
            >
              {tr("savedPrompts")}
            </button>
            <textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={onComposerKey}
              placeholder={tr("imagePromptPlaceholder")}
              rows={2}
              disabled={busy}
            />
            <button className="btn btn-primary studio-gen-btn" type="submit" disabled={busy || !draft.trim()}>
              {busy ? tr("thinking") : tr("studioGenerate")}
            </button>
          </form>
        </main>
      )}

      <aside className={`settings-panel ${settingsOpen ? "open" : ""} ${isStudio ? "studio-settings" : ""}`}>
        <div className="panel-head">
          <strong>{isStudio ? tr("studioTitle") : tr("settings")}</strong>
          <button type="button" className="btn btn-ghost" onClick={() => setSettingsOpen(false)}>
            ✕
          </button>
        </div>
        <div className="panel-body">
          <button type="button" className="btn btn-ghost" onClick={() => setFreeOnly((v) => !v)}>
            {freeOnly ? tr("showAll") : tr("freeOnly")}
          </button>

          {!isStudio ? (
            <>
              <div className="field">
                <label>{tr("speechModel")}</label>
                <select value={sttModelId} onChange={(e) => setSttModelId(e.target.value)}>
                  {speechModels.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                      {m.englishOnly ? " · EN" : ""}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>{tr("captionModel")}</label>
                <select value={captionModelId} onChange={(e) => setCaptionModelId(e.target.value)}>
                  {captionModels.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="pill-row">
                <button
                  type="button"
                  className={`pill ${capabilityFilter === "all" ? "free" : ""}`}
                  onClick={() => setCapabilityFilter("all")}
                >
                  {tr("allProviders")}
                </button>
                <button
                  type="button"
                  className={`pill ${capabilityFilter === "reasoning" ? "free" : ""}`}
                  onClick={() => setCapabilityFilter("reasoning")}
                >
                  {tr("filterReasoning")}
                </button>
                <button
                  type="button"
                  className={`pill ${capabilityFilter === "vision" ? "free" : ""}`}
                  onClick={() => setCapabilityFilter("vision")}
                >
                  {tr("filterVision")}
                </button>
              </div>

              <div className="pill-row">
                <button
                  type="button"
                  className={`pill ${providerFilter === "all" ? "free" : ""}`}
                  onClick={() => setProviderFilter("all")}
                >
                  {tr("allProviders")}
                </button>
                {providers.map((p) => (
                  <button
                    key={p}
                    type="button"
                    className={`pill ${providerFilter === p ? "free" : ""}`}
                    onClick={() => setProviderFilter(p)}
                  >
                    {p}
                  </button>
                ))}
              </div>

              <div className="field search-input">
                <input
                  value={modelQuery}
                  onChange={(e) => setModelQuery(e.target.value)}
                  placeholder={tr("searchModels")}
                />
              </div>

              <div style={{ display: "grid", gap: 8, maxHeight: 220, overflow: "auto" }}>
                {visibleModels.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    className={`model-card ${modelId === m.id ? "active" : ""}`}
                    onClick={() => void persistSettings(settings, m.id)}
                  >
                    <h3>
                      {m.name} <span style={{ color: "var(--muted)", fontWeight: 500 }}>· {m.provider}</span>
                    </h3>
                    <p>{locale === "fa" ? m.descriptionFa : m.description}</p>
                    <div className="pill-row">
                      <span className={`pill ${m.free ? "free" : "paid"}`}>{m.free ? tr("free") : tr("paid")}</span>
                      {m.recommended ? <span className="pill">{tr("recommended")}</span> : null}
                      <span className="pill">
                        {m.contextWindow.toLocaleString()} {tr("context")}
                      </span>
                    </div>
                  </button>
                ))}
              </div>

              <div className="field">
                <label>{tr("systemPrompt")}</label>
                <textarea
                  rows={4}
                  value={settings.systemPrompt}
                  onChange={(e) => patchSettings({ systemPrompt: e.target.value })}
                  onBlur={() => commitSettings()}
                />
              </div>

              <Slider
                label={tr("temperature")}
                min={0}
                max={2}
                step={0.05}
                value={settings.temperature}
                onChange={(temperature) => patchSettings({ temperature })}
                onCommit={(temperature) => commitSettings({ temperature })}
              />
              <Slider
                label={tr("topP")}
                min={0.05}
                max={1}
                step={0.01}
                value={settings.topP}
                onChange={(topP) => patchSettings({ topP })}
                onCommit={(topP) => commitSettings({ topP })}
              />
              <Slider
                label={tr("topK")}
                min={1}
                max={50}
                step={1}
                value={settings.topK}
                onChange={(topK) => patchSettings({ topK })}
                onCommit={(topK) => commitSettings({ topK })}
              />
              <Slider
                label={tr("maxTokens")}
                min={64}
                max={4096}
                step={64}
                value={settings.maxTokens}
                onChange={(maxTokens) => patchSettings({ maxTokens })}
                onCommit={(maxTokens) => commitSettings({ maxTokens })}
              />
              <Slider
                label={tr("repetitionPenalty")}
                min={0}
                max={2}
                step={0.05}
                value={settings.repetitionPenalty}
                onChange={(repetitionPenalty) => patchSettings({ repetitionPenalty })}
                onCommit={(repetitionPenalty) => commitSettings({ repetitionPenalty })}
              />
              <Slider
                label={tr("frequencyPenalty")}
                min={-2}
                max={2}
                step={0.05}
                value={settings.frequencyPenalty}
                onChange={(frequencyPenalty) => patchSettings({ frequencyPenalty })}
                onCommit={(frequencyPenalty) => commitSettings({ frequencyPenalty })}
              />
              <Slider
                label={tr("presencePenalty")}
                min={-2}
                max={2}
                step={0.05}
                value={settings.presencePenalty}
                onChange={(presencePenalty) => patchSettings({ presencePenalty })}
                onCommit={(presencePenalty) => commitSettings({ presencePenalty })}
              />
              <div className="field">
                <label>{tr("seed")}</label>
                <input
                  type="number"
                  placeholder={tr("seedHint")}
                  value={settings.seed ?? ""}
                  onChange={(e) =>
                    patchSettings({
                      seed: e.target.value === "" ? null : Number(e.target.value),
                    })
                  }
                  onBlur={() => commitSettings()}
                />
              </div>
            </>
          ) : (
            <div style={{ display: "grid", gap: 8, maxHeight: 360, overflow: "auto" }}>
              {(freeOnly ? imageModels.filter((m) => m.free) : imageModels).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className={`model-card ${imageModelId === m.id ? "active" : ""}`}
                  onClick={() => setImageModelId(m.id)}
                >
                  <h3>
                    {m.name} <span style={{ color: "var(--muted)", fontWeight: 500 }}>· {m.provider}</span>
                  </h3>
                  <p>{locale === "fa" ? m.descriptionFa : m.description}</p>
                  <div className="pill-row">
                    <span className={`pill ${m.free ? "free" : "paid"}`}>{m.free ? tr("free") : tr("paid")}</span>
                    {m.recommended ? <span className="pill">{tr("recommended")}</span> : null}
                  </div>
                </button>
              ))}
            </div>
          )}

          <section className="api-panel">
            <header className="api-panel-head">
              <strong>{tr("apiAccess")}</strong>
              <p>{tr("apiAccessHint")}</p>
            </header>
            <div className="field">
              <label>{tr("apiBaseUrl")}</label>
              <div className="api-copy-row">
                <code>{typeof window !== "undefined" ? `${window.location.origin}/v1` : "/v1"}</code>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => void copyText(`${window.location.origin}/v1`)}
                >
                  {apiCopied ? tr("apiCopied") : tr("apiCopy")}
                </button>
              </div>
            </div>
            <div className="field">
              <label>{tr("apiExample")}</label>
              <pre className="api-example">{`curl ${typeof window !== "undefined" ? window.location.origin : ""}/v1/chat/completions \\
  -H "Authorization: Bearer sk-clai-…" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"${modelId}","messages":[{"role":"user","content":"Hello"}]}'`}</pre>
            </div>
            {apiSecret ? (
              <div className="api-secret">
                <p>{tr("apiSecretOnce")}</p>
                <div className="api-copy-row">
                  <code>{apiSecret}</code>
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => void copyText(apiSecret)}>
                    {apiCopied ? tr("apiCopied") : tr("apiCopy")}
                  </button>
                </div>
              </div>
            ) : null}
            <form
              className="api-create"
              onSubmit={(e) => {
                e.preventDefault();
                void createApiAccessKey();
              }}
            >
              <div className="field">
                <label>{tr("apiKeyName")}</label>
                <input
                  value={apiKeyName}
                  onChange={(e) => setApiKeyName(e.target.value)}
                  placeholder={tr("apiKeyPlaceholder")}
                  maxLength={64}
                />
              </div>
              <button className="btn btn-primary" type="submit">
                {tr("apiCreate")}
              </button>
            </form>
            {apiKeys.length === 0 ? (
              <p className="history-empty">{tr("apiNoKeys")}</p>
            ) : (
              <ul className="api-key-list">
                {apiKeys.map((key) => (
                  <li key={key.id} className="api-key-card">
                    <div>
                      <strong>{key.name}</strong>
                      <span>
                        {key.prefix}… · {key.enabled ? tr("apiEnabled") : tr("apiDisabled")}
                      </span>
                    </div>
                    <div className="api-key-actions">
                      <button type="button" className="history-mini" onClick={() => void toggleApiKey(key)}>
                        {key.enabled ? tr("apiDisabled") : tr("apiEnabled")}
                      </button>
                      <button type="button" className="history-mini danger" onClick={() => void revokeApiKey(key)}>
                        {tr("apiRevoke")}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

        </div>
      </aside>

      <aside className={`prompts-panel ${promptsOpen ? "open" : ""}`}>
        <div className="panel-head">
          <strong>{tr("savedPrompts")}</strong>
          <button type="button" className="btn btn-ghost" onClick={() => setPromptsOpen(false)}>
            ✕
          </button>
        </div>
        <div className="panel-body">
          <form
            className="prompt-save"
            onSubmit={(e) => {
              e.preventDefault();
              void saveCurrentPrompt();
            }}
          >
            <div className="field">
              <label>{tr("promptTitle")}</label>
              <input
                value={promptTitle}
                onChange={(e) => setPromptTitle(e.target.value)}
                placeholder={tr("promptPlaceholder")}
                maxLength={80}
              />
            </div>
            <p className="prompt-preview">{draft.trim()}</p>
            <button className="btn btn-primary" type="submit" disabled={!draft.trim() || !promptTitle.trim()}>
              {tr("savePrompt")}
            </button>
          </form>

          {prompts.length === 0 ? (
            <p className="history-empty">{tr("noPrompts")}</p>
          ) : (
            <div className="prompt-list">
              {prompts.map((prompt) => (
                <article key={prompt.id} className="prompt-card">
                  <strong>{prompt.title}</strong>
                  <p>{prompt.body}</p>
                  <div className="prompt-card-actions">
                    <button type="button" className="history-mini" onClick={() => applyPrompt(prompt.body)}>
                      {tr("usePrompt")}
                    </button>
                    <button type="button" className="history-mini danger" onClick={() => void removePrompt(prompt.id)}>
                      {tr("deletePrompt")}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      </aside>

      <nav className="mobile-dock" aria-label="Primary">
        <button
          type="button"
          className={!isStudio ? "active" : ""}
          onClick={() => switchMode("chat")}
        >
          <span className="dock-icon" aria-hidden>
            ✎
          </span>
          <span>{tr("navChat")}</span>
        </button>
        <button
          type="button"
          className={isStudio ? "active" : ""}
          onClick={() => switchMode("image")}
        >
          <span className="dock-icon" aria-hidden>
            ◈
          </span>
          <span>{tr("navStudio")}</span>
        </button>
        <button
          type="button"
          className={promptsOpen ? "active" : ""}
          onClick={() => {
            setSidebarOpen(false);
            setSettingsOpen(false);
            setPromptsOpen(true);
          }}
        >
          <span className="dock-icon" aria-hidden>
            ✦
          </span>
          <span>{tr("savedPrompts")}</span>
        </button>
        <button type="button" onClick={() => { setSettingsOpen(false); setPromptsOpen(false); setSidebarOpen(true); }}>
          <span className="dock-icon" aria-hidden>
            ≡
          </span>
          <span>{tr("navHistory")}</span>
        </button>
        <button type="button" onClick={() => { setSidebarOpen(false); setPromptsOpen(false); setSettingsOpen(true); }}>
          <span className="dock-icon" aria-hidden>
            ⚙
          </span>
          <span>{tr("navSettings")}</span>
        </button>
      </nav>

      {(sidebarOpen || settingsOpen || promptsOpen) && (
        <button
          type="button"
          className="overlay-scrim"
          aria-label="Close overlays"
          onClick={() => {
            setSidebarOpen(false);
            setSettingsOpen(false);
            setPromptsOpen(false);
          }}
        />
      )}
    </div>
  );
}

function StudioControls({
  controls,
  steps,
  guidance,
  width,
  height,
  seed,
  negativePrompt,
  disabled,
  tr,
  onSteps,
  onGuidance,
  onWidth,
  onHeight,
  onSeed,
  onNegative,
}: {
  controls?: ImageControls;
  steps: number;
  guidance: number;
  width: number;
  height: number;
  seed: number | null;
  negativePrompt: string;
  disabled: boolean;
  tr: (key: DictKey) => string;
  onSteps: (value: number) => void;
  onGuidance: (value: number) => void;
  onWidth: (value: number) => void;
  onHeight: (value: number) => void;
  onSeed: (value: number | null) => void;
  onNegative: (value: string) => void;
}) {
  const stepRange = controls?.steps ?? { min: 1, max: 8, default: 4 };
  const stepValue = Math.min(stepRange.max, Math.max(stepRange.min, steps));
  return (
    <div className="studio-controls">
      <Slider
        label={tr("steps")}
        min={stepRange.min}
        max={stepRange.max}
        step={1}
        value={stepValue}
        onChange={onSteps}
        onCommit={onSteps}
      />
      {controls?.guidance ? (
        <Slider
          label={tr("guidance")}
          min={controls.guidance.min}
          max={controls.guidance.max}
          step={0.1}
          value={guidance}
          onChange={onGuidance}
          onCommit={onGuidance}
        />
      ) : null}
      {controls?.size ? (
        <>
          <Slider
            label={tr("width")}
            min={controls.size.min}
            max={controls.size.max}
            step={64}
            value={width}
            onChange={onWidth}
            onCommit={onWidth}
          />
          <Slider
            label={tr("height")}
            min={controls.size.min}
            max={controls.size.max}
            step={64}
            value={height}
            onChange={onHeight}
            onCommit={onHeight}
          />
        </>
      ) : null}
      <div className="field">
        <label>{tr("seed")}</label>
        <input
          type="number"
          placeholder={tr("seedHint")}
          value={seed ?? ""}
          disabled={disabled}
          onChange={(e) => onSeed(e.target.value === "" ? null : Number(e.target.value))}
        />
      </div>
      {controls?.negativePrompt ? (
        <div className="field studio-negative">
          <label>{tr("negativePrompt")}</label>
          <input
            value={negativePrompt}
            disabled={disabled}
            maxLength={1024}
            onChange={(e) => onNegative(e.target.value)}
          />
        </div>
      ) : null}
    </div>
  );
}

function Slider({
  label,
  value,
  min,
  max,
  step,
  onChange,
  onCommit,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
  onCommit: (value: number) => void;
}) {
  return (
    <div className="slider-row">
      <header>
        <span>{label}</span>
        <strong>{Number.isInteger(step) ? value : value.toFixed(2)}</strong>
      </header>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        onMouseUp={(e) => onCommit(Number((e.target as HTMLInputElement).value))}
        onTouchEnd={(e) => onCommit(Number((e.target as HTMLInputElement).value))}
      />
    </div>
  );
}
