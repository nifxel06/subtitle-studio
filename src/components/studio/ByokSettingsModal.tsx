"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  BookmarkPlus,
  CheckCircle2,
  Cpu,
  ExternalLink,
  Eye,
  EyeOff,
  Globe,
  Info,
  KeyRound,
  Layers,
  Loader2,
  Pencil,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import { ExternalGetButton } from "@/components/studio/ExternalGetButton";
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
  SPEED_PRESET_MAP,
  fetchProviderModels,
  startOpenRouterPkce,
  testProviderConnection,
  type ConnectionTestResult,
  type GeminiThinkingLevel,
  type ProviderConfig,
  type ProviderId,
  type ProviderModelInfo,
  type SpeedPreset,
} from "@/lib/ai/providers";
import { cn } from "@/lib/cn";
import {
  applyProfile,
  clearAllKeys,
  deleteProfile,
  getActiveProfileId,
  getStorageMode,
  listProfiles,
  loadMtConfig,
  loadProfileWithKeys,
  loadProviderConfig,
  renameProfile,
  saveMtConfig,
  saveProfile,
  saveProviderConfig,
  setStorageMode,
  type AppliedProfileResult,
  type KeyStorageMode,
  type StudioProfile,
} from "@/lib/storage";
import type { QcProfileId } from "@/lib/subtitles/tools";

const PROVIDER_LABELS: Record<ProviderId, string> = {
  openrouter: "OpenRouter",
  gemini: "Google Gemini",
  openai: "OpenAI",
  anthropic: "Anthropic Claude",
  deepseek: "DeepSeek",
  custom: "Custom OpenAI-Compatible",
};

const MT_PROVIDER_ORDER: readonly MtProviderId[] = [
  "mymemory",
  "chrome-builtin",
  "google-translate",
  "microsoft-translator",
  "deepl",
  "libretranslate",
];

const GEMINI_THINKING_LEVELS: ReadonlyArray<{
  id: GeminiThinkingLevel;
  label: string;
  hint: string;
}> = [
  { id: "minimal", label: "Minimal", hint: "Near-off, lowest latency" },
  { id: "low", label: "Low (Default)", hint: "Fast, low token cost" },
  { id: "medium", label: "Medium", hint: "Balanced reasoning" },
  { id: "high", label: "High", hint: "Deep context & nuance" },
  { id: "xhigh", label: "XHigh", hint: "Max reasoning depth" },
];

const CURATED_MODELS: Record<
  ProviderId,
  Array<{ id: string; label: string; inPrice: number; outPrice: number }>
> = {
  openrouter: [
    {
      id: "google/gemini-helium",
      label: "Gemini Helium",
      inPrice: 1.5,
      outPrice: 7.5,
    },
    {
      id: "google/gemini-3.5-flash-lite",
      label: "Gemini 3.5 Flash-Lite",
      inPrice: 0.3,
      outPrice: 2.5,
    },
    {
      id: "openai/gpt-6-luna",
      label: "GPT-6 Luna",
      inPrice: 0.1,
      outPrice: 0.5,
    },
    {
      id: "anthropic/claude-haiku-5.5",
      label: "Claude Haiku 5.5",
      inPrice: 0.1,
      outPrice: 0.5,
    },
    {
      id: "deepseek/deepseek-v4.1-flash-1214",
      label: "DeepSeek V4.1 Flash",
      inPrice: 0.05,
      outPrice: 0.48,
    },
    {
      id: "openai/gpt-6.2-sol",
      label: "GPT-6.2 Sol",
      inPrice: 2.0,
      outPrice: 10.0,
    },
    {
      id: "anthropic/claude-sonnet-5.6",
      label: "Claude Sonnet 5.6",
      inPrice: 2.0,
      outPrice: 10.0,
    },
  ],
  gemini: [
    {
      id: "gemini-helium",
      label: "Gemini Helium (Default)",
      inPrice: 1.5,
      outPrice: 7.5,
    },
    {
      id: "gemini-3.5-flash-lite",
      label: "Gemini 3.5 Flash-Lite",
      inPrice: 0.3,
      outPrice: 2.5,
    },
    {
      id: "gemini-4-neon",
      label: "Gemini 4 Neon",
      inPrice: 3.0,
      outPrice: 15.0,
    },
    {
      id: "gemini-4-carbon",
      label: "Gemini 4 Carbon",
      inPrice: 4.0,
      outPrice: 20.0,
    },
  ],
  openai: [
    { id: "gpt-6-luna", label: "GPT-6 Luna", inPrice: 0.1, outPrice: 0.5 },
    { id: "gpt-6.1-terra", label: "GPT-6.1 Terra", inPrice: 1.0, outPrice: 5.0 },
    { id: "gpt-6.2-sol", label: "GPT-6.2 Sol", inPrice: 2.0, outPrice: 10.0 },
    { id: "gpt-6.3-astra", label: "GPT-6.3 Astra", inPrice: 8.0, outPrice: 40.0 },
  ],
  anthropic: [
    {
      id: "claude-haiku-5-5",
      label: "Claude Haiku 5.5",
      inPrice: 0.1,
      outPrice: 0.5,
    },
    {
      id: "claude-sonnet-5-6",
      label: "Claude Sonnet 5.6",
      inPrice: 2.0,
      outPrice: 10.0,
    },
    {
      id: "claude-opus-5-6",
      label: "Claude Opus 5.6",
      inPrice: 4.0,
      outPrice: 20.0,
    },
  ],
  deepseek: [
    {
      id: "deepseek-flash",
      label: "DeepSeek V4.1 Flash",
      inPrice: 0.15,
      outPrice: 0.6,
    },
    {
      id: "deepseek-v4-pro",
      label: "DeepSeek V4 Pro",
      inPrice: 0.55,
      outPrice: 1.65,
    },
  ],
  custom: [
    { id: "qwen3:14b", label: "Qwen 3 14B (Ollama)", inPrice: 0, outPrice: 0 },
    { id: "gemma3:12b", label: "Gemma 3 12B (Ollama)", inPrice: 0, outPrice: 0 },
    { id: "llama3.3", label: "Llama 3.3 (Ollama)", inPrice: 0, outPrice: 0 },
  ],
};

const KEY_PORTAL_LINKS = [
  { label: "Google AI Studio", href: AI_PROVIDER_LINKS.gemini.keyUrl },
  { label: "OpenAI", href: AI_PROVIDER_LINKS.openai.keyUrl },
  { label: "Anthropic", href: AI_PROVIDER_LINKS.anthropic.keyUrl },
  { label: "DeepSeek", href: AI_PROVIDER_LINKS.deepseek.keyUrl },
] as const;

function buildDefaultConfig(provider: ProviderId): ProviderConfig {
  const saved = loadProviderConfig(provider);
  if (saved) return saved;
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

function loadOrBuildMtConfig(provider: MtProviderId): MtProviderConfig {
  return loadMtConfig(provider) ?? buildDefaultMtConfig(provider);
}

function formatErrorBadge(result: ConnectionTestResult): string {
  if (result.ok) return `Connected (${result.latencyMs}ms)`;
  switch (result.errorCode) {
    case "auth":
      return "Invalid Key";
    case "quota":
      return "Out of Credits / Quota Reached";
    case "cors":
      return "CORS Blocked";
    case "rate_limit":
      return "Rate Limited (429)";
    case "network":
      return "Network / CORS Error";
    default:
      return "Connection Failed";
  }
}

export interface ByokSettingsModalProps {
  open: boolean;
  initialTab?: "llm" | "mt";
  defaultSourceLang?: string;
  defaultTargetLang?: string;
  qcProfile?: QcProfileId;
  onClose: () => void;
  onConfigSaved: (config: ProviderConfig | null) => void;
  onMtConfigSaved?: (config: MtProviderConfig | null) => void;
  onProfileApplied?: (applied: AppliedProfileResult) => void;
  onProfilesChanged?: () => void;
}

export function ByokSettingsModal({
  open,
  initialTab = "llm",
  defaultSourceLang = "en",
  defaultTargetLang = "Malay",
  qcProfile = "youtube",
  onClose,
  onConfigSaved,
  onMtConfigSaved,
  onProfileApplied,
  onProfilesChanged,
}: ByokSettingsModalProps) {
  const [activeTab, setActiveTab] = useState<"llm" | "mt">(initialTab);
  const [storageMode, setModeState] = useState<KeyStorageMode>(() =>
    getStorageMode()
  );

  // LLM state
  const [config, setConfig] = useState<ProviderConfig>(() => {
    const active = loadProviderConfig();
    return active ?? buildDefaultConfig("openrouter");
  });
  const [showKey, setShowKey] = useState(false);
  const [showCustomBaseUrl, setShowCustomBaseUrl] = useState(
    () => config.provider === "custom" || Boolean(config.baseUrl)
  );
  const [fetchedModels, setFetchedModels] = useState<ProviderModelInfo[]>([]);
  const [isFetchingModels, setIsFetchingModels] = useState(false);
  const [modelsError, setModelsError] = useState<string | null>(null);
  const [isStartingPkce, setIsStartingPkce] = useState(false);

  // MT state
  const [mtConfig, setMtConfig] = useState<MtProviderConfig>(() => {
    const active = loadMtConfig();
    return active ?? buildDefaultMtConfig("mymemory");
  });
  const [showMtKey, setShowMtKey] = useState(false);
  const [chromeAvailable] = useState<boolean>(() =>
    isChromeBuiltinTranslatorAvailable()
  );

  // Saved profile switcher/manager state
  const [profiles, setProfiles] = useState<StudioProfile[]>([]);
  const [selectedProfileId, setSelectedProfileId] = useState<string>("");
  const [profileName, setProfileName] = useState<string>("");
  const [profileNotice, setProfileNotice] = useState<string | null>(null);

  // Shared connection test state
  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] = useState<ConnectionTestResult | null>(
    null
  );

  const refreshProfiles = useCallback(async () => {
    const [list, activeId] = await Promise.all([
      listProfiles(),
      getActiveProfileId(),
    ]);
    setProfiles(list);
    if (activeId && list.some((p) => p.id === activeId)) {
      setSelectedProfileId(activeId);
      const found = list.find((p) => p.id === activeId);
      if (found) {
        setProfileName((prev) => prev || found.name);
      }
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void Promise.all([listProfiles(), getActiveProfileId()]).then(
      ([list, activeId]) => {
        if (cancelled) return;
        setProfiles(list);
        if (activeId && list.some((p) => p.id === activeId)) {
          setSelectedProfileId(activeId);
          const found = list.find((p) => p.id === activeId);
          if (found) setProfileName(found.name);
        }
      }
    );
    return () => {
      cancelled = true;
    };
  }, [open]);

  if (!open) return null;

  const activeAiLinks = AI_PROVIDER_LINKS[config.provider];
  const activeMtLinks = MT_PROVIDER_LINKS[mtConfig.provider];

  const handleLoadProfileIntoModal = async (profileId: string) => {
    setSelectedProfileId(profileId);
    setProfileNotice(null);
    if (!profileId) {
      setProfileName("");
      return;
    }
    const loaded = await loadProfileWithKeys(profileId);
    if (!loaded) return;
    setProfileName(loaded.profile.name);
    if (loaded.profile.aiConfig) {
      setConfig({
        ...loaded.profile.aiConfig,
        apiKey:
          loaded.keys.aiKey ??
          loadProviderConfig(loaded.profile.aiConfig.provider)?.apiKey ??
          "",
      });
    }
    if (loaded.profile.mtConfig) {
      setMtConfig({
        ...loaded.profile.mtConfig,
        apiKey:
          loaded.keys.mtKey ??
          loadMtConfig(loaded.profile.mtConfig.provider)?.apiKey,
      });
    }
    setActiveTab(loaded.profile.engineMode === "mt" ? "mt" : "llm");
    const applied = await applyProfile(profileId);
    if (applied) {
      onConfigSaved(applied.aiConfig);
      onMtConfigSaved?.(applied.mtConfig);
      onProfileApplied?.(applied);
      onProfilesChanged?.();
      setProfileNotice(`Loaded & activated profile "${loaded.profile.name}".`);
    }
  };

  const handleSaveAsProfile = async () => {
    const suggestedName =
      profileName.trim() ||
      (activeTab === "llm"
        ? `${PROVIDER_LABELS[config.provider]} · ${defaultTargetLang}`
        : `${MT_PROVIDER_META[mtConfig.provider].label} · ${defaultTargetLang}`);

    const normalizedAi: ProviderConfig = {
      ...config,
      apiKey: config.apiKey.trim(),
      model:
        config.model.trim() || PROVIDER_DEFAULTS[config.provider].defaultModel,
      baseUrl: config.baseUrl?.trim() || undefined,
      maxSpendUsd: Number.isFinite(config.maxSpendUsd)
        ? Math.max(0, config.maxSpendUsd)
        : 0.5,
      batchSize: Math.min(50, Math.max(5, Math.floor(config.batchSize ?? 25))),
      requestTimeoutMs: Math.min(
        300_000,
        Math.max(15_000, Math.floor(config.requestTimeoutMs ?? 60_000))
      ),
      ...(config.geminiThinkingLevel ||
      PROVIDER_DEFAULTS[config.provider].defaultThinkingLevel
        ? {
            geminiThinkingLevel:
              config.geminiThinkingLevel ??
              PROVIDER_DEFAULTS[config.provider].defaultThinkingLevel,
          }
        : {}),
    };

    const meta = MT_PROVIDER_META[mtConfig.provider];
    const normalizedMt: MtProviderConfig = {
      ...mtConfig,
      apiKey: mtConfig.apiKey?.trim() || undefined,
      region: mtConfig.region?.trim() || undefined,
      email: mtConfig.email?.trim() || undefined,
      baseUrl: mtConfig.baseUrl?.trim() || undefined,
      useProxy: meta.proxyRequiredInBrowser ? true : Boolean(mtConfig.useProxy),
      maxSpendUsd:
        mtConfig.maxSpendUsd !== undefined &&
        Number.isFinite(mtConfig.maxSpendUsd)
          ? Math.max(0, mtConfig.maxSpendUsd)
          : 1.0,
    };

    // If the user typed a different name than the currently selected profile, create a new profile
    const matchingSelected = profiles.find((p) => p.id === selectedProfileId);
    const updateExistingId =
      matchingSelected && matchingSelected.name === suggestedName
        ? matchingSelected.id
        : undefined;

    const saved = await saveProfile(
      {
        id: updateExistingId,
        name: suggestedName,
        engineMode: activeTab === "mt" ? "mt" : "ai",
        aiConfig: normalizedAi,
        mtConfig: normalizedMt,
        defaultSourceLang,
        defaultTargetLang,
        qcProfile,
      },
      {
        aiKey: normalizedAi.apiKey,
        mtKey: normalizedMt.apiKey,
      }
    );

    const applied = await applyProfile(saved.id);
    await refreshProfiles();
    setSelectedProfileId(saved.id);
    setProfileName(saved.name);

    if (applied) {
      onConfigSaved(applied.aiConfig);
      onMtConfigSaved?.(applied.mtConfig);
      onProfileApplied?.(applied);
    }
    onProfilesChanged?.();
    setProfileNotice(
      updateExistingId
        ? `Updated profile "${saved.name}" (rev ${saved.revision}).`
        : `Saved & activated profile "${saved.name}".`
    );
  };

  const handleRenameSelectedProfile = async () => {
    if (!selectedProfileId || !profileName.trim()) return;
    const renamed = await renameProfile(selectedProfileId, profileName.trim());
    if (renamed) {
      await refreshProfiles();
      onProfilesChanged?.();
      setProfileNotice(`Renamed profile to "${renamed.name}".`);
    }
  };

  const handleDeleteSelectedProfile = async () => {
    if (!selectedProfileId) return;
    const target = profiles.find((p) => p.id === selectedProfileId);
    await deleteProfile(selectedProfileId);
    setSelectedProfileId("");
    setProfileName("");
    await refreshProfiles();
    onProfilesChanged?.();
    setProfileNotice(
      target ? `Deleted profile "${target.name}".` : "Deleted profile."
    );
  };

  const handleProviderChange = (nextProvider: ProviderId) => {
    const nextConfig = buildDefaultConfig(nextProvider);
    setConfig(nextConfig);
    setShowCustomBaseUrl(
      nextProvider === "custom" || Boolean(nextConfig.baseUrl)
    );
    setFetchedModels([]);
    setModelsError(null);
    setTestResult(null);
  };

  const handleMtProviderChange = (nextProvider: MtProviderId) => {
    setMtConfig(loadOrBuildMtConfig(nextProvider));
    setTestResult(null);
  };

  const handleModeToggle = (nextMode: KeyStorageMode) => {
    setStorageMode(nextMode);
    setModeState(nextMode);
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

  const handleFetchModels = async () => {
    setIsFetchingModels(true);
    setModelsError(null);
    try {
      const models = await fetchProviderModels(config);
      setFetchedModels(models.slice(0, 120));
      if (models.length === 0) {
        setModelsError("No compatible models returned by provider.");
      }
    } catch (err) {
      setModelsError(
        err instanceof Error ? err.message : "Failed to fetch model list."
      );
    } finally {
      setIsFetchingModels(false);
    }
  };

  const handleTestConnection = async () => {
    setIsTesting(true);
    setTestResult(null);
    try {
      const res =
        activeTab === "llm"
          ? await testProviderConnection(config)
          : await testMtConnection(mtConfig);
      setTestResult(res);
    } finally {
      setIsTesting(false);
    }
  };

  const handleSave = () => {
    if (activeTab === "llm") {
      const normalized: ProviderConfig = {
        ...config,
        apiKey: config.apiKey.trim(),
        model:
          config.model.trim() || PROVIDER_DEFAULTS[config.provider].defaultModel,
        baseUrl: config.baseUrl?.trim() || undefined,
        maxSpendUsd: Number.isFinite(config.maxSpendUsd)
          ? Math.max(0, config.maxSpendUsd)
          : 0.5,
        batchSize: Math.min(
          50,
          Math.max(5, Math.floor(config.batchSize ?? 25))
        ),
        requestTimeoutMs: Math.min(
          300_000,
          Math.max(15_000, Math.floor(config.requestTimeoutMs ?? 60_000))
        ),
        ...(config.geminiThinkingLevel ||
        PROVIDER_DEFAULTS[config.provider].defaultThinkingLevel
          ? {
              geminiThinkingLevel:
                config.geminiThinkingLevel ??
                PROVIDER_DEFAULTS[config.provider].defaultThinkingLevel,
            }
          : {}),
      };
      saveProviderConfig(normalized);
      onConfigSaved(normalized);
    } else {
      const meta = MT_PROVIDER_META[mtConfig.provider];
      const normalizedMt: MtProviderConfig = {
        ...mtConfig,
        apiKey: mtConfig.apiKey?.trim() || undefined,
        region: mtConfig.region?.trim() || undefined,
        email: mtConfig.email?.trim() || undefined,
        baseUrl: mtConfig.baseUrl?.trim() || undefined,
        useProxy: meta.proxyRequiredInBrowser
          ? true
          : Boolean(mtConfig.useProxy),
        maxSpendUsd:
          mtConfig.maxSpendUsd !== undefined &&
          Number.isFinite(mtConfig.maxSpendUsd)
            ? Math.max(0, mtConfig.maxSpendUsd)
            : 1.0,
      };
      saveMtConfig(normalizedMt);
      onMtConfigSaved?.(normalizedMt);
    }
    onClose();
  };

  const handleClearAllKeys = () => {
    clearAllKeys();
    setConfig({ ...buildDefaultConfig(config.provider), apiKey: "" });
    setMtConfig(buildDefaultMtConfig(mtConfig.provider));
    setTestResult(null);
    setFetchedModels([]);
    onConfigSaved(null);
    onMtConfigSaved?.(null);
  };

  const curated = CURATED_MODELS[config.provider];
  const activeMtMeta = MT_PROVIDER_META[mtConfig.provider];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="byok-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 dark:bg-black/75 p-4 backdrop-blur-sm"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-zinc-800 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-emerald-300/80 dark:border-emerald-500/30 bg-emerald-100/75 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
              <KeyRound className="h-4 w-4" />
            </span>
            <div>
              <h2
                id="byok-modal-title"
                className="text-sm font-semibold text-slate-900 dark:text-zinc-100"
              >
                Translation Engine & BYOK Settings
              </h2>
              <p className="text-xs text-slate-600 dark:text-zinc-400">
                Keys stay in your browser (sessionStorage or opt-in localStorage). Never logged.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-slate-600 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-900 hover:text-slate-950 dark:hover:text-zinc-100"
            aria-label="Close BYOK settings"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Top Engine Mode Tabs */}
        <div className="border-b border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900/50 px-5 py-2.5">
          <div
            role="tablist"
            className="grid grid-cols-2 gap-1.5 rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-1"
          >
            <button
              role="tab"
              type="button"
              aria-selected={activeTab === "llm"}
              onClick={() => {
                setActiveTab("llm");
                setTestResult(null);
              }}
              className={cn(
                "inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors",
                activeTab === "llm"
                  ? "bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-200"
                  : "text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200"
              )}
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>AI / LLM (Context-Aware)</span>
            </button>
            <button
              role="tab"
              type="button"
              aria-selected={activeTab === "mt"}
              onClick={() => {
                setActiveTab("mt");
                setTestResult(null);
              }}
              className={cn(
                "inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors",
                activeTab === "mt"
                  ? "bg-sky-100 dark:bg-sky-500/20 text-sky-800 dark:text-sky-200"
                  : "text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200"
              )}
            >
              <Globe className="h-3.5 w-3.5" />
              <span>Machine Translation (Google, Bing, DeepL, Free)</span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {activeTab === "llm" ? (
            <>
              {/* Quick-Connect Bar */}
              <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900/50 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    disabled={isStartingPkce}
                    onClick={() => void handleStartOpenRouterPkce()}
                    className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 dark:bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-white dark:text-zinc-950 transition-colors hover:bg-emerald-500 dark:hover:bg-emerald-400 disabled:opacity-50"
                  >
                    {isStartingPkce ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Zap className="h-3.5 w-3.5" />
                    )}
                    <span>Connect with OpenRouter (PKCE)</span>
                  </button>

                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="text-slate-500 dark:text-zinc-500">Get API keys:</span>
                    {KEY_PORTAL_LINKS.map((link) => (
                      <a
                        key={link.label}
                        href={link.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-2 py-1 text-[11px] text-slate-700 dark:text-zinc-300 hover:border-slate-300 dark:hover:border-zinc-700 hover:text-slate-950 dark:hover:text-white"
                      >
                        <span>{link.label}</span>
                        <ExternalLink className="h-2.5 w-2.5 text-slate-500 dark:text-zinc-500" />
                      </a>
                    ))}
                  </div>
                </div>
              </div>

              {/* Provider & Key */}
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="flex flex-col gap-1.5">
                  <span className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                    LLM Provider
                  </span>
                  <select
                    value={config.provider}
                    onChange={(e) =>
                      handleProviderChange(e.target.value as ProviderId)
                    }
                    className="rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-900 px-3 py-2 text-sm text-slate-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                  >
                    {(Object.keys(PROVIDER_LABELS) as ProviderId[]).map((pid) => (
                      <option key={pid} value={pid}>
                        {PROVIDER_LABELS[pid]}
                      </option>
                    ))}
                  </select>
                </label>

                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="byok-ai-api-key"
                    className="text-xs font-medium text-slate-700 dark:text-zinc-300"
                  >
                    API Key
                  </label>
                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <input
                        id="byok-ai-api-key"
                        type={showKey ? "text" : "password"}
                        value={config.apiKey}
                        onChange={(e) =>
                          setConfig((prev) => ({
                            ...prev,
                            apiKey: e.target.value,
                          }))
                        }
                        placeholder={
                          config.provider === "custom"
                            ? "Optional for local Ollama/vLLM"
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
                  <p className="text-[11px] leading-snug text-slate-500 dark:text-zinc-500">
                    {activeAiLinks.hint}
                  </p>
                </div>
              </div>

              {config.provider === "gemini" && (
                <div className="flex items-start gap-2 rounded-lg border border-amber-300 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                  <span>
                    Note: Google&apos;s free Gemini API tier may use submitted prompts to
                    improve Google products, whereas paid Gemini API billing does not.
                    Keys are sent via the <code className="font-mono">x-goog-api-key</code>{" "}
                    header.
                  </span>
                </div>
              )}

              {/* Custom Base URL */}
              <div className="space-y-1.5">
                {config.provider !== "custom" && !showCustomBaseUrl ? (
                  <button
                    type="button"
                    onClick={() => setShowCustomBaseUrl(true)}
                    className="text-xs text-slate-500 dark:text-zinc-500 hover:text-slate-800 dark:hover:text-zinc-300"
                  >
                    + Override custom base URL (optional)
                  </button>
                ) : (
                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="byok-ai-base-url"
                      className="text-xs font-medium text-slate-700 dark:text-zinc-300"
                    >
                      Base URL{" "}
                      {config.provider === "custom"
                        ? "(OpenAI-compatible)"
                        : "(Optional Override)"}
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        id="byok-ai-base-url"
                        type="url"
                        value={config.baseUrl ?? ""}
                        onChange={(e) =>
                          setConfig((prev) => ({
                            ...prev,
                            baseUrl: e.target.value,
                          }))
                        }
                        placeholder={
                          PROVIDER_DEFAULTS[config.provider].defaultBaseUrl
                        }
                        className="flex-1 rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-900 px-3 py-2 font-mono text-xs text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-600 focus:border-emerald-500 focus:outline-none"
                      />
                      {activeAiLinks.docsUrl && (
                        <ExternalGetButton
                          href={activeAiLinks.docsUrl}
                          label="Docs ↗"
                        />
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Model ID + Fetch Models + Curated Presets */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-end gap-2">
                  <label className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <span className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                      Model ID
                    </span>
                    <input
                      type="text"
                      value={config.model}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          model: e.target.value,
                        }))
                      }
                      placeholder={
                        PROVIDER_DEFAULTS[config.provider].defaultModel
                      }
                      className="rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-900 px-3 py-2 font-mono text-xs text-slate-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                    />
                  </label>

                  <button
                    type="button"
                    disabled={isFetchingModels}
                    onClick={() => void handleFetchModels()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-800 px-3 py-2 text-xs font-medium text-slate-800 dark:text-zinc-200 hover:bg-slate-200 dark:hover:bg-zinc-700 disabled:opacity-50"
                  >
                    {isFetchingModels ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="h-3.5 w-3.5" />
                    )}
                    <span>Fetch Models</span>
                  </button>

                  {activeAiLinks.modelsUrl && (
                    <ExternalGetButton
                      href={activeAiLinks.modelsUrl}
                      label="Browse Models ↗"
                    />
                  )}
                </div>

                {modelsError && (
                  <p className="text-xs text-rose-600 dark:text-rose-400">{modelsError}</p>
                )}

                {fetchedModels.length > 0 && (
                  <select
                    aria-label="Select fetched model"
                    value={config.model}
                    onChange={(e) => {
                      const chosen = fetchedModels.find(
                        (m) => m.id === e.target.value
                      );
                      setConfig((prev) => ({
                        ...prev,
                        model: e.target.value,
                        ...(chosen?.inputPricePer1M !== undefined
                          ? { inputPricePer1M: chosen.inputPricePer1M }
                          : {}),
                        ...(chosen?.outputPricePer1M !== undefined
                          ? { outputPricePer1M: chosen.outputPricePer1M }
                          : {}),
                      }));
                    }}
                    className="w-full rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-900 px-3 py-1.5 font-mono text-xs text-slate-800 dark:text-zinc-200"
                  >
                    <option value={config.model}>
                      Fetched ({fetchedModels.length} models) — pick one...
                    </option>
                    {fetchedModels.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.id}
                      </option>
                    ))}
                  </select>
                )}

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-slate-500 dark:text-zinc-500">
                    Fast presets:
                  </span>
                  {curated.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() =>
                        setConfig((prev) => ({
                          ...prev,
                          model: preset.id,
                          inputPricePer1M: preset.inPrice,
                          outputPricePer1M: preset.outPrice,
                        }))
                      }
                      className={cn(
                        "rounded-md border px-2 py-1 text-[11px] transition-colors",
                        config.model === preset.id
                          ? "border-emerald-400 dark:border-emerald-500/50 bg-emerald-100/75 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                          : "border-slate-200 dark:border-zinc-800 bg-slate-100 dark:bg-zinc-900 text-slate-700 dark:text-zinc-300 hover:border-slate-300 dark:hover:border-zinc-700"
                      )}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>

                {(config.provider === "gemini" ||
                  (config.provider === "openrouter" &&
                    config.model.toLowerCase().startsWith("google/gemini-"))) && (
                  <div className="rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900/50 p-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-medium text-slate-700 dark:text-zinc-300">
                        Gemini Thinking Level
                      </span>
                      <span className="text-[10px] text-slate-500 dark:text-zinc-500">
                        Default: Low (fast &amp; cost-efficient for subtitles)
                      </span>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {GEMINI_THINKING_LEVELS.map((lvl) => {
                        const activeLevel =
                          config.geminiThinkingLevel ?? "low";
                        return (
                          <button
                            key={lvl.id}
                            type="button"
                            title={lvl.hint}
                            onClick={() =>
                              setConfig((prev) => ({
                                ...prev,
                                geminiThinkingLevel: lvl.id,
                              }))
                            }
                            className={cn(
                              "rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors",
                              activeLevel === lvl.id
                                ? "border-emerald-400 dark:border-emerald-500/50 bg-emerald-100/75 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                : "border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-slate-600 dark:text-zinc-400 hover:border-slate-300 dark:hover:border-zinc-700 hover:text-slate-900 dark:hover:text-zinc-200"
                            )}
                          >
                            {lvl.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* LLM Speed & Spend Cap */}
              <div className="grid gap-4 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/40 p-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <span className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                    Speed & Rate-Limit Preset
                  </span>
                  <div className="flex flex-col gap-1.5">
                    {(Object.keys(SPEED_PRESET_MAP) as SpeedPreset[]).map(
                      (key) => {
                        const info = SPEED_PRESET_MAP[key];
                        return (
                          <button
                            key={key}
                            type="button"
                            onClick={() =>
                              setConfig((prev) => ({
                                ...prev,
                                speedPreset: key,
                              }))
                            }
                            className={cn(
                              "flex items-center justify-between rounded-lg border px-3 py-1.5 text-left text-xs transition-colors",
                              config.speedPreset === key
                                ? "border-emerald-400 dark:border-emerald-500/50 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-800 dark:text-emerald-200"
                                : "border-slate-200 dark:border-zinc-800 bg-slate-50/90 dark:bg-zinc-950/70 text-slate-600 dark:text-zinc-400 hover:border-slate-300 dark:hover:border-zinc-700"
                            )}
                          >
                            <span className="font-medium capitalize">{key}</span>
                            <span className="font-mono text-[11px] opacity-80">
                              {info.concurrency}x · {info.delayMs}ms
                            </span>
                          </button>
                        );
                      }
                    )}
                  </div>
                </div>

                <div className="space-y-3">
                  <label className="flex flex-col gap-1">
                    <span className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                      Max Spend Cap ($ USD)
                    </span>
                    <input
                      type="number"
                      min={0}
                      step={0.1}
                      value={
                        Number.isFinite(config.maxSpendUsd)
                          ? config.maxSpendUsd
                          : 0
                      }
                      onChange={(e) => {
                        const raw = e.target.value;
                        const parsed = raw === "" ? 0 : Number(raw);
                        setConfig((prev) => ({
                          ...prev,
                          maxSpendUsd: Number.isFinite(parsed)
                            ? Math.max(0, parsed)
                            : prev.maxSpendUsd,
                        }));
                      }}
                      onBlur={() =>
                        setConfig((prev) => ({
                          ...prev,
                          maxSpendUsd: Number.isFinite(prev.maxSpendUsd)
                            ? Math.max(0, prev.maxSpendUsd)
                            : 0.5,
                        }))
                      }
                      className="rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-1.5 font-mono text-sm text-slate-900 dark:text-zinc-100"
                    />
                  </label>

                  <div className="grid grid-cols-2 gap-2">
                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] text-slate-600 dark:text-zinc-400">
                        Input $/1M tok
                      </span>
                      <input
                        type="number"
                        min={0}
                        step={0.01}
                        value={
                          config.inputPricePer1M !== undefined &&
                          Number.isFinite(config.inputPricePer1M)
                            ? config.inputPricePer1M
                            : 0
                        }
                        onChange={(e) => {
                          const raw = e.target.value;
                          const parsed = raw === "" ? 0 : Number(raw);
                          setConfig((prev) => ({
                            ...prev,
                            inputPricePer1M: Number.isFinite(parsed)
                              ? Math.max(0, parsed)
                              : prev.inputPricePer1M ?? 0,
                          }));
                        }}
                        className="rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2.5 py-1 font-mono text-xs text-slate-900 dark:text-zinc-100"
                      />
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] text-slate-600 dark:text-zinc-400">
                        Output $/1M tok
                      </span>
                      <input
                        type="number"
                        min={0}
                        step={0.01}
                        value={
                          config.outputPricePer1M !== undefined &&
                          Number.isFinite(config.outputPricePer1M)
                            ? config.outputPricePer1M
                            : 0
                        }
                        onChange={(e) => {
                          const raw = e.target.value;
                          const parsed = raw === "" ? 0 : Number(raw);
                          setConfig((prev) => ({
                            ...prev,
                            outputPricePer1M: Number.isFinite(parsed)
                              ? Math.max(0, parsed)
                              : prev.outputPricePer1M ?? 0,
                          }));
                        }}
                        className="rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2.5 py-1 font-mono text-xs text-slate-900 dark:text-zinc-100"
                      />
                    </label>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] text-slate-600 dark:text-zinc-400">
                        Batch Size (5–50)
                      </span>
                      <input
                        type="number"
                        min={5}
                        max={50}
                        value={
                          config.batchSize !== undefined &&
                          Number.isFinite(config.batchSize)
                            ? config.batchSize
                            : 25
                        }
                        onChange={(e) => {
                          const parsed = Number(e.target.value);
                          if (!Number.isFinite(parsed)) return;
                          setConfig((prev) => ({
                            ...prev,
                            batchSize: Math.floor(parsed),
                          }));
                        }}
                        onBlur={() =>
                          setConfig((prev) => ({
                            ...prev,
                            batchSize:
                              prev.batchSize !== undefined &&
                              Number.isFinite(prev.batchSize)
                                ? Math.min(50, Math.max(5, Math.floor(prev.batchSize)))
                                : 25,
                          }))
                        }
                        className="rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2.5 py-1 font-mono text-xs text-slate-900 dark:text-zinc-100"
                      />
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] text-slate-600 dark:text-zinc-400">
                        Timeout (15s–300s)
                      </span>
                      <input
                        type="number"
                        min={15}
                        max={300}
                        step={5}
                        value={
                          config.requestTimeoutMs !== undefined &&
                          Number.isFinite(config.requestTimeoutMs)
                            ? Math.round(config.requestTimeoutMs / 1000)
                            : 60
                        }
                        onChange={(e) => {
                          const parsed = Number(e.target.value);
                          if (!Number.isFinite(parsed)) return;
                          setConfig((prev) => ({
                            ...prev,
                            requestTimeoutMs: Math.round(parsed) * 1000,
                          }));
                        }}
                        onBlur={() =>
                          setConfig((prev) => {
                            const sec =
                              prev.requestTimeoutMs !== undefined &&
                              Number.isFinite(prev.requestTimeoutMs)
                                ? Math.round(prev.requestTimeoutMs / 1000)
                                : 60;
                            return {
                              ...prev,
                              requestTimeoutMs:
                                Math.min(300, Math.max(15, sec)) * 1000,
                            };
                          })
                        }
                        className="rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2.5 py-1 font-mono text-xs text-slate-900 dark:text-zinc-100"
                      />
                    </label>
                  </div>
                  <p className="text-[10px] leading-snug text-slate-500 dark:text-zinc-500">
                    Tip: Lower batch size (e.g. 8–10) and raise timeout (180–300s) for
                    slower CPU-hosted local models like Ollama.
                  </p>
                </div>
              </div>
            </>
          ) : (
            /* MACHINE TRANSLATION TAB */
            <>
              <div className="grid gap-2 sm:grid-cols-2">
                {MT_PROVIDER_ORDER.map((pid) => {
                  const meta = MT_PROVIDER_META[pid];
                  const selected = mtConfig.provider === pid;
                  return (
                    <button
                      key={pid}
                      type="button"
                      onClick={() => handleMtProviderChange(pid)}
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
                      <p className="mt-1 text-[11px] leading-relaxed text-slate-600 dark:text-zinc-400">
                        {meta.description}
                      </p>
                    </button>
                  );
                })}
              </div>

              {/* Provider-specific MT configuration */}
              <div className="space-y-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/40 p-4">
                {mtConfig.provider === "chrome-builtin" && (
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-3 py-2.5 text-xs">
                      <span className="flex items-center gap-2 text-slate-700 dark:text-zinc-300">
                        <Cpu className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                        <span>Browser On-Device Translator API</span>
                      </span>
                      <div className="flex items-center gap-2">
                        <span
                          className={cn(
                            "rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold",
                            chromeAvailable
                              ? "border-emerald-300 dark:border-emerald-500/40 bg-emerald-100/75 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                              : "border-amber-300 dark:border-amber-500/40 bg-amber-100/80 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300"
                          )}
                        >
                          {chromeAvailable
                            ? "Available on This Browser"
                            : "Unavailable (Chrome 138+ Desktop)"}
                        </span>
                        <ExternalGetButton
                          href={activeMtLinks.keyUrl}
                          label={activeMtLinks.buttonLabel}
                          variant="sky"
                          className="py-1"
                        />
                      </div>
                    </div>
                    <p className="text-[11px] leading-snug text-slate-500 dark:text-zinc-500">
                      {activeMtLinks.hint}
                    </p>
                  </div>
                )}

                {mtConfig.provider === "mymemory" && (
                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="byok-mt-mymemory-email"
                      className="text-xs font-medium text-slate-700 dark:text-zinc-300"
                    >
                      Optional Contact Email (lifts daily free limit ~5k → ~50k chars)
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        id="byok-mt-mymemory-email"
                        type="email"
                        value={mtConfig.email ?? ""}
                        onChange={(e) =>
                          setMtConfig((prev) => ({
                            ...prev,
                            email: e.target.value,
                          }))
                        }
                        placeholder="you@example.com (optional)"
                        className="flex-1 rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-xs text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-600 focus:border-sky-500 focus:outline-none"
                      />
                      <ExternalGetButton
                        href={activeMtLinks.keyUrl}
                        label={activeMtLinks.buttonLabel}
                        variant="sky"
                      />
                    </div>
                    <p className="text-[11px] leading-snug text-slate-500 dark:text-zinc-500">
                      {activeMtLinks.hint}
                    </p>
                  </div>
                )}

                {mtConfig.provider === "libretranslate" && (
                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="byok-mt-lt-url"
                      className="text-xs font-medium text-slate-700 dark:text-zinc-300"
                    >
                      LibreTranslate Server Base URL
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        id="byok-mt-lt-url"
                        type="url"
                        value={mtConfig.baseUrl ?? "http://localhost:5000"}
                        onChange={(e) =>
                          setMtConfig((prev) => ({
                            ...prev,
                            baseUrl: e.target.value,
                          }))
                        }
                        placeholder="http://localhost:5000"
                        className="flex-1 rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 font-mono text-xs text-slate-900 dark:text-zinc-100 focus:border-sky-500 focus:outline-none"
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
                      htmlFor="byok-mt-api-key"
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
                          id="byok-mt-api-key"
                          type={showMtKey ? "text" : "password"}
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
                          className="w-full rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 py-2 pl-3 pr-9 font-mono text-xs text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-600 focus:border-sky-500 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setShowMtKey((s) => !s)}
                          className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200"
                          aria-label={showMtKey ? "Hide MT key" : "Show MT key"}
                        >
                          {showMtKey ? (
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
                    <p className="text-[11px] leading-snug text-slate-500 dark:text-zinc-500">
                      {activeMtLinks.hint}
                    </p>
                  </div>
                )}

                {mtConfig.provider === "microsoft-translator" && (
                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="byok-mt-azure-region"
                      className="text-xs font-medium text-slate-700 dark:text-zinc-300"
                    >
                      Azure Resource Region (Optional for Global resources)
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        id="byok-mt-azure-region"
                        type="text"
                        value={mtConfig.region ?? ""}
                        onChange={(e) =>
                          setMtConfig((prev) => ({
                            ...prev,
                            region: e.target.value,
                          }))
                        }
                        placeholder="e.g. southeastasia, eastus"
                        className="flex-1 rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 font-mono text-xs text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-600 focus:border-sky-500 focus:outline-none"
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

                {mtConfig.provider === "deepl" && (
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                      DeepL API Tier:
                    </span>
                    {(["free", "pro"] as const).map((tier) => (
                      <button
                        key={tier}
                        type="button"
                        onClick={() =>
                          setMtConfig((prev) => ({
                            ...prev,
                            deepLApiTier: tier,
                          }))
                        }
                        className={cn(
                          "rounded-md border px-2.5 py-1 text-xs font-medium capitalize",
                          (mtConfig.deepLApiTier ?? "free") === tier
                            ? "border-sky-400 dark:border-sky-500/50 bg-sky-100/75 dark:bg-sky-500/15 text-sky-800 dark:text-sky-200"
                            : "border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-slate-600 dark:text-zinc-400"
                        )}
                      >
                        {tier === "free"
                          ? "Free (api-free.deepl.com)"
                          : "Pro (api.deepl.com)"}
                      </button>
                    ))}
                  </div>
                )}

                {/* Stateless CORS Proxy Toggle */}
                {(mtConfig.provider === "deepl" ||
                  mtConfig.provider === "microsoft-translator" ||
                  mtConfig.provider === "google-translate") && (
                  <label className="flex items-start gap-2 pt-1 text-xs text-slate-700 dark:text-zinc-300">
                    <input
                      type="checkbox"
                      disabled={activeMtMeta.proxyRequiredInBrowser}
                      checked={
                        activeMtMeta.proxyRequiredInBrowser ||
                        Boolean(mtConfig.useProxy)
                      }
                      onChange={(e) =>
                        setMtConfig((prev) => ({
                          ...prev,
                          useProxy: e.target.checked,
                        }))
                      }
                      className="mt-0.5 h-4 w-4 accent-sky-500 disabled:opacity-60"
                    />
                    <span>
                      Use Stateless Zero-Log CORS Proxy (
                      <code className="font-mono text-[11px]">/api/mt-proxy</code>
                      )
                      {activeMtMeta.proxyRequiredInBrowser && (
                        <span className="ml-1 text-amber-800 dark:text-amber-300">
                          — required for DeepL in browser
                        </span>
                      )}
                    </span>
                  </label>
                )}

                {/* MT Speed & Max Spend */}
                <div className="grid gap-3 pt-2 sm:grid-cols-2">
                  <label className="flex flex-col gap-1">
                    <span className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                      Speed Preset
                    </span>
                    <select
                      value={mtConfig.speedPreset}
                      onChange={(e) =>
                        setMtConfig((prev) => ({
                          ...prev,
                          speedPreset: e.target.value as SpeedPreset,
                        }))
                      }
                      className="rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-1.5 text-xs text-slate-900 dark:text-zinc-100"
                    >
                      {(Object.keys(SPEED_PRESET_MAP) as SpeedPreset[]).map(
                        (k) => (
                          <option key={k} value={k}>
                            {SPEED_PRESET_MAP[k].label}
                          </option>
                        )
                      )}
                    </select>
                  </label>

                  <label className="flex flex-col gap-1">
                    <span className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                      Max Spend Cap ($ USD)
                    </span>
                    <input
                      type="number"
                      min={0}
                      step={0.1}
                      value={
                        mtConfig.maxSpendUsd !== undefined &&
                        Number.isFinite(mtConfig.maxSpendUsd)
                          ? mtConfig.maxSpendUsd
                          : 1.0
                      }
                      onChange={(e) => {
                        const raw = e.target.value;
                        const parsed = raw === "" ? 0 : Number(raw);
                        setMtConfig((prev) => ({
                          ...prev,
                          maxSpendUsd: Number.isFinite(parsed)
                            ? Math.max(0, parsed)
                            : prev.maxSpendUsd ?? 1.0,
                        }));
                      }}
                      onBlur={() =>
                        setMtConfig((prev) => ({
                          ...prev,
                          maxSpendUsd:
                            prev.maxSpendUsd !== undefined &&
                            Number.isFinite(prev.maxSpendUsd)
                              ? Math.max(0, prev.maxSpendUsd)
                              : 1.0,
                        }))
                      }
                      className="rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-1.5 font-mono text-xs text-slate-900 dark:text-zinc-100"
                    />
                  </label>
                </div>
              </div>
            </>
          )}

          {/* Named Profile Manager / Save as Profile */}
          <div className="space-y-2.5 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/40 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-zinc-300">
                <Layers className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>Saved Profiles (Sync-Ready · Keys Stored Separately)</span>
              </div>
              {profiles.length > 0 && (
                <span className="font-mono text-[10px] text-slate-500 dark:text-zinc-500">
                  {profiles.length} saved
                </span>
              )}
            </div>

            {profiles.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Load saved profile"
                  value={selectedProfileId}
                  onChange={(e) =>
                    void handleLoadProfileIntoModal(e.target.value)
                  }
                  className="min-w-[180px] flex-1 rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2.5 py-1.5 text-xs text-slate-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                >
                  <option value="">Load existing profile...</option>
                  {profiles.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.engineMode.toUpperCase()} · {p.defaultTargetLang})
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  disabled={!selectedProfileId || !profileName.trim()}
                  onClick={() => void handleRenameSelectedProfile()}
                  title="Rename selected profile to the name entered below"
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-zinc-300 hover:bg-slate-200/80 dark:hover:bg-zinc-800 hover:text-slate-950 dark:hover:text-white disabled:opacity-40"
                >
                  <Pencil className="h-3 w-3" />
                  <span>Rename</span>
                </button>

                <button
                  type="button"
                  disabled={!selectedProfileId}
                  onClick={() => void handleDeleteSelectedProfile()}
                  title="Delete selected profile"
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-300 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 px-2.5 py-1.5 text-xs font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-500/20 disabled:opacity-40"
                >
                  <Trash2 className="h-3 w-3" />
                  <span>Delete</span>
                </button>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                aria-label="Profile name"
                value={profileName}
                onChange={(e) => setProfileName(e.target.value)}
                placeholder={
                  activeTab === "llm"
                    ? `Profile name (e.g. ${PROVIDER_LABELS[config.provider]} · ${defaultTargetLang})`
                    : `Profile name (e.g. ${MT_PROVIDER_META[mtConfig.provider].label} · Free)`
                }
                className="min-w-[200px] flex-1 rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-1.5 text-xs text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-600 focus:border-emerald-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => void handleSaveAsProfile()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 dark:border-emerald-500/40 bg-emerald-100/75 dark:bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-200 hover:bg-emerald-200/80 dark:hover:bg-emerald-500/25"
              >
                <BookmarkPlus className="h-3.5 w-3.5" />
                <span>Save Profile</span>
              </button>
            </div>

            {profileNotice && (
              <p className="text-[11px] text-emerald-700 dark:text-emerald-300">{profileNotice}</p>
            )}
          </div>

          {/* Shared Storage Mode */}
          <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/40 p-3.5">
            <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-zinc-300">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>Key Storage Mode</span>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => handleModeToggle("session")}
                className={cn(
                  "rounded-lg border px-3 py-2 text-left text-xs transition-colors",
                  storageMode === "session"
                    ? "border-emerald-400 dark:border-emerald-500/50 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-800 dark:text-emerald-200"
                    : "border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-slate-600 dark:text-zinc-400 hover:border-slate-300 dark:hover:border-zinc-700"
                )}
              >
                <div className="font-semibold">Session Only (Default)</div>
                <div className="mt-0.5 text-[11px] opacity-80">
                  Stored in sessionStorage — wiped on tab close.
                </div>
              </button>
              <button
                type="button"
                onClick={() => handleModeToggle("local")}
                className={cn(
                  "rounded-lg border px-3 py-2 text-left text-xs transition-colors",
                  storageMode === "local"
                    ? "border-amber-400 dark:border-amber-500/50 bg-amber-50 dark:bg-amber-500/10 text-amber-900 dark:text-amber-200"
                    : "border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-slate-600 dark:text-zinc-400 hover:border-slate-300 dark:hover:border-zinc-700"
                )}
              >
                <div className="font-semibold">Remember on This Device</div>
                <div className="mt-0.5 text-[11px] opacity-80">
                  Opt-in localStorage persistence across restarts.
                </div>
              </button>
            </div>
          </div>

          {/* Test Connection Result */}
          {testResult && (
            <div
              className={cn(
                "flex items-start gap-2 rounded-lg border px-3.5 py-2.5 text-xs",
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
              <div>
                <div className="font-semibold">
                  {formatErrorBadge(testResult)}
                </div>
                <div className="mt-0.5 opacity-85">{testResult.message}</div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900/50 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isTesting}
              onClick={() => void handleTestConnection()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-800 px-3 py-1.5 text-xs font-medium text-slate-900 dark:text-zinc-100 hover:bg-slate-200 dark:hover:bg-zinc-700 disabled:opacity-50"
            >
              {isTesting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>Test Connection</span>
            </button>
            <button
              type="button"
              onClick={handleClearAllKeys}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-500/20"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Clear All Keys</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="rounded-lg bg-emerald-600 dark:bg-emerald-500 px-4 py-1.5 text-xs font-semibold text-white dark:text-zinc-950 hover:bg-emerald-500 dark:hover:bg-emerald-400"
            >
              {activeTab === "llm" ? "Save AI Settings" : "Save MT Settings"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
