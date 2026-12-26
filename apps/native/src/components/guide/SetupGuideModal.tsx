import { useEffect, useState } from "react";
import {
  PROVIDER_DEFAULTS,
  buildDefaultMtConfig,
  type ProviderConfig,
} from "@subtitle-studio/core/ai";
import {
  BookOpen,
  CheckCircle2,
  Circle,
  Cpu,
  Download,
  Film,
  Hand,
  HelpCircle,
  Keyboard,
  Languages,
  Loader2,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Subtitles,
  Sun,
  Volume2,
  Wrench,
  X,
} from "lucide-react";
import {
  DEFAULT_OLLAMA_BASE_URL,
  buildOllamaOpenAiBaseUrl,
  fetchLocalAiModels,
  getDefaultControlsTab,
  getPlatformVideoEngines,
  getProviderGuideSteps,
  testMtDirect,
  testProviderDirect,
  type ControlsGuideMode,
  type DevicePlatformKind,
  type NativeDeviceSettings,
  type ProviderGuideKind,
  type SetupGuideTab,
  type SetupReadinessSummary,
} from "../../lib/native";

export interface SetupGuideModalProps {
  open: boolean;
  initialTab: SetupGuideTab;
  platform: DevicePlatformKind;
  settings: NativeDeviceSettings;
  readiness: SetupReadinessSummary;
  hasLoadedVideo: boolean;
  canInspectMkv: boolean;
  mkvTrackCount: number;
  onClose: () => void;
  onOpenVideo: () => void;
  onOpenTranslateTab: () => void;
  onOpenMkvTracks: () => void;
  onReplayOnboarding: () => void;
}

const GUIDE_TABS: ReadonlyArray<{
  id: SetupGuideTab;
  label: string;
  shortLabel: string;
  icon: typeof BookOpen;
}> = [
  {
    id: "quickstart",
    label: "Quick Start",
    shortLabel: "Quick Start",
    icon: BookOpen,
  },
  {
    id: "translation",
    label: "Translation Setup",
    shortLabel: "Translation",
    icon: Sparkles,
  },
  {
    id: "video-mkv",
    label: "Video & MKV",
    shortLabel: "Video & MKV",
    icon: Film,
  },
  {
    id: "controls",
    label: "Controls & Tips",
    shortLabel: "Controls",
    icon: Keyboard,
  },
];

const PROVIDER_TABS: readonly ProviderGuideKind[] = [
  "byok",
  "ollama",
  "mt",
  "hybrid",
];

const KEYBOARD_SHORTCUTS: readonly { keys: string; action: string }[] = [
  { keys: "Space", action: "Play / Pause video" },
  { keys: "F", action: "Toggle Fullscreen" },
  { keys: "Esc", action: "Exit Fullscreen / Close dialog" },
  { keys: "E", action: "Switch Watch ↔ Studio mode" },
  { keys: "L", action: "Toggle Loop Active Cue" },
  { keys: "M", action: "Mute / Unmute audio" },
  { keys: "← / →", action: "Seek back / forward 5 seconds" },
  { keys: "Shift + ← / →", action: "Fine seek nudge ±0.5s" },
  { keys: "↑ / ↓", action: "Adjust volume ±5%" },
  { keys: "Ctrl / ⌘ + F", action: "Find & Replace in Studio" },
  { keys: "Ctrl / ⌘ + Z", action: "Undo subtitle edit" },
  { keys: "Ctrl / ⌘ + Shift + Z", action: "Redo subtitle edit" },
];

export function SetupGuideModal({
  open,
  initialTab,
  platform,
  settings,
  readiness,
  hasLoadedVideo,
  canInspectMkv,
  mkvTrackCount,
  onClose,
  onOpenVideo,
  onOpenTranslateTab,
  onOpenMkvTracks,
  onReplayOnboarding,
}: SetupGuideModalProps) {
  const [activeTab, setActiveTab] = useState<SetupGuideTab>(initialTab);
  const [activeProviderGuide, setActiveProviderGuide] =
    useState<ProviderGuideKind>("byok");
  const [controlsView, setControlsView] = useState<ControlsGuideMode>(() =>
    getDefaultControlsTab(platform)
  );
  const [testingConnection, setTestingConnection] = useState(false);
  const [connectionFeedback, setConnectionFeedback] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  // Sync deep-link initialTab & platform defaults whenever opened
  const [syncKey, setSyncKey] = useState(`${open}:${initialTab}`);
  const nextSyncKey = `${open}:${initialTab}`;
  if (syncKey !== nextSyncKey) {
    setSyncKey(nextSyncKey);
    if (open) {
      setActiveTab(initialTab);
      setControlsView(getDefaultControlsTab(platform));
      setConnectionFeedback(null);
      const mode = settings.engineMode ?? "ai";
      setActiveProviderGuide(
        mode === "ollama"
          ? "ollama"
          : mode === "mt"
            ? "mt"
            : mode === "hybrid"
              ? "hybrid"
              : "byok"
      );
    }
  }

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const platformEngines = getPlatformVideoEngines(platform);
  const activeGuideInfo = getProviderGuideSteps(activeProviderGuide);

  const handleTestActiveConnection = async () => {
    setTestingConnection(true);
    setConnectionFeedback(null);

    try {
      const mode = settings.engineMode ?? "ai";
      if (mode === "ollama") {
        const res = await fetchLocalAiModels(
          settings.ollamaBaseUrl ?? DEFAULT_OLLAMA_BASE_URL,
          { apiKey: settings.localAiApiKey?.trim() || undefined }
        );
        setConnectionFeedback({
          ok: res.ok,
          message: res.ok
            ? `Connected to ${res.baseUrl} (${res.latencyMs}ms) — ${res.models.length} model${res.models.length === 1 ? "" : "s"} available.`
            : res.error ?? "Local AI server unreachable.",
        });
      } else if (mode === "mt") {
        const mtCfg = {
          ...buildDefaultMtConfig(settings.mtConfig?.provider ?? "mymemory"),
          ...settings.mtConfig,
          useProxy: false,
        };
        const res = await testMtDirect(
          mtCfg,
          readiness.defaultSourceLang,
          readiness.defaultTargetLang
        );
        setConnectionFeedback({
          ok: res.ok,
          message: res.ok
            ? `${res.message} (${res.latencyMs}ms)`
            : res.message,
        });
      } else {
        const prov = settings.aiConfig?.provider ?? "openrouter";
        const defaults = PROVIDER_DEFAULTS[prov];
        const aiCfg: ProviderConfig = {
          provider: prov,
          apiKey: settings.aiConfig?.apiKey?.trim() ?? "",
          model: settings.aiConfig?.model?.trim() || defaults.defaultModel,
          baseUrl:
            prov === "custom" && !settings.aiConfig?.baseUrl
              ? buildOllamaOpenAiBaseUrl(
                  settings.ollamaBaseUrl ?? DEFAULT_OLLAMA_BASE_URL
                )
              : settings.aiConfig?.baseUrl?.trim() || defaults.defaultBaseUrl,
          speedPreset: "balanced",
          maxSpendUsd: 5,
          batchSize: 20,
        };
        const res = await testProviderDirect(aiCfg);
        setConnectionFeedback({
          ok: res.ok,
          message: res.ok
            ? `${res.message} (${res.latencyMs}ms)`
            : res.message,
        });
      }
    } finally {
      setTestingConnection(false);
    }
  };

  return (
    <div
      data-air-video-controls=""
      data-gesture-ignore="true"
      role="dialog"
      aria-modal="true"
      aria-labelledby="setup-guide-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 p-0 backdrop-blur-xs md:items-center md:p-4"
    >
      <div className="flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white shadow-2xl md:h-[min(86dvh,680px)] md:max-w-4xl md:rounded-2xl dark:border-white/10 dark:bg-[#111827]">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 md:px-5 dark:border-white/8">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-sky-500/12 text-sky-600 dark:text-sky-400">
              <HelpCircle className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="setup-guide-modal-title"
                className="truncate text-sm font-semibold text-slate-900 dark:text-white"
              >
                Setup Guide
              </h2>
              <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                Everything you need for video playback, MKV subtitles &amp;
                translation
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Setup Guide"
            className="native-touch-target inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Portrait Phone Horizontal Tab Pills (< md) */}
        <div
          role="tablist"
          aria-label="Setup guide sections"
          className="flex shrink-0 flex-nowrap items-center gap-1.5 overflow-x-auto border-b border-slate-200 bg-slate-50/80 px-3 py-2 no-scrollbar md:hidden dark:border-white/8 dark:bg-[#0B101B]"
        >
          {GUIDE_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition ${
                  active
                    ? "bg-sky-600 text-white shadow-xs"
                    : "bg-white text-slate-600 hover:bg-slate-100 dark:bg-[#182235] dark:text-slate-300"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {tab.shortLabel}
              </button>
            );
          })}
        </div>

        {/* Body: 2-Column on Landscape Tablet / Desktop (>= md), Single Scroll Pane on Portrait Phone */}
        <div className="flex min-h-0 flex-1 overflow-hidden">
          {/* Desktop / Landscape Tablet Left Rail */}
          <aside className="hidden w-60 shrink-0 flex-col justify-between border-r border-slate-200 bg-slate-50/70 p-3 md:flex dark:border-white/8 dark:bg-[#0B101B]/70">
            <nav
              role="tablist"
              aria-label="Setup guide sections"
              className="space-y-1"
            >
              {GUIDE_TABS.map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setActiveTab(tab.id)}
                    className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-xs font-medium transition ${
                      active
                        ? "bg-white text-sky-700 shadow-xs ring-1 ring-slate-200 dark:bg-[#182235] dark:text-sky-300 dark:ring-white/10"
                        : "text-slate-600 hover:bg-white/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/5 dark:hover:text-slate-200"
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </nav>

            {/* Compact Live Readiness Card */}
            <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-white/8 dark:bg-[#111827]">
              <p className="text-[11px] font-semibold text-slate-800 dark:text-slate-200">
                Setup Readiness
              </p>
              <ul className="mt-2 space-y-2">
                {readiness.items.map((item) => (
                  <li key={item.id} className="flex items-start gap-2">
                    {item.ready ? (
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
                    ) : (
                      <Circle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-300 dark:text-slate-600" />
                    )}
                    <div className="min-w-0">
                      <p className="text-[11px] font-medium text-slate-700 dark:text-slate-200">
                        {item.label}
                      </p>
                      <p className="truncate text-[10px] text-slate-500 dark:text-slate-400">
                        {item.detail}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </aside>

          {/* Main Tab Content Pane */}
          <div className="safe-area-modal-body flex-1 space-y-4 overflow-y-auto overscroll-contain p-4 md:p-6">
            {activeTab === "quickstart" && (
              <>
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                    3-Step Subtitle Workflow
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Go from a raw video or MKV movie to live translated
                    subtitles in minutes.
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  {[
                    {
                      step: "1",
                      title: "Open Video or MKV",
                      desc: "Tap Open → Open Video to load an MKV, MP4, or stream URL right on your device.",
                      icon: Film,
                    },
                    {
                      step: "2",
                      title: "Extract & Translate",
                      desc: "Switch to Studio or tap Extract & Translate to pull embedded subtitles and translate them.",
                      icon: Languages,
                    },
                    {
                      step: "3",
                      title: "Watch Live or Export",
                      desc: "Preview Original, Translated, or Bilingual lines on video, then export clean SRT / VTT / ASS.",
                      icon: Download,
                    },
                  ].map((card) => {
                    const Icon = card.icon;
                    return (
                      <div
                        key={card.step}
                        className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 dark:border-white/8 dark:bg-[#0B101B]"
                      >
                        <div className="flex items-center gap-2">
                          <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-sky-500/15 font-mono text-xs font-bold text-sky-700 dark:text-sky-300">
                            {card.step}
                          </span>
                          <Icon className="h-4 w-4 text-slate-500 dark:text-slate-400" />
                        </div>
                        <p className="mt-2.5 text-xs font-semibold text-slate-900 dark:text-white">
                          {card.title}
                        </p>
                        <p className="mt-1 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                          {card.desc}
                        </p>
                      </div>
                    );
                  })}
                </div>

                {/* Live Readiness Checklist */}
                <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-white/8 dark:bg-[#0B101B]">
                  <p className="text-xs font-semibold text-slate-900 dark:text-white">
                    Your Current Readiness
                  </p>
                  <div className="mt-2.5 space-y-2">
                    {readiness.items.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/80 px-3 py-2 dark:border-white/6 dark:bg-[#111827]"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          {item.ready ? (
                            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
                          ) : (
                            <Circle className="h-4 w-4 shrink-0 text-amber-500" />
                          )}
                          <span className="text-xs font-medium text-slate-800 dark:text-slate-200">
                            {item.label}
                          </span>
                        </div>
                        <span className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                          {item.detail}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Quick Action CTAs */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenVideo();
                    }}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-sky-500"
                  >
                    <Film className="h-3.5 w-3.5" />
                    Open Video
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenTranslateTab();
                    }}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:border-white/10 dark:bg-[#182235] dark:text-slate-200 dark:hover:bg-white/10"
                  >
                    <Sparkles className="h-3.5 w-3.5 text-sky-500" />
                    Open Translate Tab
                  </button>
                </div>
              </>
            )}

            {activeTab === "translation" && (
              <>
                {/* Live Active Provider Status + 1-Click Test */}
                <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50/90 p-3.5 sm:flex-row sm:items-center sm:justify-between dark:border-white/8 dark:bg-[#0B101B]">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-slate-900 dark:text-white">
                        Active Engine: {readiness.activeEngineLabel}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          readiness.translationReady
                            ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                            : "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                        }`}
                      >
                        {readiness.translationReady ? "Ready" : "Needs Setup"}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                      {readiness.translationSummary}
                    </p>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={testingConnection}
                      onClick={() => void handleTestActiveConnection()}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 disabled:opacity-50 dark:border-white/10 dark:bg-[#182235] dark:text-slate-200 dark:hover:bg-white/10"
                    >
                      {testingConnection && (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-500" />
                      )}
                      Test Active Connection
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenTranslateTab();
                      }}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-sky-500"
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5" />
                      Open Translate
                    </button>
                  </div>
                </div>

                {connectionFeedback && (
                  <div
                    role="status"
                    className={`rounded-xl border px-3 py-2 text-xs ${
                      connectionFeedback.ok
                        ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200"
                        : "border-rose-500/30 bg-rose-500/10 text-rose-800 dark:text-rose-200"
                    }`}
                  >
                    {connectionFeedback.message}
                  </div>
                )}

                {/* Provider Selector Pills */}
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                  {PROVIDER_TABS.map((provId) => {
                    const info = getProviderGuideSteps(provId);
                    const selected = activeProviderGuide === provId;
                    return (
                      <button
                        key={provId}
                        type="button"
                        onClick={() => setActiveProviderGuide(provId)}
                        className={`rounded-xl border px-2.5 py-2 text-left transition ${
                          selected
                            ? "border-sky-500 bg-sky-500/10 text-sky-800 dark:text-sky-200"
                            : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-white/8 dark:bg-[#0B101B] dark:text-slate-300"
                        }`}
                      >
                        <p className="truncate text-xs font-semibold">
                          {provId === "byok"
                            ? "BYOK AI"
                            : provId === "ollama"
                              ? "Local AI"
                              : provId === "mt"
                                ? "Direct MT"
                                : "Hybrid"}
                        </p>
                        <p className="truncate text-[10px] opacity-75">
                          {info.badge}
                        </p>
                      </button>
                    );
                  })}
                </div>

                {/* Selected Provider Walkthrough */}
                <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-white/8 dark:bg-[#0B101B]">
                  <div>
                    <h4 className="text-xs font-semibold text-slate-900 dark:text-white">
                      {activeGuideInfo.title}
                    </h4>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                      {activeGuideInfo.summary}
                    </p>
                  </div>

                  <ol className="space-y-2.5">
                    {activeGuideInfo.steps.map((s, idx) => (
                      <li key={s.title} className="flex items-start gap-2.5">
                        <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-sky-500/15 font-mono text-[10px] font-bold text-sky-700 dark:text-sky-300">
                          {idx + 1}
                        </span>
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-slate-800 dark:text-slate-100">
                            {s.title}
                          </p>
                          <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                            {s.detail}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ol>

                  {activeGuideInfo.tip && (
                    <p className="rounded-lg border border-sky-500/20 bg-sky-500/8 px-3 py-2 text-[11px] text-sky-900 dark:text-sky-200">
                      <strong className="font-semibold">Tip:</strong>{" "}
                      {activeGuideInfo.tip}
                    </p>
                  )}
                </div>
              </>
            )}

            {activeTab === "video-mkv" && (
              <>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 dark:border-white/8 dark:bg-[#0B101B]">
                    <div className="flex items-center gap-2">
                      <Languages className="h-4 w-4 text-indigo-500" />
                      <h4 className="text-xs font-semibold text-slate-900 dark:text-white">
                        Embedded MKV Auto-Extract
                      </h4>
                    </div>
                    <p className="mt-1.5 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                      When you open an MKV video and switch to Studio Mode,
                      Subtitle Studio automatically finds and loads the embedded
                      SRT, ASS, or WebVTT track for you — without copying large
                      video files into memory.
                    </p>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 dark:border-white/8 dark:bg-[#0B101B]">
                    <div className="flex items-center gap-2">
                      <Subtitles className="h-4 w-4 text-sky-500" />
                      <h4 className="text-xs font-semibold text-slate-900 dark:text-white">
                        Live Subtitle Overlay Modes
                      </h4>
                    </div>
                    <p className="mt-1.5 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                      Open Player Settings (⚙) to switch live video subtitles
                      between <strong>Off</strong>, <strong>Original</strong>,{" "}
                      <strong>Translated</strong>, or{" "}
                      <strong>Bilingual</strong> (both languages stacked).
                      Fresh tracks start on Original and switch to Translated
                      once translated.
                    </p>
                  </div>
                </div>

                {/* Platform-Filtered Video Engines */}
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5">
                    <Cpu className="h-4 w-4 text-indigo-500" />
                    <h4 className="text-xs font-semibold text-slate-900 dark:text-white">
                      Video Engines on This Device
                    </h4>
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {platformEngines.map((eng) => (
                      <div
                        key={eng.id}
                        className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-white/8 dark:bg-[#0B101B]"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-900 dark:text-white">
                            {eng.name}
                          </span>
                          <span className="rounded-full bg-sky-500/12 px-2 py-0.5 text-[10px] font-medium text-sky-700 dark:text-sky-300">
                            {eng.badge}
                          </span>
                        </div>
                        <p className="mt-1 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                          {eng.summary}
                        </p>
                        <p className="mt-1.5 text-[10px] text-slate-500 dark:text-slate-400">
                          <strong>Best for:</strong> {eng.bestFor}
                        </p>
                      </div>
                    ))}
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Switch engines anytime under{" "}
                    <strong className="text-slate-700 dark:text-slate-200">
                      Player Settings (⚙) → Video Engine
                    </strong>
                    .
                  </p>
                </div>

                {/* Why PGS / VobSub Cannot Be Extracted */}
                <div className="rounded-xl border border-amber-500/25 bg-amber-500/8 p-3.5">
                  <h4 className="text-xs font-semibold text-amber-900 dark:text-amber-200">
                    Why are PGS / VobSub tracks marked &ldquo;requires
                    OCR&rdquo;?
                  </h4>
                  <p className="mt-1 text-[11px] leading-relaxed text-amber-900/85 dark:text-amber-200/85">
                    Blu-ray PGS and DVD VobSub subtitles are stored as picture
                    images rather than text characters. They can still be
                    watched via the video player&apos;s built-in subtitle track
                    menu, or you can load an external <code>.srt</code> /{" "}
                    <code>.ass</code> file into Studio for editing and
                    translation.
                  </p>
                </div>

                {/* Quick Actions */}
                <div className="flex flex-wrap items-center gap-2">
                  {hasLoadedVideo && canInspectMkv && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenMkvTracks();
                      }}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-indigo-500"
                    >
                      <Languages className="h-3.5 w-3.5" />
                      Open MKV Tracks
                      {mkvTrackCount > 0 ? ` (${mkvTrackCount})` : ""}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenVideo();
                    }}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:border-white/10 dark:bg-[#182235] dark:text-slate-200 dark:hover:bg-white/10"
                  >
                    <Film className="h-3.5 w-3.5 text-sky-500" />
                    Open Video
                  </button>
                </div>
              </>
            )}

            {activeTab === "controls" && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                      Playback &amp; Editing Controls
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Switch between Touch Gestures and Keyboard Shortcuts
                      anytime.
                    </p>
                  </div>

                  <div
                    role="tablist"
                    aria-label="Controls view"
                    className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-0.5 dark:border-white/8 dark:bg-[#0B101B]"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={controlsView === "touch"}
                      onClick={() => setControlsView("touch")}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                        controlsView === "touch"
                          ? "bg-white text-sky-700 shadow-xs dark:bg-[#182235] dark:text-sky-300"
                          : "text-slate-600 dark:text-slate-400"
                      }`}
                    >
                      <Hand className="h-3.5 w-3.5" />
                      Touch Gestures
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={controlsView === "keyboard"}
                      onClick={() => setControlsView("keyboard")}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                        controlsView === "keyboard"
                          ? "bg-white text-sky-700 shadow-xs dark:bg-[#182235] dark:text-sky-300"
                          : "text-slate-600 dark:text-slate-400"
                      }`}
                    >
                      <Keyboard className="h-3.5 w-3.5" />
                      Keyboard
                    </button>
                  </div>
                </div>

                {controlsView === "touch" ? (
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-3 gap-2 rounded-2xl border border-slate-200 bg-slate-100 p-3 text-center text-slate-900 dark:border-white/10 dark:bg-[#0B101B] dark:text-white">
                      <div className="flex flex-col items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white px-2 py-4 shadow-2xs dark:border-white/10 dark:bg-white/5 dark:shadow-none">
                        <span className="text-sm font-bold text-sky-600 dark:text-sky-400">
                          « 10s
                        </span>
                        <span className="text-[11px] font-medium text-slate-700 dark:text-slate-200">
                          Double-tap left
                        </span>
                      </div>
                      <div className="flex flex-col items-center justify-center gap-1 rounded-xl border border-sky-500/35 bg-sky-500/12 px-2 py-4">
                        <span className="text-sm font-bold text-sky-900 dark:text-white">
                          Play / Pause
                        </span>
                        <span className="text-[11px] font-medium text-sky-700 dark:text-sky-200">
                          Double-tap center
                        </span>
                      </div>
                      <div className="flex flex-col items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white px-2 py-4 shadow-2xs dark:border-white/10 dark:bg-white/5 dark:shadow-none">
                        <span className="text-sm font-bold text-sky-600 dark:text-sky-400">
                          10s »
                        </span>
                        <span className="text-[11px] font-medium text-slate-700 dark:text-slate-200">
                          Double-tap right
                        </span>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <div className="flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600 dark:border-white/8 dark:bg-[#0B101B] dark:text-slate-300">
                        <Sun className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
                        <span>
                          <strong>Brightness Swipe:</strong> Slide up/down on
                          the left half of the screen in Watch or Fullscreen
                          mode.
                        </span>
                      </div>
                      <div className="flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600 dark:border-white/8 dark:bg-[#0B101B] dark:text-slate-300">
                        <Volume2 className="mt-0.5 h-4 w-4 shrink-0 text-sky-500" />
                        <span>
                          <strong>Volume Swipe:</strong> Slide up/down on the
                          right half of the screen in Watch or Fullscreen mode.
                        </span>
                      </div>
                      <div className="flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600 dark:border-white/8 dark:bg-[#0B101B] dark:text-slate-300">
                        <Hand className="mt-0.5 h-4 w-4 shrink-0 text-sky-500" />
                        <span>
                          <strong>Android Back:</strong> Exits Fullscreen first,
                          then asks to confirm before closing the app.
                        </span>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {KEYBOARD_SHORTCUTS.map((item) => (
                      <div
                        key={item.keys}
                        className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 dark:border-white/8 dark:bg-[#0B101B]"
                      >
                        <span className="text-xs text-slate-600 dark:text-slate-300">
                          {item.action}
                        </span>
                        <kbd className="shrink-0 rounded-md border border-slate-300 bg-white px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-800 dark:border-white/15 dark:bg-[#182235] dark:text-sky-300">
                          {item.keys}
                        </kbd>
                      </div>
                    ))}
                  </div>
                )}

                {/* Convert, Tools, QC & Bilingual Export Tips */}
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-white/8 dark:bg-[#0B101B]">
                    <div className="flex items-center gap-1.5">
                      <Wrench className="h-3.5 w-3.5 text-amber-500" />
                      <h4 className="text-xs font-semibold text-slate-900 dark:text-white">
                        Tools &amp; Auto-Repair
                      </h4>
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                      Open the <strong>Tools</strong> workspace for Global Time
                      Shift, FPS Conversion, Two-Point Drift Sync, SDH &amp; Tag
                      Cleaner, and Dual-Subtitle Merger — every Apply to
                      Workspace saves an automatic Snapshot + Undo step.
                    </p>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-white/8 dark:bg-[#0B101B]">
                    <div className="flex items-center gap-1.5">
                      <Download className="h-3.5 w-3.5 text-sky-500" />
                      <h4 className="text-xs font-semibold text-slate-900 dark:text-white">
                        Batch Convert &amp; Bilingual Export
                      </h4>
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                      Use <strong>Convert</strong> to batch-convert subtitles
                      across 12 formats with ZIP export, or tap{" "}
                      <strong>Export</strong> in Studio for clean{" "}
                      <code>.srt</code>, <code>.vtt</code>, and styled bilingual{" "}
                      <code>.ass</code> files.
                    </p>
                  </div>
                </div>

                {/* Replay First-Launch Setup */}
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 dark:border-white/8 dark:bg-[#0B101B]">
                  <div>
                    <p className="text-xs font-semibold text-slate-900 dark:text-white">
                      Want to run the Quick Setup Wizard again?
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Reconfigure your theme, default languages, and translation
                      engine step-by-step.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onReplayOnboarding}
                    className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:border-white/10 dark:bg-[#182235] dark:text-slate-200 dark:hover:bg-white/10"
                  >
                    <RotateCcw className="h-3.5 w-3.5 text-sky-500" />
                    Replay First-Launch Setup
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
