import type { SubtitleCue } from "@/lib/subtitles/types";
import { stripSubtitleFormatting } from "@/lib/subtitles/utils";

/**
 * Minimum cue duration (in ms) required to allow splitting in the Studio UI.
 * Enforces that cues below 100ms cannot be split into tiny/unreadable fragments,
 * while clamping guarantees each resulting half is strictly >= 1ms.
 */
export const MIN_SPLIT_DURATION_MS = 100;

export function generateUniqueCueId(existingIds?: Set<string>): string {
  for (let attempt = 0; attempt < 16; attempt += 1) {
    const candidate =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? `cue-${crypto.randomUUID().slice(0, 12)}`
        : `cue-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
    if (!existingIds || !existingIds.has(candidate)) {
      return candidate;
    }
  }
  return `cue-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function cloneCueMeta(
  meta: Record<string, unknown> | undefined
): Record<string, unknown> | undefined {
  if (!meta) return undefined;
  return { ...meta };
}

/**
 * Smart boundary-aware text splitter for subtitle cues:
 * 1. Multi-line text: splits at the newline break closest to the character midpoint.
 * 2. Single-line text with whitespace: splits at the whitespace boundary closest to the midpoint.
 * 3. Continuous single token / CJK text: splits at the Unicode codepoint midpoint (surrogate-pair safe).
 */
export function splitTextSmart(text: string): [string, string] {
  const normalized = text.replace(/\r\n?/g, "\n").trim();
  if (!normalized) return ["", ""];

  // 1. Multi-line split at line break closest to character midpoint
  if (normalized.includes("\n")) {
    const lines = normalized.split("\n");
    const lineLengths = lines.map((line) => Array.from(line).length);
    const totalChars = lineLengths.reduce((sum, len) => sum + len, 0);
    const half = totalChars / 2;

    let bestSplitIndex = 1;
    let bestDistance = Number.POSITIVE_INFINITY;
    let cumulative = 0;

    for (let i = 1; i < lines.length; i += 1) {
      cumulative += lineLengths[i - 1];
      const dist = Math.abs(cumulative - half);
      if (dist < bestDistance) {
        bestDistance = dist;
        bestSplitIndex = i;
      }
    }

    const first = lines.slice(0, bestSplitIndex).join("\n").trim();
    const second = lines.slice(bestSplitIndex).join("\n").trim();
    return [first, second];
  }

  // 2. Single-line whitespace split closest to character midpoint
  if (/\s/.test(normalized)) {
    const mid = normalized.length / 2;
    let bestStart = -1;
    let bestEnd = -1;
    let bestDist = Number.POSITIVE_INFINITY;

    const wsRe = /\s+/g;
    let match: RegExpExecArray | null;
    while ((match = wsRe.exec(normalized)) !== null) {
      const start = match.index;
      const end = start + match[0].length;
      if (start === 0 || end === normalized.length) continue;
      const center = (start + end) / 2;
      const dist = Math.abs(center - mid);
      if (dist < bestDist) {
        bestDist = dist;
        bestStart = start;
        bestEnd = end;
      }
    }

    if (bestStart !== -1) {
      return [
        normalized.slice(0, bestStart).trim(),
        normalized.slice(bestEnd).trim(),
      ];
    }
  }

  // 3. Continuous token / CJK / emoji-safe codepoint midpoint split
  const codePoints = Array.from(normalized);
  if (codePoints.length <= 1) {
    return [normalized, ""];
  }
  const midPoint = Math.ceil(codePoints.length / 2);
  return [
    codePoints.slice(0, midPoint).join("").trim(),
    codePoints.slice(midPoint).join("").trim(),
  ];
}

/**
 * Returns true if the cue has sufficient duration to split cleanly without
 * producing zero-duration or overlapping halves.
 */
export function canSplitCue(
  cue: SubtitleCue,
  minDurationMs = MIN_SPLIT_DURATION_MS
): boolean {
  if (!Number.isFinite(cue.startMs) || !Number.isFinite(cue.endMs)) {
    return false;
  }
  const threshold = Math.max(2, minDurationMs);
  return cue.endMs - cue.startMs >= threshold;
}

/**
 * Compute a proportional split timestamp based on the codepoint length ratio
 * of the two halves (falling back to 50/50 if either half is empty), strictly
 * clamped inside `(startMs, endMs)` so both halves are >= 1ms with zero overlap.
 */
export function computeProportionalSplitMs(
  startMs: number,
  endMs: number,
  firstText: string,
  secondText: string
): number {
  const duration = endMs - startMs;
  const len1 = Array.from(stripSubtitleFormatting(firstText).trim()).length;
  const len2 = Array.from(stripSubtitleFormatting(secondText).trim()).length;
  const ratio = len1 > 0 && len2 > 0 ? len1 / (len1 + len2) : 0.5;
  const rawSplit = startMs + Math.round(duration * ratio);
  return Math.min(endMs - 1, Math.max(startMs + 1, rawSplit));
}

export interface SplitCueOptions {
  minDurationMs?: number;
  createId?: () => string;
  existingIds?: Set<string>;
}

/**
 * Purely split a single cue into two non-overlapping cues preserving format metadata.
 * Returns `null` if the cue duration is below `minDurationMs` (default 100ms).
 */
export function splitCue(
  cue: SubtitleCue,
  options?: SplitCueOptions
): [SubtitleCue, SubtitleCue] | null {
  const minDurationMs = options?.minDurationMs ?? MIN_SPLIT_DURATION_MS;
  if (!canSplitCue(cue, minDurationMs)) {
    return null;
  }

  const [src1, src2] = splitTextSmart(cue.rawText);
  const hasTranslated =
    typeof cue.translatedText === "string" &&
    cue.translatedText.trim().length > 0;
  const [tgt1, tgt2] = hasTranslated
    ? splitTextSmart(cue.translatedText!)
    : [undefined, undefined];

  const primaryFirst = src1 || tgt1 || "";
  const primarySecond = src2 || tgt2 || "";
  const splitMs = computeProportionalSplitMs(
    cue.startMs,
    cue.endMs,
    primaryFirst,
    primarySecond
  );

  const existingIds = new Set(options?.existingIds ?? []);
  existingIds.add(cue.id);
  const customId = options?.createId?.();
  const secondId =
    customId && !existingIds.has(customId)
      ? customId
      : generateUniqueCueId(existingIds);

  const firstCue: SubtitleCue = {
    ...cue,
    startMs: cue.startMs,
    endMs: splitMs,
    rawText: src1,
    plainText: stripSubtitleFormatting(src1),
    ...(tgt1 !== undefined ? { translatedText: tgt1 } : {}),
    ...(cue.warnings ? { warnings: cue.warnings.map((w) => ({ ...w })) } : {}),
    ...(cue.meta ? { meta: cloneCueMeta(cue.meta) } : {}),
  };

  const secondCue: SubtitleCue = {
    id: secondId,
    index: cue.index + 1,
    startMs: splitMs,
    endMs: cue.endMs,
    rawText: src2,
    plainText: stripSubtitleFormatting(src2),
    ...(tgt2 !== undefined ? { translatedText: tgt2 } : {}),
    ...(cue.styleRef !== undefined ? { styleRef: cue.styleRef } : {}),
    ...(cue.speaker !== undefined ? { speaker: cue.speaker } : {}),
    ...(cue.userEdited ? { userEdited: true } : {}),
    ...(cue.meta ? { meta: cloneCueMeta(cue.meta) } : {}),
  };

  return [firstCue, secondCue];
}

export interface SplitCueInListResult {
  cues: SubtitleCue[];
  firstId: string;
  secondId: string;
}

/**
 * Split the cue matching `cueId` inside a cue list and re-index all cues `1..N`.
 */
export function splitCueInList(
  cues: SubtitleCue[],
  cueId: string,
  options?: Omit<SplitCueOptions, "existingIds">
): SplitCueInListResult | null {
  const idx = cues.findIndex((c) => c.id === cueId);
  if (idx === -1) return null;

  const existingIds = new Set(cues.map((c) => c.id));
  const pair = splitCue(cues[idx], { ...options, existingIds });
  if (!pair) return null;

  const [first, second] = pair;
  const nextCues = [
    ...cues.slice(0, idx),
    first,
    second,
    ...cues.slice(idx + 1),
  ].map((c, i) => ({
    ...c,
    index: i + 1,
  }));

  return {
    cues: nextCues,
    firstId: first.id,
    secondId: second.id,
  };
}

/**
 * Returns true if 2 or more cues are selected and form a contiguous range in document order.
 */
export function areSelectedCueIdsContiguous(
  cues: SubtitleCue[],
  selectedIds: Iterable<string>
): boolean {
  const idSet = selectedIds instanceof Set ? selectedIds : new Set(selectedIds);
  if (idSet.size < 2) return false;

  const indices: number[] = [];
  for (let i = 0; i < cues.length; i += 1) {
    if (idSet.has(cues[i].id)) {
      indices.push(i);
    }
  }
  if (indices.length < 2) return false;

  for (let i = 1; i < indices.length; i += 1) {
    if (indices[i] !== indices[i - 1] + 1) {
      return false;
    }
  }
  return true;
}

export interface MergeCuesResult {
  cues: SubtitleCue[];
  mergedId: string;
  removedIds: string[];
}

/**
 * Merge 2 or more contiguous cues (identified by ID) into a single cue preserving
 * the first cue's ID & format metadata, spanning min(startMs)..max(endMs), joining
 * non-empty source and target tracks with `\n`, and re-indexing all cues `1..N`.
 */
export function mergeCueGroup(
  cues: SubtitleCue[],
  selectedIds: Iterable<string>
): MergeCuesResult | null {
  const idSet = selectedIds instanceof Set ? selectedIds : new Set(selectedIds);
  if (!areSelectedCueIdsContiguous(cues, idSet)) {
    return null;
  }

  const indices: number[] = [];
  for (let i = 0; i < cues.length; i += 1) {
    if (idSet.has(cues[i].id)) {
      indices.push(i);
    }
  }

  const firstIdx = indices[0];
  const lastIdx = indices[indices.length - 1];
  const group = cues.slice(firstIdx, lastIdx + 1);
  const lead = group[0];

  const startMs = Math.min(...group.map((c) => c.startMs));
  const endMs = Math.max(...group.map((c) => c.endMs));

  const mergedSource = group
    .map((c) => c.rawText.replace(/\r\n?/g, "\n").trim())
    .filter((t) => t.length > 0)
    .join("\n");

  const nonEmptyTargets = group
    .map((c) => (c.translatedText ?? "").replace(/\r\n?/g, "\n").trim())
    .filter((t) => t.length > 0);
  const hasAnyTarget = nonEmptyTargets.length > 0;
  const mergedTarget = hasAnyTarget ? nonEmptyTargets.join("\n") : undefined;

  const mergedCue: SubtitleCue = {
    ...lead,
    id: lead.id,
    startMs,
    endMs,
    rawText: mergedSource,
    plainText: stripSubtitleFormatting(mergedSource),
    ...(mergedTarget !== undefined ? { translatedText: mergedTarget } : {}),
    ...(group.some((c) => c.userEdited) ? { userEdited: true } : {}),
    ...(lead.meta ? { meta: cloneCueMeta(lead.meta) } : {}),
  };

  if (mergedTarget === undefined) {
    delete mergedCue.translatedText;
  }

  const removedIds = group.slice(1).map((c) => c.id);
  const nextCues = [
    ...cues.slice(0, firstIdx),
    mergedCue,
    ...cues.slice(lastIdx + 1),
  ].map((c, i) => ({
    ...c,
    index: i + 1,
  }));

  return {
    cues: nextCues,
    mergedId: lead.id,
    removedIds,
  };
}

/**
 * Merge a cue with its immediate next neighbor in the list and re-index `1..N`.
 */
export function mergeCueWithNext(
  cues: SubtitleCue[],
  cueId: string
): MergeCuesResult | null {
  const idx = cues.findIndex((c) => c.id === cueId);
  if (idx === -1 || idx >= cues.length - 1) return null;
  return mergeCueGroup(cues, [cues[idx].id, cues[idx + 1].id]);
}
