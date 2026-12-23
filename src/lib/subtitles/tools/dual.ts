import type { SubtitleCue, SubtitleDocument } from "@/lib/subtitles/types";
import { cloneCue, cloneDocument } from "@/lib/subtitles/tools/sync";

export interface MergeDualSubtitlesOptions {
  toleranceMs?: number;
}

export interface MergeDualSubtitlesResult {
  doc: SubtitleDocument;
  matchedCount: number;
  unmatchedSecondaryCount: number;
}

function getMidpoint(cue: SubtitleCue): number {
  return (cue.startMs + cue.endMs) / 2;
}

/**
 * Align and attach cues from `secondaryDoc` onto `primaryDoc` (`cue.translatedText`)
 * by highest timestamp overlap, falling back to closest midpoint within `toleranceMs` (default 500ms).
 * Multiple secondary cues matching the same primary cue are combined with `\n`.
 * `matchedCount` reports the number of secondary cues matched (`matchedCount + unmatchedSecondaryCount === secondaryDoc.cues.length`).
 */
export function mergeDualSubtitles(
  primaryDoc: SubtitleDocument,
  secondaryDoc: SubtitleDocument,
  options?: MergeDualSubtitlesOptions
): MergeDualSubtitlesResult {
  const toleranceMs = Math.max(0, options?.toleranceMs ?? 500);
  const matchesByPrimaryIdx = new Map<number, SubtitleCue[]>();

  let matchedCount = 0;
  let unmatchedSecondaryCount = 0;

  for (const sec of secondaryDoc.cues) {
    const secMid = getMidpoint(sec);

    let bestOverlapIdx = -1;
    let bestOverlapMs = 0;
    let bestOverlapMidDiff = Number.POSITIVE_INFINITY;

    let closestMidIdx = -1;
    let closestMidDiff = Number.POSITIVE_INFINITY;

    for (let i = 0; i < primaryDoc.cues.length; i += 1) {
      const pri = primaryDoc.cues[i];
      const priMid = getMidpoint(pri);
      const midDiff = Math.abs(priMid - secMid);

      const overlap =
        Math.min(pri.endMs, sec.endMs) - Math.max(pri.startMs, sec.startMs);

      if (overlap > 0) {
        if (
          overlap > bestOverlapMs ||
          (overlap === bestOverlapMs && midDiff < bestOverlapMidDiff)
        ) {
          bestOverlapMs = overlap;
          bestOverlapIdx = i;
          bestOverlapMidDiff = midDiff;
        }
      }

      if (midDiff < closestMidDiff) {
        closestMidDiff = midDiff;
        closestMidIdx = i;
      }
    }

    const chosenIdx =
      bestOverlapIdx !== -1
        ? bestOverlapIdx
        : closestMidIdx !== -1 && closestMidDiff <= toleranceMs
          ? closestMidIdx
          : -1;

    if (chosenIdx !== -1) {
      const bucket = matchesByPrimaryIdx.get(chosenIdx);
      if (bucket) {
        bucket.push(sec);
      } else {
        matchesByPrimaryIdx.set(chosenIdx, [sec]);
      }
      matchedCount += 1;
    } else {
      unmatchedSecondaryCount += 1;
    }
  }

  const mergedCues = primaryDoc.cues.map((pri, idx) => {
    const matched = matchesByPrimaryIdx.get(idx);
    if (!matched || matched.length === 0) {
      return cloneCue(pri);
    }

    const combinedText = matched
      .map((sec) => (sec.rawText.trim() || sec.plainText.trim()))
      .filter((text) => text.length > 0)
      .join("\n");

    return cloneCue(pri, {
      translatedText: combinedText,
    });
  });

  return {
    doc: cloneDocument(primaryDoc, mergedCues),
    matchedCount,
    unmatchedSecondaryCount,
  };
}
