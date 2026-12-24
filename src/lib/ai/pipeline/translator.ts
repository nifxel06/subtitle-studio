import {
  AiProviderError,
  SPEED_PRESET_MAP,
  callProvider,
  type AiMessage,
  type ProviderConfig,
} from "@/lib/ai/providers";
import { resolveLanguagePromptName } from "@/lib/ai/languages";
import { isIllegalInvocationError } from "@/lib/ai/safeFetch";
import { calculateTokenCostUsd } from "@/lib/ai/pipeline/estimator";
import { parseLlmJson, type Glossary } from "@/lib/ai/pipeline/glossary";
import { maskInlineTags, unmaskInlineTags } from "@/lib/ai/pipeline/tags";
import {
  formatGlossaryPromptBlock,
  selectBatchGlossaryTerms,
  type GlossaryTerm as TermLockEntry,
} from "@/lib/glossary";
import {
  getStudioDb,
  type CheckpointRecord,
} from "@/lib/storage/db";
import type { SubtitleCue, SubtitleDocument } from "@/lib/subtitles/types";
import { stripSubtitleFormatting } from "@/lib/subtitles/utils";

export interface CheckpointAdapter {
  load(jobId: string): Promise<CheckpointRecord | undefined>;
  save(record: CheckpointRecord): Promise<void>;
  clear(jobId: string): Promise<void>;
}

export const dexieCheckpointAdapter: CheckpointAdapter = {
  async load(jobId: string) {
    return getStudioDb().checkpoints.get(jobId);
  },
  async save(record: CheckpointRecord) {
    await getStudioDb().checkpoints.put(record);
  },
  async clear(jobId: string) {
    await getStudioDb().checkpoints.delete(jobId);
  },
};

export function createMemoryCheckpointAdapter(
  initial?: Record<string, CheckpointRecord>
): CheckpointAdapter {
  const store = new Map<string, CheckpointRecord>(
    initial ? Object.entries(initial) : []
  );
  return {
    async load(jobId: string) {
      const rec = store.get(jobId);
      return rec ? structuredClone(rec) : undefined;
    },
    async save(record: CheckpointRecord) {
      store.set(record.jobId, structuredClone(record));
    },
    async clear(jobId: string) {
      store.delete(jobId);
    },
  };
}

export type TranslationJobStatus =
  | "running"
  | "completed"
  | "completed_with_errors"
  | "budget_reached"
  | "paused_error"
  | "aborted";

export interface TranslationLogEntry {
  timestamp: number;
  level: "info" | "warn" | "error";
  message: string;
}

export interface TranslationProgressEvent {
  completedCues: number;
  totalCues: number;
  currentBatch: number;
  totalBatches: number;
  spentUsd: number;
  inputTokens: number;
  outputTokens: number;
  lastBatchUpdates: Record<string, string>;
  status: TranslationJobStatus;
  logEntry?: TranslationLogEntry;
}

export interface TranslateDocumentParams {
  doc: SubtitleDocument;
  targetLang: string;
  config: ProviderConfig;
  sourceLang?: string;
  glossary?: Glossary;
  termLockTerms?: TermLockEntry[];
  termLockEnabled?: boolean;
  tone?: string;
  batchSize?: number;
  jobId?: string;
  resume?: boolean;
  clearCheckpointOnComplete?: boolean;
  checkpointAdapter?: CheckpointAdapter;
  callFn?: typeof callProvider;
  signal?: AbortSignal;
  onProgress?: (event: TranslationProgressEvent) => void;
  retryDelayBaseMs?: number;
  batchDelayMs?: number;
  maxTransientRetries?: number;
}

export interface TranslateDocumentResult {
  doc: SubtitleDocument;
  status: Exclude<TranslationJobStatus, "running">;
  jobId: string;
  completedCues: number;
  totalCues: number;
  failedCueIds: string[];
  failedReasons: Record<string, string>;
  lockedCueIds: string[];
  spentUsd: number;
  inputTokens: number;
  outputTokens: number;
  logs: TranslationLogEntry[];
}

interface MaskedBatchItem {
  id: string;
  cueIndex: number;
  rawSource: string;
  maskedText: string;
  tokens: string[];
}

type StopReason = "budget_reached" | "paused_error" | "aborted" | null;

/**
 * Deterministic fast hash of source document cue IDs + rawText for checkpoint integrity.
 */
export function computeSourceHash(doc: SubtitleDocument): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (const cue of doc.cues) {
    const chunk = `${cue.id}\u001f${cue.rawText}\u001e`;
    for (let i = 0; i < chunk.length; i += 1) {
      const code = chunk.charCodeAt(i);
      h1 ^= code;
      h1 = Math.imul(h1, 0x01000193);
      h2 ^= code + ((i + 1) & 0xff);
      h2 = Math.imul(h2, 0x85ebca6b);
    }
  }
  return `${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0)
    .toString(16)
    .padStart(8, "0")}`;
}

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

function formatGlossaryForPrompt(glossary?: Glossary): string {
  if (!glossary) return "";
  const lines: string[] = [];
  if (glossary.summary) {
    lines.push(`Story context: ${glossary.summary}`);
  }
  if (glossary.tone) {
    lines.push(`Tone/register: ${glossary.tone}`);
  }
  if (glossary.characters.length > 0) {
    lines.push(
      "Characters: " +
        glossary.characters
          .map((c) => {
            const extra = [c.gender, c.notes].filter(Boolean).join("; ");
            return `${c.name} -> ${c.translation}${extra ? ` (${extra})` : ""}`;
          })
          .join(" | ")
    );
  }
  if (glossary.terms.length > 0) {
    lines.push(
      "Glossary terms: " +
        glossary.terms
          .map((t) => `${t.source} -> ${t.target}${t.notes ? ` (${t.notes})` : ""}`)
          .join(" | ")
    );
  }
  return lines.join("\n");
}

function buildBatchMessages(params: {
  items: MaskedBatchItem[];
  targetLang: string;
  sourceLang?: string;
  tone?: string;
  glossary?: Glossary;
  termLockTerms?: TermLockEntry[];
  termLockEnabled?: boolean;
  prevContext: string[];
  nextContext: string[];
  retryHint?: string;
}): AiMessage[] {
  const glossaryBlock = formatGlossaryForPrompt(params.glossary);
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
    `You are a professional subtitle translator translating ${resolvedSource} into ${resolvedTarget}.`,
    `Style & tone: ${params.tone || params.glossary?.tone || "natural conversational subtitles"}.`,
    "Strict rules:",
    "1. Return ONLY valid JSON matching: {\"translations\": [{\"id\": \"...\", \"text\": \"...\"}]}.",
    "2. Preserve EVERY cue \"id\" with exact 1:1 bijection — same count, no missing IDs, no extra IDs, no merged cues.",
    "3. Preserve every inline tag placeholder (<t0>, <t1>, etc.) EXACTLY once each, in natural positions around the translated words.",
    "4. Keep subtitle line breaks (\\n) natural and concise for readability.",
    "5. Do NOT translate the read-only context lines; translate ONLY the items in \"cues\".",
  ];

  if (glossaryBlock) {
    systemLines.push("", "Reference glossary:", glossaryBlock);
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
      text: item.maskedText,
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
      content: `Your previous response failed validation: ${params.retryHint}. Please retry and strictly return valid JSON with exact IDs and tag placeholders.`,
    });
  }

  return messages;
}

interface ValidationSuccess {
  ok: true;
  translations: Record<string, string>;
}

interface ValidationFailure {
  ok: false;
  reason: string;
}

/**
 * 4-Point Validation Gate:
 * 1. Valid JSON object/array
 * 2. Exact 1:1 ID bijection
 * 3. Inline tag placeholder parity
 * 4. Sanity bounds (non-empty when source non-empty, length ratio <= 5x)
 */
function validateBatchResponse(
  rawContent: string,
  expectedItems: MaskedBatchItem[]
): ValidationSuccess | ValidationFailure {
  // 1. Valid JSON
  let parsed: unknown;
  try {
    parsed = parseLlmJson<unknown>(rawContent);
  } catch (err) {
    return {
      ok: false,
      reason: `Invalid JSON output: ${err instanceof Error ? err.message : String(err)}`,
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
      return {
        ok: false,
        reason: 'JSON object missing "translations" array.',
      };
    }
  } else {
    return {
      ok: false,
      reason: "Parsed JSON is neither an array nor an object.",
    };
  }

  // 2. Exact 1:1 ID bijection
  const expectedById = new Map<string, MaskedBatchItem>();
  for (const item of expectedItems) {
    expectedById.set(item.id, item);
  }

  if (rows.length !== expectedItems.length) {
    return {
      ok: false,
      reason: `ID count mismatch: expected ${expectedItems.length} items, received ${rows.length}.`,
    };
  }

  const seenIds = new Set<string>();
  const unmaskedById: Record<string, string> = {};

  for (const row of rows) {
    if (!row || typeof row !== "object") {
      return { ok: false, reason: "Batch item is not an object." };
    }
    const rec = row as Record<string, unknown>;
    const id = typeof rec.id === "string" ? rec.id : String(rec.id ?? "");
    if (!expectedById.has(id)) {
      return { ok: false, reason: `Unexpected cue ID "${id}" in response.` };
    }
    if (seenIds.has(id)) {
      return { ok: false, reason: `Duplicate cue ID "${id}" in response.` };
    }
    if (typeof rec.text !== "string") {
      return { ok: false, reason: `Cue "${id}" has non-string text.` };
    }

    seenIds.add(id);
    const expected = expectedById.get(id)!;

    // 3. Tag placeholder parity
    const unmasked = unmaskInlineTags(rec.text, expected.tokens);
    if (unmasked.missingTokens.length > 0 || unmasked.extraTokens.length > 0) {
      return {
        ok: false,
        reason: `Tag mismatch on cue "${id}" (missing: ${unmasked.missingTokens.join(",") || "none"}, extra: ${unmasked.extraTokens.join(",") || "none"}).`,
      };
    }

    // 4. Sanity bounds
    const sourceVisible = stripSubtitleFormatting(expected.rawSource).trim();
    const targetVisible = stripSubtitleFormatting(unmasked.text).trim();

    if (sourceVisible.length > 0 && targetVisible.length === 0) {
      return {
        ok: false,
        reason: `Empty translation returned for non-empty cue "${id}".`,
      };
    }

    if (sourceVisible.length > 0) {
      const maxAllowedLen =
        sourceVisible.length >= 4
          ? sourceVisible.length * 5
          : Math.max(20, sourceVisible.length * 5);
      if (targetVisible.length > maxAllowedLen) {
        return {
          ok: false,
          reason: `Sanity length bound exceeded on cue "${id}" (${targetVisible.length} chars vs source ${sourceVisible.length} chars).`,
        };
      }
    }

    unmaskedById[id] = unmasked.text;
  }

  if (seenIds.size !== expectedItems.length) {
    return { ok: false, reason: "Missing one or more expected cue IDs." };
  }

  return { ok: true, translations: unmaskedById };
}

/**
 * Self-healing batch subtitle translator with strict timestamp isolation,
 * tag masking, 4-point validation, recursive bisection, adaptive backoff,
 * budget/error circuit breakers, IndexedDB checkpointing, and userEdited locks.
 */
export async function translateDocument(
  params: TranslateDocumentParams
): Promise<TranslateDocumentResult> {
  const {
    doc,
    targetLang,
    config,
    sourceLang,
    glossary,
    tone,
    signal,
    onProgress,
  } = params;

  const batchSize = Math.max(
    1,
    Math.floor(params.batchSize ?? config.batchSize ?? 25)
  );
  const jobId = params.jobId ?? `${doc.id}:${targetLang}`;
  const resume = params.resume ?? true;
  const checkpointAdapter = params.checkpointAdapter ?? dexieCheckpointAdapter;
  const callFn = params.callFn ?? callProvider;
  const retryDelayBaseMs = params.retryDelayBaseMs ?? 1000;
  const batchDelayMs =
    params.batchDelayMs ?? SPEED_PRESET_MAP[config.speedPreset].delayMs;
  const maxTransientRetries = params.maxTransientRetries ?? 4;

  const sourceHash = computeSourceHash(doc);
  const logs: TranslationLogEntry[] = [];

  // Track locked cues (userEdited === true) and build translatable cue list
  const lockedCueIds: string[] = [];
  const translatableItems: MaskedBatchItem[] = [];

  for (let i = 0; i < doc.cues.length; i += 1) {
    const cue = doc.cues[i];
    if (cue.userEdited) {
      lockedCueIds.push(cue.id);
      continue;
    }
    const { masked, tokens } = maskInlineTags(cue.rawText);
    translatableItems.push({
      id: cue.id,
      cueIndex: i,
      rawSource: cue.rawText,
      maskedText: masked,
      tokens,
    });
  }

  // Partition translatable items into top-level batches
  const batches: MaskedBatchItem[][] = [];
  for (let i = 0; i < translatableItems.length; i += batchSize) {
    batches.push(translatableItems.slice(i, i + batchSize));
  }

  const totalCues = translatableItems.length;
  const totalBatches = batches.length;

  // Working translation map (cueId -> translatedText) initialized with any pre-existing translations
  const translatedById = new Map<string, string>();
  const completedBatches: Record<number, Record<string, string>> = {};
  let spentUsd = 0;
  let inputTokens = 0;
  let outputTokens = 0;
  let completedCues = 0;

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
      completedCues,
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

  const persistCheckpoint = async () => {
    await checkpointAdapter.save({
      jobId,
      docId: doc.id,
      sourceHash,
      targetLang,
      completedBatches: structuredClone(completedBatches),
      spentUsd: Math.round(spentUsd * 1_000_000) / 1_000_000,
      inputTokens,
      outputTokens,
      updatedAt: Date.now(),
    });
  };

  // Attempt checkpoint resume
  if (resume) {
    const existing = await checkpointAdapter.load(jobId);
    if (
      existing &&
      existing.sourceHash === sourceHash &&
      existing.targetLang === targetLang
    ) {
      spentUsd = existing.spentUsd ?? 0;
      inputTokens = existing.inputTokens ?? 0;
      outputTokens = existing.outputTokens ?? 0;

      const lockedSet = new Set(lockedCueIds);
      for (const [batchKey, batchMap] of Object.entries(
        existing.completedBatches ?? {}
      )) {
        const batchIdx = Number(batchKey);
        if (!Number.isFinite(batchIdx)) continue;
        completedBatches[batchIdx] = { ...batchMap };
        for (const [cueId, text] of Object.entries(batchMap)) {
          if (!lockedSet.has(cueId)) {
            translatedById.set(cueId, text);
          }
        }
      }
      completedCues = translatedById.size;
      emit(
        "running",
        Object.keys(completedBatches).length,
        {},
        "info",
        `Resumed checkpoint with ${Object.keys(completedBatches).length}/${totalBatches} completed batch(es).`
      );
    }
  }

  const getSlidingContext = (
    firstCueIdx: number,
    lastCueIdx: number
  ): { prevContext: string[]; nextContext: string[] } => {
    const prevContext: string[] = [];
    for (let idx = Math.max(0, firstCueIdx - 4); idx < firstCueIdx; idx += 1) {
      const cue = doc.cues[idx];
      const text =
        translatedById.get(cue.id) ?? cue.translatedText ?? cue.plainText;
      if (text.trim()) {
        prevContext.push(stripSubtitleFormatting(text).trim());
      }
    }

    const nextContext: string[] = [];
    for (
      let idx = lastCueIdx + 1;
      idx <= Math.min(doc.cues.length - 1, lastCueIdx + 2);
      idx += 1
    ) {
      const cue = doc.cues[idx];
      if (cue.plainText.trim()) {
        nextContext.push(cue.plainText.trim());
      }
    }

    return { prevContext, nextContext };
  };

  const invokeWithAdaptiveBackoff = async (
    messages: AiMessage[],
    batchNumber: number
  ): Promise<string | null> => {
    let transientAttempt = 0;

    while (true) {
      if (signal?.aborted) {
        stopReason = "aborted";
        return null;
      }

      if (config.maxSpendUsd > 0 && spentUsd >= config.maxSpendUsd) {
        stopReason = "budget_reached";
        return null;
      }

      try {
        const res = await callFn(config, messages, {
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
          config
        );

        return res.content;
      } catch (err) {
        if (isIllegalInvocationError(err)) {
          throw err;
        }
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
            const expDelay = retryDelayBaseMs * Math.pow(2, transientAttempt);
            const jitter =
              retryDelayBaseMs > 0
                ? Math.floor(Math.random() * Math.max(10, retryDelayBaseMs * 0.25))
                : 0;
            const waitMs = providerErr.retryAfterMs ?? expDelay + jitter;
            transientAttempt += 1;
            emit(
              "running",
              batchNumber,
              {},
              "warn",
              `Transient ${providerErr.code} error on batch ${batchNumber} (attempt ${transientAttempt}/${maxTransientRetries}); backing off ${waitMs}ms.`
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
          emit(
            "running",
            batchNumber,
            {},
            "error",
            `Exhausted retries on batch ${batchNumber}: ${providerErr.message}`
          );
          if (consecutiveFatalErrors >= 3) {
            stopReason = "paused_error";
          }
          return null;
        }

        if (providerErr.code === "auth" || providerErr.code === "quota") {
          consecutiveFatalErrors += 1;
          emit(
            "running",
            batchNumber,
            {},
            "error",
            `Provider ${providerErr.code} error (${consecutiveFatalErrors}/3): ${providerErr.message}`
          );
          if (consecutiveFatalErrors >= 3) {
            stopReason = "paused_error";
            return null;
          }
          // Retry up to 3 consecutive fatal errors before tripping circuit breaker
          continue;
        }

        consecutiveFatalErrors += 1;
        emit(
          "running",
          batchNumber,
          {},
          "error",
          `Unexpected provider error on batch ${batchNumber}: ${providerErr.message}`
        );
        if (consecutiveFatalErrors >= 3) {
          stopReason = "paused_error";
        }
        return null;
      }
    }
  };

  const processSubBatch = async (
    subItems: MaskedBatchItem[],
    batchNumber: number
  ): Promise<Record<string, string>> => {
    if (subItems.length === 0 || stopReason !== null) {
      return {};
    }

    const firstCueIdx = subItems[0].cueIndex;
    const lastCueIdx = subItems[subItems.length - 1].cueIndex;
    const { prevContext, nextContext } = getSlidingContext(
      firstCueIdx,
      lastCueIdx
    );

    let lastFailureReason = "Unknown validation failure";

    // Attempt once + 1 corrective retry before bisecting
    for (let attempt = 0; attempt < 2; attempt += 1) {
      if (stopReason !== null) return {};

      const messages = buildBatchMessages({
        items: subItems,
        targetLang,
        sourceLang,
        tone,
        glossary,
        termLockTerms: params.termLockTerms,
        termLockEnabled: params.termLockEnabled,
        prevContext,
        nextContext,
        retryHint: attempt === 1 ? lastFailureReason : undefined,
      });

      const content = await invokeWithAdaptiveBackoff(messages, batchNumber);
      if (content === null) {
        if (stopReason !== null) {
          return {};
        }
        lastFailureReason = "Provider call failed after retries.";
        break;
      }

      const validation = validateBatchResponse(content, subItems);
      if (validation.ok) {
        return validation.translations;
      }

      lastFailureReason = validation.reason;
      if (attempt === 0) {
        emit(
          "running",
          batchNumber,
          {},
          "warn",
          `Batch ${batchNumber} (${subItems.length} cues) failed validation (${validation.reason}); retrying once.`
        );
      }
    }

    if (stopReason !== null) {
      return {};
    }

    // Recursive bisection down to single cue
    if (subItems.length > 1) {
      const mid = Math.floor(subItems.length / 2);
      const left = subItems.slice(0, mid);
      const right = subItems.slice(mid);
      emit(
        "running",
        batchNumber,
        {},
        "warn",
        `Bisecting batch ${batchNumber} (${subItems.length} cues -> ${left.length} + ${right.length}) after repeated failure: ${lastFailureReason}`
      );
      const leftUpdates = await processSubBatch(left, batchNumber);
      const rightUpdates = await processSubBatch(right, batchNumber);
      return { ...leftUpdates, ...rightUpdates };
    }

    // Single cue still failed: isolate and continue
    const failedItem = subItems[0];
    failedCueIds.push(failedItem.id);
    failedReasons[failedItem.id] = lastFailureReason;
    emit(
      "running",
      batchNumber,
      {},
      "error",
      `Isolated failing cue "${failedItem.id}": ${lastFailureReason}`
    );
    return {};
  };

  for (let batchIdx = 0; batchIdx < batches.length; batchIdx += 1) {
    const batchNumber = batchIdx + 1;

    if (completedBatches[batchIdx]) {
      continue;
    }

    if (signal?.aborted) {
      stopReason = "aborted";
      break;
    }

    if (config.maxSpendUsd > 0 && spentUsd >= config.maxSpendUsd) {
      stopReason = "budget_reached";
      break;
    }

    const batchItems = batches[batchIdx];
    const updates = await processSubBatch(batchItems, batchNumber);

    const updateKeys = Object.keys(updates);
    if (updateKeys.length > 0) {
      for (const [cueId, translated] of Object.entries(updates)) {
        translatedById.set(cueId, translated);
      }
      completedCues = translatedById.size;
    }

    // Mark top-level batch checkpointed if we finished it without aborting/pausing mid-batch
    if (getStopReason() === null) {
      completedBatches[batchIdx] = updates;
      await persistCheckpoint();
      emit(
        "running",
        batchNumber,
        updates,
        "info",
        `Completed batch ${batchNumber}/${totalBatches} (${updateKeys.length}/${batchItems.length} cues translated).`
      );
    } else if (updateKeys.length > 0) {
      // Save partial progress cleanly before halting
      await persistCheckpoint();
    }

    // Check budget immediately after recording spend from this batch
    if (
      getStopReason() === null &&
      config.maxSpendUsd > 0 &&
      spentUsd >= config.maxSpendUsd
    ) {
      stopReason = "budget_reached";
      await persistCheckpoint();
      break;
    }

    if (getStopReason() !== null) {
      await persistCheckpoint();
      break;
    }

    // Rate-limit pacing delay between batches
    if (batchIdx < batches.length - 1 && batchDelayMs > 0) {
      try {
        await sleep(batchDelayMs, signal);
      } catch {
        stopReason = "aborted";
        await persistCheckpoint();
        break;
      }
    }
  }

  // Build final immutable document (never overwriting userEdited cues)
  const finalCues: SubtitleCue[] = doc.cues.map((cue) => {
    if (cue.userEdited) {
      return { ...cue };
    }
    const translated = translatedById.get(cue.id);
    if (translated === undefined) {
      return { ...cue };
    }
    return {
      ...cue,
      translatedText: translated,
    };
  });

  const finalDoc: SubtitleDocument = {
    ...doc,
    warnings: doc.warnings.map((w) => ({ ...w })),
    rawMetadata: { ...doc.rawMetadata },
    cues: finalCues,
  };

  let finalStatus: Exclude<TranslationJobStatus, "running">;
  const resolvedStopReason = getStopReason();
  if (resolvedStopReason === "budget_reached") {
    finalStatus = "budget_reached";
    emit(
      finalStatus,
      Object.keys(completedBatches).length,
      {},
      "warn",
      `Budget cap reached ($${spentUsd.toFixed(6)} >= $${config.maxSpendUsd.toFixed(6)}). Checkpoint saved.`
    );
  } else if (resolvedStopReason === "paused_error") {
    finalStatus = "paused_error";
    emit(
      finalStatus,
      Object.keys(completedBatches).length,
      {},
      "error",
      "Paused after consecutive provider errors. Checkpoint saved."
    );
  } else if (resolvedStopReason === "aborted") {
    finalStatus = "aborted";
    emit(
      finalStatus,
      Object.keys(completedBatches).length,
      {},
      "info",
      "Translation paused/aborted by user. Checkpoint saved."
    );
  } else if (failedCueIds.length > 0) {
    finalStatus = "completed_with_errors";
    emit(
      finalStatus,
      totalBatches,
      {},
      "warn",
      `Translation completed with ${failedCueIds.length} isolated failed cue(s).`
    );
  } else {
    finalStatus = "completed";
    if (params.clearCheckpointOnComplete) {
      await checkpointAdapter.clear(jobId);
    }
    emit(
      finalStatus,
      totalBatches,
      {},
      "info",
      `Translation completed cleanly (${completedCues}/${totalCues} cues).`
    );
  }

  return {
    doc: finalDoc,
    status: finalStatus,
    jobId,
    completedCues,
    totalCues,
    failedCueIds,
    failedReasons,
    lockedCueIds,
    spentUsd: Math.round(spentUsd * 1_000_000) / 1_000_000,
    inputTokens,
    outputTokens,
    logs,
  };
}

/**
 * Inline AI micro-action: produce literal, natural, and short subtitle alternatives for one cue.
 */
export async function rephraseCue(
  sourceText: string,
  currentTarget: string,
  targetLang: string,
  config: ProviderConfig,
  callFn: typeof callProvider = callProvider,
  signal?: AbortSignal
): Promise<{ literal: string; natural: string; short: string }> {
  const { masked: maskedSource, tokens } = maskInlineTags(sourceText);
  const { masked: maskedCurrent } = maskInlineTags(currentTarget);

  const resolvedTarget = resolveLanguagePromptName(targetLang) || targetLang;
  const messages: AiMessage[] = [
    {
      role: "system",
      content: [
        `You are a subtitle localization editor for ${resolvedTarget}.`,
        "Provide three alternative translations for the cue: literal, natural, and short (for fast reading speed).",
        "Preserve any inline tag placeholders (<t0>, <t1>, etc.) if present.",
        'Return ONLY valid JSON: {"literal":"...","natural":"...","short":"..."}',
      ].join("\n"),
    },
    {
      role: "user",
      content: JSON.stringify({
        source: maskedSource,
        currentTranslation: maskedCurrent,
      }),
    },
  ];

  const completion = await callFn(config, messages, {
    jsonMode: true,
    temperature: 0.4,
    signal,
  });

  const parsed = parseLlmJson<Record<string, unknown>>(completion.content);
  const restore = (val: unknown, fallback: string): string => {
    if (typeof val !== "string" || !val.trim()) return fallback;
    if (tokens.length === 0) return val.trim();
    const unmasked = unmaskInlineTags(val.trim(), tokens);
    return unmasked.text;
  };

  return {
    literal: restore(parsed.literal, currentTarget),
    natural: restore(parsed.natural, currentTarget),
    short: restore(parsed.short, currentTarget),
  };
}

/**
 * Inline AI micro-action: condense a translated cue to fit within `maxChars` for comfortable CPS.
 */
export async function shortenCueForCps(
  sourceText: string,
  currentTarget: string,
  targetLang: string,
  maxChars: number,
  config: ProviderConfig,
  callFn: typeof callProvider = callProvider,
  signal?: AbortSignal
): Promise<string> {
  const { masked: maskedSource, tokens } = maskInlineTags(sourceText);
  const { masked: maskedCurrent } = maskInlineTags(currentTarget);

  const resolvedTarget = resolveLanguagePromptName(targetLang) || targetLang;
  const messages: AiMessage[] = [
    {
      role: "system",
      content: [
        `You are a subtitle reading-speed (CPS) editor for ${resolvedTarget}.`,
        `Condense the translation to at most ${Math.max(10, Math.floor(maxChars))} visible characters without losing core meaning.`,
        "Preserve any inline tag placeholders (<t0>, <t1>, etc.) if present.",
        'Return ONLY valid JSON: {"text":"..."}',
      ].join("\n"),
    },
    {
      role: "user",
      content: JSON.stringify({
        source: maskedSource,
        currentTranslation: maskedCurrent,
        maxChars: Math.max(10, Math.floor(maxChars)),
      }),
    },
  ];

  const completion = await callFn(config, messages, {
    jsonMode: true,
    temperature: 0.2,
    signal,
  });

  const parsed = parseLlmJson<Record<string, unknown>>(completion.content);
  const rawShort =
    typeof parsed.text === "string" && parsed.text.trim()
      ? parsed.text.trim()
      : currentTarget;

  if (tokens.length === 0) {
    return rawShort;
  }

  return unmaskInlineTags(rawShort, tokens).text;
}
