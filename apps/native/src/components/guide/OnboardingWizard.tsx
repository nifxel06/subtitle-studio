import { useEffect, useMemo, useRef, useState } from "react";
import {
  LANGUAGE_CATALOG,
  PROVIDER_DEFAULTS,
  buildDefaultMtConfig,
  findLanguageByCodeOrName,
  searchLanguages,
  type ProviderConfig,
  type ProviderId,
} from "@subtitle-studio/core/ai";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Cloud,
  Film,
  Hand,
  Keyboard,
  Loader2,
  MonitorPlay,
  Moon,
  RefreshCw,
  Server,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Volume2,
  Zap,
} from "lucide-react";
import { BrandLogo } from "../BrandLogo";
import {
  DEFAULT_OLLAMA_BASE_URL,
  DEFAULT_SOURCE_LANG,
  DEFAULT_TARGET_LANG,
  LOCAL_AI_PRESETS,
  buildOllamaOpenAiBaseUrl,
  fetchLocalAiModels,
  getDefaultControlsTab,
  testMtDirect,
  testProviderDirect,
  type ControlsGuideMode,
  type DevicePlatformKind,
  type NativeDeviceSettings,
  type OllamaModelInfo,
} from "../../lib/native";

export interface OnboardingWizardProps {
  open: boolean;
  platform: DevicePlatformKind;
  isDark: boolean;
  initialSettings: NativeDeviceSettings;
  onSelectTheme: (nextDark: boolean) => void;
  onSaveSettings: (patch: NativeDeviceSettings) => void;
  onComplete: (options: {
    startMode: "watch" | "studio";
    openVideo?: boolean;
  }) => void;
  onSkip: () => void;
}

type WizardEngineChoice = "ollama" | "ai" | "mt" | "later";

const WIZARD_AI_PROVIDERS: readonly {
  id: ProviderId;
  label: string;
}[] = [
  { id: "gemini", label: "Google Gemini" },
  { id: "openrouter", label: "OpenRouter" },
  { id: "openai", label: "OpenAI" },
  { id: "anthropic", label: "Anthropic Claude" },
  { id: "deepseek", label: "DeepSeek" },
  { id: "custom", label: "Custom OpenAI-Compatible" },
];

const KEYBOARD_SHORTCUTS: readonly { keys: string; action: string }[] = [
  { keys: "Space", action: "Play / Pause video" },
  { keys: "F", action: "Toggle Fullscreen" },
  { keys: "E", action: "Switch Watch / Studio" },
  { keys: "L", action: "Loop active cue" },
  { keys: "← / →", action: "Seek ±5 seconds" },
  { keys: "Shift + ← / →", action: "Fine nudge ±0.5s" },
];

function WizardLanguagePicker({
  label,
  value,
  allowAuto,
  onChange,
}: {
  label: string;
  value: string;
  allowAuto?: boolean;
  onChange: (code: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (wrapRef.current && target && wrapRef.current.contains(target)) {
        return;
      }
      setOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const selectedLabel = useMemo(() => {
    if (allowAuto && value === "auto") return "Auto Detect";
    const found = findLanguageByCodeOrName(value);
    return found ? `${found.name} (${found.code})` : value;
  }, [allowAuto, value]);

  const matches = useMemo(() => {
    if (!query.trim()) return LANGUAGE_CATALOG;
    return searchLanguages(query);
  }, [query]);

  return (
    <div ref={wrapRef} className="relative">
      <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
        {label}
      </label>
      <input
        type="text"
        value={open ? query : selectedLabel}
        onFocus={() => {
          setQuery("");
          setOpen(true);
        }}
        onClick={() => {
          if (!open) {
            setQuery("");
            setOpen(true);
          }
        }}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={`Search all ${LANGUAGE_CATALOG.length} languages…`}
        className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 outline-none focus:border-sky-500 focus:bg-white dark:border-white/10 dark:bg-[#0B101B] dark:text-white"
      />
      {open && (
        <div
          data-air-video-controls=""
          data-air-video-popover="true"
          className="absolute left-0 right-0 z-50 mt-1 max-h-56 overflow-y-auto overscroll-contain rounded-xl border border-slate-200 bg-white p-1 shadow-2xl dark:border-white/10 dark:bg-[#182235]"
        >
          <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-100 bg-white/95 px-2.5 py-1 text-[10px] font-medium text-slate-400 backdrop-blur-xs dark:border-white/8 dark:bg-[#182235]/95">
            <span>
              {query.trim()
                ? `${matches.length} matching`
                : `All ${LANGUAGE_CATALOG.length} languages`}
            </span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
            >
              Close
            </button>
          </div>
          {allowAuto && !query.trim() && (
            <button
              type="button"
              onClick={() => {
                onChange("auto");
                setOpen(false);
              }}
              className={`w-full rounded-lg px-2.5 py-2 text-left text-xs transition ${
                value === "auto"
                  ? "bg-sky-500/15 font-medium text-sky-700 dark:text-sky-300"
                  : "text-slate-700 hover:bg-sky-500/10 dark:text-slate-200"
              }`}
            >
              Auto Detect
            </button>
          )}
          {matches.map((lang) => (
            <button
              key={lang.code}
              type="button"
              onClick={() => {
                onChange(lang.code);
                setOpen(false);
              }}
              className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs transition ${
                lang.code === value
                  ? "bg-sky-500/15 font-medium text-sky-700 dark:text-sky-300"
                  : "text-slate-700 hover:bg-sky-500/10 dark:text-slate-200"
              }`}
            >
              <span className="truncate pr-2">
                {lang.name}{" "}
                <span className="text-slate-400">({lang.nativeName})</span>
              </span>
              <span className="shrink-0 font-mono text-[10px] text-slate-400">
                {lang.code}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function OnboardingWizard({
  open,
  platform,
  isDark,
  initialSettings,
  onSelectTheme,
  onSaveSettings,
  onComplete,
  onSkip,
}: OnboardingWizardProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);

  // Step 1 state
  const [sourceLang, setSourceLang] = useState(
    initialSettings.defaultSourceLang ??
      initialSettings.sourceLang ??
      DEFAULT_SOURCE_LANG
  );
  const [targetLang, setTargetLang] = useState(
    initialSettings.defaultTargetLang ??
      initialSettings.targetLang ??
      DEFAULT_TARGET_LANG
  );
  const [startMode, setStartMode] = useState<"watch" | "studio">(
    initialSettings.preferredStartMode ?? "studio"
  );

  // Step 2 state — BYOK AI first by default
  const [engineChoice, setEngineChoice] = useState<WizardEngineChoice>(() => {
    if (initialSettings.engineMode === "ollama") return "ollama";
    if (initialSettings.engineMode === "mt") return "mt";
    return "ai";
  });
  const [ollamaUrl, setOllamaUrl] = useState(
    initialSettings.ollamaBaseUrl ?? DEFAULT_OLLAMA_BASE_URL
  );
  const [ollamaModel, setOllamaModel] = useState(
    initialSettings.ollamaModel ?? "qwen3:14b"
  );
  const [localAiApiKey, setLocalAiApiKey] = useState(
    initialSettings.localAiApiKey ?? ""
  );
  const [ollamaModels, setOllamaModels] = useState<OllamaModelInfo[]>([]);
  const [aiProvider, setAiProvider] = useState<ProviderId>(
    initialSettings.aiConfig?.provider ?? "gemini"
  );
  const [aiModel, setAiModel] = useState(
    initialSettings.aiConfig?.model ?? PROVIDER_DEFAULTS.gemini.defaultModel
  );
  const [aiBaseUrl, setAiBaseUrl] = useState(
    initialSettings.aiConfig?.baseUrl ?? PROVIDER_DEFAULTS.gemini.defaultBaseUrl
  );
  const [aiApiKey, setAiApiKey] = useState(
    initialSettings.aiConfig?.apiKey ?? ""
  );
  const [mtEmail, setMtEmail] = useState(
    initialSettings.mtConfig?.email ?? ""
  );
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  // Step 3 controls preview tab
  const [controlsView, setControlsView] = useState<ControlsGuideMode>(() =>
    getDefaultControlsTab(platform)
  );

  // Sync wizard state cleanly whenever re-opened
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (open) {
      setStep(1);
      setSourceLang(
        initialSettings.defaultSourceLang ??
          initialSettings.sourceLang ??
          DEFAULT_SOURCE_LANG
      );
      setTargetLang(
        initialSettings.defaultTargetLang ??
          initialSettings.targetLang ??
          DEFAULT_TARGET_LANG
      );
      setStartMode(initialSettings.preferredStartMode ?? "studio");
      setControlsView(getDefaultControlsTab(platform));
      setTestResult(null);
      setOllamaUrl(initialSettings.ollamaBaseUrl ?? DEFAULT_OLLAMA_BASE_URL);
      setOllamaModel(initialSettings.ollamaModel ?? "qwen3:14b");
      setLocalAiApiKey(initialSettings.localAiApiKey ?? "");
      setMtEmail(initialSettings.mtConfig?.email ?? "");
      const nextProv =
        initialSettings.aiConfig?.provider &&
        initialSettings.aiConfig.provider !== "custom"
          ? initialSettings.aiConfig.provider
          : "gemini";
      setAiProvider(nextProv);
      setAiModel(
        initialSettings.aiConfig?.model ?? PROVIDER_DEFAULTS[nextProv].defaultModel
      );
      setAiBaseUrl(
        initialSettings.aiConfig?.baseUrl ??
          PROVIDER_DEFAULTS[nextProv].defaultBaseUrl
      );
      setAiApiKey(
        initialSettings.engineMode === "ollama"
          ? ""
          : initialSettings.aiConfig?.apiKey ?? ""
      );
    }
  }

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onSkip();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onSkip]);

  if (!open) return null;

  const buildWizardSettingsPatch = (markCompleted: boolean): NativeDeviceSettings => {
    const patch: NativeDeviceSettings = {
      theme: isDark ? "dark" : "light",
      defaultSourceLang: sourceLang,
      defaultTargetLang: targetLang,
      sourceLang,
      targetLang,
      preferredStartMode: startMode,
      ...(markCompleted ? { hasCompletedSetup: true } : {}),
    };

    if (engineChoice === "ollama") {
      patch.engineMode = "ollama";
      patch.ollamaBaseUrl = ollamaUrl.trim() || DEFAULT_OLLAMA_BASE_URL;
      patch.ollamaModel = ollamaModel.trim() || "qwen3:14b";
      patch.localAiApiKey = localAiApiKey.trim();
      patch.aiConfig = {
        provider: "custom",
        apiKey: localAiApiKey.trim(),
        model: patch.ollamaModel,
        baseUrl: buildOllamaOpenAiBaseUrl(patch.ollamaBaseUrl),
        speedPreset: "balanced",
        maxSpendUsd: 0,
        batchSize: 15,
      };
    } else if (engineChoice === "ai") {
      const defaults = PROVIDER_DEFAULTS[aiProvider];
      patch.engineMode = "ai";
      patch.aiConfig = {
        provider: aiProvider,
        apiKey: aiApiKey.trim(),
        model: aiModel.trim() || defaults.defaultModel,
        baseUrl: aiBaseUrl.trim() || defaults.defaultBaseUrl,
        speedPreset: "balanced",
        maxSpendUsd: 5,
        batchSize: 20,
      };
    } else if (engineChoice === "mt") {
      patch.engineMode = "mt";
      patch.mtConfig = {
        ...buildDefaultMtConfig("mymemory"),
        useProxy: false,
        ...(mtEmail.trim() ? { email: mtEmail.trim() } : {}),
      };
    }

    return patch;
  };

  const handleTestStep2 = async () => {
    setTesting(true);
    setTestResult(null);

    try {
      if (engineChoice === "ollama") {
        const res = await fetchLocalAiModels(ollamaUrl, {
          apiKey: localAiApiKey.trim() || undefined,
        });
        if (!res.ok) {
          setTestResult({
            ok: false,
            message: res.error ?? "Could not reach Local AI server.",
          });
          return;
        }
        setOllamaModels(res.models);
        const chosenModel =
          res.models.length > 0 &&
          !res.models.some((m) => m.name === ollamaModel)
            ? res.models[0].name
            : ollamaModel;
        if (chosenModel !== ollamaModel) {
          setOllamaModel(chosenModel);
        }
        setTestResult({
          ok: true,
          message: `Connected to ${res.baseUrl} (${res.latencyMs}ms) — ${res.models.length} model${res.models.length === 1 ? "" : "s"} ready.`,
        });
        onSaveSettings({
          engineMode: "ollama",
          ollamaBaseUrl: res.baseUrl,
          ollamaModel: chosenModel,
          localAiApiKey: localAiApiKey.trim(),
          aiConfig: {
            provider: "custom",
            apiKey: localAiApiKey.trim(),
            model: chosenModel,
            baseUrl: buildOllamaOpenAiBaseUrl(res.baseUrl),
            speedPreset: "balanced",
            maxSpendUsd: 0,
            batchSize: 15,
          },
        });
      } else if (engineChoice === "ai") {
        const defaults = PROVIDER_DEFAULTS[aiProvider];
        const cfg: ProviderConfig = {
          provider: aiProvider,
          apiKey: aiApiKey.trim(),
          model: aiModel.trim() || defaults.defaultModel,
          baseUrl: aiBaseUrl.trim() || defaults.defaultBaseUrl,
          speedPreset: "balanced",
          maxSpendUsd: 5,
          batchSize: 20,
        };
        const res = await testProviderDirect(cfg);
        setTestResult({
          ok: res.ok,
          message: res.ok
            ? `${res.message} (${res.latencyMs}ms)`
            : res.message,
        });
        if (res.ok) {
          onSaveSettings({ engineMode: "ai", aiConfig: cfg });
        }
      } else if (engineChoice === "mt") {
        const cfg = {
          ...buildDefaultMtConfig("mymemory"),
          useProxy: false,
          ...(mtEmail.trim() ? { email: mtEmail.trim() } : {}),
        };
        const res = await testMtDirect(cfg, sourceLang, targetLang);
        setTestResult({
          ok: res.ok,
          message: res.ok
            ? `${res.message} (${res.latencyMs}ms)`
            : res.message,
        });
        if (res.ok) {
          onSaveSettings({ engineMode: "mt", mtConfig: cfg });
        }
      }
    } finally {
      setTesting(false);
    }
  };

  const handleNext = () => {
    onSaveSettings(buildWizardSettingsPatch(false));
    if (step === 1) setStep(2);
    else if (step === 2) setStep(3);
  };

  const handleFinish = (openVideo: boolean) => {
    onSaveSettings(buildWizardSettingsPatch(true));
    onComplete({ startMode, openVideo });
  };

  return (
    <div
      data-air-video-controls=""
      data-gesture-ignore="true"
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-wizard-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 p-0 backdrop-blur-xs sm:items-center sm:p-4"
    >
      <div className="flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white shadow-2xl sm:max-h-[88dvh] sm:max-w-3xl sm:rounded-2xl dark:border-white/10 dark:bg-[#111827]">
        {/* Sticky Progress Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 sm:px-6 dark:border-white/8">
          <div className="flex min-w-0 items-center gap-2.5">
            <BrandLogo size={26} title="Subtitle Studio" />
            <div className="min-w-0">
              <h2
                id="onboarding-wizard-title"
                className="truncate text-sm font-semibold text-slate-900 dark:text-white"
              >
                Welcome to Subtitle Studio
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Step {step} of 3 ·{" "}
                {step === 1
                  ? "Basics & Workspace"
                  : step === 2
                    ? "Translation Engine"
                    : "Controls & Quick Start"}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-3">
            {/* Step Progress Dots */}
            <div
              aria-hidden="true"
              className="hidden items-center gap-1.5 sm:flex"
            >
              {([1, 2, 3] as const).map((s) => (
                <span
                  key={s}
                  className={`h-1.5 rounded-full transition-all ${
                    s === step
                      ? "w-6 bg-sky-500"
                      : s < step
                        ? "w-2 bg-sky-500/45"
                        : "w-2 bg-slate-200 dark:bg-white/15"
                  }`}
                />
              ))}
            </div>

            <button
              type="button"
              onClick={onSkip}
              className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/8 dark:hover:text-white"
            >
              Skip
            </button>
          </div>
        </div>

        {/* Scrollable Step Body */}
        <div className="flex-1 space-y-5 overflow-y-auto overscroll-contain p-4 sm:p-6">
          {step === 1 && (
            <>
              {/* Theme Picker */}
              <div className="space-y-2">
                <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                  1. Choose your look
                </p>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      onSelectTheme(true);
                      onSaveSettings({ theme: "dark" });
                    }}
                    aria-pressed={isDark}
                    className={`flex items-center gap-3 rounded-xl border p-3 text-left transition ${
                      isDark
                        ? "border-sky-500 bg-sky-500/10 ring-1 ring-sky-500/40"
                        : "border-slate-200 bg-slate-50 hover:border-slate-300 dark:border-white/10 dark:bg-[#0B101B]"
                    }`}
                  >
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#0B101B] text-sky-400 ring-1 ring-white/15">
                      <Moon className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 dark:text-white">
                        Dark Mode
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Easy on the eyes for video
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      onSelectTheme(false);
                      onSaveSettings({ theme: "light" });
                    }}
                    aria-pressed={!isDark}
                    className={`flex items-center gap-3 rounded-xl border p-3 text-left transition ${
                      !isDark
                        ? "border-sky-500 bg-sky-500/10 ring-1 ring-sky-500/40"
                        : "border-slate-200 bg-slate-50 hover:border-slate-300 dark:border-white/10 dark:bg-[#0B101B]"
                    }`}
                  >
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#F8FAFC] text-amber-500 ring-1 ring-slate-200">
                      <Sun className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 dark:text-white">
                        Light Mode
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Crisp daytime editing
                      </p>
                    </div>
                  </button>
                </div>
              </div>

              {/* Default Languages */}
              <div className="space-y-2">
                <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                  2. Default subtitle languages
                </p>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <WizardLanguagePicker
                    label="Source Language (Original)"
                    value={sourceLang}
                    allowAuto
                    onChange={setSourceLang}
                  />
                  <WizardLanguagePicker
                    label="Target Language (Translate to)"
                    value={targetLang}
                    onChange={setTargetLang}
                  />
                </div>
              </div>

              {/* Starting Workspace Mode */}
              <div className="space-y-2">
                <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                  3. Preferred starting workspace
                </p>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => setStartMode("watch")}
                    aria-pressed={startMode === "watch"}
                    className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition ${
                      startMode === "watch"
                        ? "border-sky-500 bg-sky-500/10 ring-1 ring-sky-500/40"
                        : "border-slate-200 bg-slate-50 hover:border-slate-300 dark:border-white/10 dark:bg-[#0B101B]"
                    }`}
                  >
                    <MonitorPlay className="mt-0.5 h-5 w-5 shrink-0 text-sky-500" />
                    <div>
                      <p className="text-xs font-semibold text-slate-900 dark:text-white">
                        Watch First
                      </p>
                      <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                        Open videos full-bleed and extract or translate MKV
                        subtitles on the fly.
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setStartMode("studio")}
                    aria-pressed={startMode === "studio"}
                    className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition ${
                      startMode === "studio"
                        ? "border-sky-500 bg-sky-500/10 ring-1 ring-sky-500/40"
                        : "border-slate-200 bg-slate-50 hover:border-slate-300 dark:border-white/10 dark:bg-[#0B101B]"
                    }`}
                  >
                    <SlidersHorizontal className="mt-0.5 h-5 w-5 shrink-0 text-indigo-500" />
                    <div>
                      <p className="text-xs font-semibold text-slate-900 dark:text-white">
                        Studio First
                      </p>
                      <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                        Jump straight into split-screen video preview, cue
                        editing, and translation.
                      </p>
                    </div>
                  </button>
                </div>
              </div>
            </>
          )}

          {step === 2 && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-slate-900 dark:text-white">
                    Pick how you want to translate subtitles
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Credentials are saved strictly on this device and synced
                    directly to the Translate tab.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setEngineChoice("later");
                    setTestResult(null);
                  }}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                    engineChoice === "later"
                      ? "bg-slate-200 text-slate-900 dark:bg-white/15 dark:text-white"
                      : "text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-white/8"
                  }`}
                >
                  Set up later
                </button>
              </div>

              {/* 3 Selectable Engine Cards — BYOK AI first, Local AI second, Instant Free MT third */}
              <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
                <button
                  type="button"
                  onClick={() => {
                    setEngineChoice("ai");
                    setTestResult(null);
                  }}
                  aria-pressed={engineChoice === "ai"}
                  className={`rounded-xl border p-3.5 text-left transition ${
                    engineChoice === "ai"
                      ? "border-sky-500 bg-sky-500/10 ring-1 ring-sky-500/40"
                      : "border-slate-200 bg-slate-50 hover:border-slate-300 dark:border-white/10 dark:bg-[#0B101B]"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <Cloud className="h-4 w-4 text-indigo-500" />
                    <span className="rounded-full bg-indigo-500/15 px-2 py-0.5 text-[10px] font-medium text-indigo-700 dark:text-indigo-300">
                      BYOK
                    </span>
                  </div>
                  <p className="mt-2 text-xs font-semibold text-slate-900 dark:text-white">
                    BYOK AI
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    Gemini, OpenRouter, OpenAI, or Claude directly from your
                    device.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setEngineChoice("ollama");
                    setTestResult(null);
                  }}
                  aria-pressed={engineChoice === "ollama"}
                  className={`rounded-xl border p-3.5 text-left transition ${
                    engineChoice === "ollama"
                      ? "border-sky-500 bg-sky-500/10 ring-1 ring-sky-500/40"
                      : "border-slate-200 bg-slate-50 hover:border-slate-300 dark:border-white/10 dark:bg-[#0B101B]"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <Server className="h-4 w-4 text-sky-500" />
                    <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
                      Free &amp; Private
                    </span>
                  </div>
                  <p className="mt-2 text-xs font-semibold text-slate-900 dark:text-white">
                    Local AI
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    Ollama, LM Studio, llama.cpp / Termux, Jan, or self-hosted
                    OpenAI server.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setEngineChoice("mt");
                    setTestResult(null);
                  }}
                  aria-pressed={engineChoice === "mt"}
                  className={`rounded-xl border p-3.5 text-left transition ${
                    engineChoice === "mt"
                      ? "border-sky-500 bg-sky-500/10 ring-1 ring-sky-500/40"
                      : "border-slate-200 bg-slate-50 hover:border-slate-300 dark:border-white/10 dark:bg-[#0B101B]"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <Zap className="h-4 w-4 text-amber-500" />
                    <span className="rounded-full bg-sky-500/15 px-2 py-0.5 text-[10px] font-medium text-sky-700 dark:text-sky-300">
                      Zero Setup
                    </span>
                  </div>
                  <p className="mt-2 text-xs font-semibold text-slate-900 dark:text-white">
                    Instant Free MT
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    Start immediately with MyMemory (add optional email for
                    50k chars/day).
                  </p>
                </button>
              </div>

              {/* Interactive Configuration Box */}
              {engineChoice === "ai" && (
                <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/90 p-3.5 dark:border-white/8 dark:bg-[#0B101B]">
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      Cloud AI Provider
                      <select
                        value={aiProvider}
                        onChange={(e) => {
                          const next = e.target.value as ProviderId;
                          setAiProvider(next);
                          setAiModel(PROVIDER_DEFAULTS[next].defaultModel);
                          setAiBaseUrl(PROVIDER_DEFAULTS[next].defaultBaseUrl);
                        }}
                        className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-white/10 dark:bg-[#111827] dark:text-white"
                      >
                        {WIZARD_AI_PROVIDERS.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.label}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      Model
                      <input
                        type="text"
                        value={aiModel}
                        onChange={(e) => setAiModel(e.target.value)}
                        className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-white/10 dark:bg-[#111827] dark:text-white"
                      />
                    </label>
                  </div>

                  {aiProvider === "custom" && (
                    <input
                      type="url"
                      value={aiBaseUrl}
                      onChange={(e) => setAiBaseUrl(e.target.value)}
                      placeholder="OpenAI-compatible Base URL (e.g. https://api.example.com/v1)"
                      className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-white/10 dark:bg-[#111827] dark:text-white"
                    />
                  )}

                  <div className="flex flex-col gap-2 sm:flex-row">
                    <input
                      type="password"
                      value={aiApiKey}
                      onChange={(e) => setAiApiKey(e.target.value)}
                      placeholder="Paste API key (stored locally on this device only)"
                      autoComplete="off"
                      className="min-h-[42px] flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-white/10 dark:bg-[#111827] dark:text-white"
                    />
                    <button
                      type="button"
                      disabled={testing || (!aiApiKey.trim() && aiProvider !== "custom")}
                      onClick={() => void handleTestStep2()}
                      className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-sky-500 disabled:opacity-50"
                    >
                      {testing ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5" />
                      )}
                      Test Key
                    </button>
                  </div>

                  <p className="flex items-start gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                    <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
                    <span>
                      Tip: Enable a monthly spend cap (e.g. $5) in your provider
                      dashboard. Your key never leaves this device.
                    </span>
                  </p>
                </div>
              )}

              {engineChoice === "ollama" && (
                <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/90 p-3.5 dark:border-white/8 dark:bg-[#0B101B]">
                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      Local AI Server URL
                    </label>
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <input
                        type="url"
                        value={ollamaUrl}
                        onChange={(e) => setOllamaUrl(e.target.value)}
                        placeholder="http://127.0.0.1:11434, http://127.0.0.1:1234, or https://..."
                        className="min-h-[42px] flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-white/10 dark:bg-[#111827] dark:text-white"
                      />
                      <button
                        type="button"
                        disabled={testing}
                        onClick={() => void handleTestStep2()}
                        className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-sky-500 disabled:opacity-50"
                      >
                        {testing ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="h-3.5 w-3.5" />
                        )}
                        Test &amp; Fetch Models
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      <span className="text-[10px] text-slate-400">Presets:</span>
                      {LOCAL_AI_PRESETS.map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          title={preset.hint}
                          onClick={() => setOllamaUrl(preset.baseUrl)}
                          className={`rounded-md border px-2 py-0.5 text-[10px] transition ${
                            ollamaUrl.replace(/\/+$/, "") === preset.baseUrl
                              ? "border-sky-500 bg-sky-500/10 font-medium text-sky-700 dark:text-sky-300"
                              : "border-slate-200 bg-white text-slate-600 hover:border-sky-400 hover:text-sky-600 dark:border-white/10 dark:bg-[#111827] dark:text-slate-300"
                          }`}
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                        Model
                      </label>
                      {ollamaModels.length > 0 ? (
                        <select
                          value={ollamaModel}
                          onChange={(e) => setOllamaModel(e.target.value)}
                          className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-white/10 dark:bg-[#111827] dark:text-white"
                        >
                          {ollamaModels.map((m) => (
                            <option key={m.name} value={m.name}>
                              {m.name}
                              {m.parameterSize ? ` (${m.parameterSize})` : ""}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          type="text"
                          value={ollamaModel}
                          onChange={(e) => setOllamaModel(e.target.value)}
                          placeholder="qwen3:14b"
                          className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-white/10 dark:bg-[#111827] dark:text-white"
                        />
                      )}
                    </div>

                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                        Auth Token (Optional)
                      </label>
                      <input
                        type="password"
                        value={localAiApiKey}
                        onChange={(e) => setLocalAiApiKey(e.target.value)}
                        placeholder="Leave blank for local Ollama / LM Studio"
                        autoComplete="off"
                        className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-white/10 dark:bg-[#111827] dark:text-white"
                      />
                    </div>
                  </div>
                </div>
              )}

              {engineChoice === "mt" && (
                <div className="space-y-3 rounded-xl border border-emerald-500/25 bg-emerald-500/8 p-3.5">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-start gap-2.5">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
                      <div>
                        <p className="text-xs font-semibold text-emerald-900 dark:text-emerald-200">
                          Instant Free MT (MyMemory) is ready
                        </p>
                        <p className="text-[11px] text-emerald-800/80 dark:text-emerald-300/80">
                          No account or API key required. Add an optional email
                          below to unlock 10× higher free daily quota.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={testing}
                      onClick={() => void handleTestStep2()}
                      className="inline-flex min-h-[38px] shrink-0 items-center justify-center gap-1.5 rounded-xl border border-emerald-500/35 bg-white px-3 py-1.5 text-xs font-medium text-emerald-800 hover:bg-emerald-50 disabled:opacity-50 dark:bg-[#111827] dark:text-emerald-200 dark:hover:bg-white/10"
                    >
                      {testing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      Test Now
                    </button>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-[11px] font-medium text-emerald-900 dark:text-emerald-200">
                        MyMemory Email (Optional — expands free quota)
                      </label>
                      <span className="rounded-full bg-white/80 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                        {mtEmail.trim() ? "~50,000 chars/day" : "~5,000 chars/day"}
                      </span>
                    </div>
                    <input
                      type="email"
                      value={mtEmail}
                      onChange={(e) => setMtEmail(e.target.value)}
                      placeholder="you@example.com (optional — 5k → 50k chars/day)"
                      className="min-h-[40px] w-full rounded-xl border border-emerald-500/30 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-emerald-500 dark:border-emerald-400/25 dark:bg-[#111827] dark:text-white"
                    />
                  </div>
                </div>
              )}

              {engineChoice === "later" && (
                <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-4 text-center text-xs text-slate-600 dark:border-white/10 dark:bg-[#0B101B] dark:text-slate-400">
                  No problem — you can watch videos, inspect MKV tracks, edit
                  subtitles, and configure a translation engine later under{" "}
                  <span className="font-medium text-slate-800 dark:text-slate-200">
                    More (⋯) → Setup Guide
                  </span>
                  .
                </div>
              )}

              {testResult && (
                <div
                  role="status"
                  className={`rounded-xl border px-3 py-2 text-xs ${
                    testResult.ok
                      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200"
                      : "border-rose-500/30 bg-rose-500/10 text-rose-800 dark:text-rose-200"
                  }`}
                >
                  {testResult.message}
                </div>
              )}
            </>
          )}

          {step === 3 && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-slate-900 dark:text-white">
                    You&apos;re all set — quick controls cheat sheet
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Switch between Touch and Keyboard views anytime.
                  </p>
                </div>

                <div
                  role="tablist"
                  aria-label="Controls cheat sheet mode"
                  className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-0.5 dark:border-white/8 dark:bg-[#0B101B]"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={controlsView === "touch"}
                    onClick={() => setControlsView("touch")}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                      controlsView === "touch"
                        ? "bg-white text-sky-700 shadow-xs dark:bg-[#182235] dark:text-sky-300"
                        : "text-slate-600 dark:text-slate-400"
                    }`}
                  >
                    <Hand className="h-3.5 w-3.5" />
                    Touch
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={controlsView === "keyboard"}
                    onClick={() => setControlsView("keyboard")}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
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
                  {/* Visual 3-Zone Touch Gesture Diagram */}
                  <div className="grid grid-cols-3 gap-2 rounded-2xl border border-slate-200 bg-slate-100 p-3 text-center text-slate-900 dark:border-white/10 dark:bg-[#0B101B] dark:text-white">
                    <div className="flex flex-col items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white px-2 py-4 shadow-2xs dark:border-white/10 dark:bg-white/5 dark:shadow-none">
                      <span className="text-sm font-bold text-sky-600 dark:text-sky-400">
                        « 10s
                      </span>
                      <span className="text-[11px] font-medium text-slate-800 dark:text-slate-200">
                        Left Double-Tap
                      </span>
                      <span className="text-[10px] text-slate-500 dark:text-slate-400">
                        Rewind 10s
                      </span>
                    </div>
                    <div className="flex flex-col items-center justify-center gap-1 rounded-xl border border-sky-500/35 bg-sky-500/10 px-2 py-4">
                      <span className="text-sm font-bold text-slate-900 dark:text-white">
                        Play / Pause
                      </span>
                      <span className="text-[11px] font-medium text-sky-700 dark:text-sky-200">
                        Center Double-Tap
                      </span>
                      <span className="text-[10px] text-slate-600 dark:text-slate-300">
                        Single-tap hides HUD
                      </span>
                    </div>
                    <div className="flex flex-col items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white px-2 py-4 shadow-2xs dark:border-white/10 dark:bg-white/5 dark:shadow-none">
                      <span className="text-sm font-bold text-sky-600 dark:text-sky-400">
                        10s »
                      </span>
                      <span className="text-[11px] font-medium text-slate-800 dark:text-slate-200">
                        Right Double-Tap
                      </span>
                      <span className="text-[10px] text-slate-500 dark:text-slate-400">
                        Forward 10s
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:border-white/8 dark:bg-[#0B101B] dark:text-slate-300">
                    <Volume2 className="h-4 w-4 shrink-0 text-sky-500" />
                    <span>
                      <strong className="font-semibold text-slate-900 dark:text-white">
                        Volume Swipe:
                      </strong>{" "}
                      Drag up or down on the right half of the video in Watch or
                      Fullscreen mode.
                    </span>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {KEYBOARD_SHORTCUTS.map((item) => (
                    <div
                      key={item.keys}
                      className="flex flex-col gap-1 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-white/8 dark:bg-[#0B101B]"
                    >
                      <kbd className="w-fit rounded-md border border-slate-300 bg-white px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-800 shadow-2xs dark:border-white/15 dark:bg-[#182235] dark:text-sky-300">
                        {item.keys}
                      </kbd>
                      <span className="text-[11px] text-slate-600 dark:text-slate-300">
                        {item.action}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <div className="rounded-xl border border-sky-500/20 bg-sky-500/8 px-3.5 py-2.5 text-xs text-sky-900 dark:text-sky-200">
                <strong className="font-semibold">Tip:</strong> Reopen this
                wizard or explore full guides anytime from{" "}
                <span className="font-semibold">More (⋯) → Setup Guide</span>.
              </div>
            </>
          )}
        </div>

        {/* Sticky Safe-Area Footer */}
        <div className="safe-area-modal-footer flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/90 px-4 py-3 sm:px-6 dark:border-white/8 dark:bg-[#0B101B]/90">
          <div>
            {step > 1 ? (
              <button
                type="button"
                onClick={() => setStep(step === 3 ? 2 : 1)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:border-white/10 dark:bg-[#182235] dark:text-slate-200 dark:hover:bg-white/10"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back
              </button>
            ) : (
              <span className="text-[11px] text-slate-400">
                Takes under 30 seconds
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {step < 3 ? (
              <button
                type="button"
                onClick={handleNext}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-sky-500"
              >
                Next
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => handleFinish(false)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:border-white/10 dark:bg-[#182235] dark:text-slate-200 dark:hover:bg-white/10"
                >
                  <Check className="h-3.5 w-3.5 text-emerald-500" />
                  Go to Workspace
                </button>
                <button
                  type="button"
                  onClick={() => handleFinish(true)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-sky-500"
                >
                  <Film className="h-3.5 w-3.5" />
                  Open a Video
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
