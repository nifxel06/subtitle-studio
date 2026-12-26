import type { SubtitleCue, SubtitleDocument } from "../types";
import { stripSubtitleFormatting } from "../utils";
import { cloneCue, cloneDocument } from "./sync";

export type FindReplaceScope = "both" | "source" | "target";

export interface FindReplaceOptions {
  query: string;
  replaceWith?: string;
  scope: FindReplaceScope;
  caseSensitive: boolean;
  useRegex: boolean;
  /** When true (default), skip modifying cues marked `userEdited: true`. */
  respectLocked?: boolean;
}

export interface FindReplaceCueMatch {
  cueId: string;
  cueIndex: number;
  sourceMatches: number;
  targetMatches: number;
  totalMatches: number;
  locked: boolean;
}

export interface FindReplaceAnalysis {
  totalMatches: number;
  matchedCueCount: number;
  matchedCueIds: string[];
  matches: FindReplaceCueMatch[];
  error: string | null;
}

export interface ReplaceResult {
  doc: SubtitleDocument;
  replacedCount: number;
  affectedCues: number;
  skippedLockedCues: number;
  error: string | null;
}

export function escapeFindReplaceRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Safely compile a plain-text or regex search pattern without throwing.
 */
export function buildFindReplaceRegex(
  query: string,
  useRegex: boolean,
  caseSensitive: boolean,
  global: boolean
): { regex: RegExp | null; error: string | null } {
  if (!query) {
    return { regex: null, error: null };
  }
  try {
    const pattern = useRegex ? query : escapeFindReplaceRegExp(query);
    const flags = `${global ? "g" : ""}${caseSensitive ? "" : "i"}`;
    return { regex: new RegExp(pattern, flags), error: null };
  } catch (err) {
    return {
      regex: null,
      error: err instanceof Error ? err.message : "Invalid regular expression",
    };
  }
}

function countNonEmptyMatches(text: string, regex: RegExp): number {
  if (!text) return 0;
  const clone = new RegExp(regex.source, regex.flags);
  let count = 0;
  let guard = 0;
  let match: RegExpExecArray | null;
  while ((match = clone.exec(text)) !== null) {
    guard += 1;
    if (guard > 10_000) break;
    if (match[0].length === 0) {
      clone.lastIndex += 1;
      if (clone.lastIndex > text.length) break;
      continue;
    }
    count += 1;
    if (!clone.global) break;
  }
  return count;
}

/**
 * Scan all cues in a SubtitleDocument and return total matches + matched cue IDs.
 */
export function analyzeFindMatches(
  doc: SubtitleDocument,
  options: Omit<FindReplaceOptions, "replaceWith" | "respectLocked">
): FindReplaceAnalysis {
  const { regex, error } = buildFindReplaceRegex(
    options.query,
    options.useRegex,
    options.caseSensitive,
    true
  );

  if (!regex) {
    return {
      totalMatches: 0,
      matchedCueCount: 0,
      matchedCueIds: [],
      matches: [],
      error,
    };
  }

  let totalMatches = 0;
  const matchedCueIds: string[] = [];
  const matches: FindReplaceCueMatch[] = [];

  for (let i = 0; i < doc.cues.length; i += 1) {
    const cue = doc.cues[i];
    const sourceMatches =
      options.scope === "source" || options.scope === "both"
        ? countNonEmptyMatches(cue.rawText, regex)
        : 0;
    const targetMatches =
      (options.scope === "target" || options.scope === "both") &&
      cue.translatedText
        ? countNonEmptyMatches(cue.translatedText, regex)
        : 0;

    const cueTotal = sourceMatches + targetMatches;
    if (cueTotal > 0) {
      totalMatches += cueTotal;
      matchedCueIds.push(cue.id);
      matches.push({
        cueId: cue.id,
        cueIndex: i,
        sourceMatches,
        targetMatches,
        totalMatches: cueTotal,
        locked: Boolean(cue.userEdited),
      });
    }
  }

  return {
    totalMatches,
    matchedCueCount: matchedCueIds.length,
    matchedCueIds,
    matches,
    error: null,
  };
}

/**
 * Replace the next occurrence in a specific cue (respecting `userEdited` lock when enabled).
 */
export function replaceInCue(
  doc: SubtitleDocument,
  cueId: string,
  options: FindReplaceOptions
): ReplaceResult {
  const replaceWith = options.replaceWith ?? "";
  const respectLocked = options.respectLocked !== false;
  const { regex, error } = buildFindReplaceRegex(
    options.query,
    options.useRegex,
    options.caseSensitive,
    false
  );

  if (!regex) {
    return {
      doc,
      replacedCount: 0,
      affectedCues: 0,
      skippedLockedCues: 0,
      error,
    };
  }

  const targetIdx = doc.cues.findIndex((c) => c.id === cueId);
  if (targetIdx < 0) {
    return {
      doc,
      replacedCount: 0,
      affectedCues: 0,
      skippedLockedCues: 0,
      error: null,
    };
  }

  const cue = doc.cues[targetIdx];
  const checkSource = options.scope === "source" || options.scope === "both";
  const checkTarget = options.scope === "target" || options.scope === "both";

  const hasSourceMatch = checkSource && countNonEmptyMatches(cue.rawText, regex) > 0;
  const hasTargetMatch =
    checkTarget &&
    Boolean(cue.translatedText) &&
    countNonEmptyMatches(cue.translatedText ?? "", regex) > 0;

  if (!hasSourceMatch && !hasTargetMatch) {
    return {
      doc,
      replacedCount: 0,
      affectedCues: 0,
      skippedLockedCues: 0,
      error: null,
    };
  }

  if (respectLocked && cue.userEdited) {
    return {
      doc,
      replacedCount: 0,
      affectedCues: 0,
      skippedLockedCues: 1,
      error: null,
    };
  }

  const overrides: Partial<SubtitleCue> = {};
  if (hasSourceMatch) {
    const nextRaw = cue.rawText.replace(regex, replaceWith);
    overrides.rawText = nextRaw;
    overrides.plainText = stripSubtitleFormatting(nextRaw);
  } else if (hasTargetMatch && cue.translatedText !== undefined) {
    overrides.translatedText = cue.translatedText.replace(regex, replaceWith);
  }

  const nextCues = doc.cues.map((c, idx) =>
    idx === targetIdx ? cloneCue(c, overrides) : cloneCue(c)
  );

  return {
    doc: cloneDocument(doc, nextCues),
    replacedCount: 1,
    affectedCues: 1,
    skippedLockedCues: 0,
    error: null,
  };
}

/**
 * Replace all matching occurrences across the entire document cleanly and immutably.
 */
export function replaceAllInDocument(
  doc: SubtitleDocument,
  options: FindReplaceOptions
): ReplaceResult {
  const replaceWith = options.replaceWith ?? "";
  const respectLocked = options.respectLocked !== false;
  const { regex, error } = buildFindReplaceRegex(
    options.query,
    options.useRegex,
    options.caseSensitive,
    true
  );

  if (!regex) {
    return {
      doc,
      replacedCount: 0,
      affectedCues: 0,
      skippedLockedCues: 0,
      error,
    };
  }

  const applySource = options.scope === "source" || options.scope === "both";
  const applyTarget = options.scope === "target" || options.scope === "both";

  let replacedCount = 0;
  let affectedCues = 0;
  let skippedLockedCues = 0;

  const nextCues = doc.cues.map((cue) => {
    const srcCount = applySource ? countNonEmptyMatches(cue.rawText, regex) : 0;
    const trgCount =
      applyTarget && cue.translatedText
        ? countNonEmptyMatches(cue.translatedText, regex)
        : 0;

    if (srcCount === 0 && trgCount === 0) {
      return cloneCue(cue);
    }

    if (respectLocked && cue.userEdited) {
      skippedLockedCues += 1;
      return cloneCue(cue);
    }

    const overrides: Partial<SubtitleCue> = {};
    if (srcCount > 0) {
      const nextRaw = cue.rawText.replace(
        new RegExp(regex.source, regex.flags),
        replaceWith
      );
      overrides.rawText = nextRaw;
      overrides.plainText = stripSubtitleFormatting(nextRaw);
      replacedCount += srcCount;
    }

    if (trgCount > 0 && cue.translatedText !== undefined) {
      overrides.translatedText = cue.translatedText.replace(
        new RegExp(regex.source, regex.flags),
        replaceWith
      );
      replacedCount += trgCount;
    }

    affectedCues += 1;
    return cloneCue(cue, overrides);
  });

  return {
    doc: affectedCues > 0 ? cloneDocument(doc, nextCues) : doc,
    replacedCount,
    affectedCues,
    skippedLockedCues,
    error: null,
  };
}
