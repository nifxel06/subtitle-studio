# Subtitle Studio

**Live App:** [https://subtitlestudio.nifael06.site](https://subtitlestudio.nifael06.site)

A local-first, browser-based **Subtitle Studio** for converting, repairing, syncing, merging, and translating subtitle files — **subtitle files only**, with zero server uploads, no video/FFmpeg processing, no audio transcription, and no backend database.

## Features

- **Universal Batch Converter (`/convert`, `/convert/[pair]`):**
  - **9 Input Formats:** `.srt`, `.vtt`, `.ass`, `.ssa`, `.sbv`, `.sub` (MicroDVD), `.ttml`/`.dfxp`/`.xml`, `.smi`/`.sami` (SAMI), and `.lrc` (Synchronized Lyrics) with automatic BOM + `jschardet` encoding detection and instant re-decoding.
  - **12 Output Formats:** `srt`, `vtt`, `ass`, `ssa`, `sbv`, `sub`, `ttml`, `smi`, `lrc`, `txt`, `csv`, and `json` with LF/CRLF, UTF-8 BOM, Auto RTL BiDi Marks (RLM), ASS Style Presets, FPS, formatting strip, Web Worker batch parsing, and off-main-thread `.zip` export.
- **Sync, Repair & SDH Toolkit (`/tools`):**
  - **Timing & Sync:** Global time shift (`± ms`), FPS conversion (`23.976 / 24 / 25 / 29.97 / 30`), two-point linear drift sync, and merge/split.
  - **Auto-Repair & Linguistic Line Wrap:** Sort out-of-order cues, drop empty/duplicate entries, fix reversed durations, clamp overlaps, linguistic pyramid line wrapping, and smart ellipsis normalization (`...` → `…`).
  - **SDH & Tag Cleaner:** Strip `[brackets]`, `(parentheses)`, `♪ music ♪`, uppercase `SPEAKER:` labels, and HTML/ASS override tags with live before/after preview.
  - **Dual-Subtitle Merger:** Align two subtitle tracks by timestamp overlap/midpoint tolerance and export stacked SRT or dual-style ASS (`Default` bottom + `Secondary` top).
- **Text-First Subtitle Studio (`/studio`):**
  - Virtualized dual-column cue grid (`@tanstack/react-virtual`) built for 3,000+ cues with RTL/BiDi-safe inputs (`dir="auto"`, `unicode-bidi: isolate`), inline timestamp/text editing, multi-row selection, cue add/split/merge/delete, and `Ctrl/Cmd+Z` Undo/Redo.
  - **Pro QC Style Profiles:** Switch between `YouTube / Web` (20 CPS), `Netflix Adult` (17 CPS, 833ms–7000ms, 83ms gap), `Netflix Kids` (13 CPS), and `Custom`, with live filters for CPS, length, duration/gap, overlaps, tag mismatch, and Show Bible glossary drift, plus regex Find & Replace.
  - **Named Snapshots & Visual Diff Viewer:** Save up to 15 named checkpoints per file, inspect side-by-side red/green cue diffs, and restore with 1-click undo safety.
  - **Portable `.subproj.json` Backups & Safe Persistence:** IndexedDB autosave (`Dexie`) with `beforeunload` protection while writes are in-flight, `QuotaExceededError` recovery banner, and versioned `.subproj.json` export/restore (strictly excluding API keys).
  - **Live ASS Style Preview & Keyboard Shortcuts:** Preview `Default`, `Clean Netflix`, `Anime Fansub`, and `High-Contrast Dual` presets in a `16:9` / `9:16` dark frame before export; navigate QC cues with `Alt+↑/↓`, commit & jump with `Ctrl/Cmd+Enter`, lock with `Ctrl/Cmd+L`, and view shortcuts with `?`.
  - **Offline PWA Shell:** Installable web app (`/manifest.json`, `/sw.js`) caching only static shell assets while strictly bypassing `/api/*` and all cross-origin AI/MT traffic.
- **BYOK AI Translator, 6 Machine Translation Engines & Hybrid Polish:**
  - **AI / LLM (Context-Aware):** Direct browser-to-provider `fetch()` (`openrouter`, `gemini`, `openai`, `anthropic`, `deepseek`, `custom`), Pass 0 Show Bible / Glossary extraction, strict timestamp isolation, inline HTML/ASS tag masking, 4-point validation gate, recursive batch bisection, adaptive 429/5xx backoff, Max Spend Cap circuit breaker, IndexedDB checkpoint resume, `userEdited` lock protection, configurable Batch Size (`5–50`) & Request Timeout (`15s–300s`), and inline 3-Tone Rephrase / Shorten-for-CPS micro-actions.
  - **Machine Translation (6 Engines):** MyMemory (free, no key), Chrome Built-in On-Device Translator + `LanguageDetector` API, Google Cloud Translation v2, Microsoft Azure AI Translator v3, DeepL Free/Pro, and self-hosted LibreTranslate — with optional sentence-stitching across incomplete cues and a stateless, zero-logging, same-origin + rate-limited `/api/mt-proxy` allowlisted exclusively for official CORS-blocked MT endpoints.
  - **Hybrid Mode & A/B 15-Cue Compare:** Draft cheaply with MT and polish all or QC/glossary-flagged cues with AI, or run a non-mutating side-by-side 15-cue MT vs. AI sample comparison before committing to a full script.

## Local Development

```bash
npm install
npm run dev
```

Open `http://localhost:3000`.

### Unit & End-to-End Verification

```bash
npx tsc --noEmit           # TypeScript type check
npm test                   # Vitest unit, security, chaos-mock & integration tests
npm run lint               # ESLint check
npm run build              # Production Next.js standalone build
npm run test:e2e           # Playwright real-browser Chromium E2E suite (run after build)
```

> First-time Playwright setup: run `npx playwright install chromium` once to download the headless browser binary.

## BYOK Provider Setup Notes

- **Direct Browser Privacy:** API keys stay in `sessionStorage` by default (wiped on tab close) or opt-in `localStorage`. Keys are never logged, stored server-side, or placed in URL query parameters (`x-goog-api-key` header is used for Gemini).
- **OpenRouter PKCE Quick-Connect:** Click **Connect with OpenRouter (PKCE)** in BYOK Settings. The browser-native PKCE flow returns to `/auth/openrouter/callback` and exchanges the code directly with OpenRouter.
- **Local / CPU-Hosted Models (Ollama / LM Studio):** Choose **Custom OpenAI-Compatible** in BYOK Settings, set Base URL (e.g., `http://localhost:11434/v1` for Ollama or `http://127.0.0.1:1234/v1` for LM Studio), enable CORS on your local server (`OLLAMA_ORIGINS="*"`), and set **Batch Size** to `5–10` and **Request Timeout** to `120s+` (up to `300s`) so slower CPU inference completes cleanly without timing out.

## Deployment & Self-Hosting

### Docker Compose (Recommended Behind a Reverse Proxy)

Copy `.env.example` to `.env` if you want to customize host ports:

```bash
cp .env.example .env
docker compose up -d --build
```

- `subtitle-studio` binds strictly to `127.0.0.1:${APP_PORT:-3000}:3000` with `no-new-privileges:true`, a built-in `/api/health` check, and multi-arch (`linux/amd64`, `linux/arm64`) Alpine support — ready to sit cleanly behind **Traefik**, **Pangolin**, **Caddy**, or **Nginx**.
- **Optional Self-Hosted LibreTranslate:** Start the bundled open-source MT container alongside Subtitle Studio with:

```bash
docker compose --profile libretranslate up -d --build
```

Then configure **LibreTranslate** in BYOK Settings → Machine Translation pointing at your reverse-proxied LibreTranslate URL (or `http://127.0.0.1:5000` locally).

### Standalone Docker

```bash
docker build -t subtitle-studio .
docker run -p 127.0.0.1:3000:3000 subtitle-studio
```

### Vercel

Push the repository and import it in Vercel — standard Next.js App Router configuration with HTTP security headers in `next.config.ts`, `/api/health`, and `/api/mt-proxy` works out of the box.

## License

Released under the [MIT License](LICENSE). Contributions and forks are welcome!
