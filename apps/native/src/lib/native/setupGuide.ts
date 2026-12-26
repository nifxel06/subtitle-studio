import { MT_PROVIDER_META, PROVIDER_DEFAULTS } from "@subtitle-studio/core/ai";
import type { NativeDeviceSettings } from "./nativeProfileAdapter";
import type { VideoEnginePreference } from "./playerAdapter";
import { DEFAULT_OLLAMA_BASE_URL, normalizeOllamaBaseUrl } from "./nativeHttp";

export type SetupGuideTab = "quickstart" | "translation" | "video-mkv" | "controls";

export type DevicePlatformKind = "android" | "linux" | "windows" | "web";

export type ControlsGuideMode = "touch" | "keyboard";

export type ProviderGuideKind = "ollama" | "byok" | "mt" | "hybrid";

export interface PlatformVideoEngineInfo {
  id: VideoEnginePreference;
  name: string;
  badge: string;
  summary: string;
  bestFor: string;
}

export interface ProviderGuideStep {
  title: string;
  detail: string;
}

export interface ProviderGuideInfo {
  id: ProviderGuideKind;
  title: string;
  badge: string;
  summary: string;
  steps: ProviderGuideStep[];
  tip?: string;
}

export interface SetupReadinessItem {
  id: "video" | "translation" | "glossary";
  label: string;
  ready: boolean;
  detail: string;
}

export interface SetupReadinessInput {
  settings: NativeDeviceSettings;
  glossaryTermCount: number;
  videoEnginePreference?: VideoEnginePreference;
  theme?: "light" | "dark" | "system";
}

export interface SetupReadinessSummary {
  videoReady: boolean;
  translationReady: boolean;
  translationSummary: string;
  activeEngineLabel: string;
  glossaryCount: number;
  hasCompletedSetup: boolean;
  preferredStartMode: "watch" | "studio";
  defaultSourceLang: string;
  defaultTargetLang: string;
  theme: "light" | "dark" | "system";
  items: SetupReadinessItem[];
}

export const DEFAULT_SOURCE_LANG = "en";
export const DEFAULT_TARGET_LANG = "ms";
export const DEFAULT_START_MODE: "watch" | "studio" = "studio";

/**
 * Normalize a Tauri/display platform string into our UI-friendly platform enum.
 */
export function detectDevicePlatform(
  platformHint?: string | null,
  userAgent?: string
): DevicePlatformKind {
  const hint = (platformHint ?? "").trim().toLowerCase();
  if (hint === "android") return "android";
  if (hint === "windows" || hint === "win32") return "windows";
  if (hint === "linux") return "linux";

  const ua = (
    userAgent ??
    (typeof navigator !== "undefined" ? navigator.userAgent : "")
  ).toLowerCase();
  if (ua.includes("android")) return "android";
  if (hint === "browser" || hint === "web") return "web";
  if (ua.includes("windows")) return "windows";
  if (ua.includes("linux")) return "linux";
  return "web";
}

/**
 * Default controls cheat-sheet mode per platform:
 * Android defaults to Touch Gestures (with toggle to Keyboard for tablets),
 * while Desktop defaults to Keyboard Shortcuts.
 */
export function getDefaultControlsTab(
  platform: DevicePlatformKind
): ControlsGuideMode {
  return platform === "android" ? "touch" : "keyboard";
}

/**
 * Platform-filtered video playback engine descriptions.
 * Never shows Linux/Windows engines on Android or Android engines on Desktop.
 */
export function getPlatformVideoEngines(
  platform: DevicePlatformKind
): PlatformVideoEngineInfo[] {
  if (platform === "android") {
    return [
      {
        id: "media3",
        name: "Media3 (Default)",
        badge: "Recommended",
        summary:
          "Android's built-in hardware-accelerated player with smooth seeking and low battery use.",
        bestFor: "MP4, WebM, HLS streams, and standard H.264 / HEVC videos.",
      },
      {
        id: "libvlc",
        name: "LibVLC",
        badge: "MKV & Multi-Audio",
        summary:
          "Broad container and audio decoder support when a file has no audio or won't decode in Media3.",
        bestFor: "MKV files with AC3 / DTS audio, anime ASS tracks, or older codecs.",
      },
    ];
  }

  if (platform === "linux") {
    return [
      {
        id: "gstreamer",
        name: "GStreamer (Default)",
        badge: "Recommended",
        summary:
          "Native Linux multimedia pipeline integrated cleanly with desktop hardware acceleration.",
        bestFor: "Everyday MP4, MKV, and WebM playback on Linux desktops.",
      },
      {
        id: "mpv",
        name: "mpv",
        badge: "Power Playback",
        summary:
          "Lightweight, high-precision player ideal for complex anime MKV files and exotic audio codecs.",
        bestFor: "MKV with softsubs, 10-bit HEVC, and frame-accurate seeking.",
      },
    ];
  }

  if (platform === "windows") {
    return [
      {
        id: "gstreamer",
        name: "GStreamer (Default)",
        badge: "Recommended",
        summary:
          "Native hardware-accelerated Windows video pipeline with multi-track audio and MKV support.",
        bestFor: "MKV, MP4, MOV, and network streams on Windows.",
      },
    ];
  }

  return [
    {
      id: "auto",
      name: "Browser Player (Preview)",
      badge: "Preview",
      summary: "Uses standard HTML5 video playback when previewing outside the native app.",
      bestFor: "MP4 and WebM files during browser preview.",
    },
  ];
}

/**
 * Concise, plain-English setup walkthroughs for each translation engine.
 */
export function getProviderGuideSteps(
  provider: ProviderGuideKind
): ProviderGuideInfo {
  switch (provider) {
    case "ollama":
      return {
        id: "ollama",
        title: "Local AI (Ollama, LM Studio, llama.cpp & Self-Hosted)",
        badge: "Free & Private",
        summary:
          "Connect any OpenAI-compatible local AI server on your PC, home server, or Android device with zero API bills.",
        steps: [
          {
            title: "Run a Local AI server on PC or Android",
            detail:
              "Works with Ollama (:11434), LM Studio (:1234), llama.cpp llama-server (:8080), Jan / LocalAI (:1337), vLLM (:8000), or on-device Android via Termux (ollama / llama-server).",
          },
          {
            title: "Pick a preset or paste your server URL",
            detail:
              "Use 127.0.0.1 on the same device, your PC's Wi-Fi LAN IP (e.g. http://192.168.1.50:1234) from Android, or your HTTPS server URL with an optional Bearer token.",
          },
          {
            title: "Fetch models & start translating",
            detail:
              "Tap Fetch Models to auto-discover models via /api/tags or /v1/models and pick your installed model (e.g. qwen3:14b or gemma3:12b).",
          },
        ],
        tip: "On Android, you can run llama.cpp or Ollama directly inside Termux on 127.0.0.1:8080 / :11434, or connect over Wi-Fi to LM Studio / Ollama on your computer.",
      };

    case "byok":
      return {
        id: "byok",
        title: "BYOK AI (Bring Your Own Key)",
        badge: "Recommended",
        summary:
          "Connect Gemini, OpenRouter, OpenAI, Anthropic, or DeepSeek directly from your device. Keys stay strictly local.",
        steps: [
          {
            title: "Pick a provider",
            detail:
              "OpenRouter gives access to many models with one key; Gemini offers fast, affordable subtitle translation.",
          },
          {
            title: "Paste your API key locally",
            detail:
              "Your key is saved only on this device and sent directly to the provider — never through any third-party proxy.",
          },
          {
            title: "Set a provider spend cap",
            detail:
              "We recommend enabling a monthly spending limit in your provider's dashboard (e.g. $5) for peace of mind.",
          },
        ],
        tip: "Tap Test Connection before translating a full movie to verify your key and model name in one second.",
      };

    case "mt":
      return {
        id: "mt",
        title: "Direct Machine Translation",
        badge: "Instant Setup",
        summary:
          "Fast line-by-line translation using MyMemory (free, up to 50,000 chars/day with optional email) or your own DeepL / Google / Azure / LibreTranslate key.",
        steps: [
          {
            title: "Zero-setup mode with MyMemory",
            detail:
              "Select Direct MT → MyMemory to start immediately (~5,000 chars/day anonymous). Add your email address in the optional field to boost the free quota to ~50,000 chars/day.",
          },
          {
            title: "Optional pro MT keys",
            detail:
              "Switch to DeepL, Google Cloud Translate, or Azure Translator anytime by pasting your key for higher daily limits.",
          },
          {
            title: "Review & edit live",
            detail:
              "Preview translated lines directly on top of your video and lock any hand-edited lines.",
          },
        ],
        tip: "Adding a valid email for MyMemory sends the standard `de` parameter so full 24-minute anime episodes fit comfortably inside the free daily limit.",
      };

    case "hybrid":
      return {
        id: "hybrid",
        title: "Hybrid + Glossary Term Lock",
        badge: "Best Accuracy",
        summary:
          "Creates a fast Machine Translation draft first, then uses AI to polish phrasing, timing length, and character names.",
        steps: [
          {
            title: "Add recurring names in Glossary",
            detail:
              "Open More (⋯) → Glossary to lock character names, places, or anime terminology so every episode stays consistent.",
          },
          {
            title: "Configure both MT and AI",
            detail:
              "Select Hybrid in the Translate tab to pair a fast MT draft with your AI provider.",
          },
          {
            title: "Choose All Cues or QC Flagged Only",
            detail:
              "Polish every line for natural dialogue, or polish only QC-flagged lines to save time and tokens.",
          },
        ],
        tip: "Any cue you manually edit is automatically locked so future translation runs never overwrite your work.",
      };
  }
}

/**
 * Determine whether a returning user should skip the First-Launch Quick Setup Wizard.
 * - Explicit `hasCompletedSetup: true` -> true
 * - Explicit `hasCompletedSetup: false` -> false
 * - Undefined (existing user upgrading from M1–M4) -> true if they already saved an API key,
 *   configured a custom Ollama URL, or added glossary terms on disk.
 */
export function shouldAutoCompleteReturningUser(
  settings: NativeDeviceSettings,
  glossaryTermCount: number
): boolean {
  if (settings.hasCompletedSetup === true) return true;
  if (settings.hasCompletedSetup === false) return false;

  const hasAiKey = Boolean(settings.aiConfig?.apiKey?.trim());
  const hasMtKey = Boolean(settings.mtConfig?.apiKey?.trim());
  const normalizedOllama = settings.ollamaBaseUrl?.trim()
    ? normalizeOllamaBaseUrl(settings.ollamaBaseUrl)
    : "";
  const hasCustomOllama =
    Boolean(normalizedOllama) && normalizedOllama !== DEFAULT_OLLAMA_BASE_URL;
  const hasGlossaryTerms = glossaryTermCount > 0;

  return hasAiKey || hasMtKey || hasCustomOllama || hasGlossaryTerms;
}

/**
 * Evaluate current native app settings and produce a human-friendly readiness summary
 * for the Setup Guide left rail and Quick Start checklist.
 */
export function evaluateSetupReadiness(
  input: SetupReadinessInput
): SetupReadinessSummary {
  const { settings, glossaryTermCount } = input;
  const mode = settings.engineMode ?? "ai";
  const preferredStartMode = settings.preferredStartMode ?? DEFAULT_START_MODE;
  const defaultSourceLang =
    settings.defaultSourceLang ?? settings.sourceLang ?? DEFAULT_SOURCE_LANG;
  const defaultTargetLang =
    settings.defaultTargetLang ?? settings.targetLang ?? DEFAULT_TARGET_LANG;
  const theme = input.theme ?? settings.theme ?? "dark";
  const hasCompletedSetup = shouldAutoCompleteReturningUser(
    settings,
    glossaryTermCount
  );

  let translationReady = false;
  let translationSummary = "Not configured yet";
  let activeEngineLabel = "BYOK AI";

  if (mode === "mt") {
    const mtProvider = settings.mtConfig?.provider ?? "mymemory";
    const meta = MT_PROVIDER_META[mtProvider];
    activeEngineLabel = meta?.label ?? "Direct MT";
    const needsKey = Boolean(meta?.requiresKey);
    const hasKey = Boolean(settings.mtConfig?.apiKey?.trim());
    const hasEmail = Boolean(settings.mtConfig?.email?.trim());
    translationReady = !needsKey || hasKey;
    translationSummary = translationReady
      ? mtProvider === "mymemory"
        ? `${activeEngineLabel} ready (${hasEmail ? "50k/day email set" : "5k/day — add email for 50k"})`
        : `${activeEngineLabel} ready${needsKey ? " (API key saved)" : " (no key required)"}`
      : `${activeEngineLabel} needs an API key`;
  } else if (mode === "ollama") {
    const rawUrl = settings.ollamaBaseUrl?.trim() ?? "";
    const normalizedUrl = rawUrl ? normalizeOllamaBaseUrl(rawUrl) : "";
    const model = settings.ollamaModel?.trim() || "";
    activeEngineLabel = "Local AI";
    const hasEndpoint = Boolean(normalizedUrl);
    translationReady = hasEndpoint && Boolean(model);
    if (translationReady) {
      translationSummary = `${model} @ ${normalizedUrl.replace(/^https?:\/\//, "")}`;
    } else if (hasEndpoint) {
      translationSummary = `Server set (${normalizedUrl.replace(/^https?:\/\//, "")}) — pick a model`;
    } else {
      translationSummary = "Set your Local AI server URL & fetch models";
    }
  } else if (mode === "ai") {
    const provider = settings.aiConfig?.provider ?? "openrouter";
    const hasKey = Boolean(settings.aiConfig?.apiKey?.trim());
    const model =
      settings.aiConfig?.model?.trim() ||
      PROVIDER_DEFAULTS[provider]?.defaultModel ||
      "model";
    activeEngineLabel = `BYOK AI (${provider})`;
    translationReady =
      provider === "custom" ? Boolean(settings.aiConfig?.baseUrl?.trim()) : hasKey;
    translationSummary = translationReady
      ? `${provider} · ${model}`
      : `Add your ${provider} API key`;
  } else {
    // hybrid
    const provider = settings.aiConfig?.provider ?? "openrouter";
    const hasAiKey =
      provider === "custom"
        ? Boolean(settings.aiConfig?.baseUrl?.trim())
        : Boolean(settings.aiConfig?.apiKey?.trim());
    const mtProvider = settings.mtConfig?.provider ?? "mymemory";
    const mtMeta = MT_PROVIDER_META[mtProvider];
    const mtReady =
      !mtMeta?.requiresKey || Boolean(settings.mtConfig?.apiKey?.trim());
    activeEngineLabel = "Hybrid (MT + AI)";
    translationReady = hasAiKey && mtReady;
    translationSummary = translationReady
      ? `${mtMeta?.label ?? mtProvider} + ${provider} polish`
      : "Finish configuring MT + AI credentials";
  }

  const enginePref =
    input.videoEnginePreference ?? settings.videoEnginePreference ?? "auto";
  const videoEngineText =
    enginePref === "auto"
      ? "Auto (recommended)"
      : enginePref === "libvlc"
        ? "LibVLC"
        : enginePref === "media3"
          ? "Media3"
          : enginePref === "gstreamer"
            ? "GStreamer"
            : "mpv";

  const items: SetupReadinessItem[] = [
    {
      id: "video",
      label: "Video Engine",
      ready: true,
      detail: videoEngineText,
    },
    {
      id: "translation",
      label: "Translation Engine",
      ready: translationReady,
      detail: translationSummary,
    },
    {
      id: "glossary",
      label: "Glossary Term Lock",
      ready: glossaryTermCount > 0,
      detail:
        glossaryTermCount > 0
          ? `${glossaryTermCount} locked term${glossaryTermCount === 1 ? "" : "s"}`
          : "Optional — add character names anytime",
    },
  ];

  return {
    videoReady: true,
    translationReady,
    translationSummary,
    activeEngineLabel,
    glossaryCount: glossaryTermCount,
    hasCompletedSetup,
    preferredStartMode,
    defaultSourceLang,
    defaultTargetLang,
    theme,
    items,
  };
}
