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

/** Curated Workers AI text-generation models. `free: false` means Workers Paid / credits required. */
export const TEXT_MODELS: TextModel[] = [
  {
    id: "@cf/zai-org/glm-4.7-flash",
    name: "GLM 4.7 Flash",
    provider: "Zhipu AI",
    description: "Fast multilingual dialogue with long context.",
    descriptionFa: "گفت‌وگوی چندزبانه سریع با کانتکست بلند.",
    contextWindow: 131072,
    free: true,
    reasoning: true,
  },
  {
    id: "@cf/meta/llama-3.2-1b-instruct",
    name: "Llama 3.2 1B",
    provider: "Meta",
    description: "Tiny and fast for light chats.",
    descriptionFa: "سبک و سریع برای گفت‌وگوی روزمره.",
    contextWindow: 8192,
    free: true,
  },
  {
    id: "@cf/meta/llama-3.2-3b-instruct",
    name: "Llama 3.2 3B",
    provider: "Meta",
    description: "Balanced small model for multilingual chat.",
    descriptionFa: "مدل کوچک متعادل برای چت چندزبانه.",
    contextWindow: 8192,
    free: true,
  },
  {
    id: "@cf/meta/llama-3.1-8b-instruct-fp8",
    name: "Llama 3.1 8B FP8",
    provider: "Meta",
    description: "Strong general chat with efficient FP8 precision.",
    descriptionFa: "چت عمومی قوی با دقت بهینه‌شده FP8.",
    contextWindow: 32000,
    free: true,
  },
  {
    id: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
    name: "Llama 3.3 70B Fast",
    provider: "Meta",
    description: "High-quality large model, optimized for speed.",
    descriptionFa: "مدل بزرگ با کیفیت بالا و بهینه‌شده برای سرعت.",
    contextWindow: 24000,
    free: true,
  },
  {
    id: "@cf/meta/llama-4-scout-17b-16e-instruct",
    name: "Llama 4 Scout",
    provider: "Meta",
    description: "MoE multimodal scout model for text and vision.",
    descriptionFa: "مدل Scout ترکیبی برای متن و تصویر.",
    contextWindow: 131072,
    free: true,
    vision: true,
  },
  {
    id: "@cf/meta/llama-3.2-11b-vision-instruct",
    name: "Llama 3.2 11B Vision",
    provider: "Meta",
    description: "Vision model for image understanding and Q&A.",
    descriptionFa: "مدل بینایی برای فهم تصویر و پرسش‌وپاسخ.",
    contextWindow: 128000,
    free: true,
    vision: true,
  },
  {
    id: "@cf/google/gemma-4-26b-a4b-it",
    name: "Gemma 4 26B",
    provider: "Google",
    description: "Efficient MoE with long context and reasoning.",
    descriptionFa: "MoE کارآمد با کانتکست بلند و استدلال.",
    contextWindow: 256000,
    free: true,
    reasoning: true,
    vision: true,
  },
  {
    id: "@cf/aisingapore/gemma-sea-lion-v4-27b-it",
    name: "SEA-LION v4 27B",
    provider: "AI Singapore",
    description: "Southeast Asian languages instruct model.",
    descriptionFa: "مدل دستورپذیر برای زبان‌های جنوب‌شرق آسیا.",
    contextWindow: 131072,
    free: true,
  },
  {
    id: "@cf/qwen/qwen3-30b-a3b-fp8",
    name: "Qwen3 30B A3B",
    provider: "Qwen",
    description: "Strong multilingual MoE with reasoning.",
    descriptionFa: "MoE چندزبانه قوی با قابلیت استدلال.",
    contextWindow: 32768,
    free: true,
    reasoning: true,
  },
  {
    id: "@cf/qwen/qwen3.8-27b",
    name: "Qwen 3.8 27B",
    provider: "Qwen",
    description: "Vision-capable instruction model.",
    descriptionFa: "مدل دستورپذیر با قابلیت بینایی.",
    contextWindow: 262144,
    free: true,
    vision: true,
    reasoning: true,
  },
  {
    id: "@cf/qwen/qwen2.5-coder-32b-instruct",
    name: "Qwen2.5 Coder 32B",
    provider: "Qwen",
    description: "Code-focused instruction model.",
    descriptionFa: "مدل تخصصی کدنویسی.",
    contextWindow: 32768,
    free: true,
  },
  {
    id: "@cf/qwen/qwq-32b",
    name: "QwQ 32B",
    provider: "Qwen",
    description: "Reasoning-first model for hard problems.",
    descriptionFa: "مدل استدلال‌محور برای مسائل سخت.",
    contextWindow: 32768,
    free: true,
    reasoning: true,
  },
  {
    id: "@cf/ibm-granite/granite-4.0-h-micro",
    name: "Granite 4.0 Micro",
    provider: "IBM",
    description: "Compact instruct model for agents and RAG.",
    descriptionFa: "مدل جمع‌وجور برای ایجنت و RAG.",
    contextWindow: 131000,
    free: true,
  },
  {
    id: "@cf/openai/gpt-oss-20b",
    name: "GPT-OSS 20B",
    provider: "OpenAI",
    description: "Open-weight model for lower-latency reasoning.",
    descriptionFa: "مدل وزن‌باز برای استدلال با تأخیر کمتر.",
    contextWindow: 128000,
    free: true,
    reasoning: true,
  },
  {
    id: "@cf/openai/gpt-oss-120b",
    name: "GPT-OSS 120B",
    provider: "OpenAI",
    description: "Larger open-weight reasoning model.",
    descriptionFa: "مدل استدلالی بزرگ‌تر با وزن باز.",
    contextWindow: 131072,
    free: true,
    reasoning: true,
    recommended: true,
  },
  {
    id: "@cf/deepseek-ai/deepseek-r1-distill-qwen-32b",
    name: "DeepSeek R1 Distill 32B",
    provider: "DeepSeek",
    description: "Distilled reasoning model based on Qwen2.5.",
    descriptionFa: "مدل استدلالی تقطیرشده بر پایه Qwen2.5.",
    contextWindow: 32768,
    free: true,
    reasoning: true,
  },
  {
    id: "@cf/mistralai/mistral-small-3.1-24b-instruct",
    name: "Mistral Small 3.1 24B",
    provider: "Mistral",
    description: "Strong text and vision model with long context.",
    descriptionFa: "مدل قوی متن و تصویر با کانتکست بلند.",
    contextWindow: 128000,
    free: true,
    vision: true,
  },
  {
    id: "@cf/nvidia/nemotron-3-120b-a12b",
    name: "Nemotron 3 120B",
    provider: "NVIDIA",
    description: "Large MoE for multi-agent workloads.",
    descriptionFa: "MoE بزرگ برای کارهای چندایجنتی.",
    contextWindow: 262144,
    free: true,
    reasoning: true,
  },
  {
    id: "@cf/daily-co/phonellm-mini-alpha-2",
    name: "PhoneLLM Mini",
    provider: "Daily",
    description: "Voice-agent oriented model based on Nemotron Nano.",
    descriptionFa: "مدل مناسب ایجنت صوتی بر پایه Nemotron Nano.",
    contextWindow: 131072,
    free: true,
  },
  {
    id: "@cf/meta/llama-guard-3-8b",
    name: "Llama Guard 3 8B",
    provider: "Meta",
    description: "Safety classifier style text model.",
    descriptionFa: "مدل متنی برای طبقه‌بندی ایمنی.",
    contextWindow: 131072,
    free: true,
  },
  {
    id: "@cf/moonshotai/kimi-k2.6",
    name: "Kimi K2.6",
    provider: "Moonshot AI",
    description: "Frontier-scale agentic model with long context.",
    descriptionFa: "مدل ایجنتی بزرگ با کانتکست خیلی بلند.",
    contextWindow: 262144,
    free: false,
    reasoning: true,
    vision: true,
  },
  {
    id: "@cf/moonshotai/kimi-k2.7-code",
    name: "Kimi K2.7 Code",
    provider: "Moonshot AI",
    description: "Code-oriented frontier model.",
    descriptionFa: "مدل فرانتیر متمرکز بر کدنویسی.",
    contextWindow: 262144,
    free: false,
    reasoning: true,
    vision: true,
  },
  {
    id: "@cf/zai-org/glm-5.3-flash",
    name: "GLM 5.3 Flash",
    provider: "Zhipu AI",
    description: "Flagship multimodal flash model.",
    descriptionFa: "مدل فلش چندوجهی پرچمدار.",
    contextWindow: 202752,
    free: false,
    reasoning: true,
    vision: true,
  },
  {
    id: "@cf/zai-org/glm-5.3",
    name: "GLM 5.3",
    provider: "Zhipu AI",
    description: "Flagship agentic coding model.",
    descriptionFa: "مدل ایجنتی کدنویسی پرچمدار.",
    contextWindow: 1048576,
    free: false,
    reasoning: true,
  },
  {
    id: "@cf/zai-org/glm-5.2",
    name: "GLM 5.2",
    provider: "Zhipu AI",
    description: "Previous flagship agentic coding model.",
    descriptionFa: "نسخه قبلی مدل ایجنتی کدنویسی.",
    contextWindow: 202752,
    free: false,
    reasoning: true,
  },
  {
    id: "@cf/deepseek-ai/deepseek-v4.1-flash-1214",
    name: "DeepSeek V4.1 Flash",
    provider: "DeepSeek",
    description: "Latest multimodal MoE flash model (1M context).",
    descriptionFa: "جدیدترین مدل فلش چندوجهی MoE (کانتکست ۱M).",
    contextWindow: 1048576,
    free: false,
    reasoning: true,
    vision: true,
  },
  {
    id: "@cf/deepseek-ai/deepseek-v4.1-flash-1017",
    name: "DeepSeek V4.1 Flash (1017)",
    provider: "DeepSeek",
    description: "Earlier V4.1 Flash multimodal MoE release.",
    descriptionFa: "نسخه قبلی V4.1 Flash چندوجهی.",
    contextWindow: 1048576,
    free: false,
    reasoning: true,
    vision: true,
  },
  {
    id: "@cf/deepseek-ai/deepseek-v4-flash-0731",
    name: "DeepSeek V4 Flash",
    provider: "DeepSeek",
    description: "High-capability flash model (paid access).",
    descriptionFa: "مدل فلش قدرتمند (نیاز به پلن پولی).",
    contextWindow: 1048576,
    free: false,
    reasoning: true,
  },
  {
    id: "@cf/deepseek-ai/deepseek-v4-pro-0813",
    name: "DeepSeek V4 Pro",
    provider: "DeepSeek",
    description: "Pro reasoning model (paid access).",
    descriptionFa: "مدل پرو استدلالی (نیاز به پلن پولی).",
    contextWindow: 1048576,
    free: false,
    reasoning: true,
  },
  {
    id: "@cf/thinkingmachines/inkling-2-small",
    name: "Inkling 2 Small",
    provider: "Thinking Machines",
    description: "Multimodal MoE with reasoning and tool calling.",
    descriptionFa: "MoE چندوجهی با استدلال و فراخوانی ابزار.",
    contextWindow: 1048576,
    free: false,
    reasoning: true,
    vision: true,
  },
];

export type ImageControls = {
  steps: { min: number; max: number; default: number; key: "steps" | "num_steps" };
  /** Leonardo documents both `steps` and `num_steps`. */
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
  /** FLUX.2 models reject JSON and require a multipart body. */
  multipart?: boolean;
  controls: ImageControls;
};

export const IMAGE_MODELS: ImageModel[] = [
  {
    id: "@cf/black-forest-labs/flux-2-klein-4b",
    name: "FLUX.2 Klein 4B",
    provider: "Black Forest Labs",
    description: "Ultra-fast distilled image model.",
    descriptionFa: "مدل تصویر فوق‌سریع تقطیرشده.",
    free: true,
    recommended: true,
    multipart: true,
    controls: {
      steps: { min: 1, max: 8, default: 4, key: "steps" },
      size: { min: 256, max: 1408, defaultWidth: 1024, defaultHeight: 1024 },
    },
  },
  {
    id: "@cf/black-forest-labs/flux-2-klein-9b",
    name: "FLUX.2 Klein 9B",
    provider: "Black Forest Labs",
    description: "Higher-quality Klein image model.",
    descriptionFa: "نسخه باکیفیت‌تر Klein برای تصویر.",
    free: true,
    multipart: true,
    controls: {
      steps: { min: 1, max: 8, default: 4, key: "steps" },
      size: { min: 256, max: 1408, defaultWidth: 1024, defaultHeight: 1024 },
    },
  },
  {
    id: "@cf/black-forest-labs/flux-2-dev",
    name: "FLUX.2 Dev",
    provider: "Black Forest Labs",
    description: "High-detail FLUX.2 with multi-reference support.",
    descriptionFa: "FLUX.2 با جزئیات بالا و پشتیبانی چندمرجعی.",
    free: true,
    multipart: true,
    controls: {
      steps: { min: 1, max: 50, default: 20, key: "steps" },
      guidance: { min: 0, max: 10, default: 3.5 },
      size: { min: 256, max: 1408, defaultWidth: 1024, defaultHeight: 1024 },
    },
  },
  {
    id: "@cf/bytedance/stable-diffusion-xl-lightning",
    name: "SDXL Lightning",
    provider: "ByteDance",
    description: "Lightning-fast 1024px image generation.",
    descriptionFa: "تولید سریع تصویر ۱۰۲۴ پیکسل.",
    free: true,
    controls: {
      steps: { min: 1, max: 20, default: 4, key: "num_steps" },
      guidance: { min: 1, max: 20, default: 7.5 },
      size: { min: 256, max: 1408, defaultWidth: 1024, defaultHeight: 1024 },
      negativePrompt: true,
    },
  },
  {
    id: "@cf/stabilityai/stable-diffusion-xl-base-1.0",
    name: "SDXL Base 1.0",
    provider: "Stability AI",
    description: "Classic SDXL text-to-image model.",
    descriptionFa: "مدل کلاسیک SDXL برای تولید تصویر.",
    free: true,
    controls: {
      steps: { min: 1, max: 20, default: 8, key: "num_steps" },
      guidance: { min: 1, max: 20, default: 7.5 },
      size: { min: 256, max: 1408, defaultWidth: 1024, defaultHeight: 1024 },
      negativePrompt: true,
    },
  },
  {
    id: "@cf/lykon/dreamshaper-8-lcm",
    name: "DreamShaper 8 LCM",
    provider: "Lykon",
    description: "Photorealism-focused image model.",
    descriptionFa: "مدل تصویر با تمرکز روی فوتورئالیسم.",
    free: true,
    controls: {
      steps: { min: 1, max: 20, default: 8, key: "num_steps" },
      guidance: { min: 1, max: 20, default: 7.5 },
      size: { min: 256, max: 1408, defaultWidth: 1024, defaultHeight: 1024 },
      negativePrompt: true,
    },
  },
  {
    id: "@cf/leonardo/lucid-origin",
    name: "Lucid Origin",
    provider: "Leonardo",
    description: "Prompt-faithful image model (higher neuron cost).",
    descriptionFa: "مدل تصویر وفادار به پرامپت (مصرف نورون بالاتر).",
    free: false,
    controls: {
      steps: { min: 1, max: 40, default: 8, key: "num_steps" },
      alsoSteps: true,
      guidance: { min: 0, max: 10, default: 4.5 },
      size: { min: 256, max: 1408, defaultWidth: 1024, defaultHeight: 1024 },
    },
  },
  {
    id: "@cf/leonardo/phoenix-1.0",
    name: "Phoenix 1.0",
    provider: "Leonardo",
    description: "Leonardo Phoenix text-to-image (higher neuron cost).",
    descriptionFa: "تولید تصویر Phoenix (مصرف نورون بالاتر).",
    free: false,
    controls: {
      steps: { min: 1, max: 40, default: 8, key: "num_steps" },
      alsoSteps: true,
      guidance: { min: 0, max: 10, default: 4.5 },
      size: { min: 256, max: 1408, defaultWidth: 1024, defaultHeight: 1024 },
    },
  },
];

export type SpeechModel = {
  id: string;
  name: string;
  provider: string;
  description: string;
  descriptionFa: string;
  free: boolean;
  recommended?: boolean;
  /** English-only ASR — language hint is ignored. */
  englishOnly?: boolean;
  /** turbo accepts base64; classic Whisper wants a byte array. */
  audioInput: "base64" | "bytes";
};

export const SPEECH_MODELS: SpeechModel[] = [
  {
    id: "@cf/openai/whisper-large-v3-turbo",
    name: "Whisper Large v3 Turbo",
    provider: "OpenAI",
    description: "Fast multilingual speech-to-text (Workers AI docs).",
    descriptionFa: "تبدیل گفتار به متن چندزبانه و سریع (طبق داک کلادفلر).",
    free: true,
    recommended: true,
    audioInput: "base64",
  },
  {
    id: "@cf/openai/whisper",
    name: "Whisper",
    provider: "OpenAI",
    description: "General multilingual speech recognition.",
    descriptionFa: "تشخیص گفتار چندزبانه عمومی.",
    free: true,
    audioInput: "bytes",
  },
  {
    id: "@cf/openai/whisper-tiny-en",
    name: "Whisper Tiny EN",
    provider: "OpenAI",
    description: "Tiny English-only speech recognition.",
    descriptionFa: "تشخیص گفتار خیلی سبک، فقط انگلیسی.",
    free: true,
    englishOnly: true,
    audioInput: "bytes",
  },
];

export type CaptionModel = {
  id: string;
  name: string;
  provider: string;
  description: string;
  descriptionFa: string;
  free: boolean;
  recommended?: boolean;
  /**
   * moondream = task/caption|query + data URI
   * llava = image number[] + prompt (deprecated on CF)
   * vision = chat messages + image
   */
  style: "moondream" | "llava" | "vision";
};

export const CAPTION_MODELS: CaptionModel[] = [
  {
    id: "@cf/moondream/moondream3.1-9B-A2B",
    name: "Moondream 3.1",
    provider: "Moondream",
    description: "Modern image-to-text: caption, OCR, and visual Q&A.",
    descriptionFa: "تبدیل تصویر به متن مدرن: کپشن، OCR و پرسش از تصویر.",
    free: true,
    recommended: true,
    style: "moondream",
  },
  {
    id: "@cf/meta/llama-3.2-11b-vision-instruct",
    name: "Llama 3.2 11B Vision",
    provider: "Meta",
    description: "Vision model used as an image describer (license agree once).",
    descriptionFa: "مدل بینایی برای توضیح تصویر (یک‌بار تأیید لایسنس).",
    free: true,
    style: "vision",
  },
  {
    id: "@cf/meta/llama-4-scout-17b-16e-instruct",
    name: "Llama 4 Scout",
    provider: "Meta",
    description: "Multimodal scout used as an image describer.",
    descriptionFa: "مدل Scout چندوجهی برای توضیح تصویر.",
    free: true,
    style: "vision",
  },
  {
    id: "@cf/llava-hf/llava-1.5-7b-hf",
    name: "LLaVA 1.5 7B",
    provider: "LLaVA",
    description: "Legacy caption model (deprecated on Workers AI).",
    descriptionFa: "مدل کپشن قدیمی (در Workers AI منسوخ شده).",
    free: true,
    style: "llava",
  },
];

export const IMAGE_CAPTION_MARK = "\n\n[image-caption]\n";

export const DEFAULT_MODEL_ID = "@cf/openai/gpt-oss-120b";
export const DEFAULT_IMAGE_MODEL_ID = "@cf/black-forest-labs/flux-2-klein-4b";
export const DEFAULT_SPEECH_MODEL_ID = "@cf/openai/whisper-large-v3-turbo";
export const DEFAULT_CAPTION_MODEL_ID = "@cf/moondream/moondream3.1-9B-A2B";
export const WHISPER_MODEL_ID = DEFAULT_SPEECH_MODEL_ID;

export function getModel(id: string): TextModel | undefined {
  return TEXT_MODELS.find((m) => m.id === id);
}

/** Accept full `@cf/...` ids or short aliases like `glm-4.7-flash`. */
export function resolveTextModelId(input: string | undefined | null): TextModel | undefined {
  const raw = (input || "").trim();
  if (!raw) return getModel(DEFAULT_MODEL_ID);
  const exact = getModel(raw);
  if (exact) return exact;
  const lower = raw.toLowerCase();
  const byTail = TEXT_MODELS.find((m) => m.id.split("/").pop()?.toLowerCase() === lower);
  if (byTail) return byTail;
  const byName = TEXT_MODELS.find((m) => m.name.toLowerCase() === lower);
  return byName;
}

export function getImageModel(id: string): ImageModel | undefined {
  return IMAGE_MODELS.find((m) => m.id === id);
}

export function getSpeechModel(id: string): SpeechModel | undefined {
  return SPEECH_MODELS.find((m) => m.id === id);
}

export function getCaptionModel(id: string): CaptionModel | undefined {
  return CAPTION_MODELS.find((m) => m.id === id);
}
