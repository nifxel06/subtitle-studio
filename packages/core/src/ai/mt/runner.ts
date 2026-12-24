import {
  translateBatchWithMt,
  type MtBatchResult,
  type TranslateBatchMtOptions,
} from "./adapters";
import {
  isIllegalInvocationError,
  resolveSafeFetch,
} from "../safeFetch";
import {
  MT_PROVIDER_META,
  type MtProviderConfig,
} from "./types";
import { maskInlineTags, unmaskInlineTags } from "../pipeline/tags";
import {
  computeSourceHash,
  createMemoryCheckpointAdapter,
  type CheckpointAdapter,
  type TranslationJobStatus,
  type TranslationLogEntry,
  type TranslationProgressEvent,
} from "../pipeline/translator";
import {
  AiProviderError,
  SPEED_PRESET_MAP,
} from "../providers/types";
import type { SubtitleCue, SubtitleDocument } from "../../subtitles/types";
import { escapeXmlEntities, unescapeXmlEntities } from "../../subtitles/utils";

export interface MtJobEstimate {
  cueCount: number;
  batchCount: number;
  totalCharacters: number;
  estimatedCostUsd: number;
  quotaWarning?: string;
}

export interface TranslateDocumentWithMtParams {
  doc: SubtitleDocument;
  sourceLang: string;
  targetLang: string;
  config: MtProviderConfig;
  batchSize?: number;
  jobId?: string;
  resume?: boolean;
  clearCheckpointOnComplete?: boolean;
  stitchIncompleteSentences?: boolean;
  checkpointAdapter?: CheckpointAdapter;
  translateBatchFn?: (
    texts: string[],
    sourceLang: string,
    targetLang: string,
    config: MtProviderConfig,
    options?: TranslateBatchMtOptions
  ) => Promise<MtBatchResult>;
  fetchFn?: typeof fetch;
  /** When true (e.g., native Tauri Rust HTTP), never route through /api/mt-proxy. */
  bypassProxy?: boolean;
  signal?: AbortSignal;
  onProgress?: (event: TranslationProgressEvent) => void;
  retryDelayBaseMs?: number;
  batchDelayMs?: number;
  maxTransientRetries?: number;
}

export interface TranslateDocumentWithMtResult {
  doc: SubtitleDocument;
  status: Exclude<TranslationJobStatus, "running">;
  jobId: string;
  completedCues: number;
  totalCues: number;
  failedCueIds: string[];
  failedReasons: Record<string, string>;
  lockedCueIds: string[];
  charactersUsed: number;
  spentUsd: number;
  logs: TranslationLogEntry[];
}

interface PreparedMtItem {
  id: string;
  rawSource: string;
  tokens: string[];
  payloadText: string;
  stitchedCues?: PreparedMtItem[];
}

const TERMINAL_PUNCT_RE = /[.?!…。！？]["'”’)\]]*$/;
const MAX_STITCH_GAP_MS = 1500;
const MAX_STITCH_GROUP_SIZE = 3;

/**
 * Split a stitched translated sentence back across `sourceLengths.length` cues
 * proportionally by source character share at word/space boundaries (or character
 * boundaries for spaceless scripts like CJK/Thai).
 */
export function splitStitchedTranslation(
  translatedText: string,
  sourceLengths: number[]
): string[] | null {
  const count = sourceLengths.length;
  if (count <= 1) return [translatedText.trim()];

  const cleaned = translatedText.replace(/\s+/g, " ").trim();
  if (!cleaned) return null;

  const totalSource = sourceLengths.reduce((sum, n) => sum + Math.max(1, n), 0);
  if (totalSource <= 0) return null;

  const hasSpaces = /\s/.test(cleaned);
  if (hasSpaces) {
    const words = cleaned.split(" ");
    if (words.length < count) {
      // Fallback to character slicing if translation has fewer words than cues
      const pieces: string[] = [];
      let cursor = 0;
      for (let i = 0; i < count; i += 1) {
        if (i === count - 1) {
          pieces.push(cleaned.slice(cursor).trim());
        } else {
          const share = Math.max(1, sourceLengths[i]) / totalSource;
          const nextCursor = Math.min(
            cleaned.length - (count - 1 - i),
            Math.max(cursor + 1, Math.round(cursor + cleaned.length * share))
          );
          pieces.push(cleaned.slice(cursor, nextCursor).trim());
          cursor = nextCursor;
        }
      }
      return pieces.every((p) => p.length > 0) ? pieces : null;
    }

    const pieces: string[] = [];
    let wordCursor = 0;
    let charAccumulator = 0;
    let sourceAccumulator = 0;

    for (let i = 0; i < count; i += 1) {
      if (i === count - 1) {
        pieces.push(words.slice(wordCursor).join(" ").trim());
        break;
      }

      sourceAccumulator += Math.max(1, sourceLengths[i]);
      const targetCharPos = Math.round(
        (sourceAccumulator / totalSource) * cleaned.length
      );
      const maxWordIdx = words.length - (count - 1 - i);

      let bestWordEnd = wordCursor + 1;
      let bestDist = Number.POSITIVE_INFINITY;
      let runningLen = charAccumulator;

      for (let w = wordCursor; w < maxWordIdx; w += 1) {
        runningLen += (w > 0 ? 1 : 0) + words[w].length;
        const dist = Math.abs(runningLen - targetCharPos);
        if (dist <= bestDist) {
          bestDist = dist;
          bestWordEnd = w + 1;
        } else if (runningLen > targetCharPos) {
          break;
        }
      }

      const slice = words.slice(wordCursor, bestWordEnd).join(" ").trim();
      pieces.push(slice);
      charAccumulator +=
        (wordCursor > 0 ? 1 : 0) + words.slice(wordCursor, bestWordEnd).join(" ").length;
      wordCursor = bestWordEnd;
    }

    return pieces.length === count && pieces.every((p) => p.length > 0)
      ? pieces
      : null;
  }

  // Spaceless scripts (CJK, Thai, etc.): split proportionally by character count
  const pieces: string[] = [];
  let cursor = 0;
  for (let i = 0; i < count; i += 1) {
    if (i === count - 1) {
      pieces.push(cleaned.slice(cursor).trim());
    } else {
      const share = Math.max(1, sourceLengths[i]) / totalSource;
      const remaining = count - 1 - i;
      const nextCursor = Math.min(
        cleaned.length - remaining,
        Math.max(cursor + 1, Math.round(cursor + cleaned.length * share))
      );
      pieces.push(cleaned.slice(cursor, nextCursor).trim());
      cursor = nextCursor;
    }
  }
  return pieces.every((p) => p.length > 0) ? pieces : null;
}

/**
 * Group consecutive unlocked plain-text cues lacking terminal punctuation and separated
 * by <= 1500ms so MT engines translate complete sentences cleanly.
 */
export function groupStitchableCues(cues: SubtitleCue[]): SubtitleCue[][] {
  const groups: SubtitleCue[][] = [];
  let current: SubtitleCue[] = [];

  for (let i = 0; i < cues.length; i += 1) {
    const cue = cues[i];
    if (cue.userEdited) {
      if (current.length > 0) {
        groups.push(current);
        current = [];
      }
      continue;
    }

    const { tokens } = maskInlineTags(cue.rawText);
    const hasTags = tokens.length > 0;
    const text = cue.plainText.trim();

    if (current.length === 0) {
      current = [cue];
    } else {
      const prev = current[current.length - 1];
      const prevHasTags = maskInlineTags(prev.rawText).tokens.length > 0;
      const prevText = prev.plainText.trim();
      const gapMs = cue.startMs - prev.endMs;
      const canStitch =
        !hasTags &&
        !prevHasTags &&
        prevText.length > 0 &&
        text.length > 0 &&
        !TERMINAL_PUNCT_RE.test(prevText) &&
        gapMs >= -50 &&
        gapMs <= MAX_STITCH_GAP_MS &&
        current.length < MAX_STITCH_GROUP_SIZE;

      if (canStitch) {
        current.push(cue);
      } else {
        groups.push(current);
        current = [cue];
      }
    }
  }

  if (current.length > 0) {
    groups.push(current);
  }

  return groups;
}

type StopReason = "budget_reached" | "paused_error" | "aborted" | null;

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

/**
 * Prepare a cue's raw text for the chosen MT provider so inline HTML/ASS tags
 * survive translation untouched.
 */
export function encodeCueForMt(
  rawText: string,
  provider: MtProviderConfig["provider"]
): { payloadText: string; tokens: string[] } {
  const { masked, tokens } = maskInlineTags(rawText);

  if (provider === "deepl") {
    // DeepL XML mode: escape non-placeholder text, wrap tags as <x id="N"/> (ignored via ignore_tags: ['x'])
    const parts = masked.split(/(<t\d+>)/g);
    const encoded = parts
      .map((part) => {
        const m = /^<t(\d+)>$/.exec(part);
        if (m) return `<x id="${m[1]}"/>`;
        return escapeXmlEntities(part);
      })
      .join("");
    return { payloadText: encoded, tokens };
  }

  if (provider === "google-translate" || provider === "microsoft-translator") {
    // HTML mode: escape literal text and protect placeholders inside non-translatable spans
    const parts = masked.split(/(<t\d+>)/g);
    const encoded = parts
      .map((part) => {
        const m = /^<t(\d+)>$/.exec(part);
        if (m) return `<span translate="no" class="notranslate">__T${m[1]}__</span>`;
        return escapeXmlEntities(part).replace(/\n/g, "<br/>");
      })
      .join("");
    return { payloadText: encoded, tokens };
  }

  // Plain-text MT engines (MyMemory, LibreTranslate, Chrome Built-in)
  const plainMasked = masked.replace(/<t(\d+)>/g, "[[T$1]]");
  return { payloadText: plainMasked, tokens };
}

/**
 * Restore original inline HTML/ASS tags from MT output.
 */
export function decodeCueFromMt(
  translatedPayload: string,
  tokens: string[],
  provider: MtProviderConfig["provider"]
): { text: string; missingTokens: string[]; extraTokens: string[] } {
  if (provider === "deepl") {
    const withPlaceholders = translatedPayload
      .replace(/<x\s+id=["'](\d+)["']\s*(?:\/>|><\/x>)/gi, "<t$1>");
    const unescaped = unescapeXmlEntities(withPlaceholders);
    return unmaskInlineTags(unescaped, tokens);
  }

  if (provider === "google-translate" || provider === "microsoft-translator") {
    const normalized = translatedPayload
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<span[^>]*>\s*(?:__)?T\s*(\d+)(?:__)?\s*<\/span>/gi, "<t$1>")
      .replace(/__T\s*(\d+)__/gi, "<t$1>");
    const unescaped = unescapeXmlEntities(normalized);
    return unmaskInlineTags(unescaped, tokens);
  }

  // Plain-text forgiving restoration for [[T0]] (tolerating spaces added by MT engines)
  const restored = translatedPayload.replace(
    /\[\[\s*T\s*(\d+)\s*\]\]/gi,
    "<t$1>"
  );
  return unmaskInlineTags(restored, tokens);
}

/**
 * Estimate character volume, batch count, cost, and daily-limit warnings for an MT job.
 */
export function estimateMtJob(
  doc: SubtitleDocument,
  config: MtProviderConfig,
  options?: { batchSize?: number }
): MtJobEstimate {
  const meta = MT_PROVIDER_META[config.provider];
  const batchSize = Math.max(
    1,
    Math.floor(options?.batchSize ?? meta.defaultBatchSize)
  );
  const translatable = doc.cues.filter((c) => !c.userEdited);
  const cueCount = translatable.length;
  const batchCount = cueCount === 0 ? 0 : Math.ceil(cueCount / batchSize);
  const totalCharacters = translatable.reduce(
    (sum, cue) => sum + cue.plainText.length,
    0
  );

  let pricePer1M = meta.pricePer1MCharsUsd;
  if (config.provider === "deepl" && config.deepLApiTier !== "pro") {
    pricePer1M = 0;
  }

  const estimatedCostUsd =
    Math.round(((totalCharacters / 1_000_000) * pricePer1M) * 1_000_000) /
    1_000_000;

  let quotaWarning: string | undefined;
  if (config.provider === "mymemory") {
    const dailyCap = config.email?.trim() ? 50_000 : 5_000;
    if (totalCharacters > dailyCap) {
      quotaWarning = `Estimated ${totalCharacters.toLocaleString()} characters exceeds MyMemory's ~${dailyCap.toLocaleString()} chars/day free tier${config.email?.trim() ? "" : " (add an optional email for ~50,000 chars/day or use another provider)"}.`;
    }
  } else if (config.provider === "deepl" && config.deepLApiTier !== "pro") {
    if (totalCharacters > 500_000) {
      quotaWarning =
        "Estimated characters exceed DeepL Free's 500,000 chars/month limit.";
    }
  }

  return {
    cueCount,
    batchCount,
    totalCharacters,
    estimatedCostUsd,
    ...(quotaWarning ? { quotaWarning } : {}),
  };
}

/**
 * Self-healing subtitle MT runner with tag preservation, recursive array-mismatch bisection,
 * adaptive 429/5xx backoff, circuit breakers, Dexie checkpointing, and userEdited locks.
 */
export async function translateDocumentWithMt(
  params: TranslateDocumentWithMtParams
): Promise<TranslateDocumentWithMtResult> {
  const { doc, sourceLang, targetLang, config, signal, onProgress } = params;
  const meta = MT_PROVIDER_META[config.provider];

  const batchSize = Math.max(
    1,
    Math.floor(params.batchSize ?? meta.defaultBatchSize)
  );
  const jobId =
    params.jobId ?? `mt:${config.provider}:${doc.id}:${sourceLang}:${targetLang}`;
  const resume = params.resume ?? true;
  const checkpointAdapter =
    params.checkpointAdapter ?? createMemoryCheckpointAdapter();
  const translateBatchFn = params.translateBatchFn ?? translateBatchWithMt;
  const retryDelayBaseMs = params.retryDelayBaseMs ?? 1000;
  const batchDelayMs =
    params.batchDelayMs ?? SPEED_PRESET_MAP[config.speedPreset].delayMs;
  const maxTransientRetries = params.maxTransientRetries ?? 4;
  const maxSpendUsd = config.maxSpendUsd ?? 0;

  const sourceHash = computeSourceHash(doc);
  const logs: TranslationLogEntry[] = [];

  const lockedCueIds: string[] = [];
  const preparedItems: PreparedMtItem[] = [];
  let totalCues = 0;

  for (const cue of doc.cues) {
    if (cue.userEdited) {
      lockedCueIds.push(cue.id);
    }
  }

  if (params.stitchIncompleteSentences) {
    const groups = groupStitchableCues(doc.cues);
    for (const group of groups) {
      totalCues += group.length;
      if (group.length === 1) {
        const cue = group[0];
        const { payloadText, tokens } = encodeCueForMt(
          cue.rawText,
          config.provider
        );
        preparedItems.push({
          id: cue.id,
          rawSource: cue.rawText,
          tokens,
          payloadText,
        });
      } else {
        const children: PreparedMtItem[] = group.map((cue) => {
          const { payloadText, tokens } = encodeCueForMt(
            cue.rawText,
            config.provider
          );
          return {
            id: cue.id,
            rawSource: cue.rawText,
            tokens,
            payloadText,
          };
        });
        const joinedSource = group
          .map((cue) => cue.plainText.replace(/\n/g, " ").trim())
          .join(" ");
        const { payloadText, tokens } = encodeCueForMt(
          joinedSource,
          config.provider
        );
        preparedItems.push({
          id: `stitched:${group.map((c) => c.id).join("+")}`,
          rawSource: joinedSource,
          tokens,
          payloadText,
          stitchedCues: children,
        });
      }
    }
  } else {
    for (const cue of doc.cues) {
      if (cue.userEdited) continue;
      totalCues += 1;
      const { payloadText, tokens } = encodeCueForMt(
        cue.rawText,
        config.provider
      );
      preparedItems.push({
        id: cue.id,
        rawSource: cue.rawText,
        tokens,
        payloadText,
      });
    }
  }

  const batches: PreparedMtItem[][] = [];
  for (let i = 0; i < preparedItems.length; i += batchSize) {
    batches.push(preparedItems.slice(i, i + batchSize));
  }

  const totalBatches = batches.length;

  const translatedById = new Map<string, string>();
  const completedBatches: Record<number, Record<string, string>> = {};
  let spentUsd = 0;
  let charactersUsed = 0;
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
      inputTokens: charactersUsed,
      outputTokens: 0,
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
      inputTokens: charactersUsed,
      outputTokens: 0,
      updatedAt: Date.now(),
    });
  };

  if (resume) {
    const existing = await checkpointAdapter.load(jobId);
    if (
      existing &&
      existing.sourceHash === sourceHash &&
      existing.targetLang === targetLang
    ) {
      spentUsd = existing.spentUsd ?? 0;
      charactersUsed = existing.inputTokens ?? 0;

      const lockedSet = new Set(lockedCueIds);
      for (const [batchKey, batchMap] of Object.entries(
        existing.completedBatches ?? {}
      )) {
        const idx = Number(batchKey);
        if (!Number.isFinite(idx)) continue;
        completedBatches[idx] = { ...batchMap };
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
        `Resumed MT checkpoint (${Object.keys(completedBatches).length}/${totalBatches} batches).`
      );
    }
  }

  const invokeBatchWithBackoff = async (
    payloadTexts: string[],
    batchNumber: number
  ): Promise<string[] | null> => {
    let attempt = 0;

    while (true) {
      if (signal?.aborted) {
        stopReason = "aborted";
        return null;
      }

      if (maxSpendUsd > 0 && spentUsd >= maxSpendUsd) {
        stopReason = "budget_reached";
        return null;
      }

      try {
        const result = await translateBatchFn(
          payloadTexts,
          sourceLang,
          targetLang,
          config,
          {
            signal,
            fetchFn: resolveSafeFetch(params.fetchFn),
            htmlMode: meta.supportsHtmlTagHandling,
            ...(params.bypassProxy ? { bypassProxy: true } : {}),
          }
        );

        consecutiveFatalErrors = 0;
        charactersUsed += result.charactersUsed;
        spentUsd += result.costUsd;
        return result.translations;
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
          if (attempt < maxTransientRetries) {
            const expDelay = retryDelayBaseMs * Math.pow(2, attempt);
            const jitter =
              retryDelayBaseMs > 0
                ? Math.floor(Math.random() * Math.max(10, retryDelayBaseMs * 0.25))
                : 0;
            const waitMs = providerErr.retryAfterMs ?? expDelay + jitter;
            attempt += 1;
            emit(
              "running",
              batchNumber,
              {},
              "warn",
              `MT ${providerErr.code} on batch ${batchNumber} (attempt ${attempt}/${maxTransientRetries}); backing off ${waitMs}ms.`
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
            `Exhausted MT retries on batch ${batchNumber}: ${providerErr.message}`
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
            `MT ${providerErr.code} error (${consecutiveFatalErrors}/3): ${providerErr.message}`
          );
          if (consecutiveFatalErrors >= 3) {
            stopReason = "paused_error";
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
          `MT error on batch ${batchNumber}: ${providerErr.message}`
        );
        if (consecutiveFatalErrors >= 3) {
          stopReason = "paused_error";
        }
        return null;
      }
    }
  };

  const processSubBatch = async (
    subItems: PreparedMtItem[],
    batchNumber: number
  ): Promise<Record<string, string>> => {
    if (subItems.length === 0 || getStopReason() !== null) return {};

    const payloadTexts = subItems.map((item) => item.payloadText);
    const translations = await invokeBatchWithBackoff(payloadTexts, batchNumber);

    if (getStopReason() !== null) return {};

    if (translations && translations.length === subItems.length) {
      const updates: Record<string, string> = {};
      const fallbackChildren: PreparedMtItem[] = [];

      for (let i = 0; i < subItems.length; i += 1) {
        const item = subItems[i];
        const decoded = decodeCueFromMt(
          translations[i] ?? "",
          item.tokens,
          config.provider
        );

        if (item.stitchedCues && item.stitchedCues.length > 1) {
          const splitPieces = splitStitchedTranslation(
            decoded.text,
            item.stitchedCues.map((c) => c.rawSource.length)
          );
          if (splitPieces && splitPieces.length === item.stitchedCues.length) {
            for (let j = 0; j < item.stitchedCues.length; j += 1) {
              updates[item.stitchedCues[j].id] = splitPieces[j];
            }
          } else {
            emit(
              "running",
              batchNumber,
              {},
              "warn",
              `Stitched split fallback to per-cue MT for ${item.stitchedCues.length} cues.`
            );
            fallbackChildren.push(...item.stitchedCues);
          }
          continue;
        }

        if (decoded.missingTokens.length > 0) {
          emit(
            "running",
            batchNumber,
            {},
            "warn",
            `Cue "${item.id}" dropped inline tag(s) (${decoded.missingTokens.join(", ")}) in ${config.provider}.`
          );
        }
        updates[item.id] = decoded.text;
      }

      if (fallbackChildren.length > 0 && getStopReason() === null) {
        const fallbackUpdates = await processSubBatch(
          fallbackChildren,
          batchNumber
        );
        return { ...updates, ...fallbackUpdates };
      }

      return updates;
    }

    const mismatchReason = translations
      ? `MT array parity mismatch: expected ${subItems.length}, received ${translations.length}.`
      : "MT batch request failed.";

    // Recursive bisection down to single cue on parity mismatch or failure
    if (subItems.length > 1) {
      const mid = Math.floor(subItems.length / 2);
      const left = subItems.slice(0, mid);
      const right = subItems.slice(mid);
      emit(
        "running",
        batchNumber,
        {},
        "warn",
        `Bisecting MT batch ${batchNumber} (${subItems.length} -> ${left.length} + ${right.length}): ${mismatchReason}`
      );
      const leftUpdates = await processSubBatch(left, batchNumber);
      const rightUpdates = await processSubBatch(right, batchNumber);
      return { ...leftUpdates, ...rightUpdates };
    }

    const failedItem = subItems[0];
    if (failedItem.stitchedCues && failedItem.stitchedCues.length > 1) {
      return processSubBatch(failedItem.stitchedCues, batchNumber);
    }

    failedCueIds.push(failedItem.id);
    failedReasons[failedItem.id] = mismatchReason;
    emit(
      "running",
      batchNumber,
      {},
      "error",
      `Isolated failing MT cue "${failedItem.id}": ${mismatchReason}`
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

    if (maxSpendUsd > 0 && spentUsd >= maxSpendUsd) {
      stopReason = "budget_reached";
      break;
    }

    const batchItems = batches[batchIdx];
    const updates = await processSubBatch(batchItems, batchNumber);
    const updateKeys = Object.keys(updates);

    if (updateKeys.length > 0) {
      for (const [cueId, text] of Object.entries(updates)) {
        translatedById.set(cueId, text);
      }
      completedCues = translatedById.size;
    }

    if (getStopReason() === null) {
      completedBatches[batchIdx] = updates;
      await persistCheckpoint();
      emit(
        "running",
        batchNumber,
        updates,
        "info",
        `Completed MT batch ${batchNumber}/${totalBatches} (${updateKeys.length}/${batchItems.length} cues).`
      );
    } else if (updateKeys.length > 0) {
      await persistCheckpoint();
    }

    if (getStopReason() === null && maxSpendUsd > 0 && spentUsd >= maxSpendUsd) {
      stopReason = "budget_reached";
      await persistCheckpoint();
      break;
    }

    if (getStopReason() !== null) {
      await persistCheckpoint();
      break;
    }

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
  const resolvedStop = getStopReason();
  if (resolvedStop === "budget_reached") {
    finalStatus = "budget_reached";
    emit(
      finalStatus,
      Object.keys(completedBatches).length,
      {},
      "warn",
      `MT budget cap reached ($${spentUsd.toFixed(6)} >= $${maxSpendUsd.toFixed(6)}). Checkpoint saved.`
    );
  } else if (resolvedStop === "paused_error") {
    finalStatus = "paused_error";
    emit(
      finalStatus,
      Object.keys(completedBatches).length,
      {},
      "error",
      "Paused MT translation after consecutive provider errors. Checkpoint saved."
    );
  } else if (resolvedStop === "aborted") {
    finalStatus = "aborted";
    emit(
      finalStatus,
      Object.keys(completedBatches).length,
      {},
      "info",
      "MT translation paused/aborted by user. Checkpoint saved."
    );
  } else if (failedCueIds.length > 0) {
    finalStatus = "completed_with_errors";
    emit(
      finalStatus,
      totalBatches,
      {},
      "warn",
      `MT translation completed with ${failedCueIds.length} isolated failed cue(s).`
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
      `MT translation completed cleanly (${completedCues}/${totalCues} cues, ${charactersUsed.toLocaleString()} chars).`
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
    charactersUsed,
    spentUsd: Math.round(spentUsd * 1_000_000) / 1_000_000,
    logs,
  };
}
