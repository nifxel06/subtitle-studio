# Subtitle Studio Native (`v2.0.1`)

Local-first, cross-platform native video player and AI subtitle workbench built with **Tauri v2**, **React**, **Tailwind CSS v4**, and `@subtitle-studio/core` for **Android (ARM64)**, **Windows (x64)**, and **Linux (x64)**.

---

## Features Overview

- **Watch Mode & Fullscreen Player:** Hardware-accelerated playback via **Media3** / **LibVLC** (Android) and **GStreamer** / **mpv** (Desktop) with touch gestures (double-tap ±10s seek, double-tap Play/Pause, left-half Brightness swipe, right-half Volume swipe), wake-lock, and desktop/Android fullscreen.
- **Studio Workbench:** Multi-file tabs (`+ Add Files`), virtualized inline editor, Split/Merge + 50-step Undo/Redo, Find & Replace (`Ctrl/Cmd+F`), atomic on-device Snapshots, full QC filtering + Auto-Repair + Smart Wrap, and an optional collapsible video preview pane for subtitle-only focus.
- **Pure-Rust MKV Track Extraction:** Inspect embedded MKV subtitle tracks (`SRT`, `ASS`, `SSA`, `WebVTT`, zlib-compressed blocks) directly on desktop and Android SAF `content://` URIs without FFmpeg, with 1-click **Extract to Studio** and **Extract & Translate**.
- **CORS-Free Direct AI, Local AI & MT Translation:** Connect directly to **BYOK Cloud AI** (Gemini, OpenRouter, OpenAI, Anthropic), **Local AI** (Ollama, LM Studio, llama.cpp), **Direct Free MT** (MyMemory), or **Hybrid + Glossary Term Lock**, with a live batch translation log and 15-cue A/B preview.
- **Live Subtitle Appearance Settings:** Real-time font family (including CJK stacks), size, weight, 8-point outline/shadow edges, box opacity/radius/padding, vertical offset, alignment, and bilingual secondary styling with 4 presets.
- **Convert & Tools Workspaces:** Batch format conversion across 12 subtitle formats with ZIP export, plus Global Time Shift, FPS Conversion, Two-Point Drift Sync, SDH & Tag Cleaner, and Dual-Subtitle Merger.
- **Privacy-First:** Zero cloud accounts, zero telemetry — all projects, snapshots, glossaries, and API keys stay strictly on your device.

---

## Download & Installation

Grab the latest installers from **GitHub Releases** and verify integrity against `SHA256SUMS.txt`.

### Android (ARM64)
1. Download `Subtitle-Studio-v2.0.1-android-arm64.apk`.
2. On your phone or tablet, allow **Install unknown apps** for your browser or file manager when prompted.
3. Tap the APK to install. All official releases are signed with the same persistent release keystore so future updates install directly over existing installs without losing local projects or settings.
4. For MKV files with AC3/DTS audio or complex tracks, switch the player engine to **LibVLC** under **Player Settings (⚙)**.

#### Automatic Android Updates (Obtainium)
1. Install [Obtainium](https://github.com/ImranR98/Obtainium) on Android.
2. Tap **Add App** and paste `https://github.com/nifxel06/subtitle-studio` as the **App Source URL**.
3. Optionally set the **APK filter regex** to `android-arm64\.apk$` so Obtainium selects the ARM64 release APK cleanly.
4. Releases use a persistent signing key, so updates install in-place without losing local settings, keys, or glossaries. (You can also check manually anytime in-app via **About & Licenses → Check for Updates**.)

### Windows (x64)
1. Download `Subtitle-Studio-v2.0.1-windows-x64.msi` or `Subtitle-Studio-v2.0.1-windows-x64-setup.exe`.
2. Because community open-source builds are not EV code-signed, Windows SmartScreen may show *"Windows protected your PC"*. Click **More info → Run anyway** after verifying the file hash against `SHA256SUMS.txt`.
3. Double-clicking `.srt`, `.vtt`, `.ass`, `.ssa`, `.mkv`, or `.mp4` files can open them directly in Subtitle Studio via registered desktop file associations.

### Linux (x64)
- **Debian / Ubuntu (`.deb`):**
  ```bash
  sudo apt install ./Subtitle-Studio-v2.0.1-linux-x64.deb
  ```
- **AppImage (`.AppImage`):**
  ```bash
  chmod +x Subtitle-Studio-v2.0.1-linux-x64.AppImage
  ./Subtitle-Studio-v2.0.1-linux-x64.AppImage
  ```

---

## Android Release Signing Secret Checklist (Maintainers)

Tagged GitHub Releases (`v*`) strictly require a persistent Android release keystore configured in **GitHub Repository → Settings → Secrets and variables → Actions**:

1. Generate a keystore once locally (NEVER commit `.jks`, `.keystore`, `.b64`, or `keystore.properties` — all are blocked by `.gitignore`):
   ```bash
   keytool -genkeypair -v \
     -keystore subtitle-studio-release.jks \
     -storetype PKCS12 \
     -alias subtitle-studio \
     -keyalg RSA -keysize 4096 -validity 10000
   ```
2. Base64-encode the keystore cleanly without line wraps:
   ```bash
   base64 -w 0 subtitle-studio-release.jks
   ```
3. Add these 4 repository secrets:
   - `ANDROID_KEYSTORE_BASE64` — single-line base64 string from step 2
   - `ANDROID_KEYSTORE_PASSWORD` — keystore password
   - `ANDROID_KEY_ALIAS` — key alias (e.g. `subtitle-studio`)
   - `ANDROID_KEY_PASSWORD` — key password
4. Back up `subtitle-studio-release.jks` and passwords in a secure offline password manager. Losing the keystore breaks in-place Android upgrades.

To sign an APK locally using the same script as CI:
```bash
ANDROID_KEYSTORE_BASE64="..." \
ANDROID_KEYSTORE_PASSWORD="..." \
ANDROID_KEY_ALIAS="subtitle-studio" \
ANDROID_KEY_PASSWORD="..." \
./scripts/sign-android-apk.sh path/to/app-release-unsigned.apk path/to/Subtitle-Studio-signed.apk
```

---

## Local Development Commands

Run from the repository root:

```bash
# Browser preview dev server (Vite)
npm run native:dev

# TypeScript check & production frontend bundle
npm run native:typecheck
npm run native:build

# Desktop Tauri dev / build (requires Rust + Linux webkit2gtk/GStreamer or Windows MSVC/GStreamer)
npm --workspace=@subtitle-studio/native run tauri -- dev
npm --workspace=@subtitle-studio/native run tauri -- build

# Android local init & branded launcher icon sync (required before tauri android build)
npm --workspace=@subtitle-studio/native run tauri -- android init --ci
bash scripts/sync-android-icons.sh

# Run all unit tests (root Web + packages/core + apps/native)
npm test
```

---

## Open Source & LGPL Notices

Subtitle Studio dynamically links against **LibVLC** (Android) and **GStreamer** (Windows/Linux) under `LGPL-2.1-or-later`. See [THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md) or open **About & Licenses** inside the app for full attribution and relinking information.
