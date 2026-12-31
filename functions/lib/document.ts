import type { Env } from "./types";

/** Cloudflare AI.toMarkdown supported office/PDF types we accept in chat. */
const ALLOWED_MIME = new Map<string, string>([
  ["application/pdf", "pdf"],
  ["application/vnd.openxmlformats-officedocument.wordprocessingml.document", "docx"],
  ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "xlsx"],
  ["application/vnd.oasis.opendocument.text", "odt"],
  ["text/csv", "csv"],
  ["text/html", "html"],
  ["application/xml", "xml"],
  ["text/xml", "xml"],
]);

const MAX_BYTES = 8_000_000;
const MAX_MARKDOWN_CHARS = 80_000;

export const DOCUMENT_MARK_PREFIX = "\n\n[document:";

export function mimeFromDocumentName(name: string): string | null {
  const lower = name.toLowerCase();
  if (lower.endsWith(".pdf")) return "application/pdf";
  if (lower.endsWith(".docx")) {
    return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  }
  if (lower.endsWith(".xlsx")) {
    return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  }
  if (lower.endsWith(".odt")) return "application/vnd.oasis.opendocument.text";
  if (lower.endsWith(".csv")) return "text/csv";
  if (lower.endsWith(".html") || lower.endsWith(".htm")) return "text/html";
  if (lower.endsWith(".xml")) return "application/xml";
  return null;
}

export function assertSafeDocumentMime(mime: string, nameHint = ""): string {
  let normalized = mime.trim().toLowerCase().split(";")[0].trim();
  if (!ALLOWED_MIME.has(normalized)) {
    const fromName = mimeFromDocumentName(nameHint);
    if (fromName) normalized = fromName;
  }
  if (!ALLOWED_MIME.has(normalized)) {
    throw new Error("Unsupported document type");
  }
  return normalized;
}

export function safeDocumentName(name: string, mime: string): string {
  const base = name.replace(/[^\w.\-()\u0600-\u06FF ]+/g, "_").trim().slice(0, 80) || "document";
  const ext = ALLOWED_MIME.get(mime);
  if (ext && !base.toLowerCase().endsWith(`.${ext}`)) return `${base}.${ext}`;
  return base;
}

type ConversionResult = {
  format?: string;
  data?: string;
  error?: string;
  name?: string;
};

/**
 * Convert PDF / Word / etc. to Markdown via Workers AI binding.
 * @see https://developers.cloudflare.com/workers-ai/features/markdown-conversion/usage/binding/
 * @see https://developers.cloudflare.com/workers-ai/features/markdown-conversion/supported-formats/
 */
export async function documentToMarkdown(
  env: Env,
  name: string,
  bytes: Uint8Array,
  mime: string,
): Promise<{ name: string; markdown: string }> {
  const safeMime = assertSafeDocumentMime(mime, name);
  if (bytes.byteLength > MAX_BYTES) throw new Error("Document is too large");
  const safeName = safeDocumentName(name, safeMime);

  // Copy into a fresh ArrayBuffer — Blob rejects SharedArrayBuffer views.
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: safeMime });

  const ai = env.AI as Ai & {
    toMarkdown: (
      docs: { name: string; blob: Blob } | Array<{ name: string; blob: Blob }>,
      options?: { conversionOptions?: { pdf?: { metadata?: boolean }; output?: { format?: string } } },
    ) => Promise<ConversionResult | ConversionResult[]>;
  };

  if (typeof ai.toMarkdown !== "function") {
    throw new Error("AI.toMarkdown is not available on this binding");
  }

  const raw = await ai.toMarkdown(
    { name: safeName, blob },
    { conversionOptions: { pdf: { metadata: false }, output: { format: "markdown" } } },
  );

  const result = Array.isArray(raw) ? raw[0] : raw;
  if (!result) throw new Error("Document conversion returned empty result");
  if (result.format === "error" || result.error) {
    throw new Error(result.error || "Document conversion failed");
  }
  const markdown = (result.data || "").trim();
  if (!markdown) throw new Error("No text could be extracted from the document");

  return {
    name: safeName,
    markdown: markdown.length > MAX_MARKDOWN_CHARS ? `${markdown.slice(0, MAX_MARKDOWN_CHARS)}\n\n…` : markdown,
  };
}
