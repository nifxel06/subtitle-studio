"use client";

import { useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Cpu,
  Eye,
  EyeOff,
  FileText,
  Globe,
  KeyRound,
  Loader2,
  ShieldCheck,
  Sparkles,
  Wand2,
  X,
  Zap,
} from "lucide-react";
import { ExternalGetButton } from "@/components/studio/ExternalGetButton";
import { LanguageCombobox } from "@/components/studio/LanguageCombobox";
import { findLanguageByCodeOrName } from "@/lib/ai/languages";
import {
  MT_PROVIDER_META,
  buildDefaultMtConfig,
  isChromeBuiltinTranslatorAvailable,
  testMtConnection,
  type MtProviderConfig,
  type MtProviderId,
} from "@/lib/ai/mt";
import {
  AI_PROVIDER_LINKS,
  MT_PROVIDER_LINKS,
} from "@/lib/ai/provider-links";
import {
  PROVIDER_DEFAULTS,
  startOpenRouterPkce,
  testProviderConnection,
  type ConnectionTestResult,
  type ProviderConfig,
  type ProviderId,
} from "@/lib/ai/providers";
import { cn } from "@/lib/cn";
import {
  applyProfile,
  getStorageMode,
  markSetupCompleted,
  saveProfile,
  setStorageMode,
  type AppliedProfileResult,
  type KeyStorageMode,
} from "@/lib/storage";
import { QC_PROFILES, type QcProfileId } from "@/lib/subtitles/tools";

type SetupTrack = "free-mt" | "ai" | "official-mt" | "editor-only";

const AI_PROVIDERS: ReadonlyArray<{ id: ProviderId; label: string; badge: string }> = [
  { id: "gemini", label: "Google Gemini", badge: "Helium Low · Free tier" },
  { id: "openrouter", label: "OpenRouter", badge: "1-Click OAuth · Multi-Model" },
  { id: "openai", label: "OpenAI", badge: "GPT-6 Luna" },
  { id: "anthropic", label: "Anthropic Claude", badge: "Claude Haiku 5.5" },
  { id: "deepseek", label: "DeepSeek", badge: "V4.1 Flash · Ultra-cheap" },
  { id: "custom", label: "Custom / Ollama", badge: "Local · OpenAI API" },
];

const FREE_MT_PROVIDERS: readonly MtProviderId[] = [
  "mymemory",
  "chrome-builtin",
];

const OFFICIAL_MT_PROVIDERS: readonly MtProviderId[] = [
  "microsoft-translator",
  "google-translate",
  "deepl",
  "libretranslate",
];

const WIZARD_QC_PROFILES: readonly QcProfileId[] = [
  "youtube",
  "netflix-adult",
  "netflix-kids",
];

function buildFreshAiConfig(provider: ProviderId): ProviderConfig {
  const defaults = PROVIDER_DEFAULTS[provider];
  return {
    provider,
    apiKey: "",
    model: defaults.defaultModel,
    baseUrl: provider === "custom" ? defaults.defaultBaseUrl : "",
    speedPreset: "balanced",
    maxSpendUsd: 0.5,
    inputPricePer1M: defaults.inputPricePer1M,
    outputPricePer1M: defaults.outputPricePer1M,
    ...(defaults.defaultThinkingLevel
      ? { geminiThinkingLevel: defaults.defaultThinkingLevel }
      : {}),
  };
}

function getSmartProfileName(
  track: SetupTrack,
  aiProvider: ProviderId,
  mtProvider: MtProviderId,
  targetLang: string
): string {
  const targetDisplay =
    findLanguageByCodeOrName(targetLang)?.name ?? targetLang;
  if (track === "ai") {
    const label =
      AI_PROVIDERS.find((p) => p.id === aiProvider)?.label ?? aiProvider;
    return `${label} · ${targetDisplay}`;
  }
  if (track === "free-mt") {
    return `${MT_PROVIDER_META[mtProvider].label} · Free`;
  }
  return `${MT_PROVIDER_META[mtProvider].label} · ${targetDisplay}`;
}

export interface SetupGuideModalProps {
  open: boolean;
  onClose: () => void;
  onCompleted: (applied: AppliedProfileResult | null) => void;
  onOpenTutorial: () => void;
}

export function SetupGuideModal({
  open,
  onClose,
  onCompleted,
  onOpenTutorial,
}: SetupGuideModalProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [track, setTrack] = useState<SetupTrack>("ai");

  const [aiConfig, setAiConfig] = useState<ProviderConfig>(() =>
    buildFreshAiConfig("gemini")
  );
  const [mtConfig, setMtConfig] = useState<MtProviderConfig>(() =>
    buildDefaultMtConfig("mymemory")
  );
  const [showKey, setShowKey] = useState(false);
  const [storageMode, setStorageModeState] = useState<KeyStorageMode>(() =>
    getStorageMode()
  );
  const [chromeAvailable] = useState<boolean>(() =>
    isChromeBuiltinTranslatorAvailable()
  );

  // Connection test
  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] = useState<ConnectionTestResult | null>(
    null
  );
  const [isStartingPkce, setIsStartingPkce] = useState(false);

  // Step 3 defaults & profile name
  const [sourceLang, setSourceLang] = useState("en");
  const [targetLang, setTargetLang] = useState("ms");
  const [qcProfile, setQcProfile] = useState<QcProfileId>("youtube");
  const [customName, setCustomName] = useState<string>("");
  const [isSaving, setIsSaving] = useState(false);

  if (!open) return null;

  const suggestedName = getSmartProfileName(
    track,
    aiConfig.provider,
    mtConfig.provider,
    targetLang
  );
  const displayedProfileName = customName || suggestedName;

  const handleSelectTrack = (nextTrack: SetupTrack) => {
    setTrack(nextTrack);
    setTestResult(null);
    if (nextTrack === "free-mt") {
      setMtConfig(buildDefaultMtConfig("mymemory"));
    } else if (nextTrack === "official-mt") {
      setMtConfig(buildDefaultMtConfig("microsoft-translator"));
    }
  };

  const handleSkip = () => {
    markSetupCompleted(true);
    onClose();
  };

  const handleContinueFromStep1 = () => {
    if (track === "editor-only") {
      markSetupCompleted(true);
      onCompleted(null);
      onClose();
      return;
    }
    setStep(2);
  };

  const handleModeChange = (mode: KeyStorageMode) => {
    setStorageMode(mode);
    setStorageModeState(mode);
  };

  const handleStartOpenRouterPkce = async () => {
    setIsStartingPkce(true);
    try {
      const callbackUrl = `${window.location.origin}/auth/openrouter/callback`;
      await startOpenRouterPkce({ callbackUrl, redirect: true });
    } catch {
      setIsStartingPkce(false);
    }
  };

  const handleTestConnection = async () => {
    setIsTesting(true);
    setTestResult(null);
    try {
      const res =
        track === "ai"
          ? await testProviderConnection(aiConfig)
          : await testMtConnection(mtConfig);
      setTestResult(res);
    } finally {
      setIsTesting(false);
    }
  };

  const handleSaveAndStart = async () => {
    setIsSaving(true);
    try {
      const finalName = displayedProfileName.trim() || suggestedName;
      const isAiTrack = track === "ai";
      const saved = await saveProfile(
        {
          name: finalName,
          engineMode: isAiTrack ? "ai" : "mt",
          ...(isAiTrack ? { aiConfig } : { mtConfig }),
          defaultSourceLang: sourceLang,
          defaultTargetLang: targetLang,
          qcProfile,
        },
        isAiTrack
          ? { aiKey: aiConfig.apiKey }
          : { mtKey: mtConfig.apiKey }
      );
      const applied = await applyProfile(saved.id);
      markSetupCompleted(true);
      onCompleted(applied);
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  const activeAiLinks = AI_PROVIDER_LINKS[aiConfig.provider];
  const activeMtLinks = MT_PROVIDER_LINKS[mtConfig.provider];
  const activeMtMeta = MT_PROVIDER_META[mtConfig.provider];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 dark:bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="First-Run Setup Guide"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-zinc-800 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-emerald-300/80 dark:border-emerald-500/30 bg-emerald-100/75 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
              <Wand2 className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                Welcome to Subtitle Studio — Quick Setup
              </h2>
              <p className="text-xs text-slate-600 dark:text-zinc-400">
                Step {step} of 3 · Keys stay in your browser and never touch a database
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleSkip}
            className="rounded-md p-1.5 text-slate-600 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-900 hover:text-slate-950 dark:hover:text-zinc-100"
            aria-label="Close setup guide"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Step Progress Strip */}
        <div className="grid grid-cols-3 border-b border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900/50 text-[11px]">
          {[
            { num: 1 as const, label: "1. Choose Track" },
            { num: 2 as const, label: "2. Connect & Get Key" },
            { num: 3 as const, label: "3. Save Profile" },
          ].map((item) => (
            <div
              key={item.num}
              className={cn(
                "px-4 py-2 text-center font-medium transition-colors",
                step === item.num
                  ? "border-b-2 border-emerald-400 bg-emerald-50/70 dark:bg-emerald-500/5 text-emerald-700 dark:text-emerald-300"
                  : step > item.num
                    ? "text-slate-700 dark:text-zinc-300"
                    : "text-slate-500 dark:text-zinc-500"
              )}
            >
              {item.label}
            </div>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-5">
          {step === 1 && (
            <div className="space-y-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                  How would you like to use Subtitle Studio?
                </h3>
                <p className="mt-1 text-xs text-slate-600 dark:text-zinc-400">
                  Pick a starting setup — you can switch engines or save multiple
                  named profiles anytime.
                </p>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => handleSelectTrack("free-mt")}
                  className={cn(
                    "flex flex-col items-start rounded-xl border p-4 text-left transition-colors",
                    track === "free-mt"
                      ? "border-sky-500 dark:border-sky-500/60 bg-sky-50 dark:bg-sky-500/10"
                      : "border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/40 hover:border-slate-300 dark:hover:border-zinc-700"
                  )}
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-zinc-100">
                      <Cpu className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                      <span>Free · No API Key Needed</span>
                    </span>
                    <span className="rounded-full border border-sky-300/80 dark:border-sky-500/30 bg-sky-100/75 dark:bg-sky-500/15 px-2 py-0.5 text-[10px] font-semibold text-sky-700 dark:text-sky-300">
                      Instant
                    </span>
                  </div>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-slate-600 dark:text-zinc-400">
                    Start translating immediately with MyMemory Free or Chrome
                    Built-in on-device translation. Zero signup required.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => handleSelectTrack("ai")}
                  className={cn(
                    "flex flex-col items-start rounded-xl border p-4 text-left transition-colors",
                    track === "ai"
                      ? "border-emerald-500/60 bg-emerald-50 dark:bg-emerald-500/10"
                      : "border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/40 hover:border-slate-300 dark:hover:border-zinc-700"
                  )}
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-zinc-100">
                      <Sparkles className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                      <span>Best Quality · AI / LLM (BYOK)</span>
                    </span>
                    <span className="rounded-full border border-emerald-300/80 dark:border-emerald-500/30 bg-emerald-100/75 dark:bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                      Recommended
                    </span>
                  </div>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-slate-600 dark:text-zinc-400">
                    Context-aware dialogue, Show Bible glossaries, and CPS
                    rewrites via Gemini Helium, OpenRouter, OpenAI, Claude,
                    DeepSeek, or local Ollama.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => handleSelectTrack("official-mt")}
                  className={cn(
                    "flex flex-col items-start rounded-xl border p-4 text-left transition-colors",
                    track === "official-mt"
                      ? "border-sky-500 dark:border-sky-500/60 bg-sky-50 dark:bg-sky-500/10"
                      : "border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/40 hover:border-slate-300 dark:hover:border-zinc-700"
                  )}
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-zinc-100">
                      <Globe className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                      <span>Fast & Exact · Official MT</span>
                    </span>
                    <span className="rounded-full border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2 py-0.5 text-[10px] text-slate-700 dark:text-zinc-300">
                      2M free/mo
                    </span>
                  </div>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-slate-600 dark:text-zinc-400">
                    Connect Azure/Bing Translator, Google Cloud Translation,
                    DeepL Free/Pro, or self-hosted LibreTranslate.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => handleSelectTrack("editor-only")}
                  className={cn(
                    "flex flex-col items-start rounded-xl border p-4 text-left transition-colors",
                    track === "editor-only"
                      ? "border-slate-400 dark:border-zinc-500 bg-slate-100/80 dark:bg-zinc-800/60"
                      : "border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/40 hover:border-slate-300 dark:hover:border-zinc-700"
                  )}
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-zinc-100">
                      <FileText className="h-4 w-4 text-slate-700 dark:text-zinc-300" />
                      <span>Editor & Converter Only</span>
                    </span>
                    <span className="rounded-full border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2 py-0.5 text-[10px] text-slate-600 dark:text-zinc-400">
                      Offline
                    </span>
                  </div>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-slate-600 dark:text-zinc-400">
                    Skip translation setup and jump straight into editing,
                    syncing, QC checks, SDH cleaning, and format conversion.
                  </p>
                </button>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              {track === "ai" ? (
                <>
                  <div className="space-y-2">
                    <label
                      htmlFor="wizard-ai-provider"
                      className="text-xs font-medium text-slate-700 dark:text-zinc-300"
                    >
                      Select AI Provider
                    </label>
                    <select
                      id="wizard-ai-provider"
                      value={aiConfig.provider}
                      onChange={(e) => {
                        const next = e.target.value as ProviderId;
                        setAiConfig(buildFreshAiConfig(next));
                        setTestResult(null);
                      }}
                      className="w-full rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-900 px-3 py-2 text-sm text-slate-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                    >
                      {AI_PROVIDERS.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.label} — {p.badge}
                        </option>
                      ))}
                    </select>
                  </div>

                  {aiConfig.provider === "openrouter" && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-300/80 dark:border-emerald-500/30 bg-emerald-50/70 dark:bg-emerald-500/5 px-3.5 py-2.5">
                      <span className="text-xs text-emerald-800 dark:text-emerald-200">
                        Prefer 1-click sign-in without copying a key?
                      </span>
                      <button
                        type="button"
                        disabled={isStartingPkce}
                        onClick={() => void handleStartOpenRouterPkce()}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 dark:bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-white dark:text-zinc-950 hover:bg-emerald-500 dark:hover:bg-emerald-400 disabled:opacity-50"
                      >
                        {isStartingPkce ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Zap className="h-3.5 w-3.5" />
                        )}
                        <span>Connect with OpenRouter (PKCE)</span>
                      </button>
                    </div>
                  )}

                  {aiConfig.provider === "custom" && (
                    <div className="flex flex-col gap-1.5">
                      <label
                        htmlFor="wizard-custom-url"
                        className="text-xs font-medium text-slate-700 dark:text-zinc-300"
                      >
                        OpenAI-Compatible Base URL
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          id="wizard-custom-url"
                          type="url"
                          value={aiConfig.baseUrl ?? ""}
                          onChange={(e) =>
                            setAiConfig((prev) => ({
                              ...prev,
                              baseUrl: e.target.value,
                            }))
                          }
                          placeholder={PROVIDER_DEFAULTS.custom.defaultBaseUrl}
                          className="flex-1 rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-900 px-3 py-2 font-mono text-xs text-slate-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                        />
                        <ExternalGetButton
                          href={activeAiLinks.keyUrl}
                          label={activeAiLinks.buttonLabel}
                        />
                      </div>
                    </div>
                  )}

                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="wizard-ai-key"
                      className="text-xs font-medium text-slate-700 dark:text-zinc-300"
                    >
                      {aiConfig.provider === "custom"
                        ? "API Key (Optional for local Ollama)"
                        : "API Key"}
                    </label>
                    <div className="flex items-center gap-2">
                      <div className="relative flex-1">
                        <input
                          id="wizard-ai-key"
                          type={showKey ? "text" : "password"}
                          value={aiConfig.apiKey}
                          onChange={(e) =>
                            setAiConfig((prev) => ({
                              ...prev,
                              apiKey: e.target.value,
                            }))
                          }
                          placeholder={
                            aiConfig.provider === "custom"
                              ? "Leave blank for local Ollama"
                              : "Paste your API key..."
                          }
                          autoComplete="off"
                          spellCheck={false}
                          className="w-full rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-900 py-2 pl-3 pr-9 font-mono text-xs text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-600 focus:border-emerald-500 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setShowKey((s) => !s)}
                          className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200"
                          aria-label={showKey ? "Hide API key" : "Show API key"}
                        >
                          {showKey ? (
                            <EyeOff className="h-3.5 w-3.5" />
                          ) : (
                            <Eye className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                      <ExternalGetButton
                        href={activeAiLinks.keyUrl}
                        label={activeAiLinks.buttonLabel}
                        variant="emerald"
                      />
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-zinc-500">
                      {activeAiLinks.hint}
                    </p>
                  </div>
                </>
              ) : (
                <>
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {(track === "free-mt"
                      ? FREE_MT_PROVIDERS
                      : OFFICIAL_MT_PROVIDERS
                    ).map((pid) => {
                      const meta = MT_PROVIDER_META[pid];
                      const selected = mtConfig.provider === pid;
                      return (
                        <button
                          key={pid}
                          type="button"
                          onClick={() => {
                            setMtConfig(buildDefaultMtConfig(pid));
                            setTestResult(null);
                          }}
                          className={cn(
                            "flex flex-col items-start rounded-xl border p-3 text-left transition-colors",
                            selected
                              ? "border-sky-500 dark:border-sky-500/60 bg-sky-50 dark:bg-sky-500/10"
                              : "border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/40 hover:border-slate-300 dark:hover:border-zinc-700"
                          )}
                        >
                          <div className="flex w-full items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
                              {meta.label}
                            </span>
                            <span className="rounded-full border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2 py-0.5 font-mono text-[10px] text-slate-700 dark:text-zinc-300">
                              {meta.badge}
                            </span>
                          </div>
                          <p className="mt-1 text-[11px] text-slate-600 dark:text-zinc-400">
                            {meta.description}
                          </p>
                        </button>
                      );
                    })}
                  </div>

                  {mtConfig.provider === "chrome-builtin" && (
                    <div className="space-y-1.5 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/40 p-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-slate-800 dark:text-zinc-200">
                          {chromeAvailable
                            ? "Chrome Built-in Translator is ready on this browser!"
                            : "Not detected on this browser (requires Chrome 138+ Desktop)."}
                        </span>
                        <ExternalGetButton
                          href={activeMtLinks.keyUrl}
                          label={activeMtLinks.buttonLabel}
                          variant="sky"
                          className="py-1"
                        />
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-zinc-500">
                        {activeMtLinks.hint}
                      </p>
                    </div>
                  )}

                  {mtConfig.provider === "mymemory" && (
                    <div className="flex flex-col gap-1.5">
                      <label
                        htmlFor="wizard-mymemory-email"
                        className="text-xs font-medium text-slate-700 dark:text-zinc-300"
                      >
                        Optional Email (lifts free quota ~5k → ~50k chars/day)
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          id="wizard-mymemory-email"
                          type="email"
                          value={mtConfig.email ?? ""}
                          onChange={(e) =>
                            setMtConfig((prev) => ({
                              ...prev,
                              email: e.target.value,
                            }))
                          }
                          placeholder="you@example.com (optional — leave blank to start right away)"
                          className="flex-1 rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-900 px-3 py-2 text-xs text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-600 focus:border-sky-500 focus:outline-none"
                        />
                        <ExternalGetButton
                          href={activeMtLinks.keyUrl}
                          label={activeMtLinks.buttonLabel}
                          variant="sky"
                        />
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-zinc-500">
                        {activeMtLinks.hint}
                      </p>
                    </div>
                  )}

                  {mtConfig.provider === "libretranslate" && (
                    <div className="flex flex-col gap-1.5">
                      <label
                        htmlFor="wizard-lt-url"
                        className="text-xs font-medium text-slate-700 dark:text-zinc-300"
                      >
                        LibreTranslate Server Base URL
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          id="wizard-lt-url"
                          type="url"
                          value={mtConfig.baseUrl ?? "http://localhost:5000"}
                          onChange={(e) =>
                            setMtConfig((prev) => ({
                              ...prev,
                              baseUrl: e.target.value,
                            }))
                          }
                          placeholder="http://localhost:5000"
                          className="flex-1 rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-900 px-3 py-2 font-mono text-xs text-slate-900 dark:text-zinc-100 focus:border-sky-500 focus:outline-none"
                        />
                        <ExternalGetButton
                          href={activeMtLinks.docsUrl ?? activeMtLinks.keyUrl}
                          label="Docs ↗"
                        />
                      </div>
                    </div>
                  )}

                  {(activeMtMeta.requiresKey ||
                    mtConfig.provider === "libretranslate") && (
                    <div className="flex flex-col gap-1.5">
                      <label
                        htmlFor="wizard-mt-key"
                        className="text-xs font-medium text-slate-700 dark:text-zinc-300"
                      >
                        {mtConfig.provider === "microsoft-translator"
                          ? "Azure Subscription Key"
                          : mtConfig.provider === "libretranslate"
                            ? "API Key (Optional)"
                            : "API Key"}
                      </label>
                      <div className="flex items-center gap-2">
                        <div className="relative flex-1">
                          <input
                            id="wizard-mt-key"
                            type={showKey ? "text" : "password"}
                            value={mtConfig.apiKey ?? ""}
                            onChange={(e) =>
                              setMtConfig((prev) => ({
                                ...prev,
                                apiKey: e.target.value,
                              }))
                            }
                            placeholder="Paste API key..."
                            autoComplete="off"
                            spellCheck={false}
                            className="w-full rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-900 py-2 pl-3 pr-9 font-mono text-xs text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-600 focus:border-sky-500 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => setShowKey((s) => !s)}
                            className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200"
                            aria-label={showKey ? "Hide API key" : "Show API key"}
                          >
                            {showKey ? (
                              <EyeOff className="h-3.5 w-3.5" />
                            ) : (
                              <Eye className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </div>
                        <ExternalGetButton
                          href={activeMtLinks.keyUrl}
                          label={activeMtLinks.buttonLabel}
                          variant="sky"
                        />
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-zinc-500">
                        {activeMtLinks.hint}
                      </p>
                    </div>
                  )}

                  {mtConfig.provider === "microsoft-translator" && (
                    <div className="flex flex-col gap-1.5">
                      <label
                        htmlFor="wizard-azure-region"
                        className="text-xs font-medium text-slate-700 dark:text-zinc-300"
                      >
                        Azure Resource Region (Optional for Global)
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          id="wizard-azure-region"
                          type="text"
                          value={mtConfig.region ?? ""}
                          onChange={(e) =>
                            setMtConfig((prev) => ({
                              ...prev,
                              region: e.target.value,
                            }))
                          }
                          placeholder="e.g. southeastasia, eastus"
                          className="flex-1 rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-900 px-3 py-2 font-mono text-xs text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-600 focus:border-sky-500 focus:outline-none"
                        />
                        {activeMtLinks.regionUrl && (
                          <ExternalGetButton
                            href={activeMtLinks.regionUrl}
                            label="Regions ↗"
                          />
                        )}
                      </div>
                    </div>
                  )}
                </>
              )}

              {/* Key Storage Mode */}
              <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/40 p-3">
                <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-zinc-300">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>Where should your API key be stored?</span>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => handleModeChange("session")}
                    className={cn(
                      "rounded-lg border px-3 py-2 text-left text-xs transition-colors",
                      storageMode === "session"
                        ? "border-emerald-400 dark:border-emerald-500/50 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-800 dark:text-emerald-200"
                        : "border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-slate-600 dark:text-zinc-400 hover:border-slate-300 dark:hover:border-zinc-700"
                    )}
                  >
                    <div className="font-semibold">Session Only (Default)</div>
                    <div className="mt-0.5 text-[11px] opacity-80">
                      Cleared when you close this browser tab.
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleModeChange("local")}
                    className={cn(
                      "rounded-lg border px-3 py-2 text-left text-xs transition-colors",
                      storageMode === "local"
                        ? "border-amber-400 dark:border-amber-500/50 bg-amber-50 dark:bg-amber-500/10 text-amber-900 dark:text-amber-200"
                        : "border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-slate-600 dark:text-zinc-400 hover:border-slate-300 dark:hover:border-zinc-700"
                    )}
                  >
                    <div className="font-semibold">Remember on This Device</div>
                    <div className="mt-0.5 text-[11px] opacity-80">
                      Saved in localStorage across browser restarts.
                    </div>
                  </button>
                </div>
              </div>

              {/* Test Connection */}
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled={isTesting}
                  onClick={() => void handleTestConnection()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-800 px-3 py-1.5 text-xs font-medium text-slate-900 dark:text-zinc-100 hover:bg-slate-200 dark:hover:bg-zinc-700 disabled:opacity-50"
                >
                  {isTesting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <KeyRound className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  )}
                  <span>Test Connection</span>
                </button>
                <span className="text-[11px] text-slate-500 dark:text-zinc-500">
                  Optional — you can also continue and paste a key later.
                </span>
              </div>

              {testResult && (
                <div
                  className={cn(
                    "flex items-start gap-2 rounded-lg border px-3 py-2 text-xs",
                    testResult.ok
                      ? "border-emerald-300/80 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-800 dark:text-emerald-200"
                      : "border-rose-300 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-rose-800 dark:text-rose-200"
                  )}
                >
                  {testResult.ok ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
                  )}
                  <span>{testResult.message}</span>
                </div>
              )}
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                  Set Your Defaults & Name This Profile
                </h3>
                <p className="mt-1 text-xs text-slate-600 dark:text-zinc-400">
                  Save this setup as a reusable profile so you can switch between
                  Free MT, Gemini, OpenAI, or DeepL in one click.
                </p>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <LanguageCombobox
                  id="wizard-default-source-lang"
                  label="Default Source Language"
                  value={sourceLang}
                  onChange={setSourceLang}
                  allowAuto={
                    track === "ai"
                      ? true
                      : MT_PROVIDER_META[mtConfig.provider].supportsAutoSource
                  }
                  autoDisabledReason={
                    track !== "ai" &&
                    !MT_PROVIDER_META[mtConfig.provider].supportsAutoSource
                      ? `${MT_PROVIDER_META[mtConfig.provider].label} requires an explicit source language`
                      : undefined
                  }
                  allowCustom={track === "ai"}
                  mtProvider={track !== "ai" ? mtConfig.provider : undefined}
                  roleType="source"
                />

                <LanguageCombobox
                  id="wizard-default-target-lang"
                  label="Default Target Language"
                  value={targetLang}
                  onChange={setTargetLang}
                  allowAuto={false}
                  allowCustom={track === "ai"}
                  mtProvider={track !== "ai" ? mtConfig.provider : undefined}
                  roleType="target"
                />
              </div>

              <div className="space-y-1.5">
                <span className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                  QC Style Profile
                </span>
                <div className="grid gap-2 sm:grid-cols-3">
                  {WIZARD_QC_PROFILES.map((pid) => {
                    const spec = QC_PROFILES[pid];
                    return (
                      <button
                        key={pid}
                        type="button"
                        onClick={() => setQcProfile(pid)}
                        className={cn(
                          "rounded-lg border px-3 py-2 text-left text-xs transition-colors",
                          qcProfile === pid
                            ? "border-emerald-400 dark:border-emerald-500/50 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-800 dark:text-emerald-200"
                            : "border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900/50 text-slate-700 dark:text-zinc-300 hover:border-slate-300 dark:hover:border-zinc-700"
                        )}
                      >
                        <div className="font-semibold">{spec.label}</div>
                        <div className="mt-0.5 font-mono text-[10px] opacity-80">
                          {spec.maxCps} CPS · {spec.maxCharsPerLine} ch/line
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                  Profile Name
                </span>
                <input
                  type="text"
                  value={displayedProfileName}
                  onChange={(e) => setCustomName(e.target.value)}
                  placeholder={suggestedName}
                  className="rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-900 px-3 py-2 text-xs text-slate-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                />
                <span className="text-[11px] text-slate-500 dark:text-zinc-500">
                  Saved with a sync-ready UUID locally; API keys are stored
                  separately and never included in backups.
                </span>
              </label>

              <div className="flex items-center justify-between rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/40 px-3.5 py-2.5 text-xs text-slate-600 dark:text-zinc-400">
                <span>New to Subtitle Studio? Take a quick visual tour.</span>
                <button
                  type="button"
                  onClick={() => {
                    markSetupCompleted(true);
                    onClose();
                    onOpenTutorial();
                  }}
                  className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-300 hover:text-emerald-800 dark:hover:text-emerald-200"
                >
                  <BookOpen className="h-3.5 w-3.5" />
                  <span>View 1-min Tutorial</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900/50 px-5 py-3.5">
          <div className="flex items-center gap-2">
            {step > 1 ? (
              <button
                type="button"
                onClick={() => setStep((s) => (s === 3 ? 2 : 1))}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-900 px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-zinc-200 hover:bg-slate-200/80 dark:hover:bg-zinc-800"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Back</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSkip}
                className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200"
              >
                Skip for now
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {step > 1 && (
              <button
                type="button"
                onClick={handleSkip}
                className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200"
              >
                Skip for now
              </button>
            )}

            {step === 1 && (
              <button
                type="button"
                onClick={handleContinueFromStep1}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 dark:bg-emerald-500 px-4 py-1.5 text-xs font-semibold text-white dark:text-zinc-950 hover:bg-emerald-500 dark:hover:bg-emerald-400"
              >
                <span>
                  {track === "editor-only" ? "Start Editing" : "Continue"}
                </span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}

            {step === 2 && (
              <button
                type="button"
                onClick={() => setStep(3)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 dark:bg-emerald-500 px-4 py-1.5 text-xs font-semibold text-white dark:text-zinc-950 hover:bg-emerald-500 dark:hover:bg-emerald-400"
              >
                <span>Next: Defaults & Profile</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}

            {step === 3 && (
              <button
                type="button"
                disabled={isSaving}
                onClick={() => void handleSaveAndStart()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 dark:bg-emerald-500 px-4 py-1.5 text-xs font-semibold text-white dark:text-zinc-950 hover:bg-emerald-500 dark:hover:bg-emerald-400 disabled:opacity-50"
              >
                {isSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>Save Profile & Start</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
