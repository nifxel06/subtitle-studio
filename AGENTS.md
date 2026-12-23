# Subtitle Studio — Permanent Project Rules

- **Scope:** Subtitle-file-only web studio. Never add video upload, FFmpeg/WASM video processing, Whisper/audio transcription, or server-side databases in v1.
- **Architecture:** Hub-and-spoke Canonical AST in `src/lib/subtitles/`. All parsers decode raw `Uint8Array`/`ArrayBuffer` bytes (encoding detection -> UTF-8) into the Canonical AST; all repair/sync/clean/translation tools operate on the AST; all serializers export from the AST.
- **Fault Tolerance:** Parsers must quarantine malformed cues with warnings instead of crashing on messy real-world files. Preserve unknown format metadata (`[V4+ Styles]`, VTT headers, etc.) in `rawMetadata`.
- **BYOK Security:** AI requests go direct-from-browser via native `fetch()` (no heavy provider Node SDKs). Keys stay in session memory or opt-in local storage only — never log keys, never put keys in URLs/cookies/telemetry.
- **MT CORS Proxy Exception:** `/api/mt-proxy` is explicitly permitted solely as a **stateless, zero-logging, allowlist-only CORS proxy** for official Machine Translation endpoints that block direct browser CORS (`api-free.deepl.com`, `api.deepl.com`, `api.cognitive.microsofttranslator.com`, `translation.googleapis.com`). Still zero databases, zero server-side key storage, and zero logging of headers, keys, URLs, or request/response bodies.
- **XSS Safety:** Never use `dangerouslySetInnerHTML` on subtitle text, filenames, or AI output. Always render cue content as escaped text/structured tokens.
- **AI Pipeline:** Never send raw timestamps to an LLM. Mask inline formatting tags, send JSON batches with strict ID bijection validation, recursive bisection on batch failure, exponential backoff on 429/5xx, IndexedDB checkpointing, and per-cue `userEdited` lock protection.
- **Verification Rule:** After every code change, run `npx tsc --noEmit`, `npm test`, and `npm run build` and fix all errors before reporting done.
