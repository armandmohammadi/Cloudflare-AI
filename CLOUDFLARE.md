# Deploy CLAI on Cloudflare

Dashboard-only guide. You do **not** need Node, Wrangler, or a local terminal. Cloudflare builds the site on their side.

For what CLAI is, why it exists, and the **no-warranty / no-liability** notice, see **[README.md](README.md)**.

---

## What you’re deploying

A private, single-owner bilingual chat app:

- Text chat on Workers AI (default: `@cf/openai/gpt-oss-120b`)  
- Voice → text → model reply  
- Images in chat (vision or auto-caption)  
- PDF / Word → text via `AI.toMarkdown`  
- Separate Image Studio  
- Saved prompts  
- OpenAI-compatible API at `/v1`  

Images are stored in **D1**. **Do not create R2** for this app.

---

## Bindings cheat sheet

| Resource | Suggested label | Variable name | Role |
|---|---|---|---|
| D1 | `clai-db` | `DB` | Chat, media, prompts, API keys, login lockout, rate limits |
| KV | `clai-sessions` | `SESSIONS` | Login session cookies |
| Workers AI | — | `AI` | Models + document conversion |
| Secret | — | `CLAI_USERNAME` | Login username |
| Secret | — | `CLAI_PASSWORD` | Login password (long & strong) |
| Secret (optional) | — | `CLAI_FP_SECRET` | Extra HMAC pepper for session/API-key fingerprints |

Variable names must match **exactly**:

- `DB` ≠ `DATABASE`  
- `SESSIONS` ≠ `SESSION`  
- `AI` ≠ `WORKERS_AI`  

---

## 1) Open the dashboard

1. Go to [dash.cloudflare.com](https://dash.cloudflare.com)  
2. Sign in (or create an account)  
3. Select the account you want to use  

---

## 2) Create D1 and run migrations

1. **Storage & databases** → **D1 SQL database**  
2. **Create** → name: `clai-db`  
3. Open the database → **Console**  
4. Run these files **in order**. Copy the full file, paste into Console, **Run**, wait for success:

| Order | File |
|---|---|
| 1 | `migrations/0001_init.sql` |
| 2 | `migrations/0002_media.sql` |
| 3 | `migrations/0003_prompts_media.sql` |
| 4 | `migrations/0004_api_keys.sql` |
| 5 | `migrations/0005_api_keys_cred_fp.sql` *(only if `api_keys` already existed without `cred_fp`)* |
| 6 | `migrations/0006_rate_limits.sql` |

If Console says a table already exists, skip that file and continue.

> Fresh install: run **1–4** and **6**. `cred_fp` is already in `0004`.  
> `0005` is only for older installs that ran a pre-`cred_fp` version of `0004`.  
> After upgrading CLAI, sign out/in once and **recreate API keys**.

---

## 3) Create KV

Used for login cookies (about 14 days). Failed-login lockout and rate limits live in D1.

1. **Storage & databases** → **KV**  
2. **Create** → namespace name: `clai-sessions`  

`clai-sessions` is only a label. The binding variable name (next step) must be `SESSIONS`.

---

## 4) Create the Pages project from Git

Put this repo on GitHub (or another Git host Cloudflare supports), then:

1. Dashboard → **Workers & Pages** → **Create**  
2. **Pages** → **Connect to Git**  
3. Select this repository  
4. Build settings:

| Field | Value |
|---|---|
| Project name | `clai` (or anything you like) |
| Production branch | usually `main` |
| Framework preset | None |
| Build command | `npm run build` |
| Build output directory | `dist` |

5. Add an environment variable for the **build**:

| Name | Value |
|---|---|
| `NODE_VERSION` | `20` |

6. **Save and Deploy**. Wait until **Deployments** shows Success.

You’ll get a URL like `https://example.pages.dev`. Don’t log in yet — bind resources and secrets first.
important Notice: the domain mentioned in the tutorial was for demonstration purposes only. please do not use or visit it as part of this tutorial. you should register your own domain instead  

---

## 5) Bindings (no wrangler.toml)

1. Pages project → **Settings** → **Bindings**  
2. For **Production**, add:

### Workers AI
- Variable name: `AI`  
- Save  

### D1
- Variable name: `DB`  
- Database: `clai-db`  
- Save  

### KV
- Variable name: `SESSIONS`  
- Namespace: `clai-sessions`  
- Save  

Do **not** add R2 or a `MEDIA` binding.

3. **Deployments** → latest deploy → **Retry deployment** so bindings attach to the live build.

---

## 6) Login secrets

1. Same **Settings** → **Variables and secrets**  
2. For Production, add encrypted secrets:

| Name | Value |
|---|---|
| `CLAI_USERNAME` | your login username |
| `CLAI_PASSWORD` | a long, strong password |

Optional but recommended:

| Name | Value |
|---|---|
| `CLAI_FP_SECRET` | a long random string (fingerprint pepper) |

3. Save → **Retry deployment** again.

Public registration is disabled. Only these secrets define the owner account.

### If you change the password later
- Open browser sessions are invalidated  
- Existing API keys stop working — create new ones in Settings  

---

## 7) Smoke-test in the browser

Open your `pages.dev` (or custom) URL.

1. Sign in  
2. Send a chat message  
3. Record or upload voice → transcript → reply  
4. Attach an image in chat  
5. Attach a PDF/Word doc  
6. Image Studio → generate → refresh; image should persist  
7. Save and reuse a prompt  
8. Edit your last user message  
9. Fail login 5 times → expect ~15 minutes lockout  

Missing bindings show a **red banner** at the top (dismissible with ×).

### OpenAI-compatible API

1. **Settings** → **API access**  
2. Create a key and copy it immediately (shown once)  
3. Base URL:

```text
https://YOUR-DOMAIN/v1
```

Example:

```bash
curl https://YOUR-DOMAIN/v1/chat/completions \
  -H "Authorization: Bearer sk-clai-…" \
  -H "Content-Type: application/json" \
  -d "{\"model\":\"@cf/openai/gpt-oss-120b\",\"messages\":[{\"role\":\"user\",\"content\":\"Hello\"}]}"
```

In OpenAI-compatible SDKs:

- `baseURL` = `https://YOUR-DOMAIN/v1`  
- `apiKey` = your `sk-clai-…`  

Endpoints:

- `GET /v1/models`  
- `POST /v1/chat/completions` (streaming and non-streaming)  

---

## 8) Updating later

Push to Git. Cloudflare redeploys. Bindings and secrets stay.

If a new file appears under `migrations/`, run it manually in the D1 Console. Pages does **not** apply SQL for you.

---

## 9) Troubleshooting

| Symptom | Where to look | Fix |
|---|---|---|
| Login is not configured | Variables and secrets | Set both secrets → Retry deployment |
| KV binding SESSIONS is not configured | Bindings | Bind KV as exactly `SESSIONS` |
| Red banner: D1 / KV / AI | Bindings | Variable names must be `DB`, `SESSIONS`, `AI` |
| Red banner: tables missing | D1 Console | Run all `migrations/*.sql`, including `0006_rate_limits.sql` |
| `no such table: saved_prompts` / `media` | D1 Console | `0003_prompts_media.sql` |
| `no such table: api_keys` | D1 Console | `0004_api_keys.sql` |
| `no such column: cred_fp` | D1 Console | `0005_api_keys_cred_fp.sql` |
| Build failed | Deployments → details | Build `npm run build`, output `dist`, `NODE_VERSION=20` |
| 502 from a model | Workers AI / Logs | Daily neurons exhausted, or a paid model without plan |
| Too many requests / 429 | — | Back off; UI and `/v1` are rate-limited |
| Image gone after refresh | Logs | D1 persist failed; preview-only |
| API key dead after password change | In-app Settings | Expected — create a new key |
| Microphone blocked | Browser permissions | `_headers` allows `microphone=(self)` |

Logs: Pages project → **Deployments** → latest → **Functions** / **Logs**.

---

## Security notes (best effort)

These are design goals, **not** a guarantee. See the disclaimer in [README.md](README.md).

- Single owner; registration closed  
- Session cookie: `HttpOnly` + `Secure` + `SameSite=Strict`  
- Rotating login secrets invalidates sessions and API keys  
- API keys stored hashed; raw secret shown once  
- Keys without a valid credential fingerprint are rejected  
- Session/key fingerprints use HMAC (set `CLAI_FP_SECRET` for a stronger pepper)  
- Login lockout and rate limits use atomic D1 counters (`0006`)  
- `/api` CORS is same-origin; `/v1` is Bearer-only (no cookies)  
- Setup banners warn when bindings or migrations are missing  

---

## License & liability

CLAI is MIT-licensed and provided **as is**, with **no warranty** and **no liability** for authors or contributors. Deploy and use at your own risk.
