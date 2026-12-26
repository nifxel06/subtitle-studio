import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  LANGUAGE_CATALOG,
  MT_PROVIDER_META,
  PROVIDER_DEFAULTS,
  buildDefaultMtConfig,
  findLanguageByCodeOrName,
  searchLanguages,
  type CompareEnginesResult,
  type MtProviderConfig,
  type MtProviderId,
  type ProviderConfig,
  type ProviderId,
  type TranslationProgressEvent,
} from "@subtitle-studio/core/ai";
import type { GlossaryTerm } from "@subtitle-studio/core/glossary";
import {
  QC_PROFILES,
  type QcProfileId,
  type SubtitleDocument,
} from "@subtitle-studio/core/subtitles";
import {
  ArrowDown,
  Check,
  CheckCircle2,
  Copy,
  FlaskConical,
  Languages,
  Layers,
  Loader2,
  Lock,
  Play,
  RefreshCw,
  Server,
  Sparkles,
  Square,
  Terminal,
  Trash2,
  X,
} from "lucide-react";
import {
  DEFAULT_OLLAMA_BASE_URL,
  LOCAL_AI_PRESETS,
  appendTranslationLogEntry,
  buildOllamaOpenAiBaseUrl,
  compareEnginesOnSampleDirect,
  createTranslationLogEntry,
  fetchLocalAiModels,
  filterTranslationLogEntries,
  formatLogTimestamp,
  formatTranslationLogForCopy,
  getBatchTranslationQueue,
  polishTranslatedDocumentDirect,
  testMtDirect,
  testProviderDirect,
  translateDocumentDirect,
  translateDocumentWithMtDirect,
  type LiveTranslationLogEntry,
  type NativeDeviceSettings,
  type NativeStudioTab,
  type OllamaModelInfo,
  type TranslationLogFilter,
} from "../lib/native";
import { NativeAbPreviewModal } from "./NativeAbPreviewModal";

export type NativeTranslateEngineMode = "ollama" | "ai" | "mt" | "hybrid";

export interface ExtractedTranslateBanner {
  message: string;
  suggestedSourceLang?: string | null;
  nonce: number;
}

export interface NativeTranslatePanelProps {
  doc: SubtitleDocument;
  openTabs: NativeStudioTab[];
  activeTabId: string;
  qcProfile: QcProfileId;
  termLockTerms: GlossaryTerm[];
  termLockEnabled: boolean;
  isTranslating: boolean;
  initialSettings?: NativeDeviceSettings;
  settingsSyncNonce?: number;
  extractBanner?: ExtractedTranslateBanner | null;
  abModalOpen?: boolean;
  onDismissExtractBanner?: () => void;
  onOpenSetupGuide?: () => void;
  onAbModalOpenChange?: (open: boolean) => void;
  onCreateAutoSnapshot?: (tabId: string, label: string) => void;
  onSetTranslating: (running: boolean) => void;
  onApplyBatchUpdates: (updates: Record<string, string>, tabId?: string) => void;
  onApplyTranslatedDoc: (doc: SubtitleDocument, tabId?: string) => void;
  onSaveDeviceSettings: (settings: NativeDeviceSettings) => void;
}

const DIRECT_MT_PROVIDERS: readonly MtProviderId[] = [
  "mymemory",
  "deepl",
  "google-translate",
  "microsoft-translator",
  "libretranslate",
];

const BYOK_AI_PROVIDERS: readonly ProviderId[] = [
  "openrouter",
  "gemini",
  "openai",
  "anthropic",
  "deepseek",
  "custom",
];

function LanguageSearchInput({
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
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (
        containerRef.current &&
        target &&
        containerRef.current.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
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
  }, [value, allowAuto]);

  const matches = useMemo(() => {
    if (!query.trim()) {
      return LANGUAGE_CATALOG;
    }
    return searchLanguages(query);
  }, [query]);

  return (
    <div ref={containerRef} className="relative">
      <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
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
        placeholder={`Search all ${LANGUAGE_CATALOG.length} languages or type custom…`}
        className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-sky-500 sm:min-h-0 dark:border-white/10 dark:bg-[#0B101B] dark:text-white"
      />
      {open && (
        <div
          data-air-video-controls=""
          data-air-video-popover="true"
          className="absolute left-0 right-0 z-40 mt-1 max-h-72 overflow-y-auto overscroll-contain rounded-xl border border-slate-200 bg-white p-1 shadow-2xl dark:border-white/10 dark:bg-[#182235]"
        >
          <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-100 bg-white/95 px-2.5 py-1 text-[10px] font-medium text-slate-400 backdrop-blur-xs dark:border-white/8 dark:bg-[#182235]/95">
            <span>
              {query.trim()
                ? `${matches.length} matching language${matches.length === 1 ? "" : "s"}`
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
              className={`w-full rounded-lg px-2.5 py-1.5 text-left text-xs transition ${
                value === "auto"
                  ? "bg-sky-500/15 font-medium text-sky-700 dark:text-sky-300"
                  : "text-slate-700 hover:bg-sky-500/10 dark:text-slate-200"
              }`}
            >
              Auto Detect
            </button>
          )}
          {matches.map((lang) => {
            const isSelected = lang.code === value;
            return (
              <button
                key={lang.code}
                type="button"
                onClick={() => {
                  onChange(lang.code);
                  setOpen(false);
                }}
                className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs transition ${
                  isSelected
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
            );
          })}
          {query.trim().length > 0 && (
            <button
              type="button"
              onClick={() => {
                onChange(query.trim());
                setOpen(false);
              }}
              className="w-full rounded-lg border-t border-slate-200 px-2.5 py-1.5 text-left text-xs font-medium text-sky-700 hover:bg-sky-500/10 dark:border-white/10 dark:text-sky-300"
            >
              Use custom dialect: “{query.trim()}”
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function NativeTranslatePanel({
  doc,
  openTabs,
  activeTabId,
  qcProfile,
  termLockTerms,
  termLockEnabled,
  isTranslating,
  initialSettings,
  settingsSyncNonce = 0,
  extractBanner,
  abModalOpen: controlledAbModalOpen,
  onDismissExtractBanner,
  onOpenSetupGuide,
  onAbModalOpenChange,
  onCreateAutoSnapshot,
  onSetTranslating,
  onApplyBatchUpdates,
  onApplyTranslatedDoc,
  onSaveDeviceSettings,
}: NativeTranslatePanelProps) {
  const [mode, setMode] = useState<NativeTranslateEngineMode>(
    initialSettings?.engineMode ?? "ai"
  );
  const [sourceLang, setSourceLang] = useState(
    initialSettings?.sourceLang ?? initialSettings?.defaultSourceLang ?? "en"
  );
  const [targetLang, setTargetLang] = useState(
    initialSettings?.targetLang ?? initialSettings?.defaultTargetLang ?? "ms"
  );

  // Local AI settings (Ollama, LM Studio, llama.cpp, Jan, vLLM, Termux, self-hosted HTTPS)
  const [ollamaBaseUrl, setOllamaBaseUrl] = useState(
    initialSettings?.ollamaBaseUrl ?? DEFAULT_OLLAMA_BASE_URL
  );
  const [ollamaModel, setOllamaModel] = useState(
    initialSettings?.ollamaModel ?? "qwen3:14b"
  );
  const [localAiApiKey, setLocalAiApiKey] = useState(
    initialSettings?.localAiApiKey ?? ""
  );
  const [ollamaModels, setOllamaModels] = useState<OllamaModelInfo[]>([]);
  const [fetchingOllama, setFetchingOllama] = useState(false);

  // BYOK AI settings
  const [aiProvider, setAiProvider] = useState<ProviderId>(
    initialSettings?.aiConfig?.provider ?? "openrouter"
  );
  const [aiApiKey, setAiApiKey] = useState(
    initialSettings?.aiConfig?.apiKey ?? ""
  );
  const [aiModel, setAiModel] = useState(
    initialSettings?.aiConfig?.model ?? PROVIDER_DEFAULTS.openrouter.defaultModel
  );
  const [aiBaseUrl, setAiBaseUrl] = useState(
    initialSettings?.aiConfig?.baseUrl ??
      PROVIDER_DEFAULTS.openrouter.defaultBaseUrl
  );

  // Direct MT settings
  const [mtProvider, setMtProvider] = useState<MtProviderId>(
    initialSettings?.mtConfig?.provider ?? "mymemory"
  );
  const [mtApiKey, setMtApiKey] = useState(
    initialSettings?.mtConfig?.apiKey ?? ""
  );
  const [mtEmail, setMtEmail] = useState(
    initialSettings?.mtConfig?.email ?? ""
  );
  const [mtRegion, setMtRegion] = useState(
    initialSettings?.mtConfig?.region ?? ""
  );
  const [mtBaseUrl, setMtBaseUrl] = useState(
    initialSettings?.mtConfig?.baseUrl ?? ""
  );

  const [hybridScope, setHybridScope] = useState<"all" | "flagged-only">("all");
  const [toneNote, setToneNote] = useState("");
  const [connectionStatus, setConnectionStatus] = useState<string | null>(null);
  const [progress, setProgress] = useState<TranslationProgressEvent | null>(null);
  const [runMessage, setRunMessage] = useState<string | null>(null);
  const [batchAllTabs, setBatchAllTabs] = useState(false);
  const [batchTabProgress, setBatchTabProgress] = useState<{
    index: number;
    total: number;
    fileName: string;
  } | null>(null);

  // Live Translation Log console state
  const [logEntries, setLogEntries] = useState<LiveTranslationLogEntry[]>([]);
  const [logFilter, setLogFilter] = useState<TranslationLogFilter>("all");
  const [logCopied, setLogCopied] = useState(false);
  const [logPinnedToBottom, setLogPinnedToBottom] = useState(true);
  const logContainerRef = useRef<HTMLDivElement | null>(null);

  // A/B 15-Cue Preview modal state (controlled by parent when provided)
  const [localAbModalOpen, setLocalAbModalOpen] = useState(false);
  const abModalOpen = controlledAbModalOpen ?? localAbModalOpen;
  const [abLoading, setAbLoading] = useState(false);
  const [abResult, setAbResult] = useState<CompareEnginesResult | null>(null);
  const [abError, setAbError] = useState<string | null>(null);
  const abAbortRef = useRef<AbortController | null>(null);

  const setAbModalVisible = useCallback(
    (open: boolean) => {
      setLocalAbModalOpen(open);
      onAbModalOpenChange?.(open);
    },
    [onAbModalOpenChange]
  );

  // Abort in-flight A/B preview if modal is dismissed externally (e.g. Android Back button)
  useEffect(() => {
    if (!abModalOpen) {
      abAbortRef.current?.abort();
    }
  }, [abModalOpen]);

  // Sync external updates (hydration or OnboardingWizard completion) without clobbering local edits
  const [lastSyncedNonce, setLastSyncedNonce] = useState(settingsSyncNonce);
  if (lastSyncedNonce !== settingsSyncNonce && initialSettings) {
    setLastSyncedNonce(settingsSyncNonce);
    if (initialSettings.engineMode) setMode(initialSettings.engineMode);
    if (initialSettings.sourceLang || initialSettings.defaultSourceLang) {
      setSourceLang(
        initialSettings.sourceLang ?? initialSettings.defaultSourceLang ?? "en"
      );
    }
    if (initialSettings.targetLang || initialSettings.defaultTargetLang) {
      setTargetLang(
        initialSettings.targetLang ?? initialSettings.defaultTargetLang ?? "ms"
      );
    }
    if (initialSettings.ollamaBaseUrl) {
      setOllamaBaseUrl(initialSettings.ollamaBaseUrl);
    }
    if (initialSettings.ollamaModel) {
      setOllamaModel(initialSettings.ollamaModel);
    }
    if (typeof initialSettings.localAiApiKey === "string") {
      setLocalAiApiKey(initialSettings.localAiApiKey);
    }
    if (initialSettings.aiConfig) {
      const cfg = initialSettings.aiConfig;
      if (cfg.provider && cfg.provider !== "custom") {
        setAiProvider(cfg.provider);
        setAiModel(cfg.model || PROVIDER_DEFAULTS[cfg.provider].defaultModel);
        setAiBaseUrl(
          cfg.baseUrl || PROVIDER_DEFAULTS[cfg.provider].defaultBaseUrl
        );
      } else if (initialSettings.engineMode === "ai" && cfg.provider === "custom") {
        setAiProvider("custom");
        if (cfg.model) setAiModel(cfg.model);
        if (cfg.baseUrl) setAiBaseUrl(cfg.baseUrl);
      }
      if (typeof cfg.apiKey === "string" && initialSettings.engineMode !== "ollama") {
        setAiApiKey(cfg.apiKey);
      }
    }
    if (initialSettings.mtConfig) {
      setMtProvider(initialSettings.mtConfig.provider);
      if (typeof initialSettings.mtConfig.apiKey === "string") {
        setMtApiKey(initialSettings.mtConfig.apiKey);
      }
      if (typeof initialSettings.mtConfig.email === "string") {
        setMtEmail(initialSettings.mtConfig.email);
      }
      if (typeof initialSettings.mtConfig.region === "string") {
        setMtRegion(initialSettings.mtConfig.region);
      }
      if (typeof initialSettings.mtConfig.baseUrl === "string") {
        setMtBaseUrl(initialSettings.mtConfig.baseUrl);
      }
    }
  }

  const abortRef = useRef<AbortController | null>(null);

  const appendLog = useCallback(
    (entry: Parameters<typeof createTranslationLogEntry>[0]) => {
      setLogEntries((prev) =>
        appendTranslationLogEntry(prev, createTranslationLogEntry(entry))
      );
    },
    []
  );

  // Smart auto-scroll to newest log entries unless the user scrolled up manually
  const visibleLogEntries = useMemo(
    () => filterTranslationLogEntries(logEntries, logFilter),
    [logEntries, logFilter]
  );

  const issueLogCount = useMemo(
    () =>
      logEntries.filter((e) => e.level === "warn" || e.level === "error")
        .length,
    [logEntries]
  );

  useEffect(() => {
    if (!logPinnedToBottom) return;
    const el = logContainerRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [visibleLogEntries.length, logPinnedToBottom]);

  const handleLogScroll = () => {
    const el = logContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setLogPinnedToBottom(distanceFromBottom <= 24);
  };

  const handleJumpLogToLatest = () => {
    setLogPinnedToBottom(true);
    const el = logContainerRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  };

  const handleCopyLog = async () => {
    if (logEntries.length === 0) return;
    const text = formatTranslationLogForCopy(logEntries);
    try {
      await navigator.clipboard.writeText(text);
      setLogCopied(true);
      setTimeout(() => setLogCopied(false), 1800);
    } catch {
      appendLog({
        level: "warn",
        message: "Clipboard copy unavailable in this environment.",
      });
    }
  };

  const buildAiConfig = (): ProviderConfig => {
    if (mode === "ollama") {
      return {
        provider: "custom",
        apiKey: localAiApiKey.trim(),
        model: ollamaModel.trim() || "qwen3:14b",
        baseUrl: buildOllamaOpenAiBaseUrl(ollamaBaseUrl),
        speedPreset: "balanced",
        maxSpendUsd: 0,
        batchSize: 15,
      };
    }
    return {
      provider: aiProvider,
      apiKey: aiApiKey.trim(),
      model: aiModel.trim() || PROVIDER_DEFAULTS[aiProvider].defaultModel,
      baseUrl: aiBaseUrl.trim() || PROVIDER_DEFAULTS[aiProvider].defaultBaseUrl,
      speedPreset: "balanced",
      maxSpendUsd: 5,
      batchSize: 20,
    };
  };

  const buildMtConfig = (): MtProviderConfig => {
    const base = buildDefaultMtConfig(mtProvider);
    return {
      ...base,
      useProxy: false,
      ...(mtApiKey.trim() ? { apiKey: mtApiKey.trim() } : {}),
      ...(mtEmail.trim() ? { email: mtEmail.trim() } : {}),
      ...(mtRegion.trim() ? { region: mtRegion.trim() } : {}),
      ...(mtBaseUrl.trim() ? { baseUrl: mtBaseUrl.trim() } : {}),
    };
  };

  const describeEngineLabel = (): string => {
    if (mode === "mt") return MT_PROVIDER_META[mtProvider].label;
    if (mode === "ollama") {
      return `Local AI (${ollamaModel.trim() || "qwen3:14b"})`;
    }
    if (mode === "hybrid") {
      return `Hybrid (${MT_PROVIDER_META[mtProvider].label} + ${aiProvider}/${aiModel.trim() || PROVIDER_DEFAULTS[aiProvider].defaultModel})`;
    }
    return `BYOK AI (${aiProvider}/${aiModel.trim() || PROVIDER_DEFAULTS[aiProvider].defaultModel})`;
  };

  const persistCurrentSettings = () => {
    onSaveDeviceSettings({
      engineMode: mode,
      sourceLang,
      targetLang,
      ollamaBaseUrl,
      ollamaModel,
      localAiApiKey: localAiApiKey.trim(),
      aiConfig: buildAiConfig(),
      mtConfig: buildMtConfig(),
    });
  };

  const handleFetchOllamaModels = async () => {
    setFetchingOllama(true);
    setConnectionStatus(null);
    const res = await fetchLocalAiModels(ollamaBaseUrl, {
      apiKey: localAiApiKey.trim() || undefined,
    });
    setFetchingOllama(false);
    if (!res.ok) {
      setConnectionStatus(`Local AI error: ${res.error ?? "unreachable"}`);
      return;
    }
    setOllamaModels(res.models);
    if (res.models.length > 0 && !res.models.some((m) => m.name === ollamaModel)) {
      setOllamaModel(res.models[0].name);
    }
    setConnectionStatus(
      `Connected to ${res.baseUrl} (${res.latencyMs}ms) — ${res.models.length} model(s) ready.`
    );
    persistCurrentSettings();
  };

  const handleTestConnection = async () => {
    setConnectionStatus("Testing connection…");
    persistCurrentSettings();
    if (mode === "ollama") {
      await handleFetchOllamaModels();
      return;
    }
    if (mode === "mt") {
      const res = await testMtDirect(buildMtConfig(), sourceLang, targetLang);
      setConnectionStatus(
        res.ok
          ? `${res.message} (${res.latencyMs}ms)`
          : `Failed: ${res.message}`
      );
      return;
    }
    const res = await testProviderDirect(buildAiConfig());
    setConnectionStatus(
      res.ok
        ? `${res.message} (${res.latencyMs}ms)`
        : `Failed: ${res.message}`
    );
  };

  const handleRunAbPreview = async () => {
    if (isTranslating || abLoading || doc.cues.length === 0) return;
    persistCurrentSettings();

    const controller = new AbortController();
    abAbortRef.current = controller;
    setAbResult(null);
    setAbError(null);
    setAbLoading(true);
    setAbModalVisible(true);

    const mtCfg = buildMtConfig();
    const aiCfg =
      mode === "ollama"
        ? buildAiConfig()
        : {
            provider: aiProvider,
            apiKey: aiApiKey.trim(),
            model: aiModel.trim() || PROVIDER_DEFAULTS[aiProvider].defaultModel,
            baseUrl:
              aiBaseUrl.trim() || PROVIDER_DEFAULTS[aiProvider].defaultBaseUrl,
            speedPreset: "balanced" as const,
            maxSpendUsd: 5,
            batchSize: 15,
          };

    const sampleCount = Math.min(
      15,
      doc.cues.filter((c) => c.plainText.trim().length > 0).length
    );

    appendLog({
      level: "info",
      tabName: doc.fileName,
      message: `Starting A/B 15-Cue Preview (${sampleCount} cues, ${sourceLang} → ${targetLang})`,
      detail: `MT: ${MT_PROVIDER_META[mtCfg.provider].label} vs AI: ${mode === "ollama" ? `Local AI (${aiCfg.model})` : `${aiCfg.provider}/${aiCfg.model}`}`,
    });

    try {
      const res = await compareEnginesOnSampleDirect({
        doc,
        sourceLang,
        targetLang,
        mtConfig: mtCfg,
        aiConfig: aiCfg,
        termLockTerms,
        termLockEnabled,
        tone: toneNote.trim() || undefined,
        sampleSize: 15,
        signal: controller.signal,
      });
      setAbResult(res);
      appendLog({
        level:
          res.summaryA.error && res.summaryB.error
            ? "error"
            : res.summaryA.error || res.summaryB.error
              ? "warn"
              : "success",
        tabName: doc.fileName,
        message: `A/B Preview ready (${res.rows.length} cues)`,
        detail: `${res.summaryA.label}: ${res.summaryA.ms}ms${res.summaryA.error ? ` (err: ${res.summaryA.error})` : ""} | ${res.summaryB.label}: ${res.summaryB.ms}ms${res.summaryB.error ? ` (err: ${res.summaryB.error})` : ""}`,
      });
    } catch (err) {
      const aborted =
        controller.signal.aborted ||
        (err instanceof Error && err.name === "AbortError");
      const msg = aborted
        ? "A/B preview cancelled."
        : err instanceof Error
          ? err.message
          : String(err);
      setAbError(msg);
      appendLog({
        level: aborted ? "warn" : "error",
        tabName: doc.fileName,
        message: aborted ? "A/B preview cancelled" : `A/B preview failed: ${msg}`,
      });
    } finally {
      abAbortRef.current = null;
      setAbLoading(false);
    }
  };

  const handleRunTranslation = async () => {
    if (isTranslating) return;
    persistCurrentSettings();

    const queue = getBatchTranslationQueue(
      openTabs,
      activeTabId,
      batchAllTabs && openTabs.length > 1
    );
    if (queue.length === 0) {
      setRunMessage("No subtitle cues loaded to translate.");
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    onSetTranslating(true);
    setRunMessage(null);
    setProgress(null);

    const engineLabel = describeEngineLabel();
    const activeTermCount = termLockEnabled
      ? termLockTerms.filter((t) => t.enabled).length
      : 0;
    const isMultiTab = queue.length > 1;
    const totalQueuedCues = queue.reduce((sum, t) => sum + t.doc.cues.length, 0);

    appendLog({
      level: "info",
      message: `Starting ${engineLabel} (${sourceLang} → ${targetLang})`,
      detail: `${totalQueuedCues} cues${isMultiTab ? ` across ${queue.length} open tabs` : ` in ${queue[0].doc.fileName}`} · Term Lock: ${activeTermCount} active`,
    });

    let totalCompletedAcrossQueue = 0;
    let totalCuesAcrossQueue = 0;
    let lastStatus = "completed";
    let stoppedReason: string | null = null;

    try {
      for (let tabIdx = 0; tabIdx < queue.length; tabIdx += 1) {
        if (controller.signal.aborted) {
          stoppedReason = "Cancelled by user";
          break;
        }

        const tab = queue[tabIdx];
        const tabDoc = tab.doc;
        setBatchTabProgress(
          isMultiTab
            ? {
                index: tabIdx + 1,
                total: queue.length,
                fileName: tabDoc.fileName,
              }
            : null
        );

        // Automatic pre-translation safety snapshot per tab
        onCreateAutoSnapshot?.(tab.id, `Before Translate (${engineLabel})`);

        const cueIndexMap = new Map<string, number>();
        tabDoc.cues.forEach((c, idx) => cueIndexMap.set(c.id, idx + 1));

        const estBatchSize =
          mode === "mt" ? 20 : mode === "ollama" ? 15 : 20;
        const estBatches = Math.max(
          1,
          Math.ceil(tabDoc.cues.length / estBatchSize)
        );
        if (isMultiTab) {
          appendLog({
            level: "info",
            tabName: tabDoc.fileName,
            message: `Tab ${tabIdx + 1}/${queue.length}: translating ${tabDoc.cues.length} cues (~${estBatches} batches)`,
          });
        }

        let lastBatchStartMs = Date.now();
        let prevSpentUsd = 0;
        let lastSeenBatch = 0;

        const onProgress = (event: TranslationProgressEvent) => {
          setProgress(event);
          const updatedEntries = Object.entries(event.lastBatchUpdates);
          if (updatedEntries.length > 0) {
            onApplyBatchUpdates(event.lastBatchUpdates, tab.id);
          }

          const now = Date.now();
          const spendDelta = Math.max(0, event.spentUsd - prevSpentUsd);
          prevSpentUsd = event.spentUsd;

          if (event.logEntry && (event.logEntry.level === "warn" || event.logEntry.level === "error")) {
            appendLog({
              level: event.logEntry.level,
              tabName: isMultiTab ? tabDoc.fileName : undefined,
              batchLabel:
                event.totalBatches > 0
                  ? `batch ${event.currentBatch}/${event.totalBatches}`
                  : undefined,
              message: event.logEntry.message,
            });
            return;
          }

          if (updatedEntries.length > 0) {
            const latencyMs = now - lastBatchStartMs;
            lastBatchStartMs = now;
            lastSeenBatch = event.currentBatch;

            const translatedItems = updatedEntries
              .map(([id, text]) => ({
                num: cueIndexMap.get(id) ?? 0,
                text: text.replace(/\r?\n/g, " / ").trim(),
              }))
              .sort((a, b) => a.num - b.num);
            const cueNums = translatedItems
              .map((item) => item.num)
              .filter((n) => n > 0);
            const rangeText =
              cueNums.length > 0
                ? cueNums[0] === cueNums[cueNums.length - 1]
                  ? `#${cueNums[0]}`
                  : `#${cueNums[0]}–#${cueNums[cueNums.length - 1]}`
                : `${updatedEntries.length} cues`;
            const translatedLines = translatedItems
              .filter((item) => item.text.length > 0)
              .map((item) =>
                item.num > 0 ? `#${item.num} ${item.text}` : item.text
              );
            const spendText =
              spendDelta > 0 ? ` · +$${spendDelta.toFixed(5)}` : "";

            appendLog({
              level: "info",
              tabName: isMultiTab ? tabDoc.fileName : undefined,
              batchLabel:
                event.totalBatches > 0
                  ? `${event.currentBatch}/${event.totalBatches}`
                  : undefined,
              latencyMs,
              message: `Cues ${rangeText} (${updatedEntries.length} done${spendText})`,
              lines: translatedLines,
            });
          } else if (
            event.logEntry &&
            event.currentBatch !== lastSeenBatch &&
            event.status === "running"
          ) {
            appendLog({
              level: "info",
              tabName: isMultiTab ? tabDoc.fileName : undefined,
              batchLabel:
                event.totalBatches > 0
                  ? `${event.currentBatch}/${event.totalBatches}`
                  : undefined,
              message: event.logEntry.message,
            });
          }
        };

        let completedCues = 0;
        let totalCues = tabDoc.cues.length;
        let status: string = "completed";
        let resultDoc = tabDoc;
        let errorLogs: string[] = [];

        if (mode === "mt") {
          const result = await translateDocumentWithMtDirect({
            doc: tabDoc,
            sourceLang,
            targetLang,
            config: buildMtConfig(),
            signal: controller.signal,
            onProgress,
          });
          resultDoc = result.doc;
          completedCues = result.completedCues;
          totalCues = result.totalCues;
          status = result.status;
          errorLogs = result.logs
            .filter((l) => l.level === "error")
            .map((l) => l.message);
        } else if (mode === "hybrid") {
          const result = await polishTranslatedDocumentDirect({
            doc: tabDoc,
            sourceLang,
            targetLang,
            aiConfig: buildAiConfig(),
            mtConfig: buildMtConfig(),
            runMtDraftFirst: true,
            scope: hybridScope,
            qcProfile,
            termLockTerms,
            termLockEnabled,
            tone: toneNote.trim() || undefined,
            signal: controller.signal,
            onProgress,
          });
          resultDoc = result.doc;
          completedCues = result.completedCues;
          totalCues = result.totalCues;
          status = result.status;
          errorLogs = result.logs
            .filter((l) => l.level === "error")
            .map((l) => l.message);
        } else {
          const result = await translateDocumentDirect({
            doc: tabDoc,
            sourceLang,
            targetLang,
            config: buildAiConfig(),
            termLockTerms,
            termLockEnabled,
            tone: toneNote.trim() || undefined,
            signal: controller.signal,
            onProgress,
          });
          resultDoc = result.doc;
          completedCues = result.completedCues;
          totalCues = result.totalCues;
          status = result.status;
          errorLogs = result.logs
            .filter((l) => l.level === "error")
            .map((l) => l.message);
        }

        onApplyTranslatedDoc(resultDoc, tab.id);
        totalCompletedAcrossQueue += completedCues;
        totalCuesAcrossQueue += totalCues;
        lastStatus = status;

        if (status === "completed") {
          appendLog({
            level: "success",
            tabName: isMultiTab ? tabDoc.fileName : undefined,
            message: `Completed ${tabDoc.fileName}: ${completedCues}/${totalCues} cues translated.`,
          });
        } else {
          appendLog({
            level: status === "aborted" ? "warn" : "error",
            tabName: isMultiTab ? tabDoc.fileName : undefined,
            message: `${tabDoc.fileName} ended with status "${status}" (${completedCues}/${totalCues} cues).`,
            detail: errorLogs[0],
          });
        }

        if (
          status === "aborted" ||
          status === "paused_error" ||
          status === "budget_reached"
        ) {
          stoppedReason =
            status === "aborted"
              ? "Cancelled by user"
              : errorLogs[0] || `Stopped (${status})`;
          break;
        }
      }

      if (stoppedReason) {
        setRunMessage(
          `Translation stopped: ${stoppedReason} (${totalCompletedAcrossQueue}/${totalCuesAcrossQueue} cues).`
        );
      } else if (isMultiTab) {
        setRunMessage(
          `${engineLabel} finished ${queue.length} tabs (${lastStatus}) — ${totalCompletedAcrossQueue}/${totalCuesAcrossQueue} cues.`
        );
      } else {
        setRunMessage(
          `${engineLabel} finished (${lastStatus}) — ${totalCompletedAcrossQueue}/${totalCuesAcrossQueue} cues.`
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setRunMessage(`Translation stopped: ${msg}`);
      appendLog({
        level: "error",
        message: "Translation run threw an error",
        detail: msg,
      });
    } finally {
      abortRef.current = null;
      setBatchTabProgress(null);
      onSetTranslating(false);
    }
  };

  const handleCancel = () => {
    abortRef.current?.abort();
    appendLog({
      level: "warn",
      message: "Cancellation requested — stopping active batch…",
    });
  };

  const connectionHasError = Boolean(
    connectionStatus &&
      (connectionStatus.startsWith("Ollama error:") ||
        connectionStatus.startsWith("Local AI error:") ||
        connectionStatus.startsWith("Failed:"))
  );
  const runHasError = Boolean(
    runMessage && runMessage.startsWith("Translation stopped:")
  );
  const missingAiKey =
    (mode === "ai" || mode === "hybrid") &&
    aiProvider !== "custom" &&
    !aiApiKey.trim();

  const translateQueue = getBatchTranslationQueue(
    openTabs,
    activeTabId,
    batchAllTabs && openTabs.length > 1
  );
  const queuedCueCount = translateQueue.reduce(
    (sum, t) => sum + t.doc.cues.length,
    0
  );

  return (
    <section className="safe-area-scroll-end flex h-full min-h-0 flex-col overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-white/8 dark:bg-[#111827]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3 dark:border-white/8">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-sky-600 dark:text-sky-400" />
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Translate
          </h2>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={isTranslating || abLoading || doc.cues.length === 0}
            onClick={() => void handleRunAbPreview()}
            title="Preview up to 15 cues side-by-side (MT vs AI) without overwriting your draft"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 transition hover:border-sky-400 hover:text-sky-700 disabled:opacity-45 dark:border-white/10 dark:bg-[#0B101B] dark:text-slate-200 dark:hover:border-sky-500/50 dark:hover:text-sky-300"
          >
            {abLoading ? (
              <Loader2 className="h-3 w-3 animate-spin text-sky-500" />
            ) : (
              <FlaskConical className="h-3 w-3 text-sky-500" />
            )}
            <span>A/B 15 Cues</span>
          </button>
          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/20 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
            <Lock className="h-3 w-3" />
            <span className="hidden sm:inline">Local &amp; Private</span>
          </span>
        </div>
      </div>

      {extractBanner && (
        <div
          role="status"
          className="mt-3 flex items-start justify-between gap-2 rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-3 py-2 text-xs text-indigo-900 dark:text-indigo-200"
        >
          <div className="space-y-1.5">
            <p className="font-medium">{extractBanner.message}</p>
            {extractBanner.suggestedSourceLang &&
              (() => {
                const matched = findLanguageByCodeOrName(
                  extractBanner.suggestedSourceLang
                );
                if (!matched || matched.code === sourceLang) return null;
                return (
                  <button
                    type="button"
                    onClick={() => setSourceLang(matched.code)}
                    className="inline-flex items-center gap-1 rounded-md bg-indigo-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-indigo-500"
                  >
                    <Languages className="h-3 w-3" />
                    Use detected source: {matched.name} ({matched.code})
                  </button>
                );
              })()}
          </div>
          {onDismissExtractBanner && (
            <button
              type="button"
              onClick={onDismissExtractBanner}
              aria-label="Dismiss extraction notice"
              className="rounded-md p-0.5 text-indigo-700 hover:bg-indigo-500/20 dark:text-indigo-300"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}

      {/* Mode Switcher — BYOK AI first, Local AI second, Direct MT third, Hybrid fourth */}
      <div className="mt-3 grid grid-cols-4 gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1 dark:border-white/8 dark:bg-[#0B101B]">
        {(
          [
            { id: "ai", label: "BYOK AI" },
            { id: "ollama", label: "Local AI" },
            { id: "mt", label: "Direct MT" },
            { id: "hybrid", label: "Hybrid" },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            disabled={isTranslating}
            onClick={() => setMode(tab.id)}
            className={`min-h-[36px] rounded-lg px-2 py-1.5 text-xs font-medium transition sm:min-h-0 ${
              mode === tab.id
                ? "bg-white text-sky-700 shadow-xs dark:bg-[#182235] dark:text-sky-300"
                : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Languages */}
      <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <LanguageSearchInput
          label="Source Language"
          value={sourceLang}
          allowAuto
          onChange={setSourceLang}
        />
        <LanguageSearchInput
          label="Target Language"
          value={targetLang}
          onChange={setTargetLang}
        />
      </div>

      {/* Engine Configuration */}
      <div className="mt-3 space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/80 p-3 dark:border-white/8 dark:bg-[#0B101B]">
        {mode === "ollama" && (
          <>
            {/* Quick Local AI Server Presets (Ollama, LM Studio, llama.cpp/Termux, Jan, vLLM, LAN) */}
            <div className="space-y-1">
              <span className="block text-[10px] font-medium uppercase tracking-wider text-slate-400">
                Local AI Presets
              </span>
              <div className="flex flex-wrap gap-1.5">
                {LOCAL_AI_PRESETS.map((preset) => {
                  const isActivePreset =
                    ollamaBaseUrl.trim().replace(/\/+$/, "") === preset.baseUrl;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      title={preset.hint}
                      onClick={() => {
                        setOllamaBaseUrl(preset.baseUrl);
                        if (!ollamaModel.trim() || ollamaModel === "qwen3:14b" || ollamaModel === "local-model") {
                          setOllamaModel(preset.defaultModel);
                        }
                      }}
                      className={`rounded-lg border px-2 py-1 text-[11px] font-medium transition ${
                        isActivePreset
                          ? "border-sky-500 bg-sky-500/10 text-sky-700 dark:text-sky-300"
                          : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900 dark:border-white/10 dark:bg-[#111827] dark:text-slate-300 dark:hover:border-white/20"
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="mb-1 flex items-center gap-1 text-[11px] font-medium text-slate-600 dark:text-slate-400">
                <Server className="h-3 w-3" />
                Local AI Server URL
              </label>
              <div className="flex flex-col gap-1.5 sm:flex-row">
                <input
                  type="url"
                  value={ollamaBaseUrl}
                  onChange={(e) => setOllamaBaseUrl(e.target.value)}
                  placeholder="http://127.0.0.1:11434 (Ollama) · :1234 (LM Studio) · :8080 (llama.cpp)"
                  className="min-h-[42px] flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 outline-none focus:border-sky-500 sm:min-h-0 dark:border-white/10 dark:bg-[#111827] dark:text-white"
                />
                <button
                  type="button"
                  disabled={fetchingOllama || isTranslating}
                  onClick={() => void handleFetchOllamaModels()}
                  className="inline-flex min-h-[42px] items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 sm:min-h-0 dark:border-white/10 dark:bg-[#111827] dark:text-slate-200 dark:hover:bg-white/8"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${fetchingOllama ? "animate-spin" : ""}`}
                  />
                  Fetch Models
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  Model
                </label>
                {ollamaModels.length > 0 ? (
                  <select
                    value={ollamaModel}
                    onChange={(e) => setOllamaModel(e.target.value)}
                    className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 outline-none focus:border-sky-500 sm:min-h-0 dark:border-white/10 dark:bg-[#111827] dark:text-white"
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
                    placeholder="qwen3:14b or local-model"
                    className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 outline-none focus:border-sky-500 sm:min-h-0 dark:border-white/10 dark:bg-[#111827] dark:text-white"
                  />
                )}
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  Auth Token (Optional)
                </label>
                <input
                  type="password"
                  value={localAiApiKey}
                  onChange={(e) => setLocalAiApiKey(e.target.value)}
                  placeholder="Optional Bearer token"
                  autoComplete="off"
                  className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-sky-500 sm:min-h-0 dark:border-white/10 dark:bg-[#111827] dark:text-white"
                />
              </div>
            </div>
          </>
        )}

        {(mode === "ai" || mode === "hybrid") && (
          <div className="space-y-2">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                AI Provider
                <select
                  value={aiProvider}
                  onChange={(e) => {
                    const next = e.target.value as ProviderId;
                    setAiProvider(next);
                    setAiModel(PROVIDER_DEFAULTS[next].defaultModel);
                    setAiBaseUrl(PROVIDER_DEFAULTS[next].defaultBaseUrl);
                  }}
                  className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-900 outline-none focus:border-sky-500 sm:min-h-0 dark:border-white/10 dark:bg-[#111827] dark:text-white"
                >
                  {BYOK_AI_PROVIDERS.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                Model
                <input
                  type="text"
                  value={aiModel}
                  onChange={(e) => setAiModel(e.target.value)}
                  className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 font-mono text-xs text-slate-900 outline-none focus:border-sky-500 sm:min-h-0 dark:border-white/10 dark:bg-[#111827] dark:text-white"
                />
              </label>
            </div>
            <input
              type="password"
              value={aiApiKey}
              onChange={(e) => setAiApiKey(e.target.value)}
              placeholder="API key (stored locally on this device only)"
              autoComplete="off"
              className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-sky-500 sm:min-h-0 dark:border-white/10 dark:bg-[#111827] dark:text-white"
            />
            {missingAiKey && onOpenSetupGuide && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Need a key or help setting up?{" "}
                <button
                  type="button"
                  onClick={onOpenSetupGuide}
                  className="font-medium text-sky-700 underline underline-offset-2 hover:text-sky-600 dark:text-sky-400"
                >
                  Open Translation Setup →
                </button>
              </p>
            )}
            {aiProvider === "custom" && (
              <input
                type="url"
                value={aiBaseUrl}
                onChange={(e) => setAiBaseUrl(e.target.value)}
                placeholder="OpenAI-compatible Base URL (e.g. https://api.example.com/v1)"
                className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 outline-none focus:border-sky-500 sm:min-h-0 dark:border-white/10 dark:bg-[#111827] dark:text-white"
              />
            )}
          </div>
        )}

        {(mode === "mt" || mode === "hybrid") && (
          <div className="space-y-2 border-t border-slate-200 pt-2 first:border-t-0 first:pt-0 dark:border-white/8">
            <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
              Machine Translation Engine
              <select
                value={mtProvider}
                onChange={(e) => setMtProvider(e.target.value as MtProviderId)}
                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-900 outline-none focus:border-sky-500 sm:min-h-0 dark:border-white/10 dark:bg-[#111827] dark:text-white"
              >
                {DIRECT_MT_PROVIDERS.map((p) => (
                  <option key={p} value={p}>
                    {MT_PROVIDER_META[p].label}
                  </option>
                ))}
              </select>
            </label>
            {mtProvider === "mymemory" && (
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Email (Optional — boosts free daily limit)
                  </label>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      mtEmail.trim()
                        ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                        : "bg-slate-200/80 text-slate-600 dark:bg-white/10 dark:text-slate-300"
                    }`}
                  >
                    {mtEmail.trim() ? "~50,000 chars/day" : "~5,000 chars/day"}
                  </span>
                </div>
                <input
                  type="email"
                  value={mtEmail}
                  onChange={(e) => setMtEmail(e.target.value)}
                  placeholder="you@example.com (raises MyMemory limit to 50,000 chars/day)"
                  className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-sky-500 sm:min-h-0 dark:border-white/10 dark:bg-[#111827] dark:text-white"
                />
              </div>
            )}
            {MT_PROVIDER_META[mtProvider].requiresKey && (
              <input
                type="password"
                value={mtApiKey}
                onChange={(e) => setMtApiKey(e.target.value)}
                placeholder={`${MT_PROVIDER_META[mtProvider].label} API key`}
                autoComplete="off"
                className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-sky-500 sm:min-h-0 dark:border-white/10 dark:bg-[#111827] dark:text-white"
              />
            )}
            {mtProvider === "microsoft-translator" && (
              <input
                type="text"
                value={mtRegion}
                onChange={(e) => setMtRegion(e.target.value)}
                placeholder="Azure Region (e.g. southeastasia)"
                className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-sky-500 sm:min-h-0 dark:border-white/10 dark:bg-[#111827] dark:text-white"
              />
            )}
            {mtProvider === "libretranslate" && (
              <input
                type="url"
                value={mtBaseUrl}
                onChange={(e) => setMtBaseUrl(e.target.value)}
                placeholder="LibreTranslate URL (e.g. http://127.0.0.1:5000)"
                className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 outline-none focus:border-sky-500 sm:min-h-0 dark:border-white/10 dark:bg-[#111827] dark:text-white"
              />
            )}
            {mode === "hybrid" && (
              <div className="flex items-center gap-2 text-[11px] text-slate-600 dark:text-slate-400">
                <span>Polish Scope:</span>
                {(["all", "flagged-only"] as const).map((sc) => (
                  <button
                    key={sc}
                    type="button"
                    onClick={() => setHybridScope(sc)}
                    className={`rounded-md px-2 py-0.5 font-medium ${
                      hybridScope === sc
                        ? "bg-sky-600 text-white"
                        : "bg-slate-200 text-slate-700 dark:bg-white/10 dark:text-slate-300"
                    }`}
                  >
                    {sc === "all" ? "All Cues" : "QC Flagged Only"}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {mode !== "mt" && (
          <input
            type="text"
            value={toneNote}
            onChange={(e) => setToneNote(e.target.value)}
            placeholder="Optional tone/style instruction (e.g. concise anime subs)"
            className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-sky-500 sm:min-h-0 dark:border-white/10 dark:bg-[#111827] dark:text-white"
          />
        )}
      </div>

      {/* Term Lock Status & Action Buttons */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
        <span className="inline-flex items-center gap-1">
          <Languages className="h-3.5 w-3.5 text-sky-500" />
          Term Lock:{" "}
          {termLockEnabled
            ? `${termLockTerms.filter((t) => t.enabled).length} active terms`
            : "Paused"}
        </span>
        <button
          type="button"
          disabled={isTranslating}
          onClick={() => void handleTestConnection()}
          className="text-sky-700 underline-offset-2 hover:underline disabled:opacity-50 dark:text-sky-400"
        >
          Test Connection
        </button>
      </div>

      {connectionStatus && (
        <div
          className={`mt-2 space-y-1 rounded-lg border px-2.5 py-1.5 text-[11px] ${
            connectionHasError
              ? "border-rose-500/30 bg-rose-500/10 text-rose-800 dark:text-rose-200"
              : "border-slate-200 bg-slate-50 text-slate-700 dark:border-white/8 dark:bg-[#0B101B] dark:text-slate-300"
          }`}
        >
          <p>{connectionStatus}</p>
          {connectionHasError && onOpenSetupGuide && (
            <button
              type="button"
              onClick={onOpenSetupGuide}
              className="font-medium text-sky-700 underline underline-offset-2 hover:text-sky-600 dark:text-sky-400"
            >
              Need help connecting? Open Translation Setup →
            </button>
          )}
        </div>
      )}

      {/* Sequential Multi-Tab Batch Checkbox (only when 2+ tabs are open) */}
      {openTabs.length > 1 && (
        <label className="mt-3 flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700 dark:border-white/8 dark:bg-[#0B101B] dark:text-slate-200">
          <input
            type="checkbox"
            disabled={isTranslating}
            checked={batchAllTabs}
            onChange={(e) => setBatchAllTabs(e.target.checked)}
            className="h-3.5 w-3.5 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
          />
          <Layers className="h-3.5 w-3.5 shrink-0 text-sky-500" />
          <span className="font-medium">
            Batch-translate all {openTabs.length} open tabs sequentially
          </span>
        </label>
      )}

      {/* Progress & Controls */}
      <div className="mt-3 flex shrink-0 items-center gap-2">
        {!isTranslating ? (
          <button
            type="button"
            disabled={queuedCueCount === 0}
            onClick={() => void handleRunTranslation()}
            className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-sky-500 disabled:opacity-45 sm:min-h-0"
          >
            <Play className="h-3.5 w-3.5" />
            {batchAllTabs && translateQueue.length > 1
              ? `Translate ${translateQueue.length} Tabs (${queuedCueCount} Cues)`
              : `Translate ${doc.cues.length} Cues`}
          </button>
        ) : (
          <button
            type="button"
            onClick={handleCancel}
            className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-rose-500 sm:min-h-0"
          >
            <Square className="h-3.5 w-3.5" />
            Cancel Translation
          </button>
        )}
      </div>

      {progress && (
        <div className="mt-3 shrink-0 space-y-1.5">
          {batchTabProgress && (
            <p className="truncate text-[11px] font-medium text-sky-700 dark:text-sky-300">
              Tab {batchTabProgress.index}/{batchTabProgress.total}:{" "}
              {batchTabProgress.fileName}
            </p>
          )}
          <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-300">
            <span className="inline-flex items-center gap-1">
              {isTranslating ? (
                <Loader2 className="h-3 w-3 animate-spin text-sky-500" />
              ) : (
                <CheckCircle2 className="h-3 w-3 text-emerald-500" />
              )}
              {progress.completedCues}/{progress.totalCues} cues (batch{" "}
              {progress.currentBatch}/{progress.totalBatches})
            </span>
            <span className="font-mono tabular-nums">
              ${progress.spentUsd.toFixed(4)}
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-white/10">
            <div
              className="h-full rounded-full bg-sky-500 transition-all"
              style={{
                width: `${
                  progress.totalCues > 0
                    ? Math.min(
                        100,
                        Math.round(
                          (progress.completedCues / progress.totalCues) * 100
                        )
                      )
                    : 0
                }%`,
              }}
            />
          </div>
        </div>
      )}

      {runMessage && (
        <div
          className={`mt-2 shrink-0 space-y-1 rounded-lg border px-2.5 py-1.5 text-[11px] ${
            runHasError
              ? "border-rose-500/30 bg-rose-500/10 text-rose-800 dark:text-rose-200"
              : "border-sky-500/30 bg-sky-500/10 text-sky-800 dark:text-sky-200"
          }`}
        >
          <p>{runMessage}</p>
          {runHasError && onOpenSetupGuide && (
            <button
              type="button"
              onClick={onOpenSetupGuide}
              className="font-medium text-sky-700 underline underline-offset-2 hover:text-sky-600 dark:text-sky-400"
            >
              Need help connecting? Open Translation Setup →
            </button>
          )}
        </div>
      )}

      {/* Live Translation Log Console (fills open space below progress/cancel) */}
      <div className="relative mt-3 flex min-h-[160px] flex-1 flex-col overflow-hidden rounded-xl border border-slate-200 bg-[#F8FAFC] dark:border-white/8 dark:bg-[#0B101B]">
        {/* Log Header Bar */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-1.5 border-b border-slate-200 bg-white/90 px-2.5 py-1.5 dark:border-white/8 dark:bg-[#111827]/90">
          <div className="flex items-center gap-1.5">
            <Terminal className="h-3.5 w-3.5 text-sky-500" />
            <span className="text-[11px] font-semibold text-slate-800 dark:text-slate-200">
              Translation Log
            </span>
            <span className="rounded-full bg-slate-100 px-1.5 py-0.2 font-mono text-[10px] tabular-nums text-slate-600 dark:bg-white/10 dark:text-slate-300">
              {logEntries.length}
            </span>
          </div>

          <div className="flex items-center gap-1">
            {/* Filter Pill: All | Warnings & Errors */}
            <div
              role="group"
              aria-label="Filter translation log"
              className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-white/8 dark:bg-[#0B101B]"
            >
              <button
                type="button"
                onClick={() => setLogFilter("all")}
                className={`rounded-md px-1.5 py-0.5 text-[10px] font-medium transition ${
                  logFilter === "all"
                    ? "bg-white text-slate-900 shadow-2xs dark:bg-[#182235] dark:text-white"
                    : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                }`}
              >
                All
              </button>
              <button
                type="button"
                onClick={() => setLogFilter("issues")}
                className={`rounded-md px-1.5 py-0.5 text-[10px] font-medium transition ${
                  logFilter === "issues"
                    ? "bg-white text-amber-700 shadow-2xs dark:bg-[#182235] dark:text-amber-300"
                    : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                }`}
              >
                Warnings &amp; Errors{issueLogCount > 0 ? ` (${issueLogCount})` : ""}
              </button>
            </div>

            <button
              type="button"
              disabled={logEntries.length === 0}
              onClick={() => void handleCopyLog()}
              title="Copy translation log"
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-medium text-slate-600 transition hover:bg-slate-100 disabled:opacity-40 dark:border-white/10 dark:bg-[#182235] dark:text-slate-300 dark:hover:bg-white/10"
            >
              {logCopied ? (
                <>
                  <Check className="h-3 w-3 text-emerald-500" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" />
                  <span>Copy</span>
                </>
              )}
            </button>

            <button
              type="button"
              disabled={logEntries.length === 0}
              onClick={() => setLogEntries([])}
              title="Clear translation log"
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-medium text-slate-600 transition hover:bg-slate-100 disabled:opacity-40 dark:border-white/10 dark:bg-[#182235] dark:text-slate-300 dark:hover:bg-white/10"
            >
              <Trash2 className="h-3 w-3" />
              <span className="hidden sm:inline">Clear</span>
            </button>
          </div>
        </div>

        {/* Scrollable Structured Log Output */}
        <div
          ref={logContainerRef}
          onScroll={handleLogScroll}
          role="log"
          aria-live="polite"
          aria-label="Live translation log"
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2.5 font-mono text-[11px] leading-relaxed"
        >
          {visibleLogEntries.length === 0 ? (
            <div className="flex h-full min-h-[110px] flex-col items-center justify-center text-center font-sans text-xs text-slate-400 dark:text-slate-500">
              {logEntries.length === 0 ? (
                <p>
                  Live batch progress, latency, retries, and sample outputs will
                  stream here during translation or A/B preview.
                </p>
              ) : (
                <p>No warnings or errors logged yet.</p>
              )}
            </div>
          ) : (
            <div className="space-y-1">
              {visibleLogEntries.map((entry) => {
                const toneClass =
                  entry.level === "error"
                    ? "text-rose-700 dark:text-rose-300"
                    : entry.level === "warn"
                      ? "text-amber-700 dark:text-amber-300"
                      : entry.level === "success"
                        ? "text-emerald-700 dark:text-emerald-300"
                        : "text-slate-700 dark:text-slate-300";

                return (
                  <div
                    key={entry.id}
                    className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 rounded-md px-1.5 py-0.5 hover:bg-slate-200/50 dark:hover:bg-white/4"
                  >
                    <span className="shrink-0 tabular-nums text-[10px] text-slate-400 dark:text-slate-500">
                      [{formatLogTimestamp(entry.timestamp)}]
                    </span>
                    {entry.tabName && (
                      <span className="max-w-[130px] truncate rounded bg-slate-200/80 px-1 py-0.2 text-[10px] text-slate-700 dark:bg-white/10 dark:text-slate-300">
                        {entry.tabName}
                      </span>
                    )}
                    {entry.batchLabel && (
                      <span className="shrink-0 rounded bg-sky-500/12 px-1 py-0.2 text-[10px] font-semibold text-sky-700 dark:text-sky-300">
                        {entry.batchLabel}
                      </span>
                    )}
                    <span className={`font-medium ${toneClass}`}>
                      {entry.message}
                    </span>
                    {typeof entry.latencyMs === "number" && (
                      <span className="shrink-0 text-[10px] tabular-nums text-slate-400">
                        {entry.latencyMs}ms
                      </span>
                    )}
                    {entry.detail && (
                      <span className="basis-full whitespace-pre-wrap break-words pl-12 text-[10.5px] text-slate-500 dark:text-slate-400">
                        {entry.detail}
                      </span>
                    )}
                    {entry.lines && entry.lines.length > 0 && (
                      <div className="mt-0.5 basis-full space-y-0.5 border-l-2 border-slate-200 pl-2.5 ml-2 text-[10.5px] text-slate-600 dark:border-white/10 dark:text-slate-300">
                        {entry.lines.map((line, lineIdx) => (
                          <p
                            key={`${entry.id}-line-${lineIdx}`}
                            className="whitespace-pre-wrap break-words"
                          >
                            {line}
                          </p>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Floating "Jump to latest" pill when user scrolls up */}
        {!logPinnedToBottom && visibleLogEntries.length > 0 && (
          <button
            type="button"
            onClick={handleJumpLogToLatest}
            className="absolute bottom-2.5 right-3 inline-flex items-center gap-1 rounded-full bg-sky-600 px-2.5 py-1 text-[10px] font-semibold text-white shadow-md transition hover:bg-sky-500"
          >
            <ArrowDown className="h-3 w-3" />
            <span>Jump to latest</span>
          </button>
        )}
      </div>

      {/* A/B 15-Cue Preview Modal */}
      <NativeAbPreviewModal
        open={abModalOpen}
        isLoading={abLoading}
        result={abResult}
        error={abError}
        maxCps={QC_PROFILES[qcProfile].maxCps}
        onCancel={() => abAbortRef.current?.abort()}
        onApplyUpdates={(updates, engineLabel) => {
          onCreateAutoSnapshot?.(
            activeTabId,
            `Before A/B Preview Apply (${engineLabel})`
          );
          onApplyBatchUpdates(updates, activeTabId);
          appendLog({
            level: "success",
            tabName: doc.fileName,
            message: `Applied ${Object.keys(updates).length} previewed cues from ${engineLabel}.`,
          });
        }}
        onClose={() => setAbModalVisible(false)}
      />
    </section>
  );
}
