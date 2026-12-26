# Third-Party Notices & Open Source Licenses

Subtitle Studio includes and dynamically links against open-source software components. This document provides attribution, license summaries, and LGPL relinking notices for components distributed with or used by Subtitle Studio Native (`v2.0.0`).

---

## Media Playback & LGPL Components

### LibVLC / VLC for Android
- **License:** GNU Lesser General Public License v2.1 or later (`LGPL-2.1-or-later`)
- **Usage:** Dynamically linked native playback backend option on Android (via `tauri-plugin-video` / `org.videolan.android:libvlc-all`).
- **Source Code:** <https://code.videolan.org/videolan/vlc> and <https://code.videolan.org/videolan/vlc-android>
- **LGPL Compliance Notice:** LibVLC is dynamically linked as shared libraries (`libvlc.so` / `libvlcjni.so`). Users may obtain the corresponding LibVLC source code from the upstream VideoLAN repositories above and replace or relink the LibVLC library in accordance with the terms of the LGPL v2.1+.

### GStreamer
- **License:** GNU Lesser General Public License v2.1 or later (`LGPL-2.1-or-later`)
- **Usage:** Dynamically linked multimedia playback framework on Windows and Linux desktop builds (via `tauri-plugin-video`).
- **Source Code:** <https://gitlab.freedesktop.org/gstreamer/gstreamer>
- **LGPL Compliance Notice:** GStreamer libraries are dynamically linked at runtime (system libraries on Linux; dynamically loaded MSVC runtime DLLs on Windows). Users may replace or relink GStreamer libraries and obtain complete corresponding source code from the official GStreamer project above under the LGPL v2.1+.

### AndroidX Media3 (ExoPlayer)
- **License:** Apache License 2.0 (`Apache-2.0`)
- **Usage:** Default hardware-accelerated video playback engine on Android.
- **Source Code:** <https://github.com/androidx/media>

### mpv / libmpv (Linux Optional System Backend)
- **License:** GNU General Public License v2.0 or later (`GPL-2.0-or-later`) / `LGPL-2.1-or-later` (depending on distribution build flags)
- **Usage:** Optional system-provided playback backend dynamically loaded on Linux when installed by the user's operating system; Subtitle Studio does not statically link or redistribute GPL-only `libmpv` binaries.
- **Source Code:** <https://github.com/mpv-player/mpv>

---

## Application Framework, Rust Crates & Frontend Libraries

| Component | License | Project / Upstream URL |
| --- | --- | --- |
| **Tauri v2** (`tauri`, `tauri-plugin-dialog`, `tauri-plugin-fs`, `tauri-plugin-http`) | `MIT` OR `Apache-2.0` | <https://github.com/tauri-apps/tauri> |
| **tauri-plugin-video** (`@get-air/video`, `@get-air/video-tauri`) | `MIT` OR `Apache-2.0` | <https://github.com/get-air/tauri-video-plugin> |
| **matroska-demuxer** | `MIT` OR `Apache-2.0` | <https://github.com/jannik4/matroska-demuxer> |
| **flate2** (pure-Rust `rust_backend`) | `MIT` OR `Apache-2.0` | <https://github.com/rust-lang/flate2-rs> |
| **React** & **React DOM** | `MIT` | <https://github.com/facebook/react> |
| **Tailwind CSS** | `MIT` | <https://github.com/tailwindlabs/tailwindcss> |
| **JSZip** | `MIT` OR `GPL-3.0-or-later` (used under `MIT`) | <https://github.com/Stuk/jszip> |
| **Lucide Icons** (`lucide-react`) | `ISC` | <https://github.com/lucide-icons/lucide> |
| **TanStack Virtual** (`@tanstack/react-virtual`) | `MIT` | <https://github.com/TanStack/virtual> |

---

## Full License Texts

- **LGPL-2.1:** <https://www.gnu.org/licenses/old-licenses/lgpl-2.1.html>
- **Apache-2.0:** <https://www.apache.org/licenses/LICENSE-2.0>
- **MIT:** <https://opensource.org/licenses/MIT>
- **ISC:** <https://opensource.org/licenses/ISC>
