import { getVersion as tauriGetVersion } from "@tauri-apps/api/app";
import { isTauriRuntime } from "../tauriRuntime";

declare const __NATIVE_APP_VERSION__: string | undefined;

export const FALLBACK_NATIVE_APP_VERSION =
  typeof __NATIVE_APP_VERSION__ === "string" &&
  __NATIVE_APP_VERSION__.trim().length > 0
    ? __NATIVE_APP_VERSION__
    : "2.0.1";

export interface ThirdPartyNoticeEntry {
  id: string;
  name: string;
  license: string;
  category: "media" | "framework" | "library";
  platforms: string;
  summary: string;
  url: string;
  lgplDynamicLinkNotice?: string;
}

export const THIRD_PARTY_NOTICES: ReadonlyArray<ThirdPartyNoticeEntry> = [
  {
    id: "libvlc",
    name: "LibVLC / VLC for Android",
    license: "LGPL-2.1-or-later",
    category: "media",
    platforms: "Android",
    summary:
      "Optional MKV, AC3/DTS, and embedded subtitle playback backend dynamically linked on Android.",
    url: "https://code.videolan.org/videolan/vlc-android",
    lgplDynamicLinkNotice:
      "Dynamically linked shared libraries (libvlc.so / libvlcjni.so). Upstream source code is available from VideoLAN and may be replaced or relinked under LGPL-2.1-or-later.",
  },
  {
    id: "gstreamer",
    name: "GStreamer",
    license: "LGPL-2.1-or-later",
    category: "media",
    platforms: "Windows, Linux",
    summary:
      "Cross-platform multimedia pipeline dynamically loaded for desktop video playback.",
    url: "https://gitlab.freedesktop.org/gstreamer/gstreamer",
    lgplDynamicLinkNotice:
      "Dynamically linked at runtime. Complete corresponding source code is available from the GStreamer project and may be relinked under LGPL-2.1-or-later.",
  },
  {
    id: "media3",
    name: "AndroidX Media3 (ExoPlayer)",
    license: "Apache-2.0",
    category: "media",
    platforms: "Android",
    summary: "Default hardware-accelerated video playback engine on Android.",
    url: "https://github.com/androidx/media",
  },
  {
    id: "mpv",
    name: "mpv / libmpv",
    license: "GPL-2.0-or-later / LGPL-2.1-or-later",
    category: "media",
    platforms: "Linux (system library)",
    summary:
      "Optional user-installed system playback library dynamically loaded on Linux; not statically bundled.",
    url: "https://github.com/mpv-player/mpv",
  },
  {
    id: "tauri",
    name: "Tauri v2 & Official Plugins",
    license: "MIT OR Apache-2.0",
    category: "framework",
    platforms: "Windows, Linux, Android",
    summary:
      "Native application shell, file dialogs, sandboxed filesystem, and Rust-TLS HTTP transport.",
    url: "https://github.com/tauri-apps/tauri",
  },
  {
    id: "matroska-demuxer",
    name: "matroska-demuxer",
    license: "MIT OR Apache-2.0",
    category: "library",
    platforms: "All",
    summary: "Pure-Rust Matroska/MKV header and subtitle track demuxer.",
    url: "https://github.com/jannik4/matroska-demuxer",
  },
  {
    id: "flate2",
    name: "flate2 (rust_backend)",
    license: "MIT OR Apache-2.0",
    category: "library",
    platforms: "All",
    summary: "Pure-Rust zlib decompression for compressed MKV subtitle blocks.",
    url: "https://github.com/rust-lang/flate2-rs",
  },
  {
    id: "react",
    name: "React",
    license: "MIT",
    category: "framework",
    platforms: "All",
    summary: "Declarative user interface runtime.",
    url: "https://github.com/facebook/react",
  },
  {
    id: "tailwindcss",
    name: "Tailwind CSS",
    license: "MIT",
    category: "library",
    platforms: "All",
    summary: "Utility-first styling system for Dark & Light native themes.",
    url: "https://github.com/tailwindlabs/tailwindcss",
  },
  {
    id: "jszip",
    name: "JSZip",
    license: "MIT",
    category: "library",
    platforms: "All",
    summary: "In-memory ZIP packaging for batch subtitle format conversion.",
    url: "https://github.com/Stuk/jszip",
  },
  {
    id: "lucide",
    name: "Lucide Icons",
    license: "ISC",
    category: "library",
    platforms: "All",
    summary: "Crisp SVG icon set used across Watch, Studio, Convert, and Tools.",
    url: "https://github.com/lucide-icons/lucide",
  },
];

export interface GetAppVersionDeps {
  isTauri?: () => boolean;
  getTauriVersion?: () => Promise<string>;
}

/**
 * Returns the live Tauri app version when running inside the native shell,
 * falling back cleanly to the Vite build-time package version (`2.0.1`) in browser preview.
 */
export async function getAppVersion(
  deps: GetAppVersionDeps = {}
): Promise<string> {
  const inTauri = deps.isTauri ? deps.isTauri() : isTauriRuntime();
  if (!inTauri) {
    return FALLBACK_NATIVE_APP_VERSION;
  }

  try {
    const readVersion = deps.getTauriVersion ?? tauriGetVersion;
    const version = (await readVersion()).trim();
    return version || FALLBACK_NATIVE_APP_VERSION;
  } catch {
    return FALLBACK_NATIVE_APP_VERSION;
  }
}

export interface DiagnosticsSummaryInput {
  appVersion: string;
  platform: string;
  videoEngine: string;
  supportsFullscreen: boolean;
}

/**
 * Builds a privacy-safe, plain-text diagnostics summary suitable for bug reports.
 * Never includes API keys, file paths, or subtitle text.
 */
export function buildDiagnosticsSummary(
  input: DiagnosticsSummaryInput
): string {
  const safeVersion = input.appVersion.trim() || FALLBACK_NATIVE_APP_VERSION;
  const safePlatform = input.platform.trim() || "unknown";
  const safeEngine = input.videoEngine.trim() || "auto";
  const fullscreen = input.supportsFullscreen ? "supported" : "unavailable";

  return [
    `Subtitle Studio Native v${safeVersion}`,
    `Platform: ${safePlatform}`,
    `Video Engine: ${safeEngine}`,
    `Fullscreen: ${fullscreen}`,
    `Storage: Local-first (on-device)`,
  ].join("\n");
}
