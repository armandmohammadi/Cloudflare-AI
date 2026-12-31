# CLAI

**Private AI chat on Cloudflare’s free tier** 

CLAI is a small personal front door to [Cloudflare Workers AI](https://developers.cloudflare.com/workers-ai/): open-weight models you run through Cloudflare instead of handing your chats to consumer AI products that train on your data.

---

## Why this exists

Many people want useful AI without shipping every prompt, document, and voice note into a closed model that learns from user traffic.

CLAI is built so you can:

- Talk to **open / open-weight models** exposed by Workers AI  
- Keep the app **on your own Cloudflare account**  
- Stay mostly inside **Cloudflare’s free allowances** (Pages, D1, KV, Workers AI)  
- Avoid wiring a laptop full of local tooling — deploy from the **web dashboard**

It is intentionally a **one-owner** app (no public signup), not a multi-tenant SaaS.

---

## What you get

| Feature | Notes |
|---|---|
| Text chat | Default model: OpenAI GPT-OSS 120B on Workers AI |
| Voice → text | Whisper (and other speech models) |
| Images in chat | Vision models, or auto-caption for text-only models |
| Documents | PDF / Word (and a few office formats) → markdown via `AI.toMarkdown` |
| Image Studio | Separate canvas for image generation (e.g. FLUX.2) |
| Saved prompts | Stored in D1 |
| OpenAI-compatible API | `/v1/models`, `/v1/chat/completions` with hashed `sk-clai-…` keys |

Media lives in **D1** (chunked). **R2 is not required.**

---

## Stack

- **Cloudflare Pages** (static UI + Functions)  
- **Workers AI** (text, speech, vision, images, document conversion)  
- **D1** (conversations, media, prompts, API keys, rate limits, login lockout)  
- **KV** (`SESSIONS` — login cookies)  
- React + Vite frontend  

No `wrangler.toml` is required for the intended path: bind everything in the Pages dashboard.

Full zero-to-running guide → **[CLOUDFLARE.md](CLOUDFLARE.md)**

---

## Disclaimer — read this before you fork or deploy

This project was **written with substantial help from AI coding tools**. It may contain bugs, incomplete edge cases, insecure defaults for your threat model, or behavior that breaks after Cloudflare API changes.

**Security efforts were made** (single-owner auth, HttpOnly cookies, hashed API keys, rate limits, credential rotation invalidating sessions/keys, setup banners for missing bindings). That does **not** mean the code is audited, correct, or safe for your use case.

There is **no guarantee** that CLAI works, stays free, stays available, or protects your data. Cloudflare product limits, billing, and model policies can change at any time.

### No warranty · no liability

This software is provided **“AS IS”**, under the [MIT License](LICENSE), **without warranty of any kind**.

By using, copying, modifying, or deploying CLAI you agree that the authors and contributors are **not liable** for any loss, damage, data leak, downtime, Cloudflare charges, account suspension, or other consequence arising from the software or documentation — whether from bugs, misconfiguration, AI-generated mistakes, or anything else.

If you need production guarantees, hire a review, harden it yourself, or do not use this.

---

## License

[MIT](LICENSE) — free to use, modify, and share. Keep the copyright and license notice. No warranty. No liability.
