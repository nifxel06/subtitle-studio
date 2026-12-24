import { resolveLanguagePromptName } from "@/lib/ai/languages";
import { resolveSafeFetch } from "@/lib/ai/safeFetch";
import {
  MT_PROVIDER_META,
  translateDocumentWithMt,
  type MtBatchResult,
  type MtProviderConfig,
  type TranslateBatchMtOptions,
} from "@/lib/ai/mt";
import { calculateTokenCostUsd } from "@/lib/ai/pipeline/estimator";
import { parseLlmJson, type Glossary } from "@/lib/ai/pipeline/glossary";
import { maskInlineTags, unmaskInlineTags } from "@/lib/ai/pipeline/tags";
import {
  createMemoryCheckpointAdapter,
  translateDocument,
  type CheckpointAdapter,
  type TranslationJobStatus,
  type TranslationLogEntry,
  type TranslationProgressEvent,
} from "@/lib/ai/pipeline/translator";
import {
  AiProviderError,
  SPEED_PRESET_MAP,
  callProvider,
  clampBatchSize,
  type AiMessage,
  type ProviderConfig,
} from "@/lib/ai/providers";
import {
  formatGlossaryPromptBlock,
  selectBatchGlossaryTerms,
  type GlossaryTerm as TermLockEntry,
} from "@/lib/glossary";
import {
  QC_PROFILES,
  analyzeDocumentQc,
  type CueQcIssue,
  type QcProfileId,
} from "@/lib/subtitles/tools/qc";
import type { SubtitleCue, SubtitleDocument } from "@/lib/subtitles/types";
import { stripSubtitleFormatting } from "@/lib/subtitles/utils";

export type PolishScope = "all" | "flagged-only";

export interface PolishTranslatedDocumentParams {
  doc: SubtitleDocument;
  targetLang: string;
  mtDraftTargetLang?: string;
  aiConfig: ProviderConfig;
  sourceLang?: string;
  mtConfig?: MtProviderConfig;
  runMtDraftFirst?: boolean;
  stitchIncompleteSentences?: boolean;
  glossary?: Glossary;
  termLockTerms?: TermLockEntry[];
  termLockEnabled?: boolean;
  tone?: string;
  qcProfile?: QcProfileId;
  scope: PolishScope;
  batchSize?: number;
  callFn?: typeof callProvider;
  translateBatchFn?: (
    texts: string[],
    sourceLang: string,
    targetLang: string,
    config: MtProviderConfig,
    options?: TranslateBatchMtOptions
  ) => Promise<MtBatchResult>;
  checkpointAdapter?: CheckpointAdapter;
  signal?: AbortSignal;
  onProgress?: (event: TranslationProgressEvent) => void;
  retryDelayBaseMs?: number;
  batchDelayMs?: number;
  maxTransientRetries?: number;
}

export interface PolishTranslatedDocumentResult {
  doc: SubtitleDocument;
  status: Exclude<TranslationJobStatus, "running">;
  completedCues: number;
  totalCues: number;
  polishedCueIds: string[];
  failedCueIds: string[];
  failedReasons: Record<string, string>;
  lockedCueIds: string[];
  spentUsd: number;
  inputTokens: number;
  outputTokens: number;
  logs: TranslationLogEntry[];
}

interface PolishBatchItem {
  id: string;
  cueIndex: number;
  rawSource: string;
  maskedSource: string;
  maskedDraft: string;
  tokens: string[];
  issues: CueQcIssue[];
  maxCharsHint: number;
}

type StopReason = "budget_reached" | "paused_error" | "aborted" | null;

const POLISH_FLAGGED_ISSUES = new Set<CueQcIssue>([
  "high-cps",
  "too-long",
  "too-many-lines",
  "glossary-drift",
  "glossary-mismatch",
  "tag-mismatch",
  "empty-translation",
]);

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function formatGlossaryBlock(glossary?: Glossary): string {
  if (!glossary) return "";
  const lines: string[] = [];
  if (glossary.summary) lines.push(`Context: ${glossary.summary}`);
  if (glossary.tone) lines.push(`Tone: ${glossary.tone}`);
  if (glossary.characters.length > 0) {
    lines.push(
      "Characters: " +
        glossary.characters
          .map((c) => `${c.name} -> ${c.translation}${c.notes ? ` (${c.notes})` : ""}`)
          .join(" | ")
    );
  }
  if (glossary.terms.length > 0) {
    lines.push(
      "Required terms: " +
        glossary.terms
          .map((t) => `${t.source} -> ${t.target}${t.notes ? ` (${t.notes})` : ""}`)
          .join(" | ")
    );
  }
  return lines.join("\n");
}

function buildPolishMessages(params: {
  items: PolishBatchItem[];
  targetLang: string;
  sourceLang?: string;
  tone?: string;
  glossary?: Glossary;
  termLockTerms?: TermLockEntry[];
  termLockEnabled?: boolean;
  profileId: QcProfileId;
  prevContext: string[];
  nextContext: string[];
  retryHint?: string;
}): AiMessage[] {
  const profile = QC_PROFILES[params.profileId];
  const glossaryBlock = formatGlossaryBlock(params.glossary);
  const matchedTermLocks =
    params.termLockEnabled !== false &&
    params.termLockTerms &&
    params.termLockTerms.length > 0
      ? selectBatchGlossaryTerms(
          params.items.map((item) => ({
            rawText: item.rawSource,
            plainText: item.rawSource,
          })),
          params.termLockTerms
        )
      : [];
  const termLockBlock = formatGlossaryPromptBlock(matchedTermLocks);
  const resolvedTarget =
    resolveLanguagePromptName(params.targetLang) || params.targetLang;
  const resolvedSource =
    params.sourceLang && params.sourceLang.trim().toLowerCase() !== "auto"
      ? resolveLanguagePromptName(params.sourceLang)
      : "source dialogue";

  const systemLines = [
    `You are a senior subtitle localization editor polishing draft ${resolvedTarget} subtitles (from ${resolvedSource}).`,
    `Target style & tone: ${params.tone || params.glossary?.tone || "natural conversational subtitles"}.`,
    `QC Profile (${profile.label}): max ${profile.maxCps} CPS, max ${profile.maxCharsPerLine} chars/line, max ${profile.maxLines} lines.`,
    "Strict rules:",
    '1. Return ONLY valid JSON matching: {"translations": [{"id": "...", "text": "..."}]}.',
    "2. Preserve EVERY cue id with exact 1:1 bijection — no missing, extra, or merged IDs.",
    "3. Preserve every inline tag placeholder (<t0>, <t1>, etc.) EXACTLY once each.",
    "4. Enforce every required character name and glossary term translation from the Show Bible.",
    "5. Fix awkward machine-translation phrasing, match pronouns/register, and tighten wording to meet maxCharsHint when cues are flagged for high CPS or length.",
    "6. Do NOT translate read-only neighbor context lines.",
  ];

  if (glossaryBlock) {
    systemLines.push("", "Show Bible / Glossary:", glossaryBlock);
  }
  if (termLockBlock) {
    systemLines.push("", termLockBlock);
  }

  const userPayload: Record<string, unknown> = {
    ...(params.prevContext.length > 0
      ? { previousContextReadOnly: params.prevContext }
      : {}),
    cues: params.items.map((item) => ({
      id: item.id,
      source: item.maskedSource,
      draft: item.maskedDraft,
      ...(item.issues.length > 0 ? { qcFlags: item.issues } : {}),
      maxCharsHint: item.maxCharsHint,
    })),
    ...(params.nextContext.length > 0
      ? { upcomingContextReadOnly: params.nextContext }
      : {}),
  };

  const messages: AiMessage[] = [
    { role: "system", content: systemLines.join("\n") },
    { role: "user", content: JSON.stringify(userPayload) },
  ];

  if (params.retryHint) {
    messages.push({
      role: "user",
      content: `Your previous response failed validation: ${params.retryHint}. Retry strictly with exact JSON IDs and tag placeholders.`,
    });
  }

  return messages;
}

function validatePolishResponse(
  rawContent: string,
  expectedItems: PolishBatchItem[]
): { ok: true; translations: Record<string, string> } | { ok: false; reason: string } {
  let parsed: unknown;
  try {
    parsed = parseLlmJson<unknown>(rawContent);
  } catch (err) {
    return {
      ok: false,
      reason: `Invalid JSON: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  let rows: unknown[];
  if (Array.isArray(parsed)) {
    rows = parsed;
  } else if (parsed && typeof parsed === "object") {
    const obj = parsed as Record<string, unknown>;
    if (Array.isArray(obj.translations)) {
      rows = obj.translations;
    } else if (Array.isArray(obj.items)) {
      rows = obj.items;
    } else if (Array.isArray(obj.cues)) {
      rows = obj.cues;
    } else {
      return { ok: false, reason: 'Missing "translations" array in JSON.' };
    }
  } else {
    return { ok: false, reason: "Parsed JSON is not an object or array." };
  }

  if (rows.length !== expectedItems.length) {
    return {
      ok: false,
      reason: `ID count mismatch: expected ${expectedItems.length}, received ${rows.length}.`,
    };
  }

  const expectedById = new Map(expectedItems.map((item) => [item.id, item]));
  const seen = new Set<string>();
  const out: Record<string, string> = {};

  for (const row of rows) {
    if (!row || typeof row !== "object") {
      return { ok: false, reason: "Item in translations array is not an object." };
    }
    const rec = row as Record<string, unknown>;
    const id = typeof rec.id === "string" ? rec.id : String(rec.id ?? "");
    if (!expectedById.has(id)) {
      return { ok: false, reason: `Unexpected cue ID "${id}".` };
    }
    if (seen.has(id)) {
      return { ok: false, reason: `Duplicate cue ID "${id}".` };
    }
    if (typeof rec.text !== "string") {
      return { ok: false, reason: `Non-string text for cue "${id}".` };
    }

    seen.add(id);
    const expected = expectedById.get(id)!;
    const unmasked = unmaskInlineTags(rec.text, expected.tokens);
    if (unmasked.missingTokens.length > 0 || unmasked.extraTokens.length > 0) {
      return {
        ok: false,
        reason: `Tag mismatch on cue "${id}" (missing: ${unmasked.missingTokens.join(",") || "none"}, extra: ${unmasked.extraTokens.join(",") || "none"}).`,
      };
    }

    const srcVisible = stripSubtitleFormatting(expected.rawSource).trim();
    const tgtVisible = stripSubtitleFormatting(unmasked.text).trim();
    if (srcVisible.length > 0 && tgtVisible.length === 0) {
      return { ok: false, reason: `Empty text returned for cue "${id}".` };
    }
    if (srcVisible.length > 0) {
      const maxLen =
        srcVisible.length >= 4
          ? srcVisible.length * 5
          : Math.max(20, srcVisible.length * 5);
      if (tgtVisible.length > maxLen) {
        return {
          ok: false,
          reason: `Length sanity bound exceeded on cue "${id}".`,
        };
      }
    }

    out[id] = unmasked.text;
  }

  return seen.size === expectedItems.length
    ? { ok: true, translations: out }
    : { ok: false, reason: "Missing expected cue IDs." };
}

/**
 * Hybrid pipeline: optionally drafts translations with fast/cheap MT first, then polishes
 * either all unlocked cues or only QC/Glossary-flagged cues with an LLM while enforcing
 * Show Bible glossary terms, QC CPS/line limits, tag parity, and userEdited lock protection.
 */
export async function polishTranslatedDocument(
  params: PolishTranslatedDocumentParams
): Promise<PolishTranslatedDocumentResult> {
  const {
    targetLang,
    aiConfig,
    sourceLang,
    mtConfig,
    runMtDraftFirst,
    stitchIncompleteSentences,
    glossary,
    tone,
    scope,
    signal,
    onProgress,
  } = params;

  const profileId: QcProfileId = params.qcProfile ?? "youtube";
  const profile = QC_PROFILES[profileId];
  const callFn = params.callFn ?? callProvider;
  const batchSize = clampBatchSize(params.batchSize ?? aiConfig.batchSize);
  const retryDelayBaseMs = params.retryDelayBaseMs ?? 1000;
  const batchDelayMs =
    params.batchDelayMs ?? SPEED_PRESET_MAP[aiConfig.speedPreset].delayMs;
  const maxTransientRetries = params.maxTransientRetries ?? 4;

  const logs: TranslationLogEntry[] = [];
  let workingDoc = params.doc;
  let spentUsd = 0;
  let inputTokens = 0;
  let outputTokens = 0;

  // Optional Stage 1: Draft with MT first
  if (runMtDraftFirst && mtConfig) {
    const mtRes = await translateDocumentWithMt({
      doc: workingDoc,
      sourceLang: sourceLang || "en",
      targetLang: params.mtDraftTargetLang?.trim() || targetLang,
      config: mtConfig,
      stitchIncompleteSentences,
      translateBatchFn: params.translateBatchFn,
      checkpointAdapter: params.checkpointAdapter ?? createMemoryCheckpointAdapter(),
      signal,
      retryDelayBaseMs,
      batchDelayMs,
      onProgress,
    });

    workingDoc = mtRes.doc;
    spentUsd += mtRes.spentUsd;
    logs.push(...mtRes.logs);

    if (
      mtRes.status === "aborted" ||
      mtRes.status === "budget_reached" ||
      mtRes.status === "paused_error"
    ) {
      return {
        doc: workingDoc,
        status: mtRes.status,
        completedCues: mtRes.completedCues,
        totalCues: mtRes.totalCues,
        polishedCueIds: [],
        failedCueIds: mtRes.failedCueIds,
        failedReasons: mtRes.failedReasons,
        lockedCueIds: mtRes.lockedCueIds,
        spentUsd: Math.round(spentUsd * 1_000_000) / 1_000_000,
        inputTokens,
        outputTokens,
        logs,
      };
    }
  }

  // Stage 2: Select cues for AI Polish based on scope & QC analysis
  const qc = analyzeDocumentQc(workingDoc, {
    profile: profileId,
    checkTarget: true,
    glossary,
    termLockTerms: params.termLockTerms,
    termLockEnabled: params.termLockEnabled,
  });

  const lockedCueIds: string[] = [];
  const itemsToPolish: PolishBatchItem[] = [];

  for (let i = 0; i < workingDoc.cues.length; i += 1) {
    const cue = workingDoc.cues[i];
    if (cue.userEdited) {
      lockedCueIds.push(cue.id);
      continue;
    }

    const cueIssues = qc.byCueId[cue.id]?.issues ?? [];
    if (
      scope === "flagged-only" &&
      !cueIssues.some((issue) => POLISH_FLAGGED_ISSUES.has(issue))
    ) {
      continue;
    }

    const { masked: maskedSource, tokens } = maskInlineTags(cue.rawText);
    const draftSource = cue.translatedText ?? cue.rawText;
    const { masked: maskedDraft } = maskInlineTags(draftSource);
    const durationSec = Math.max(0.5, (cue.endMs - cue.startMs) / 1000);
    const maxCharsHint = Math.max(
      18,
      Math.min(
        profile.maxCharsPerLine * profile.maxLines,
        Math.floor(durationSec * profile.maxCps)
      )
    );

    itemsToPolish.push({
      id: cue.id,
      cueIndex: i,
      rawSource: cue.rawText,
      maskedSource,
      maskedDraft,
      tokens,
      issues: cueIssues,
      maxCharsHint,
    });
  }

  const batches: PolishBatchItem[][] = [];
  for (let i = 0; i < itemsToPolish.length; i += batchSize) {
    batches.push(itemsToPolish.slice(i, i + batchSize));
  }

  const totalCues = itemsToPolish.length;
  const totalBatches = batches.length;
  const polishedById = new Map<string, string>();
  const failedCueIds: string[] = [];
  const failedReasons: Record<string, string> = {};
  let consecutiveFatalErrors = 0;
  let stopReason: StopReason = null;
  const getStopReason = (): StopReason => stopReason;

  const emit = (
    status: TranslationJobStatus,
    currentBatch: number,
    lastBatchUpdates: Record<string, string>,
    level?: "info" | "warn" | "error",
    message?: string
  ) => {
    let logEntry: TranslationLogEntry | undefined;
    if (level && message) {
      logEntry = { timestamp: Date.now(), level, message };
      logs.push(logEntry);
    }
    onProgress?.({
      completedCues: polishedById.size,
      totalCues,
      currentBatch,
      totalBatches,
      spentUsd: Math.round(spentUsd * 1_000_000) / 1_000_000,
      inputTokens,
      outputTokens,
      lastBatchUpdates,
      status,
      logEntry,
    });
  };

  const getNeighborContext = (
    firstCueIdx: number,
    lastCueIdx: number
  ): { prevContext: string[]; nextContext: string[] } => {
    const prevContext: string[] = [];
    for (let idx = Math.max(0, firstCueIdx - 2); idx < firstCueIdx; idx += 1) {
      const cue = workingDoc.cues[idx];
      const text =
        polishedById.get(cue.id) ?? cue.translatedText ?? cue.plainText;
      if (text.trim()) prevContext.push(stripSubtitleFormatting(text).trim());
    }
    const nextContext: string[] = [];
    for (
      let idx = lastCueIdx + 1;
      idx <= Math.min(workingDoc.cues.length - 1, lastCueIdx + 2);
      idx += 1
    ) {
      const cue = workingDoc.cues[idx];
      const text = cue.translatedText ?? cue.plainText;
      if (text.trim()) nextContext.push(stripSubtitleFormatting(text).trim());
    }
    return { prevContext, nextContext };
  };

  const invokeWithBackoff = async (
    messages: AiMessage[],
    batchNumber: number
  ): Promise<string | null> => {
    let transientAttempt = 0;

    while (true) {
      if (signal?.aborted) {
        stopReason = "aborted";
        return null;
      }
      if (aiConfig.maxSpendUsd > 0 && spentUsd >= aiConfig.maxSpendUsd) {
        stopReason = "budget_reached";
        return null;
      }

      try {
        const res = await callFn(aiConfig, messages, {
          jsonMode: true,
          temperature: 0.2,
          signal,
        });
        consecutiveFatalErrors = 0;
        inputTokens += res.inputTokens;
        outputTokens += res.outputTokens;
        spentUsd += calculateTokenCostUsd(
          res.inputTokens,
          res.outputTokens,
          aiConfig
        );
        return res.content;
      } catch (err) {
        if (
          signal?.aborted ||
          (err instanceof DOMException && err.name === "AbortError") ||
          (err instanceof Error && err.name === "AbortError")
        ) {
          stopReason = "aborted";
          return null;
        }

        const providerErr =
          err instanceof AiProviderError
            ? err
            : new AiProviderError(
                err instanceof Error ? err.message : String(err),
                { code: "unknown", cause: err }
              );

        if (
          providerErr.code === "rate_limit" ||
          providerErr.code === "server" ||
          providerErr.code === "network"
        ) {
          if (transientAttempt < maxTransientRetries) {
            const waitMs =
              providerErr.retryAfterMs ??
              retryDelayBaseMs * Math.pow(2, transientAttempt);
            transientAttempt += 1;
            emit(
              "running",
              batchNumber,
              {},
              "warn",
              `AI Polish ${providerErr.code} on batch ${batchNumber}; retrying in ${waitMs}ms.`
            );
            try {
              await sleep(waitMs, signal);
            } catch {
              stopReason = "aborted";
              return null;
            }
            continue;
          }
          consecutiveFatalErrors += 1;
          if (consecutiveFatalErrors >= 3) stopReason = "paused_error";
          return null;
        }

        consecutiveFatalErrors += 1;
        emit(
          "running",
          batchNumber,
          {},
          "error",
          `AI Polish ${providerErr.code} error (${consecutiveFatalErrors}/3): ${providerErr.message}`
        );
        if (consecutiveFatalErrors >= 3) {
          stopReason = "paused_error";
          return null;
        }
        if (providerErr.code === "auth" || providerErr.code === "quota") {
          continue;
        }
        return null;
      }
    }
  };

  const processSubBatch = async (
    subItems: PolishBatchItem[],
    batchNumber: number
  ): Promise<Record<string, string>> => {
    if (subItems.length === 0 || getStopReason() !== null) return {};

    const { prevContext, nextContext } = getNeighborContext(
      subItems[0].cueIndex,
      subItems[subItems.length - 1].cueIndex
    );

    let lastFailure = "Validation failed";
    for (let attempt = 0; attempt < 2; attempt += 1) {
      if (getStopReason() !== null) return {};
      const messages = buildPolishMessages({
        items: subItems,
        targetLang,
        sourceLang,
        tone,
        glossary,
        termLockTerms: params.termLockTerms,
        termLockEnabled: params.termLockEnabled,
        profileId,
        prevContext,
        nextContext,
        retryHint: attempt === 1 ? lastFailure : undefined,
      });

      const content = await invokeWithBackoff(messages, batchNumber);
      if (content === null) {
        if (getStopReason() !== null) return {};
        lastFailure = "Provider request failed.";
        break;
      }

      const valid = validatePolishResponse(content, subItems);
      if (valid.ok) {
        return valid.translations;
      }
      lastFailure = valid.reason;
    }

    if (getStopReason() !== null) return {};

    if (subItems.length > 1) {
      const mid = Math.floor(subItems.length / 2);
      emit(
        "running",
        batchNumber,
        {},
        "warn",
        `Bisecting polish batch ${batchNumber} (${subItems.length} -> ${mid} + ${subItems.length - mid}): ${lastFailure}`
      );
      const left = await processSubBatch(subItems.slice(0, mid), batchNumber);
      const right = await processSubBatch(subItems.slice(mid), batchNumber);
      return { ...left, ...right };
    }

    const failedItem = subItems[0];
    failedCueIds.push(failedItem.id);
    failedReasons[failedItem.id] = lastFailure;
    emit(
      "running",
      batchNumber,
      {},
      "error",
      `Isolated failing polish cue "${failedItem.id}": ${lastFailure}`
    );
    return {};
  };

  for (let batchIdx = 0; batchIdx < batches.length; batchIdx += 1) {
    const batchNumber = batchIdx + 1;
    if (signal?.aborted) {
      stopReason = "aborted";
      break;
    }
    if (aiConfig.maxSpendUsd > 0 && spentUsd >= aiConfig.maxSpendUsd) {
      stopReason = "budget_reached";
      break;
    }

    const updates = await processSubBatch(batches[batchIdx], batchNumber);
    for (const [cueId, text] of Object.entries(updates)) {
      polishedById.set(cueId, text);
    }

    if (getStopReason() === null) {
      emit(
        "running",
        batchNumber,
        updates,
        "info",
        `Polished batch ${batchNumber}/${totalBatches} (${Object.keys(updates).length} cues).`
      );
    }

    if (
      getStopReason() === null &&
      aiConfig.maxSpendUsd > 0 &&
      spentUsd >= aiConfig.maxSpendUsd
    ) {
      stopReason = "budget_reached";
      break;
    }

    if (getStopReason() !== null) break;

    if (batchIdx < batches.length - 1 && batchDelayMs > 0) {
      try {
        await sleep(batchDelayMs, signal);
      } catch {
        stopReason = "aborted";
        break;
      }
    }
  }

  const finalCues: SubtitleCue[] = workingDoc.cues.map((cue) => {
    if (cue.userEdited) return { ...cue };
    const polished = polishedById.get(cue.id);
    if (polished === undefined) return { ...cue };
    return { ...cue, translatedText: polished };
  });

  const finalDoc: SubtitleDocument = {
    ...workingDoc,
    warnings: workingDoc.warnings.map((w) => ({ ...w })),
    rawMetadata: { ...workingDoc.rawMetadata },
    cues: finalCues,
  };

  const resolvedStop = getStopReason();
  const finalStatus: Exclude<TranslationJobStatus, "running"> =
    resolvedStop === "budget_reached"
      ? "budget_reached"
      : resolvedStop === "paused_error"
        ? "paused_error"
        : resolvedStop === "aborted"
          ? "aborted"
          : failedCueIds.length > 0
            ? "completed_with_errors"
            : "completed";

  emit(
    finalStatus,
    totalBatches,
    {},
    finalStatus === "completed" ? "info" : "warn",
    `AI Polish finished (${polishedById.size}/${totalCues} cues polished, status: ${finalStatus}).`
  );

  return {
    doc: finalDoc,
    status: finalStatus,
    completedCues: polishedById.size,
    totalCues,
    polishedCueIds: Array.from(polishedById.keys()),
    failedCueIds,
    failedReasons,
    lockedCueIds,
    spentUsd: Math.round(spentUsd * 1_000_000) / 1_000_000,
    inputTokens,
    outputTokens,
    logs,
  };
}

export interface CompareSampleRow {
  cueId: string;
  index: number;
  source: string;
  outputA: string;
  outputB: string;
  cpsA: number;
  cpsB: number;
}

export interface CompareEngineSummary {
  label: string;
  ms: number;
  costUsd: number;
  error?: string;
}

export interface CompareEnginesResult {
  rows: CompareSampleRow[];
  summaryA: CompareEngineSummary;
  summaryB: CompareEngineSummary;
}

export interface CompareEnginesParams {
  doc: SubtitleDocument;
  sourceLang: string;
  targetLang: string;
  mtConfig: MtProviderConfig;
  aiConfig: ProviderConfig;
  glossary?: Glossary;
  termLockTerms?: TermLockEntry[];
  termLockEnabled?: boolean;
  tone?: string;
  sampleSize?: number;
  signal?: AbortSignal;
  callFn?: typeof callProvider;
  translateBatchFn?: (
    texts: string[],
    sourceLang: string,
    targetLang: string,
    config: MtProviderConfig,
    options?: TranslateBatchMtOptions
  ) => Promise<MtBatchResult>;
  fetchFn?: typeof fetch;
}

function computeTextCps(text: string, startMs: number, endMs: number): number {
  const durationSec = (endMs - startMs) / 1000;
  if (durationSec <= 0) return 0;
  const visible = stripSubtitleFormatting(text).replace(/\n/g, "").length;
  return Math.round((visible / durationSec) * 10) / 10;
}

/**
 * Run an A/B side-by-side comparison of Machine Translation (Engine A) vs AI/LLM (Engine B)
 * on up to `sampleSize` (default 15) non-empty cues without mutating the document or store.
 */
export async function compareEnginesOnSample(
  params: CompareEnginesParams
): Promise<CompareEnginesResult> {
  if (params.signal?.aborted) {
    throw new DOMException("Aborted", "AbortError");
  }

  const sampleSize = Math.max(1, Math.min(30, Math.floor(params.sampleSize ?? 15)));
  const sampledCues = params.doc.cues
    .filter((cue) => cue.plainText.trim().length > 0)
    .slice(0, sampleSize)
    .map((cue) => ({
      ...cue,
      translatedText: undefined,
      userEdited: false,
    }));

  const sampleDoc: SubtitleDocument = {
    ...params.doc,
    id: `${params.doc.id}:ab-sample`,
    cues: sampledCues,
  };

  const labelA = `MT (${MT_PROVIDER_META[params.mtConfig.provider].label})`;
  const labelB = `AI (${params.aiConfig.provider} · ${params.aiConfig.model})`;

  const safeFetch = resolveSafeFetch(params.fetchFn);
  const engineBCallFn: typeof callProvider =
    params.callFn ??
    ((cfg, messages, opts) =>
      callProvider(cfg, messages, { ...opts, fetchFn: safeFetch }));

  const runEngineA = async (): Promise<{
    outputs: Map<string, string>;
    summary: CompareEngineSummary;
  }> => {
    const started = Date.now();
    try {
      const mtSource =
        !MT_PROVIDER_META[params.mtConfig.provider].supportsAutoSource &&
        params.sourceLang === "auto"
          ? "en"
          : params.sourceLang;
      const res = await translateDocumentWithMt({
        doc: sampleDoc,
        sourceLang: mtSource,
        targetLang: params.targetLang,
        config: params.mtConfig,
        resume: false,
        checkpointAdapter: createMemoryCheckpointAdapter(),
        translateBatchFn: params.translateBatchFn,
        fetchFn: safeFetch,
        signal: params.signal,
        batchDelayMs: 0,
        retryDelayBaseMs: 50,
      });
      const outputs = new Map<string, string>();
      for (const cue of res.doc.cues) {
        if (cue.translatedText !== undefined) {
          outputs.set(cue.id, cue.translatedText);
        }
      }
      const errLog =
        res.status === "paused_error"
          ? res.logs.find((l) => l.level === "error")?.message
          : undefined;
      return {
        outputs,
        summary: {
          label: labelA,
          ms: Date.now() - started,
          costUsd: res.spentUsd,
          ...(errLog ? { error: errLog } : {}),
        },
      };
    } catch (err) {
      return {
        outputs: new Map(),
        summary: {
          label: labelA,
          ms: Date.now() - started,
          costUsd: 0,
          error: err instanceof Error ? err.message : String(err),
        },
      };
    }
  };

  const runEngineB = async (): Promise<{
    outputs: Map<string, string>;
    summary: CompareEngineSummary;
  }> => {
    const started = Date.now();
    try {
      const res = await translateDocument({
        doc: sampleDoc,
        targetLang: params.targetLang,
        config: params.aiConfig,
        sourceLang: params.sourceLang === "auto" ? undefined : params.sourceLang,
        glossary: params.glossary,
        termLockTerms: params.termLockTerms,
        termLockEnabled: params.termLockEnabled,
        tone: params.tone,
        batchSize: sampleSize,
        resume: false,
        checkpointAdapter: createMemoryCheckpointAdapter(),
        callFn: engineBCallFn,
        signal: params.signal,
        batchDelayMs: 0,
        retryDelayBaseMs: 50,
      });
      const outputs = new Map<string, string>();
      for (const cue of res.doc.cues) {
        if (cue.translatedText !== undefined) {
          outputs.set(cue.id, cue.translatedText);
        }
      }
      const errLog =
        res.status === "paused_error"
          ? res.logs.find((l) => l.level === "error")?.message
          : undefined;
      return {
        outputs,
        summary: {
          label: labelB,
          ms: Date.now() - started,
          costUsd: res.spentUsd,
          ...(errLog ? { error: errLog } : {}),
        },
      };
    } catch (err) {
      return {
        outputs: new Map(),
        summary: {
          label: labelB,
          ms: Date.now() - started,
          costUsd: 0,
          error: err instanceof Error ? err.message : String(err),
        },
      };
    }
  };

  const [resA, resB] = await Promise.all([runEngineA(), runEngineB()]);
  if (params.signal?.aborted) {
    throw new DOMException("Aborted", "AbortError");
  }

  const rows: CompareSampleRow[] = sampledCues.map((cue) => {
    const outputA = resA.outputs.get(cue.id) ?? "";
    const outputB = resB.outputs.get(cue.id) ?? "";
    return {
      cueId: cue.id,
      index: cue.index,
      source: cue.rawText,
      outputA,
      outputB,
      cpsA: computeTextCps(outputA, cue.startMs, cue.endMs),
      cpsB: computeTextCps(outputB, cue.startMs, cue.endMs),
    };
  });

  return {
    rows,
    summaryA: resA.summary,
    summaryB: resB.summary,
  };
}
