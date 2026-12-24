# Subtitle Studio

[![CI](https://github.com/nifxel06/subtitle-studio/actions/workflows/ci.yml/badge.svg)](https://github.com/nifxel06/subtitle-studio/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-38BDF8.svg)](LICENSE)
[![Live App](https://img.shields.io/badge/Live-subtitlestudio.nifael06.site-34D399.svg)](https://subtitlestudio.nifael06.site)

**Live App:** [https://subtitlestudio.nifael06.site](https://subtitlestudio.nifael06.site)

A local-first, browser-based **Subtitle Studio** for editing, converting, repairing, syncing, merging, and translating subtitle files across **126 languages** — **subtitle files only**, with zero server-side file storage, zero backend databases, and zero video/audio uploads.

## Features

- **Multi-Format Subtitle Engine (`/convert`, `/convert/[pair]`):**
  - **Input Formats:** `SRT`, `VTT`, `ASS` / `SSA`, `SBV`, `SUB` (MicroDVD), `TTML` / `DFXP` / `XML`, `SMI` (SAMI), and `LRC` (Synchronized Lyrics) with automatic BOM + `jschardet` encoding detection, fault-tolerant cue quarantine, and instant re-decoding.
  - **Output Formats:** `SRT`, `VTT`, `ASS`, `SSA`, `SBV`, `SUB`, `TTML`, `SMI`, `LRC`, `TXT`, `CSV`, and `JSON` with LF/CRLF control, UTF-8 BOM, Auto RTL BiDi Marks (RLM), ASS style presets, FPS conversion, formatting stripping, Web Worker batch parsing, and off-main-thread `.zip` export.
- **126-Language AI, Machine Translation & Hybrid Polish (`/studio`):**
  - **Searchable 126-Language Combobox:** Native script names, aliases, pinned Recent languages, per-provider ISO mapping, and custom free-text dialect input for AI/Hybrid modes.
  - **BYOK AI / LLM Providers:** Direct browser-to-provider `fetch()` for OpenRouter (including 1-click PKCE quick-connect), Gemini, OpenAI, Anthropic, DeepSeek, and Custom OpenAI-compatible endpoints (Ollama / LM Studio). Includes Pass 0 Show Bible glossary extraction, strict timestamp isolation, inline HTML/ASS tag masking, 4-point validation gate, recursive batch bisection, adaptive 429/5xx backoff, Max Spend Cap circuit breaker, IndexedDB checkpoint resume, `userEdited` lock protection, and inline 3-Tone Rephrase / Shorten-for-CPS actions.
  - **6 Machine Translation Engines:** MyMemory (free, no key), Chrome Built-in On-Device Translator + `LanguageDetector`, Google Cloud Translation v2, Microsoft Azure AI Translator v3, DeepL Free/Pro, and self-hosted LibreTranslate — supported by a stateless, zero-logging, allowlist-only `/api/mt-proxy` exclusively for CORS-blocked official MT APIs.
  - **Hybrid Mode & A/B 15-Cue Compare:** Draft rapidly with MT and polish flagged or all cues with AI, or preview a side-by-side 15-cue MT vs. AI comparison before translating a full script.
- **Auto-Expanding Cue Editor, Pro QC & RTL/BiDi Safety (`/studio`):**
  - **Auto-Expanding Textboxes:** Both Source and Target fields expand dynamically to fit multi-line subtitles with zero clipping or internal scrollbars inside a virtualized `@tanstack/react-virtual` cue grid (`3,000+` cues).
  - **Cue Split/Merge & Bounded Undo/Redo:** Split cues proportionally across multi-line, word, or CJK/emoji boundaries, merge adjacent or contiguous multi-selected cues cleanly, and step through up to **50** coalesced Undo/Redo snapshots (`Ctrl/Cmd+Z`, `Ctrl/Cmd+Shift+Z`, `Ctrl+Y`) backed by atomic revision-guarded IndexedDB persistence.
  - **Glossary / Term Lock:** Manage named glossaries with per-term case-sensitivity and Unicode-aware whole-word toggles, RFC 4180 CSV & versioned JSON import/export (Merge or Replace), batch-scoped AI/Hybrid/A-B prompt injection (max 40 matched terms/batch), and live QC Term Lock verification.
  - **Pro QC Profiles & Auto-Repair:** Switch between `YouTube / Web`, `Netflix Adult`, `Netflix Kids`, and `Custom` QC thresholds (CPS, line length, min/max duration, minimum gap, overlaps, tag mismatch, and Show Bible glossary drift), plus regex Find & Replace, named snapshots with visual diffs, and portable `.subproj.json` workspace backups (strictly excluding API keys).
  - **Bilingual / Dual-Language Export (`SRT`, `VTT`, styled `ASS`):** Export translation and original tracks together in either line order (`Translation on top` or `Original on top`) with automatic untranslated/identical cue fallback, per-track RTL/BiDi safety, and dual-style `[V4+ Styles]` ASS export (custom secondary color in BGR, size scaling, and `Stacked Bottom` or `Split Top & Bottom` placement with live preview).
  - **RTL / BiDi Safety:** `dir="auto"` + `unicode-bidi: isolate` textareas (zero letter-spacing so Arabic cursive glyphs never disconnect) and optional RLM (`U+200F`) export for mixed RTL/LTR lines.
  - **Light & Dark Mode + Installable PWA:** Eye-pleasing Light Mode and Dark Studio theme with zero-flash persistence, theme-aware SVG logo & adaptive browser-tab favicons, and an installable offline-ready PWA shell (`/manifest.json`, `/sw.js`).
- **Sync, Repair, SDH Cleaner & Dual-Subtitle Toolkit (`/tools`):**
  - Global time shift (`± ms`), FPS conversion (`23.976 / 24 / 25 / 29.97 / 30`), two-point linear drift sync, merge/split, linguistic pyramid line wrapping, smart ellipsis normalization (`...` → `…`), SDH annotation & tag cleaner, and dual-language subtitle merger.

## Quick Start

### Local Development

```bash
npm install
npm run dev
```

Open `http://localhost:3000`.

### Self-Hosting with Docker Compose

Copy `.env.example` to `.env` if you want to customize host ports, then launch:

```bash
cp .env.example .env
docker compose up -d --build
```

- `subtitle-studio` binds to `127.0.0.1:${APP_PORT:-3000}:3000` with `no-new-privileges:true`, a built-in `/api/health` check, and multi-arch (`linux/amd64`, `linux/arm64`) Alpine support — ready to run behind **Traefik**, **Pangolin**, **Caddy**, or **Nginx**.
- **Optional Self-Hosted LibreTranslate:** Start the bundled open-source MT container alongside Subtitle Studio with:

```bash
docker compose --profile libretranslate up -d --build
```

Then select **LibreTranslate** in BYOK Settings → Machine Translation and point it at your LibreTranslate URL (or `http://127.0.0.1:5000` locally).

### Standalone Docker

```bash
docker build -t subtitle-studio .
docker run -p 127.0.0.1:3000:3000 subtitle-studio
```

### Verification Commands

```bash
npx tsc --noEmit           # TypeScript type check
npm test                   # Vitest unit, security, chaos-mock & integration tests
npm run lint               # ESLint check
npm run build              # Production Next.js standalone build
npm run test:e2e           # Playwright real-browser Chromium E2E suite (run after build)
```

> First-time Playwright setup: run `npx playwright install chromium` once to download the headless Chromium binary.

## Architecture & Privacy

- **Hub-and-Spoke Canonical AST (`src/lib/subtitles/`):** Every parser decodes raw bytes into a single Canonical AST (`SubtitleDocument` / `SubtitleCue`), preserving unknown format metadata (`[V4+ Styles]`, VTT headers/blocks, TTML headers) in `rawMetadata`. All repair, sync, QC, and translation tools operate immutably on the AST, and all 12 serializers export directly from it.
- **100% Local-First Workspace:** Subtitle files, drafts, Show Bible glossaries, translation checkpoints, named snapshots, and profiles stay inside your browser (`IndexedDB` via Dexie + `localStorage`/`sessionStorage`). No files are uploaded to a Subtitle Studio server and there is no backend database.
- **BYOK Security & Zero-Logging MT Proxy:**
  - AI requests go directly from your browser via native `fetch()`. API keys stay in `sessionStorage` by default (wiped on tab close) or opt-in `localStorage`, are never logged, never put in URL query parameters (`x-goog-api-key` header for Gemini), and never exported inside `.subproj.json` backups or profiles.
  - `/api/mt-proxy` is strictly a **stateless, zero-logging, same-origin, allowlist-only CORS proxy** limited exclusively to official CORS-blocked MT endpoints (`api-free.deepl.com`, `api.deepl.com`, `api.cognitive.microsofttranslator.com`, `translation.googleapis.com`).
- **Local / CPU-Hosted Models (Ollama / LM Studio):** Choose **Custom OpenAI-Compatible** in BYOK Settings, set your Base URL (e.g., `http://localhost:11434/v1` or `http://127.0.0.1:1234/v1`), allow browser CORS (`OLLAMA_ORIGINS="*"`), and tune **Batch Size** (`5–10`) and **Request Timeout** (`120s–300s`).

## License

Released under the [MIT License](LICENSE). Contributions and forks are welcome!
