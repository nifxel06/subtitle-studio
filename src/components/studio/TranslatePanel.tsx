"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeftRight,
  BookMarked,
  BookOpen,
  ChevronDown,
  ChevronUp,
  FolderOpen,
  Globe,
  Info,
  KeyRound,
  Layers,
  Loader2,
  Lock,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Save,
  Scale,
  ScanSearch,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { AbCompareModal } from "@/components/studio/AbCompareModal";
import { LanguageCombobox } from "@/components/studio/LanguageCombobox";
import {
  findLanguageByCodeOrName,
  isCustomLanguageValue,
  isLanguageSupportedByMtProvider,
} from "@/lib/ai/languages";
import {
  MT_PROVIDER_META,
  buildDefaultMtConfig,
  detectSourceLanguageOnDevice,
  estimateMtJob,
  isChromeLanguageDetectorAvailable,
  translateDocumentWithMt,
  type MtProviderConfig,
} from "@/lib/ai/mt";
import {
  compareEnginesOnSample,
  dexieCheckpointAdapter,
  estimateTranslationJob,
  extractGlossary,
  polishTranslatedDocument,
  translateDocument,
  type CompareEnginesResult,
  type Glossary,
  type PolishScope,
  type TranslationJobStatus,
  type TranslationLogEntry,
} from "@/lib/ai/pipeline";
import type { ProviderConfig } from "@/lib/ai/providers";
import { cn } from "@/lib/cn";
import type { GlossaryProfile } from "@/lib/glossary";
import {
  listGlossaryRecords,
  saveGlossaryRecord,
  type GlossaryRecord,
  type StudioProfile,
} from "@/lib/storage";
import { QC_PROFILES, type QcProfileId } from "@/lib/subtitles/tools";
import type { SubtitleDocument } from "@/lib/subtitles/types";
import { useStudioStore } from "@/store";

const EMPTY_GLOSSARY: Glossary = {
  summary: "",
  tone: "natural conversational",
  characters: [],
  terms: [],
};

export interface TranslatePanelProps {
  open: boolean;
  onClose: () => void;
  activeDoc: SubtitleDocument;
  allDocs: SubtitleDocument[];
  providerConfig: ProviderConfig | null;
  mtConfig: MtProviderConfig | null;
  qcProfile: QcProfileId;
  sourceLang?: string;
  onSourceLangChange?: (lang: string) => void;
  engineMode?: "llm" | "mt" | "hybrid";
  onEngineModeChange?: (mode: "llm" | "mt" | "hybrid") => void;
  profiles?: StudioProfile[];
  activeProfileId?: string | null;
  onSelectProfile?: (profileId: string) => void;
  activeTermLockGlossary?: GlossaryProfile | null;
  termLockEnabled?: boolean;
  onOpenGlossaryModal?: () => void;
  targetLang: string;
  onTargetLangChange: (lang: string) => void;
  onOpenByokModal: (tab?: "llm" | "mt") => void;
  onFailedCuesUpdated: (
    docId: string,
    failedIds: string[],
    failedReasons: Record<string, string>
  ) => void;
  onFilterFailedCues: () => void;
}

export function TranslatePanel({
  open,
  onClose,
  activeDoc,
  allDocs,
  providerConfig,
  mtConfig,
  qcProfile,
  sourceLang: controlledSourceLang,
  onSourceLangChange,
  engineMode: controlledEngineMode,
  onEngineModeChange,
  profiles = [],
  activeProfileId = null,
  onSelectProfile,
  activeTermLockGlossary = null,
  termLockEnabled = true,
  onOpenGlossaryModal,
  targetLang,
  onTargetLangChange,
  onOpenByokModal,
  onFailedCuesUpdated,
  onFilterFailedCues,
}: TranslatePanelProps) {
  const savedDocGlossary = useStudioStore(
    (s) => s.glossariesByDocId[activeDoc.id]
  );
  const setGlossaryInStore = useStudioStore((s) => s.setGlossary);
  const updateDoc = useStudioStore((s) => s.updateDoc);
  const setIsTranslating = useStudioStore((s) => s.setIsTranslating);

  const glossary: Glossary = savedDocGlossary ?? EMPTY_GLOSSARY;

  const [internalEngineMode, setInternalEngineMode] = useState<
    "llm" | "mt" | "hybrid"
  >("llm");
  const engineMode = controlledEngineMode ?? internalEngineMode;
  const setEngineMode = (next: "llm" | "mt" | "hybrid") => {
    setInternalEngineMode(next);
    onEngineModeChange?.(next);
  };

  const [internalSourceLang, setInternalSourceLang] = useState<string>("en");
  const sourceLang = controlledSourceLang ?? internalSourceLang;
  const setSourceLang = (next: string) => {
    setInternalSourceLang(next);
    onSourceLangChange?.(next);
  };

  const [toneInstruction, setToneInstruction] = useState(
    "Natural conversational"
  );
  const [batchSize, setBatchSize] = useState<number>(
    () => providerConfig?.batchSize ?? 25
  );
  const [translateAllTabs, setTranslateAllTabs] = useState(false);
  const [showBibleOpen, setShowBibleOpen] = useState(true);
  const [showRunLog, setShowRunLog] = useState(false);

  // MT & Hybrid specific options
  const [stitchIncompleteSentences, setStitchIncompleteSentences] =
    useState(true);
  const [runMtDraftFirst, setRunMtDraftFirst] = useState(true);
  const [mtDraftBaseLang, setMtDraftBaseLang] = useState<string>("ms");
  const [polishScope, setPolishScope] = useState<PolishScope>("flagged-only");
  const [detectorAvailable, setDetectorAvailable] = useState<boolean>(false);
  const [isDetectingLang, setIsDetectingLang] = useState(false);
  const [detectNotice, setDetectNotice] = useState<string | null>(null);

  // A/B Compare modal state
  const abAbortControllerRef = useRef<AbortController | null>(null);
  const [compareOpen, setCompareOpen] = useState(false);
  const [compareLoading, setCompareLoading] = useState(false);
  const [compareResult, setCompareResult] =
    useState<CompareEnginesResult | null>(null);
  const [compareError, setCompareError] = useState<string | null>(null);

  // Glossary persistence state
  const [savedGlossaries, setSavedGlossaries] = useState<GlossaryRecord[]>([]);
  const [glossaryName, setGlossaryName] = useState("");
  const [isExtractingGlossary, setIsExtractingGlossary] = useState(false);
  const [glossaryNotice, setGlossaryNotice] = useState<string | null>(null);

  // Live job HUD state
  const abortControllerRef = useRef<AbortController | null>(null);
  const [jobStatus, setJobStatus] = useState<TranslationJobStatus | "idle">(
    "idle"
  );
  const [currentDocLabel, setCurrentDocLabel] = useState<string>("");
  const [completedCues, setCompletedCues] = useState(0);
  const [totalCues, setTotalCues] = useState(0);
  const [currentBatch, setCurrentBatch] = useState(0);
  const [totalBatches, setTotalBatches] = useState(0);
  const [spentUsd, setSpentUsd] = useState(0);
  const [inputTokens, setInputTokens] = useState(0);
  const [outputTokens, setOutputTokens] = useState(0);
  const [failedCount, setFailedCount] = useState(0);
  const [logs, setLogs] = useState<TranslationLogEntry[]>([]);

  useEffect(() => {
    setDetectorAvailable(isChromeLanguageDetectorAvailable());
  }, []);

  // Abort any in-flight translation or A/B compare fetch if panel unmounts
  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      abAbortControllerRef.current?.abort();
      setIsTranslating(false);
    };
  }, [setIsTranslating]);

  useEffect(() => {
    if (!open || typeof indexedDB === "undefined") return;
    let cancelled = false;
    void listGlossaryRecords()
      .then((records) => {
        if (!cancelled) {
          setSavedGlossaries(records.filter((r) => r.kind !== "term-lock"));
        }
      })
      .catch(() => {
        // Ignore IDB access errors
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  const effectiveMtConfig: MtProviderConfig = useMemo(
    () => mtConfig ?? buildDefaultMtConfig("mymemory"),
    [mtConfig]
  );
  const activeMtMeta = MT_PROVIDER_META[effectiveMtConfig.provider];

  const targetDocs = useMemo(
    () => (translateAllTabs && allDocs.length > 1 ? allDocs : [activeDoc]),
    [translateAllTabs, allDocs, activeDoc]
  );

  const hasValidLlmKey = Boolean(
    providerConfig &&
      (providerConfig.apiKey.trim().length > 0 ||
        providerConfig.provider === "custom")
  );

  const hasValidMtConfig = Boolean(
    !activeMtMeta.requiresKey ||
      (effectiveMtConfig.apiKey && effectiveMtConfig.apiKey.trim().length > 0)
  );

  const matchedTargetCatalog = useMemo(
    () => findLanguageByCodeOrName(targetLang),
    [targetLang]
  );

  const targetIsCustom = useMemo(
    () => Boolean(targetLang.trim() && !matchedTargetCatalog && isCustomLanguageValue(targetLang)),
    [targetLang, matchedTargetCatalog]
  );

  const mtTargetCode = useMemo(() => {
    if (matchedTargetCatalog) return matchedTargetCatalog.code;
    return mtDraftBaseLang || "ms";
  }, [matchedTargetCatalog, mtDraftBaseLang]);

  const effectiveSourceForMt =
    !activeMtMeta.supportsAutoSource && sourceLang === "auto"
      ? "en"
      : sourceLang;

  const mtUnsupportedTarget = useMemo(() => {
    if (engineMode !== "mt") return false;
    if (targetIsCustom) return true;
    return !isLanguageSupportedByMtProvider(
      mtTargetCode,
      effectiveMtConfig.provider,
      "target"
    );
  }, [engineMode, targetIsCustom, mtTargetCode, effectiveMtConfig.provider]);

  const mtUnsupportedSource = useMemo(() => {
    if (engineMode !== "mt") return false;
    if (effectiveSourceForMt === "auto") return false;
    return !isLanguageSupportedByMtProvider(
      effectiveSourceForMt,
      effectiveMtConfig.provider,
      "source"
    );
  }, [engineMode, effectiveSourceForMt, effectiveMtConfig.provider]);

  const llmEstimate = useMemo(() => {
    if (!providerConfig || engineMode === "mt") return null;
    let cueCount = 0;
    let batchCount = 0;
    let estimatedInputTokens = 0;
    let estimatedOutputTokens = 0;
    let estimatedCostUsd = 0;

    for (const d of targetDocs) {
      const est = estimateTranslationJob(d, providerConfig, { batchSize });
      cueCount += est.cueCount;
      batchCount += est.batchCount;
      estimatedInputTokens += est.estimatedInputTokens;
      estimatedOutputTokens += est.estimatedOutputTokens;
      estimatedCostUsd += est.estimatedCostUsd;
    }

    return {
      cueCount,
      batchCount,
      estimatedInputTokens,
      estimatedOutputTokens,
      estimatedCostUsd: Math.round(estimatedCostUsd * 1_000_000) / 1_000_000,
    };
  }, [targetDocs, providerConfig, batchSize, engineMode]);

  const mtEstimate = useMemo(() => {
    if (engineMode === "llm") return null;
    let cueCount = 0;
    let batchCount = 0;
    let totalCharacters = 0;
    let estimatedCostUsd = 0;

    for (const d of targetDocs) {
      const est = estimateMtJob(d, effectiveMtConfig);
      cueCount += est.cueCount;
      batchCount += est.batchCount;
      totalCharacters += est.totalCharacters;
      estimatedCostUsd += est.estimatedCostUsd;
    }

    let quotaWarning: string | undefined;
    if (effectiveMtConfig.provider === "mymemory") {
      const dailyCap = effectiveMtConfig.email?.trim() ? 50_000 : 5_000;
      if (totalCharacters > dailyCap) {
        quotaWarning = `Total ${totalCharacters.toLocaleString()} chars exceeds MyMemory's ~${dailyCap.toLocaleString()} chars/day free tier. Consider adding an email, splitting, or using Google/Azure/DeepL/AI.`;
      }
    }

    return {
      cueCount,
      batchCount,
      totalCharacters,
      estimatedCostUsd: Math.round(estimatedCostUsd * 1_000_000) / 1_000_000,
      quotaWarning,
    };
  }, [targetDocs, effectiveMtConfig, engineMode]);

  if (!open) return null;

  const updateGlossary = (next: Glossary) => {
    setGlossaryInStore(activeDoc.id, next);
    if (translateAllTabs) {
      for (const d of allDocs) {
        if (d.id !== activeDoc.id) {
          setGlossaryInStore(d.id, next);
        }
      }
    }
  };

  const handleAutoDetectSource = async () => {
    setIsDetectingLang(true);
    setDetectNotice(null);
    try {
      const sample = activeDoc.cues
        .slice(0, 30)
        .map((c) => c.plainText.trim())
        .filter(Boolean)
        .join(" ");
      const detected = await detectSourceLanguageOnDevice(sample);
      if (!detected) {
        setDetectNotice(
          "Could not detect source language on-device. Please pick manually."
        );
        return;
      }
      const matched = findLanguageByCodeOrName(detected.language);
      const nextCode = matched?.code ?? detected.language;
      setSourceLang(nextCode);
      setDetectNotice(
        `Detected ${matched?.name ?? nextCode} (${Math.round(detected.confidence * 100)}% confidence).`
      );
    } finally {
      setIsDetectingLang(false);
    }
  };

  const handleCancelAbCompare = () => {
    abAbortControllerRef.current?.abort();
    abAbortControllerRef.current = null;
    setCompareLoading(false);
  };

  const handleRunAbCompare = async () => {
    if (!providerConfig || !hasValidLlmKey) {
      onOpenByokModal("llm");
      return;
    }
    if (!hasValidMtConfig) {
      onOpenByokModal("mt");
      return;
    }

    abAbortControllerRef.current?.abort();
    const controller = new AbortController();
    abAbortControllerRef.current = controller;

    setCompareOpen(true);
    setCompareLoading(true);
    setCompareResult(null);
    setCompareError(null);

    try {
      const hasGlossaryContent =
        glossary.summary.trim().length > 0 ||
        glossary.characters.length > 0 ||
        glossary.terms.length > 0;
      const result = await compareEnginesOnSample({
        doc: activeDoc,
        sourceLang,
        targetLang: mtTargetCode,
        mtConfig: effectiveMtConfig,
        aiConfig: providerConfig,
        glossary: hasGlossaryContent ? glossary : undefined,
        termLockTerms: activeTermLockGlossary?.terms,
        termLockEnabled,
        tone: toneInstruction.trim() || undefined,
        sampleSize: 15,
        signal: controller.signal,
      });
      if (!controller.signal.aborted) {
        setCompareResult(result);
      }
    } catch (err) {
      if (
        controller.signal.aborted ||
        (err instanceof Error && err.name === "AbortError")
      ) {
        return;
      }
      setCompareError(
        err instanceof Error ? err.message : "A/B sample comparison failed."
      );
    } finally {
      if (abAbortControllerRef.current === controller) {
        abAbortControllerRef.current = null;
      }
      setCompareLoading(false);
    }
  };

  const handleExtractGlossary = async () => {
    if (!providerConfig || !hasValidLlmKey) {
      onOpenByokModal("llm");
      return;
    }
    setIsExtractingGlossary(true);
    setGlossaryNotice(null);
    try {
      const res = await extractGlossary(activeDoc, targetLang, providerConfig);
      updateGlossary(res.glossary);
      setGlossaryNotice(
        `Extracted ${res.glossary.characters.length} character(s) & ${res.glossary.terms.length} term(s).`
      );
    } catch (err) {
      setGlossaryNotice(
        err instanceof Error ? err.message : "Glossary extraction failed."
      );
    } finally {
      setIsExtractingGlossary(false);
    }
  };

  const handleSaveSharedGlossary = async () => {
    const cleanName =
      glossaryName.trim() ||
      `${activeDoc.fileName.replace(/\.[^.]+$/, "")} Bible`;
    const record: GlossaryRecord = {
      id: `glossary-${cleanName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
      name: cleanName,
      updatedAt: Date.now(),
      kind: "show-bible",
      data: glossary,
    };
    try {
      await saveGlossaryRecord(record);
      const refreshed = await listGlossaryRecords();
      setSavedGlossaries(refreshed.filter((r) => r.kind !== "term-lock"));
      setGlossaryName(cleanName);
      setGlossaryNotice(`Saved shared glossary "${cleanName}".`);
    } catch {
      setGlossaryNotice("Could not save glossary to IndexedDB.");
    }
  };

  const handleRunTranslation = async (resumeMode: boolean) => {
    if (
      (engineMode === "llm" || engineMode === "hybrid") &&
      (!providerConfig || !hasValidLlmKey)
    ) {
      onOpenByokModal("llm");
      return;
    }
    if (
      (engineMode === "mt" || (engineMode === "hybrid" && runMtDraftFirst)) &&
      !hasValidMtConfig
    ) {
      onOpenByokModal("mt");
      return;
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;

    setJobStatus("running");
    setLogs([]);
    setFailedCount(0);
    setSpentUsd(0);
    setInputTokens(0);
    setOutputTokens(0);

    const hasGlossaryContent =
      glossary.summary.trim().length > 0 ||
      glossary.characters.length > 0 ||
      glossary.terms.length > 0;

    const safeBatchSize = Number.isFinite(batchSize)
      ? Math.min(50, Math.max(5, Math.floor(batchSize)))
      : 25;

    let lastStatus: TranslationJobStatus = "completed";
    let cumulativeSpend = 0;
    let cumulativeIn = 0;
    let cumulativeOut = 0;
    let totalFailed = 0;

    setIsTranslating(true);
    try {
      for (let docIdx = 0; docIdx < targetDocs.length; docIdx += 1) {
        const docToTranslate =
          useStudioStore.getState().documents[targetDocs[docIdx].id] ??
          targetDocs[docIdx];

        setCurrentDocLabel(
          targetDocs.length > 1
            ? `[${docIdx + 1}/${targetDocs.length}] ${docToTranslate.fileName}`
            : docToTranslate.fileName
        );

        updateDoc(
          docToTranslate.id,
          (draft) => {
            draft.warnings = [...draft.warnings];
          },
          { recordUndo: true, allowDuringTranslation: true }
        );

        const onBatchProgress = (ev: {
          completedCues: number;
          totalCues: number;
          currentBatch: number;
          totalBatches: number;
          spentUsd: number;
          inputTokens: number;
          outputTokens: number;
          lastBatchUpdates: Record<string, string>;
          logEntry?: TranslationLogEntry;
        }) => {
          setCompletedCues(ev.completedCues);
          setTotalCues(ev.totalCues);
          setCurrentBatch(ev.currentBatch);
          setTotalBatches(ev.totalBatches);
          setSpentUsd(
            Math.round((cumulativeSpend + ev.spentUsd) * 1_000_000) / 1_000_000
          );
          setInputTokens(cumulativeIn + ev.inputTokens);
          setOutputTokens(cumulativeOut + ev.outputTokens);

          const logItem = ev.logEntry;
          if (logItem) {
            setLogs((prev) => [...prev.slice(-150), logItem]);
          }

          const batchEntries = Object.entries(ev.lastBatchUpdates);
          if (batchEntries.length > 0) {
            updateDoc(
              docToTranslate.id,
              (draft) => {
                const byId = new Map(draft.cues.map((c) => [c.id, c]));
                for (const [cueId, translatedText] of batchEntries) {
                  const targetCue = byId.get(cueId);
                  if (targetCue && !targetCue.userEdited) {
                    targetCue.translatedText = translatedText;
                  }
                }
              },
              { recordUndo: false, allowDuringTranslation: true }
            );
          }
        };

        if (engineMode === "llm" && providerConfig) {
          const jobId = `${docToTranslate.id}:${targetLang}`;
          if (!resumeMode) {
            await dexieCheckpointAdapter.clear(jobId).catch(() => {});
          }

          const safeCap = Number.isFinite(providerConfig.maxSpendUsd)
            ? Math.max(0, providerConfig.maxSpendUsd)
            : 0;
          const result = await translateDocument({
            doc: docToTranslate,
            sourceLang: sourceLang !== "auto" ? sourceLang : undefined,
            targetLang,
            config: {
              ...providerConfig,
              maxSpendUsd:
                safeCap > 0 ? Math.max(0, safeCap - cumulativeSpend) : 0,
            },
            glossary: hasGlossaryContent ? glossary : undefined,
            termLockTerms: activeTermLockGlossary?.terms,
            termLockEnabled,
            tone: toneInstruction.trim() || glossary.tone || undefined,
            batchSize: safeBatchSize,
            jobId,
            resume: resumeMode,
            checkpointAdapter: dexieCheckpointAdapter,
            signal: controller.signal,
            onProgress: onBatchProgress,
          });

          cumulativeSpend += result.spentUsd;
          cumulativeIn += result.inputTokens;
          cumulativeOut += result.outputTokens;
          totalFailed += result.failedCueIds.length;
          setFailedCount(totalFailed);
          onFailedCuesUpdated(
            docToTranslate.id,
            result.failedCueIds,
            result.failedReasons
          );

          lastStatus = result.status;
        } else if (engineMode === "mt") {
          const effectiveSrc = effectiveSourceForMt;
          const jobId = `mt:${effectiveMtConfig.provider}:${docToTranslate.id}:${effectiveSrc}:${mtTargetCode}`;
          if (!resumeMode) {
            await dexieCheckpointAdapter.clear(jobId).catch(() => {});
          }

          const cap =
            effectiveMtConfig.maxSpendUsd !== undefined &&
            Number.isFinite(effectiveMtConfig.maxSpendUsd)
              ? Math.max(0, effectiveMtConfig.maxSpendUsd)
              : 0;
          const result = await translateDocumentWithMt({
            doc: docToTranslate,
            sourceLang: effectiveSrc,
            targetLang: mtTargetCode,
            config: {
              ...effectiveMtConfig,
              maxSpendUsd: cap > 0 ? Math.max(0, cap - cumulativeSpend) : 0,
            },
            stitchIncompleteSentences,
            jobId,
            resume: resumeMode,
            checkpointAdapter: dexieCheckpointAdapter,
            signal: controller.signal,
            onProgress: onBatchProgress,
          });

          cumulativeSpend += result.spentUsd;
          cumulativeIn += result.charactersUsed;
          totalFailed += result.failedCueIds.length;
          setFailedCount(totalFailed);
          onFailedCuesUpdated(
            docToTranslate.id,
            result.failedCueIds,
            result.failedReasons
          );

          lastStatus = result.status;
        } else if (engineMode === "hybrid" && providerConfig) {
          const effectiveSrc = effectiveSourceForMt;
          const safeCap = Number.isFinite(providerConfig.maxSpendUsd)
            ? Math.max(0, providerConfig.maxSpendUsd)
            : 0;
          const result = await polishTranslatedDocument({
            doc: docToTranslate,
            sourceLang: effectiveSrc,
            targetLang,
            mtDraftTargetLang: targetIsCustom ? mtDraftBaseLang : mtTargetCode,
            aiConfig: {
              ...providerConfig,
              maxSpendUsd:
                safeCap > 0 ? Math.max(0, safeCap - cumulativeSpend) : 0,
            },
            mtConfig: runMtDraftFirst ? effectiveMtConfig : undefined,
            runMtDraftFirst,
            stitchIncompleteSentences,
            glossary: hasGlossaryContent ? glossary : undefined,
            termLockTerms: activeTermLockGlossary?.terms,
            termLockEnabled,
            tone: toneInstruction.trim() || glossary.tone || undefined,
            qcProfile,
            scope: polishScope,
            batchSize: safeBatchSize,
            checkpointAdapter: dexieCheckpointAdapter,
            signal: controller.signal,
            onProgress: onBatchProgress,
          });

          cumulativeSpend += result.spentUsd;
          cumulativeIn += result.inputTokens;
          cumulativeOut += result.outputTokens;
          totalFailed += result.failedCueIds.length;
          setFailedCount(totalFailed);
          onFailedCuesUpdated(
            docToTranslate.id,
            result.failedCueIds,
            result.failedReasons
          );

          lastStatus = result.status;
        }

        if (
          lastStatus === "aborted" ||
          lastStatus === "budget_reached" ||
          lastStatus === "paused_error"
        ) {
          break;
        }
      }
    } catch (err) {
      if (
        controller.signal.aborted ||
        (err instanceof Error && err.name === "AbortError")
      ) {
        lastStatus = "aborted";
      } else {
        lastStatus = "paused_error";
        setLogs((prev) => [
          ...prev.slice(-150),
          {
            timestamp: Date.now(),
            level: "error",
            message:
              err instanceof Error
                ? err.message
                : "Unexpected error during translation run.",
          },
        ]);
      }
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      setIsTranslating(false);
      setJobStatus(lastStatus);
    }
  };

  const handlePause = () => {
    abortControllerRef.current?.abort();
  };

  const progressPct =
    totalCues > 0
      ? Math.min(100, Math.round((completedCues / totalCues) * 100))
      : 0;
  const isRunning = jobStatus === "running";
  const canResume =
    jobStatus === "aborted" ||
    jobStatus === "budget_reached" ||
    jobStatus === "paused_error";
  const activeMaxSpend =
    engineMode === "mt"
      ? (effectiveMtConfig.maxSpendUsd ?? 0)
      : (providerConfig?.maxSpendUsd ?? 0);
  const canStart =
    engineMode === "llm"
      ? hasValidLlmKey
      : engineMode === "mt"
        ? hasValidMtConfig
        : hasValidLlmKey && (!runMtDraftFirst || hasValidMtConfig);

  return (
    <aside className="fixed inset-x-0 bottom-0 top-14 z-30 flex w-full flex-col border-l border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 lg:static lg:inset-auto lg:z-auto lg:h-full lg:w-[410px] lg:shrink-0 xl:w-[440px]">
      {/* Drawer Header */}
      <div className="flex items-center justify-between border-b border-slate-200 dark:border-zinc-800 px-4 py-3">
        <div className="flex items-center gap-2">
          {engineMode === "llm" && (
            <Sparkles className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          )}
          {engineMode === "mt" && <Globe className="h-4 w-4 text-sky-600 dark:text-sky-400" />}
          {engineMode === "hybrid" && (
            <Layers className="h-4 w-4 text-indigo-600 dark:text-violet-400" />
          )}
          <h2 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
            {engineMode === "llm"
              ? "AI Translation & Show Bible"
              : engineMode === "mt"
                ? "Machine Translation"
                : "Hybrid (MT → AI Polish)"}
          </h2>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={isRunning}
            onClick={() => void handleRunAbCompare()}
            title="Compare MT vs AI side-by-side on 15 sample cues without modifying your draft"
            className="inline-flex items-center gap-1 rounded-md border border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-900 px-2 py-1 text-[11px] font-medium text-slate-800 dark:text-zinc-200 hover:border-emerald-500 dark:hover:border-emerald-500/50 hover:text-emerald-800 dark:hover:text-emerald-200 disabled:opacity-40"
          >
            <Scale className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
            <span>A/B 15 Cues</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-slate-600 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-900 hover:text-slate-950 dark:hover:text-zinc-100"
            aria-label="Close translation panel"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Compact Profile Switcher inside Translate Drawer */}
      {profiles.length > 0 && onSelectProfile && (
        <div className="flex items-center justify-between gap-2 border-b border-slate-200/80 dark:border-zinc-800/80 bg-slate-50 dark:bg-zinc-900/30 px-4 py-2">
          <span className="shrink-0 text-[11px] font-medium text-slate-600 dark:text-zinc-400">
            Profile:
          </span>
          <select
            aria-label="Translate panel profile switcher"
            disabled={isRunning}
            value={activeProfileId ?? ""}
            onChange={(e) => {
              if (e.target.value) onSelectProfile(e.target.value);
            }}
            className="min-w-0 flex-1 rounded-md border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2 py-1 text-xs text-slate-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none disabled:opacity-50"
          >
            <option value="">Custom / Manual</option>
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* 3-Mode Engine Switcher */}
      <div className="border-b border-slate-200/80 dark:border-zinc-800/80 bg-white dark:bg-zinc-900/40 px-4 py-2">
        <div className="grid grid-cols-3 gap-1 rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-1">
          <button
            type="button"
            disabled={isRunning}
            onClick={() => setEngineMode("llm")}
            className={cn(
              "inline-flex items-center justify-center gap-1 rounded-md px-2 py-1.5 text-[11px] font-semibold transition-colors disabled:opacity-50",
              engineMode === "llm"
                ? "bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-200"
                : "text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200"
            )}
          >
            <Sparkles className="h-3 w-3" />
            <span>AI / LLM</span>
          </button>
          <button
            type="button"
            disabled={isRunning}
            onClick={() => setEngineMode("mt")}
            className={cn(
              "inline-flex items-center justify-center gap-1 rounded-md px-2 py-1.5 text-[11px] font-semibold transition-colors disabled:opacity-50",
              engineMode === "mt"
                ? "bg-sky-100 dark:bg-sky-500/20 text-sky-800 dark:text-sky-200"
                : "text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200"
            )}
          >
            <Globe className="h-3 w-3" />
            <span>MT</span>
          </button>
          <button
            type="button"
            disabled={isRunning}
            onClick={() => setEngineMode("hybrid")}
            className={cn(
              "inline-flex items-center justify-center gap-1 rounded-md px-2 py-1.5 text-[11px] font-semibold transition-colors disabled:opacity-50",
              engineMode === "hybrid"
                ? "bg-indigo-100 dark:bg-violet-500/20 text-indigo-800 dark:text-violet-200"
                : "text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200"
            )}
          >
            <Layers className="h-3 w-3" />
            <span>Hybrid</span>
          </button>
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
        {/* Term Lock Status Chip */}
        {onOpenGlossaryModal && (() => {
          const enabledTermsCount =
            activeTermLockGlossary?.terms.filter((t) => t.enabled).length ?? 0;
          const isActiveLock = termLockEnabled && enabledTermsCount > 0;
          return (
            <div
              data-term-lock-chip="true"
              className={cn(
                "rounded-xl border p-2.5 text-xs",
                isActiveLock
                  ? "border-emerald-300/80 dark:border-emerald-500/35 bg-emerald-50/90 dark:bg-emerald-500/10"
                  : "border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900/40"
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-1.5">
                  {isActiveLock ? (
                    <Lock className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <BookMarked className="h-3.5 w-3.5 shrink-0 text-slate-500 dark:text-zinc-400" />
                  )}
                  <span className="truncate font-semibold text-slate-900 dark:text-zinc-100">
                    {activeTermLockGlossary?.name ?? "Default Glossary"}
                  </span>
                  <span
                    className={cn(
                      "shrink-0 rounded-full px-1.5 py-0.5 font-mono text-[10px] font-semibold",
                      isActiveLock
                        ? "bg-emerald-200/80 dark:bg-emerald-500/25 text-emerald-900 dark:text-emerald-200"
                        : "bg-slate-200 dark:bg-zinc-800 text-slate-600 dark:text-zinc-400"
                    )}
                  >
                    {termLockEnabled
                      ? `${enabledTermsCount} locked`
                      : "Paused"}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={onOpenGlossaryModal}
                  className="shrink-0 rounded-md border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2 py-1 text-[11px] font-medium text-slate-800 dark:text-zinc-200 hover:border-emerald-500 dark:hover:border-emerald-500/50"
                >
                  Manage
                </button>
              </div>
              {engineMode === "mt" && (
                <p className="mt-1.5 text-[10px] leading-snug text-slate-600 dark:text-zinc-400">
                  Pure MT mode: Term Lock applies to AI/Hybrid prompts and live QC verification (MT API requests remain unchanged).
                </p>
              )}
            </div>
          );
        })()}

        {/* Missing Key Prompts */}
        {(engineMode === "llm" || engineMode === "hybrid") && !hasValidLlmKey && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-300 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-200">
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <span>Configure a BYOK AI/LLM key to translate or polish.</span>
            </div>
            <button
              type="button"
              onClick={() => onOpenByokModal("llm")}
              className="shrink-0 rounded-md bg-amber-400 px-2.5 py-1 font-semibold text-slate-950 dark:text-zinc-950 hover:bg-amber-300"
            >
              Setup AI
            </button>
          </div>
        )}

        {(engineMode === "mt" || (engineMode === "hybrid" && runMtDraftFirst)) && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-sky-300/80 dark:border-sky-500/30 bg-sky-50 dark:bg-sky-500/10 p-3 text-xs">
            <div className="min-w-0">
              <div className="font-semibold text-sky-800 dark:text-sky-200">
                {activeMtMeta.label}
              </div>
              <div className="mt-0.5 text-[11px] text-sky-700/90 dark:text-sky-300/80">
                {activeMtMeta.badge}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onOpenByokModal("mt")}
              className="shrink-0 rounded-md border border-sky-300 dark:border-sky-400/40 bg-white dark:bg-zinc-950 px-2.5 py-1 text-[11px] font-semibold text-sky-800 dark:text-sky-200 hover:bg-slate-100 dark:hover:bg-zinc-900"
            >
              Configure MT
            </button>
          </div>
        )}

        {/* Hybrid Controls */}
        {engineMode === "hybrid" && (
          <section className="space-y-3 rounded-xl border border-indigo-300 dark:border-violet-500/30 bg-indigo-50 dark:bg-violet-500/10 p-3.5 text-xs">
            <div className="font-semibold text-indigo-800 dark:text-violet-200">
              Hybrid Pipeline: Cheap MT Draft → Smart AI Polish
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-slate-800 dark:text-zinc-200">
              <input
                type="checkbox"
                checked={runMtDraftFirst}
                onChange={(e) => setRunMtDraftFirst(e.target.checked)}
                className="h-3.5 w-3.5 accent-violet-400"
              />
              <span>Draft with MT first ({activeMtMeta.label})</span>
            </label>

            <div className="space-y-1.5">
              <span className="text-[11px] text-slate-700 dark:text-zinc-300">AI Polish Scope:</span>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setPolishScope("flagged-only")}
                  className={cn(
                    "rounded-lg border px-2.5 py-1.5 text-[11px] font-medium",
                    polishScope === "flagged-only"
                      ? "border-indigo-400 dark:border-violet-400/60 bg-indigo-100 dark:bg-violet-500/25 text-indigo-900 dark:text-violet-100"
                      : "border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-slate-600 dark:text-zinc-400"
                  )}
                >
                  QC / Glossary Flagged Only
                </button>
                <button
                  type="button"
                  onClick={() => setPolishScope("all")}
                  className={cn(
                    "rounded-lg border px-2.5 py-1.5 text-[11px] font-medium",
                    polishScope === "all"
                      ? "border-indigo-400 dark:border-violet-400/60 bg-indigo-100 dark:bg-violet-500/25 text-indigo-900 dark:text-violet-100"
                      : "border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-slate-600 dark:text-zinc-400"
                  )}
                >
                  Polish All Cues
                </button>
              </div>
              <p className="text-[10px] text-slate-600 dark:text-zinc-400">
                Active QC profile: <strong className="text-slate-800 dark:text-zinc-200">{QC_PROFILES[qcProfile].label}</strong>{" "}
                ({QC_PROFILES[qcProfile].maxCps} CPS / {QC_PROFILES[qcProfile].maxCharsPerLine}ch).
              </p>
            </div>
          </section>
        )}

        {/* Language & Batch Controls (Unified 100+ Language Combobox) */}
        <section className="space-y-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/40 p-3.5">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:gap-1.5">
            <LanguageCombobox
              id="translate-source-language"
              label="Source Language"
              value={
                engineMode === "mt" ||
                (engineMode === "hybrid" && runMtDraftFirst)
                  ? effectiveSourceForMt
                  : sourceLang
              }
              onChange={(next) => setSourceLang(next)}
              allowAuto={
                engineMode === "llm" ? true : activeMtMeta.supportsAutoSource
              }
              autoDisabledReason={
                engineMode !== "llm" && !activeMtMeta.supportsAutoSource
                  ? `${activeMtMeta.label} requires an explicit source language`
                  : undefined
              }
              allowCustom={engineMode === "llm"}
              mtProvider={
                engineMode === "mt" ? effectiveMtConfig.provider : undefined
              }
              roleType="source"
              disabled={isRunning}
              className="min-w-0 flex-1"
            />

            <button
              type="button"
              disabled={
                isRunning ||
                sourceLang.toLowerCase() === "auto" ||
                (engineMode === "mt" && targetIsCustom)
              }
              onClick={() => {
                const prevSource = sourceLang;
                const prevTarget = targetLang;
                setSourceLang(prevTarget);
                onTargetLangChange(prevSource);
              }}
              title="Swap source and target languages"
              aria-label="Swap source and target languages"
              className="inline-flex h-[30px] w-full shrink-0 items-center justify-center rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-slate-700 dark:text-zinc-300 transition-colors hover:border-emerald-500 dark:hover:border-emerald-500/50 hover:text-slate-950 dark:hover:text-white disabled:opacity-35 sm:mb-0.5 sm:w-[30px]"
            >
              <ArrowLeftRight className="h-3.5 w-3.5" />
            </button>

            <LanguageCombobox
              id="translate-target-language"
              label="Target Language"
              value={targetLang}
              onChange={(next) => onTargetLangChange(next)}
              allowAuto={false}
              allowCustom={engineMode === "llm" || engineMode === "hybrid"}
              mtProvider={
                engineMode === "mt" ? effectiveMtConfig.provider : undefined
              }
              roleType="target"
              disabled={isRunning}
              className="min-w-0 flex-1"
            />
          </div>

          {/* Non-blocking MT Compatibility Warning */}
          {engineMode === "mt" &&
            (mtUnsupportedTarget || mtUnsupportedSource) && (
              <div className="flex items-start justify-between gap-2 rounded-lg border border-amber-300 dark:border-amber-500/35 bg-amber-50 dark:bg-amber-500/10 p-2.5 text-[11px] text-amber-900 dark:text-amber-200">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                  <span>
                    {targetIsCustom
                      ? `Custom dialect "${targetLang}" isn't supported by ${activeMtMeta.label}. Switch to AI / LLM or Hybrid mode for custom dialects.`
                      : `Selected language may not be supported by ${activeMtMeta.label}. Switch to AI / LLM for 100+ languages & dialects.`}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setEngineMode("llm")}
                  className="shrink-0 rounded-md bg-amber-400 px-2 py-1 text-[10px] font-semibold text-slate-950 dark:text-zinc-950 hover:bg-amber-300"
                >
                  Use AI / LLM
                </button>
              </div>
            )}

          {/* Hybrid Custom Dialect Base MT Draft Picker */}
          {engineMode === "hybrid" && runMtDraftFirst && targetIsCustom && (
            <div className="space-y-1.5 rounded-lg border border-indigo-300 dark:border-violet-500/30 bg-indigo-50 dark:bg-violet-500/10 p-2.5">
              <LanguageCombobox
                id="hybrid-mt-draft-base-language"
                label="MT Draft Base Language"
                value={mtDraftBaseLang}
                onChange={(next) => setMtDraftBaseLang(next)}
                allowAuto={false}
                allowCustom={false}
                mtProvider={effectiveMtConfig.provider}
                roleType="target"
                disabled={isRunning}
              />
              <p className="text-[10px] leading-snug text-indigo-700/90 dark:text-violet-200/80">
                {activeMtMeta.label} drafts in this closest standard language
                first, then AI polishes into &ldquo;{targetLang}&rdquo;.
              </p>
            </div>
          )}

          {/* MT / Hybrid-Draft Specific Controls */}
          {(engineMode === "mt" ||
            (engineMode === "hybrid" && runMtDraftFirst)) && (
            <>
              {detectorAvailable && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isDetectingLang}
                    onClick={() => void handleAutoDetectSource()}
                    className="inline-flex items-center gap-1.5 rounded-md border border-sky-300 dark:border-sky-500/40 bg-sky-50 dark:bg-sky-500/10 px-2.5 py-1 text-[11px] font-medium text-sky-800 dark:text-sky-200 hover:bg-sky-100 dark:hover:bg-sky-500/20 disabled:opacity-50"
                  >
                    {isDetectingLang ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <ScanSearch className="h-3 w-3" />
                    )}
                    <span>Auto-Detect Source (On-Device)</span>
                  </button>
                  {detectNotice && (
                    <span className="text-[11px] text-sky-700 dark:text-sky-300">
                      {detectNotice}
                    </span>
                  )}
                </div>
              )}

              <label className="flex cursor-pointer items-start gap-2 text-xs text-slate-700 dark:text-zinc-300">
                <input
                  type="checkbox"
                  checked={stitchIncompleteSentences}
                  onChange={(e) =>
                    setStitchIncompleteSentences(e.target.checked)
                  }
                  className="mt-0.5 h-3.5 w-3.5 accent-sky-500"
                />
                <span>
                  Sentence-Stitching{" "}
                  <span className="text-[11px] text-slate-600 dark:text-zinc-400">
                    (joins split sentences across consecutive cues for natural MT
                    grammar, then splits back cleanly)
                  </span>
                </span>
              </label>
            </>
          )}

          {/* AI / Hybrid Batch & Style Controls */}
          {(engineMode === "llm" || engineMode === "hybrid") && (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              <label className="flex flex-col gap-1 sm:col-span-2">
                <span className="text-[11px] font-medium text-slate-600 dark:text-zinc-400">
                  Style / Formality Instruction (Optional)
                </span>
                <input
                  type="text"
                  value={toneInstruction}
                  onChange={(e) => setToneInstruction(e.target.value)}
                  placeholder="Natural conversational, preserve honorifics..."
                  className="rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2.5 py-1.5 text-xs text-slate-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-[11px] font-medium text-slate-600 dark:text-zinc-400">
                  Batch Size (5–50)
                </span>
                <input
                  type="number"
                  min={5}
                  max={50}
                  value={Number.isFinite(batchSize) ? batchSize : 25}
                  onChange={(e) => {
                    const parsed = Number(e.target.value);
                    if (!Number.isFinite(parsed)) return;
                    setBatchSize(Math.floor(parsed));
                  }}
                  onBlur={() =>
                    setBatchSize((prev) =>
                      Number.isFinite(prev)
                        ? Math.min(50, Math.max(5, Math.floor(prev)))
                        : 25
                    )
                  }
                  className="rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2.5 py-1.5 font-mono text-xs text-slate-900 dark:text-zinc-100"
                />
              </label>
            </div>
          )}

          {allDocs.length > 1 && (
            <label className="flex cursor-pointer items-center gap-2 pt-1 text-xs text-slate-700 dark:text-zinc-300">
              <input
                type="checkbox"
                checked={translateAllTabs}
                onChange={(e) => setTranslateAllTabs(e.target.checked)}
                className="h-3.5 w-3.5 accent-emerald-500"
              />
              <span>
                Batch-translate all {allDocs.length} open tabs sequentially
              </span>
            </label>
          )}
        </section>

        {/* MT-only guidance note */}
        {engineMode === "mt" && (
          <div className="flex items-start gap-2 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/40 p-3 text-xs text-slate-600 dark:text-zinc-400">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-600 dark:text-sky-400" />
            <span>
              Machine Translation translates cue-by-cue fast &amp; cheaply. Switch
              to <strong className="text-slate-800 dark:text-zinc-200">AI / LLM</strong> or{" "}
              <strong className="text-slate-800 dark:text-zinc-200">Hybrid</strong> for character
              glossaries &amp; context-aware dialogue.
            </span>
          </div>
        )}

        {/* Pass 0 — Show Bible / Glossary (visible in LLM and Hybrid modes) */}
        {(engineMode === "llm" || engineMode === "hybrid") && (
          <section className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/40">
            <button
              type="button"
              onClick={() => setShowBibleOpen((v) => !v)}
              className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs font-semibold text-slate-800 dark:text-zinc-200"
            >
              <span className="flex items-center gap-2">
                <BookOpen className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>Pass 0 — Show Bible / Glossary</span>
                {(glossary.characters.length > 0 ||
                  glossary.terms.length > 0) && (
                  <span className="rounded-full bg-emerald-100/75 dark:bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] text-emerald-700 dark:text-emerald-300">
                    {glossary.characters.length + glossary.terms.length}
                  </span>
                )}
              </span>
              {showBibleOpen ? (
                <ChevronUp className="h-3.5 w-3.5 text-slate-500 dark:text-zinc-500" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5 text-slate-500 dark:text-zinc-500" />
              )}
            </button>

            {showBibleOpen && (
              <div className="space-y-3 border-t border-slate-200/80 dark:border-zinc-800/80 px-3.5 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isExtractingGlossary || isRunning}
                    onClick={() => void handleExtractGlossary()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 dark:border-emerald-500/40 bg-emerald-100/75 dark:bg-emerald-500/15 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-200/80 dark:hover:bg-emerald-500/25 disabled:opacity-50"
                  >
                    {isExtractingGlossary ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5" />
                    )}
                    <span>Auto-Extract Glossary</span>
                  </button>

                  {savedGlossaries.length > 0 && (
                    <label className="inline-flex items-center gap-1 text-[11px] text-slate-600 dark:text-zinc-400">
                      <FolderOpen className="h-3 w-3" />
                      <select
                        aria-label="Load shared glossary"
                        defaultValue=""
                        onChange={(e) => {
                          const found = savedGlossaries.find(
                            (g) => g.id === e.target.value
                          );
                          if (found) {
                            updateGlossary(found.data);
                            setGlossaryName(found.name);
                            setGlossaryNotice(`Loaded "${found.name}".`);
                          }
                        }}
                        className="max-w-[140px] rounded border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-1.5 py-1 text-[11px] text-slate-800 dark:text-zinc-200"
                      >
                        <option value="">Load saved...</option>
                        {savedGlossaries.map((rec) => (
                          <option key={rec.id} value={rec.id}>
                            {rec.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>

                {glossaryNotice && (
                  <p className="text-[11px] text-emerald-700 dark:text-emerald-300">
                    {glossaryNotice}
                  </p>
                )}

                <label className="flex flex-col gap-1">
                  <span className="text-[11px] text-slate-600 dark:text-zinc-400">
                    Story Summary
                  </span>
                  <textarea
                    rows={2}
                    value={glossary.summary}
                    onChange={(e) =>
                      updateGlossary({ ...glossary, summary: e.target.value })
                    }
                    placeholder="1–2 sentence context for consistent translation..."
                    className="rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-2.5 py-1.5 text-xs text-slate-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
                  />
                </label>

                {/* Characters */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium text-slate-600 dark:text-zinc-400">
                      Characters ({glossary.characters.length})
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        updateGlossary({
                          ...glossary,
                          characters: [
                            ...glossary.characters,
                            { name: "", translation: "", gender: "", notes: "" },
                          ],
                        })
                      }
                      className="inline-flex items-center gap-0.5 text-[11px] text-emerald-600 dark:text-emerald-400 hover:text-emerald-700 dark:hover:text-emerald-300"
                    >
                      <Plus className="h-3 w-3" />
                      <span>Add</span>
                    </button>
                  </div>
                  {glossary.characters.map((ch, idx) => (
                    <div
                      key={idx}
                      className="grid grid-cols-[1fr_1fr_auto] gap-1.5"
                    >
                      <input
                        value={ch.name}
                        onChange={(e) => {
                          const next = glossary.characters.map((c, i) =>
                            i === idx ? { ...c, name: e.target.value } : c
                          );
                          updateGlossary({ ...glossary, characters: next });
                        }}
                        placeholder="Name"
                        className="rounded border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-2 py-1 text-[11px] text-slate-900 dark:text-zinc-100"
                      />
                      <input
                        value={ch.translation}
                        onChange={(e) => {
                          const next = glossary.characters.map((c, i) =>
                            i === idx
                              ? { ...c, translation: e.target.value }
                              : c
                          );
                          updateGlossary({ ...glossary, characters: next });
                        }}
                        placeholder="Translation"
                        className="rounded border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-2 py-1 text-[11px] text-emerald-800 dark:text-emerald-200"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          updateGlossary({
                            ...glossary,
                            characters: glossary.characters.filter(
                              (_, i) => i !== idx
                            ),
                          })
                        }
                        className="rounded p-1 text-slate-500 dark:text-zinc-500 hover:text-rose-600 dark:hover:text-rose-400"
                        aria-label="Remove character"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>

                {/* Terms */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium text-slate-600 dark:text-zinc-400">
                      Recurring Terms ({glossary.terms.length})
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        updateGlossary({
                          ...glossary,
                          terms: [
                            ...glossary.terms,
                            { source: "", target: "", notes: "" },
                          ],
                        })
                      }
                      className="inline-flex items-center gap-0.5 text-[11px] text-emerald-600 dark:text-emerald-400 hover:text-emerald-700 dark:hover:text-emerald-300"
                    >
                      <Plus className="h-3 w-3" />
                      <span>Add</span>
                    </button>
                  </div>
                  {glossary.terms.map((term, idx) => (
                    <div
                      key={idx}
                      className="grid grid-cols-[1fr_1fr_auto] gap-1.5"
                    >
                      <input
                        value={term.source}
                        onChange={(e) => {
                          const next = glossary.terms.map((t, i) =>
                            i === idx ? { ...t, source: e.target.value } : t
                          );
                          updateGlossary({ ...glossary, terms: next });
                        }}
                        placeholder="Source term"
                        className="rounded border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-2 py-1 text-[11px] text-slate-900 dark:text-zinc-100"
                      />
                      <input
                        value={term.target}
                        onChange={(e) => {
                          const next = glossary.terms.map((t, i) =>
                            i === idx ? { ...t, target: e.target.value } : t
                          );
                          updateGlossary({ ...glossary, terms: next });
                        }}
                        placeholder="Target term"
                        className="rounded border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-2 py-1 text-[11px] text-emerald-800 dark:text-emerald-200"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          updateGlossary({
                            ...glossary,
                            terms: glossary.terms.filter((_, i) => i !== idx),
                          })
                        }
                        className="rounded p-1 text-slate-500 dark:text-zinc-500 hover:text-rose-600 dark:hover:text-rose-400"
                        aria-label="Remove term"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>

                {/* Save Shared Glossary */}
                <div className="flex items-center gap-1.5 pt-1">
                  <input
                    value={glossaryName}
                    onChange={(e) => setGlossaryName(e.target.value)}
                    placeholder="Shared Bible name (e.g. Season 1)"
                    className="min-w-0 flex-1 rounded border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-2 py-1 text-[11px] text-slate-800 dark:text-zinc-200"
                  />
                  <button
                    type="button"
                    onClick={() => void handleSaveSharedGlossary()}
                    className="inline-flex items-center gap-1 rounded border border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-800 px-2 py-1 text-[11px] font-medium text-slate-800 dark:text-zinc-200 hover:bg-slate-200 dark:hover:bg-zinc-700"
                  >
                    <Save className="h-3 w-3" />
                    <span>Save</span>
                  </button>
                </div>
              </div>
            )}
          </section>
        )}

        {/* Pre-Flight Estimates */}
        {engineMode === "llm" && llmEstimate && (
          <section className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900/50 p-3.5">
            <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-zinc-400">
              <span>Pre-Flight Estimate</span>
              <span className="font-mono text-slate-700 dark:text-zinc-300">
                {providerConfig?.model}
              </span>
            </div>
            <div className="mt-2.5 grid grid-cols-2 gap-2 font-mono text-xs">
              <div className="rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-2.5 py-1.5">
                <div className="text-[10px] text-slate-500 dark:text-zinc-500">Cues / Batches</div>
                <div className="text-slate-900 dark:text-zinc-100">
                  {llmEstimate.cueCount} / {llmEstimate.batchCount}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-2.5 py-1.5">
                <div className="text-[10px] text-slate-500 dark:text-zinc-500">Est. Cost</div>
                <div className="font-semibold text-emerald-700 dark:text-emerald-300">
                  ${llmEstimate.estimatedCostUsd.toFixed(4)}
                </div>
              </div>
              <div className="col-span-2 rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-2.5 py-1.5 text-[11px] text-slate-600 dark:text-zinc-400">
                Tokens: ~{llmEstimate.estimatedInputTokens.toLocaleString()} in
                · ~{llmEstimate.estimatedOutputTokens.toLocaleString()} out
              </div>
            </div>
          </section>
        )}

        {(engineMode === "mt" || engineMode === "hybrid") && mtEstimate && (
          <section className="space-y-2 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900/50 p-3.5">
            <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-zinc-400">
              <span>
                {engineMode === "hybrid"
                  ? "Pre-Flight MT Draft Estimate"
                  : "Pre-Flight MT Estimate"}
              </span>
              <span className="font-mono text-sky-700 dark:text-sky-300">
                {effectiveMtConfig.provider}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 font-mono text-xs">
              <div className="rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-2.5 py-1.5">
                <div className="text-[10px] text-slate-500 dark:text-zinc-500">Characters</div>
                <div className="text-slate-900 dark:text-zinc-100">
                  {mtEstimate.totalCharacters.toLocaleString()}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-2.5 py-1.5">
                <div className="text-[10px] text-slate-500 dark:text-zinc-500">Est. MT Cost</div>
                <div className="font-semibold text-emerald-700 dark:text-emerald-300">
                  ${mtEstimate.estimatedCostUsd.toFixed(4)}
                </div>
              </div>
            </div>
            {mtEstimate.quotaWarning && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-300 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 p-2.5 text-[11px] text-amber-900 dark:text-amber-200">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                <span>{mtEstimate.quotaWarning}</span>
              </div>
            )}
          </section>
        )}

        {/* Shared Live Translation Controls & HUD */}
        <section className="space-y-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900/50 p-3.5">
          <div className="flex flex-wrap items-center gap-2">
            {!isRunning ? (
              <>
                <button
                  type="button"
                  disabled={!canStart}
                  onClick={() => void handleRunTranslation(false)}
                  className={cn(
                    "inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold text-white dark:text-zinc-950 disabled:opacity-40",
                    engineMode === "llm"
                      ? "bg-emerald-600 hover:bg-emerald-500 dark:bg-emerald-500 dark:hover:bg-emerald-400"
                      : engineMode === "mt"
                        ? "bg-sky-600 hover:bg-sky-500 dark:bg-sky-400 dark:hover:bg-sky-300"
                        : "bg-indigo-600 hover:bg-indigo-500 dark:bg-violet-400 dark:hover:bg-violet-300"
                  )}
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>
                    {engineMode === "hybrid" ? "Run Hybrid Polish" : "Start Fresh"}
                  </span>
                </button>
                {engineMode !== "hybrid" && (
                  <button
                    type="button"
                    disabled={!canStart}
                    onClick={() => void handleRunTranslation(true)}
                    className={cn(
                      "inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold disabled:opacity-40",
                      canResume
                        ? "border-emerald-400 dark:border-emerald-500/50 bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-200/90 dark:hover:bg-emerald-500/30"
                        : "border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-800 text-slate-800 dark:text-zinc-200 hover:bg-slate-200 dark:hover:bg-zinc-700"
                    )}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Resume</span>
                  </button>
                )}
              </>
            ) : (
              <button
                type="button"
                onClick={handlePause}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-amber-300 dark:border-amber-500/40 bg-amber-100 dark:bg-amber-500/20 px-3.5 py-2 text-xs font-semibold text-amber-900 dark:text-amber-200 hover:bg-amber-500/30"
              >
                <Pause className="h-3.5 w-3.5" />
                <span>Pause &amp; Save Checkpoint</span>
              </button>
            )}
          </div>

          {jobStatus !== "idle" && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="truncate font-medium text-slate-700 dark:text-zinc-300">
                  {currentDocLabel || activeDoc.fileName}
                </span>
                <span
                  className={cn(
                    "rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold uppercase",
                    jobStatus === "completed"
                      ? "bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300"
                      : jobStatus === "running"
                        ? "bg-sky-100 dark:bg-sky-500/20 text-sky-700 dark:text-sky-300"
                        : jobStatus === "budget_reached" ||
                            jobStatus === "aborted"
                          ? "bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300"
                          : "bg-rose-100 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300"
                  )}
                >
                  {jobStatus.replace(/_/g, " ")}
                </span>
              </div>

              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-zinc-800">
                <div
                  className={cn(
                    "h-full rounded-full transition-all",
                    engineMode === "llm"
                      ? "bg-emerald-500"
                      : engineMode === "mt"
                        ? "bg-sky-400"
                        : "bg-violet-400"
                  )}
                  style={{ width: `${progressPct}%` }}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-slate-600 dark:text-zinc-400">
                <span>
                  {completedCues}/{totalCues} cues (batch {currentBatch}/
                  {totalBatches})
                </span>
                <span>
                  ${spentUsd.toFixed(4)} / ${activeMaxSpend.toFixed(2)}
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-slate-500 dark:text-zinc-500">
                <span>
                  {engineMode === "mt"
                    ? `Chars processed: ${inputTokens.toLocaleString()}`
                    : `Tokens: ${inputTokens.toLocaleString()} in / ${outputTokens.toLocaleString()} out`}
                </span>
                {failedCount > 0 && (
                  <button
                    type="button"
                    onClick={onFilterFailedCues}
                    className="inline-flex items-center gap-1 rounded border border-rose-300 dark:border-rose-500/40 bg-rose-100/80 dark:bg-rose-500/15 px-2 py-0.5 text-[10px] font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-500/25"
                  >
                    <AlertTriangle className="h-3 w-3" />
                    <span>{failedCount} failed — Jump</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Expandable Run Log */}
          {logs.length > 0 && (
            <div className="border-t border-slate-200/80 dark:border-zinc-800/80 pt-2">
              <button
                type="button"
                onClick={() => setShowRunLog((v) => !v)}
                className="flex w-full items-center justify-between text-[11px] font-medium text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200"
              >
                <span>Run Log ({logs.length} events)</span>
                {showRunLog ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </button>
              {showRunLog && (
                <div className="mt-2 max-h-44 space-y-1 overflow-y-auto rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-2 font-mono text-[10px]">
                  {logs.map((entry, idx) => (
                    <div
                      key={`${entry.timestamp}-${idx}`}
                      className={cn(
                        entry.level === "error"
                          ? "text-rose-700 dark:text-rose-300"
                          : entry.level === "warn"
                            ? "text-amber-800 dark:text-amber-300"
                            : "text-slate-600 dark:text-zinc-400"
                      )}
                    >
                      [{entry.level.toUpperCase()}] {entry.message}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      {/* A/B 15-Cue Side-by-Side Comparison Modal */}
      <AbCompareModal
        open={compareOpen}
        isLoading={compareLoading}
        result={compareResult}
        error={compareError}
        maxCps={QC_PROFILES[qcProfile].maxCps}
        onCancel={handleCancelAbCompare}
        onClose={() => {
          handleCancelAbCompare();
          setCompareOpen(false);
        }}
      />
    </aside>
  );
}
