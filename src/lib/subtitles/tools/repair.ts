import type { SubtitleCue, SubtitleDocument } from "@/lib/subtitles/types";
import { stripSubtitleFormatting } from "@/lib/subtitles/utils";
import { cloneCue, cloneDocument } from "@/lib/subtitles/tools/sync";

export interface AutoRepairOptions {
  minGapMs?: number;
  minDurationMs?: number;
  removeEmpty?: boolean;
  dedupeExact?: boolean;
}

export interface AutoRepairStats {
  removedEmpty: number;
  removedDuplicates: number;
  fixedReversed: number;
  clampedOverlaps: number;
  reordered: boolean;
}

/**
 * Repair common subtitle defects: out-of-order cues, empty cues, exact consecutive duplicates,
 * reversed/zero durations, overlapping cues, and broken index numbering.
 */
export function autoRepair(
  doc: SubtitleDocument,
  options?: AutoRepairOptions
): { doc: SubtitleDocument; stats: AutoRepairStats } {
  const minGapMs = Math.max(0, options?.minGapMs ?? 40);
  const minDurationMs = Math.max(1, options?.minDurationMs ?? 1000);
  const removeEmpty = options?.removeEmpty ?? true;
  const dedupeExact = options?.dedupeExact ?? true;

  const indexed = doc.cues.map((cue, origIdx) => ({
    cue: cloneCue(cue),
    origIdx,
  }));

  indexed.sort((a, b) => a.cue.startMs - b.cue.startMs || a.origIdx - b.origIdx);
  const reordered = indexed.some((item, i) => item.origIdx !== i);

  let removedEmpty = 0;
  let removedDuplicates = 0;
  let fixedReversed = 0;
  let clampedOverlaps = 0;

  const kept: SubtitleCue[] = [];

  for (const { cue } of indexed) {
    const visibleText = stripSubtitleFormatting(cue.rawText).trim();
    if (removeEmpty && visibleText === "" && cue.plainText.trim() === "") {
      removedEmpty += 1;
      continue;
    }

    if (dedupeExact && kept.length > 0) {
      const prev = kept[kept.length - 1];
      if (
        prev.startMs === cue.startMs &&
        prev.endMs === cue.endMs &&
        prev.plainText.trim() === cue.plainText.trim()
      ) {
        removedDuplicates += 1;
        continue;
      }
    }

    let startMs = cue.startMs;
    let endMs = cue.endMs;

    if (startMs < 0) {
      startMs = 0;
    }

    if (endMs <= startMs) {
      endMs = startMs + minDurationMs;
      fixedReversed += 1;
    }

    kept.push(cloneCue(cue, { startMs, endMs }));
  }

  // Clamp overlapping cues
  for (let i = 0; i < kept.length - 1; i += 1) {
    const prev = kept[i];
    const next = kept[i + 1];
    if (prev.endMs > next.startMs) {
      const clampedEnd = Math.max(prev.startMs + 1, next.startMs - minGapMs);
      kept[i] = cloneCue(prev, { endMs: clampedEnd });
      clampedOverlaps += 1;
    }
  }

  const renumbered = kept.map((cue, idx) =>
    cloneCue(cue, { index: idx + 1 })
  );

  return {
    doc: cloneDocument(doc, renumbered),
    stats: {
      removedEmpty,
      removedDuplicates,
      fixedReversed,
      clampedOverlaps,
      reordered,
    },
  };
}

/**
 * Split a string into word tokens while keeping HTML (`<...>`) and ASS (`{...}`) tags intact.
 */
function tokenizeWordsPreservingTags(line: string): string[] {
  const tokens: string[] = [];
  let current = "";
  let inAngle = false;
  let inBrace = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === "<" && !inBrace) {
      inAngle = true;
      current += ch;
    } else if (ch === ">" && inAngle) {
      inAngle = false;
      current += ch;
    } else if (ch === "{" && !inAngle) {
      inBrace = true;
      current += ch;
    } else if (ch === "}" && inBrace) {
      inBrace = false;
      current += ch;
    } else if (/\s/.test(ch) && !inAngle && !inBrace) {
      if (current.length > 0) {
        tokens.push(current);
        current = "";
      }
    } else {
      current += ch;
    }
  }

  if (current.length > 0) {
    tokens.push(current);
  }

  return tokens;
}

function visibleLength(text: string): number {
  return stripSubtitleFormatting(text).length;
}

const WEAK_LINE_END_WORDS = new Set([
  "a",
  "an",
  "the",
  "of",
  "in",
  "on",
  "to",
  "for",
  "with",
  "and",
  "or",
  "di",
  "ke",
  "yang",
  "dan",
]);

function isWeakLineEndWord(rawWord: string): boolean {
  const cleaned = stripSubtitleFormatting(rawWord)
    .toLowerCase()
    .replace(/^["'([{\-–—]+/, "")
    .replace(/["')\]}]+$/, "");
  return WEAK_LINE_END_WORDS.has(cleaned);
}

function wrapSingleBlock(text: string, maxCharsPerLine: number): string {
  const cleaned = text.replace(/[ \t]+/g, " ").trim();
  if (visibleLength(cleaned) <= maxCharsPerLine) {
    return cleaned;
  }

  const words = tokenizeWordsPreservingTags(cleaned);
  if (words.length <= 1) {
    return cleaned;
  }

  const totalVisible = visibleLength(cleaned);

  // For lines that fit cleanly into 2 balanced lines (the standard subtitle case),
  // avoid breaking right after articles/prepositions/conjunctions and prefer
  // slightly bottom-heavy pyramid lines when lengths are close.
  if (totalVisible <= maxCharsPerLine * 2) {
    let bestSplit = -1;
    let bestScore = Number.POSITIVE_INFINITY;

    for (let k = 1; k < words.length; k += 1) {
      const left = words.slice(0, k).join(" ");
      const right = words.slice(k).join(" ");
      const leftLen = visibleLength(left);
      const rightLen = visibleLength(right);
      const overflowPenalty =
        (leftLen > maxCharsPerLine ? (leftLen - maxCharsPerLine) * 100 : 0) +
        (rightLen > maxCharsPerLine ? (rightLen - maxCharsPerLine) * 100 : 0);
      const balanceDiff = Math.abs(leftLen - rightLen);
      const endsWithPunct = /[,.;:?!—–…]$/.test(
        stripSubtitleFormatting(words[k - 1])
      );
      const punctBonus = endsWithPunct ? -4 : 0;
      const weakWordPenalty = isWeakLineEndWord(words[k - 1]) ? 14 : 0;
      // Prefer bottom-heavy pyramid (top line slightly shorter than or equal to bottom line)
      const pyramidBias = leftLen <= rightLen ? -2 : 2;
      const score =
        overflowPenalty +
        balanceDiff +
        punctBonus +
        weakWordPenalty +
        pyramidBias;

      if (score < bestScore) {
        bestScore = score;
        bestSplit = k;
      }
    }

    if (bestSplit > 0) {
      return `${words.slice(0, bestSplit).join(" ")}\n${words.slice(bestSplit).join(" ")}`;
    }
  }

  // Fallback for very long cues (> 2 * maxCharsPerLine): wrap greedily at balanced target width
  const lineCount = Math.ceil(totalVisible / maxCharsPerLine);
  const targetWidth = Math.min(maxCharsPerLine, Math.ceil(totalVisible / lineCount));
  const lines: string[] = [];
  let currentLine = words[0];

  for (let i = 1; i < words.length; i += 1) {
    const candidate = `${currentLine} ${words[i]}`;
    const candidateLen = visibleLength(candidate);
    if (
      candidateLen <= maxCharsPerLine &&
      (visibleLength(currentLine) < targetWidth || lines.length === lineCount - 1)
    ) {
      currentLine = candidate;
    } else if (candidateLen <= maxCharsPerLine && lines.length >= lineCount - 1) {
      currentLine = candidate;
    } else {
      lines.push(currentLine);
      currentLine = words[i];
    }
  }
  lines.push(currentLine);

  return lines.join("\n");
}

/**
 * Wrap long cues into linguistically clean, balanced 2-line pyramid breaks at word boundaries
 * when exceeding `maxCharsPerLine` (default 42).
 */
export function balanceLines(text: string, maxCharsPerLine = 42): string {
  const limit = Math.max(1, Math.floor(maxCharsPerLine));
  const normalized = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
  if (!normalized) return "";

  const existingLines = normalized.split("\n").map((l) => l.trim());
  const allWithinLimit = existingLines.every((l) => visibleLength(l) <= limit);
  if (allWithinLimit) {
    return existingLines.join("\n");
  }

  // Preserve multi-speaker dash dialogue turns independently
  const isSpeakerDialogue =
    existingLines.length > 1 && existingLines.some((l) => /^[-–—]\s/.test(l));
  if (isSpeakerDialogue) {
    return existingLines
      .map((line) => wrapSingleBlock(line, limit))
      .join("\n");
  }

  // Re-flow non-dialogue text into balanced lines
  const flattened = existingLines.filter(Boolean).join(" ");
  return wrapSingleBlock(flattened, limit);
}

/**
 * Explicit alias for linguistic balanced line wrapping.
 */
export const balanceLinesLinguistic = balanceLines;

/**
 * Balance line lengths across a SubtitleDocument for source, target, or both tracks.
 */
export function balanceDocumentLines(
  doc: SubtitleDocument,
  maxCharsPerLine = 42,
  target: "source" | "target" | "both" = "source"
): SubtitleDocument {
  const applySource = target === "source" || target === "both";
  const applyTarget = target === "target" || target === "both";

  const cues = doc.cues.map((cue) => {
    const overrides: Partial<SubtitleCue> = {};

    if (applySource) {
      const balancedRaw = balanceLines(cue.rawText, maxCharsPerLine);
      overrides.rawText = balancedRaw;
      overrides.plainText = stripSubtitleFormatting(balancedRaw);
    }

    if (applyTarget && cue.translatedText !== undefined) {
      overrides.translatedText = balanceLines(cue.translatedText, maxCharsPerLine);
    }

    return cloneCue(cue, overrides);
  });

  return cloneDocument(doc, cues);
}

const URL_SEGMENT_RE = /(?:https?:\/\/|www\.)\S+/gi;

/**
 * Convert ASCII three-dot ellipses (`...`) to single Unicode ellipsis (`…`, U+2026)
 * without mangling URLs or numeric decimals/ranges.
 */
export function normalizeEllipsis(text: string): string {
  if (!text.includes("...")) return text;

  const protectedUrls: string[] = [];
  const withUrlTokens = text.replace(URL_SEGMENT_RE, (match) => {
    const idx = protectedUrls.length;
    protectedUrls.push(match);
    return `\uE000URL${idx}\uE001`;
  });

  const normalized = withUrlTokens.replace(/(?<![\d.])\.{3}(?![\d.])/g, "\u2026");

  return normalized.replace(/\uE000URL(\d+)\uE001/g, (_m, idxStr: string) => {
    const idx = Number.parseInt(idxStr, 10);
    return protectedUrls[idx] ?? "";
  });
}

/**
 * Normalize three-dot ellipses to `…` across source, target, or both tracks of a document.
 */
export function normalizeDocumentEllipsis(
  doc: SubtitleDocument,
  target: "source" | "target" | "both" = "both"
): SubtitleDocument {
  const applySource = target === "source" || target === "both";
  const applyTarget = target === "target" || target === "both";

  const cues = doc.cues.map((cue) => {
    const overrides: Partial<SubtitleCue> = {};

    if (applySource) {
      const nextRaw = normalizeEllipsis(cue.rawText);
      overrides.rawText = nextRaw;
      overrides.plainText = stripSubtitleFormatting(nextRaw);
    }

    if (applyTarget && cue.translatedText !== undefined) {
      overrides.translatedText = normalizeEllipsis(cue.translatedText);
    }

    return cloneCue(cue, overrides);
  });

  return cloneDocument(doc, cues);
}
