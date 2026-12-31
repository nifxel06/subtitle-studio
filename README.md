# Subtitle Studio

[![CI](https://github.com/nifxel06/subtitle-studio/actions/workflows/native-ci.yml/badge.svg?branch=main)](https://github.com/nifxel06/subtitle-studio/actions/workflows/native-ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-38BDF8.svg)](LICENSE)
[![Live Web App](https://img.shields.io/badge/Live_Web-subtitlestudio.nifael06.site-34D399.svg)](https://subtitlestudio.nifael06.site)
[![Native Releases](https://img.shields.io/badge/Native_App-v2.0.1_Downloads-0EA5E9.svg)](https://github.com/nifxel06/subtitle-studio/releases/latest)

**Live Web App:** [https://subtitlestudio.nifael06.site](https://subtitlestudio.nifael06.site) · **Native App Downloads (Android, Windows, Linux):** [Latest GitHub Release](https://github.com/nifxel06/subtitle-studio/releases/latest)

A local-first **Subtitle Studio** for editing, converting, repairing, syncing, merging, and translating subtitles across **126 languages** — available as both a **Native Desktop & Android App (`v2.0.1`)** with built-in video playback + embedded MKV subtitle extraction, and a zero-upload **Browser Web App** (`subtitle files only`, self-hostable via Docker).

---

## Choose Your Edition

| Capability | Native App (`v2.0.1` — Android, Windows, Linux) | Web App (`subtitlestudio.nifael06.site`) |
|---|---|---|
| **Workspaces** | `Watch`, `Studio`, `Convert`, `Tools` | `Studio`, `Convert`, `Tools` |
| **Local Video Playback** | Hardware-accelerated **Media3 / LibVLC** (Android) & **GStreamer / mpv** (Desktop) with live cue sync, loop, fullscreen & touch gestures | Subtitle-file-only (zero video uploads) |
| **Embedded MKV Subtitles** | Pure-Rust MKV track inspector & 1-click **Extract to Studio / Extract & Translate** (`SRT`, `ASS`, `SSA`, `WebVTT`, zlib-compressed; works on Android SAF `content://` URIs) | External subtitle files only |
| **AI / Local AI / MT** | **Direct CORS-free HTTP** (`rustls`) for BYOK Cloud AI, Local AI (**Ollama**, **LM Studio**, **llama.cpp**), Direct Free MT, and Hybrid + Term Lock | Browser `fetch()` BYOK AI + stateless `/api/mt-proxy` for CORS-blocked MT |
| **Live Subtitle Styling** | Real-time `Aa` **Subtitle Appearance** drawer (font/CJK stacks, size, weight, 8-point outline/shadow, box opacity/radius, vertical offset, bilingual styling) | Export preview (16:9 / 9:16) |
| **Privacy & Persistence** | 100% on-device atomic storage (`app_data_dir()`), zero cloud accounts or telemetry | 100% in-browser (`IndexedDB` / `sessionStorage`), zero server DB |

---

## Native Desktop & Android App (`v2.0.1`)

Built with **Tauri v2**, **React**, **Tailwind CSS v4**, and the shared `@subtitle-studio/core` engine (`apps/native/`).

### Download Installers

Grab the latest verified binaries from [**GitHub Releases**](https://github.com/nifxel06/subtitle-studio/releases/latest) and check integrity against `SHA256SUMS.txt`:

- **Android (ARM64):** `Subtitle-Studio-v2.0.1-android-arm64.apk` (signed with a persistent release keystore for seamless in-place upgrades; supports Media3 & LibVLC)
- **Windows (x64):** `Subtitle-Studio-v2.0.1-windows-x64.msi` or `Subtitle-Studio-v2.0.1-windows-x64-setup.exe` (with `.srt`/`.vtt`/`.ass`/`.ssa`/`.mkv`/`.mp4` file associations)
- **Linux (x64):** `Subtitle-Studio-v2.0.1-linux-x64.AppImage` and `Subtitle-Studio-v2.0.1-linux-x64.deb`
- **Integrity & Compliance:** `SHA256SUMS.txt` and [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md)

### Automatic Android Updates (Obtainium)

1. Install [Obtainium](https://github.com/ImranR98/Obtainium) on your Android device.
2. Tap **Add App** and paste `https://github.com/nifxel06/subtitle-studio` as the **App Source URL**.
3. Optionally set the **APK filter regex** to `android-arm64\.apk$` so Obtainium always selects the ARM64 release APK cleanly.
4. All official releases are signed with the same persistent release keystore, so updates install in-place without losing your local settings, BYOK API keys, or glossaries. You can also check for updates manually anytime inside the app under **About & Licenses → Check for Updates**.

### Highlights

- **Watch Mode & Fullscreen Player:** Seamless playback with live editable subtitle overlay, touch gestures (double-tap ±10s seek, double-tap play/pause, left-half brightness & right-half volume swipe), wake-lock, and desktop/Android fullscreen.
- **Studio Workbench:** Rebalanced split-screen video preview (collapsible for subtitle-only focus), multi-file tabs (`+ Add Files`), virtualized inline editor, Split/Merge + 50-step Undo/Redo, Find & Replace (`Ctrl/Cmd+F`), atomic on-device Snapshots, full QC filtering + Auto-Repair + Smart Wrap, and 1-tap `Aa` Subtitle Appearance customization.
- **Pure-Rust MKV Extraction:** Inspect embedded subtitle tracks directly from multi-GB local MKV/WebM files on Desktop and Android without FFmpeg, with 1-click **Extract to Studio** or **Extract & Translate**.
- **CORS-Free Direct Translation:** Connect directly to **BYOK Cloud AI** (Gemini, OpenRouter, OpenAI, Anthropic, DeepSeek, Custom), **Local AI** (Ollama, LM Studio, llama.cpp), **Direct Free MT** (MyMemory), or **Hybrid + Term Lock**, complete with a live batch translation log and 15-cue A/B preview.
- **Convert & Tools Workspaces:** Full batch conversion across 12 formats with `.zip` export, plus Global Time Shift, FPS Conversion, Two-Point Drift Sync, SDH & Tag Cleaner, and Dual-Subtitle Merger.

See [`apps/native/README.md`](apps/native/README.md) for platform install notes, local Tauri development commands, and Android signing documentation, and [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) for **LGPL-2.1-or-later** attribution (LibVLC / GStreamer).

---

## Web App Features (`subtitlestudio.nifael06.site`)

The root Next.js Web app stays strictly **subtitle files only**, with zero server-side file storage, zero backend databases, and zero video/audio uploads:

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

---

## Quick Start

### Local Development

```bash
npm install

# Web app (Next.js)
npm run dev                # http://localhost:3000

# Native app browser preview (Vite)
npm run native:dev         # http://localhost:1420
```

### Self-Hosting the Web App with Docker Compose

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
npx tsc --noEmit           # Root Web TypeScript check
npm test                   # Vitest unit, security, chaos-mock & native bridge tests
npm run lint               # ESLint check
npm run build              # Production Next.js standalone build
npm run test:e2e           # Playwright real-browser Chromium E2E suite (run after build)
npm run native:typecheck   # Native app TypeScript check
npm run native:build       # Native app Vite production bundle
```

> First-time Playwright setup: run `npx playwright install chromium` once to download the headless Chromium binary.

## Architecture & Privacy

- **Root-Anchored Monorepo (`packages/core`, `apps/native`, root Next.js Web):** Shared pure-TypeScript subtitle AST, parsers, serializers, QC, glossary, and AI/MT pipelines live in `packages/core` (`@subtitle-studio/core`), consumed by both the root Next.js Web app and the Tauri v2 Native app (`apps/native`).
- **Hub-and-Spoke Canonical AST (`packages/core/src/subtitles/`):** Every parser decodes raw bytes into a single Canonical AST (`SubtitleDocument` / `SubtitleCue`), preserving unknown format metadata (`[V4+ Styles]`, VTT headers/blocks, TTML headers) in `rawMetadata`. All repair, sync, QC, and translation tools operate immutably on the AST, and all 12 serializers export directly from it.
- **100% Local-First Workspace:** Subtitle files, drafts, Show Bible glossaries, translation checkpoints, named snapshots, and profiles stay strictly on your device (`IndexedDB` / `sessionStorage` on Web; atomic JSON files in `app_data_dir()` on Native). No files are uploaded to a Subtitle Studio server and there is no backend database.
- **BYOK Security & Zero-Logging MT Proxy:**
  - AI requests go directly to your chosen provider via native `fetch()` (or `tauri-plugin-http` with `rustls` on Native). API keys are never logged, never put in URL query parameters (`x-goog-api-key` header for Gemini), and never exported inside `.subproj.json` backups or profiles.
  - On Web, `/api/mt-proxy` is strictly a **stateless, zero-logging, same-origin, allowlist-only CORS proxy** limited exclusively to official CORS-blocked MT endpoints (`api-free.deepl.com`, `api.deepl.com`, `api.cognitive.microsofttranslator.com`, `translation.googleapis.com`).
- **Local / CPU-Hosted Models (Ollama / LM Studio / llama.cpp):** On Native, connect directly with zero CORS setup; on Web, choose **Custom OpenAI-Compatible** in BYOK Settings, set your Base URL (e.g., `http://localhost:11434/v1` or `http://127.0.0.1:1234/v1`), allow browser CORS (`OLLAMA_ORIGINS="*"`), and tune **Batch Size** (`5–10`) and **Request Timeout** (`120s–300s`).

## License & Third-Party Notices

Released under the [MIT License](LICENSE). Native builds dynamically link against **LibVLC** (Android) and **GStreamer** (Windows/Linux) under `LGPL-2.1-or-later` — see [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) for full attribution and relinking information. Contributions and forks are welcome!
