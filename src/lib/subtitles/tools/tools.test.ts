import { describe, expect, it } from "vitest";
import type { SubtitleCue, SubtitleDocument } from "@/lib/subtitles/types";
import {
  analyzeDocumentQc,
  autoRepair,
  balanceDocumentLines,
  balanceLines,
  cleanSdh,
  convertFps,
  mergeDocuments,
  mergeDualSubtitles,
  shiftTimings,
  splitDocument,
  stripDocumentFormatting,
  twoPointSync,
} from "@/lib/subtitles/tools";

function makeCue(
  index: number,
  startMs: number,
  endMs: number,
  rawText: string,
  extra?: Partial<SubtitleCue>
): SubtitleCue {
  return {
    id: `cue-${index}`,
    index,
    startMs,
    endMs,
    rawText,
    plainText: rawText
      .replace(/\{[^}\n]*\}/g, "")
      .replace(/<\/?[a-zA-Z][^>\n]*>/g, "")
      .trim(),
    ...extra,
  };
}

function makeDoc(
  cues: SubtitleCue[],
  overrides?: Partial<SubtitleDocument>
): SubtitleDocument {
  return {
    id: "doc-1",
    fileName: "episode.srt",
    sourceFormat: "srt",
    detectedEncoding: "utf-8",
    encodingConfidence: 1,
    encodingNeedsReview: false,
    cues,
    warnings: [],
    rawMetadata: {},
    ...overrides,
  };
}

describe("Timing & Sync tools", () => {
  it("shiftTimings shifts positive, clamps negative at 0 without inverting endMs, and respects index range", () => {
    const original = makeDoc([
      makeCue(1, 500, 1500, "Cue 1"),
      makeCue(2, 2000, 4000, "Cue 2"),
      makeCue(3, 5000, 7000, "Cue 3"),
    ]);
    const snapshot = structuredClone(original);

    const plus = shiftTimings(original, 1250);
    expect(plus.cues.map((c) => [c.startMs, c.endMs])).toEqual([
      [1750, 2750],
      [3250, 5250],
      [6250, 8250],
    ]);

    // Negative shift clamps cue 1 startMs to 0 and keeps endMs >= startMs
    const minus = shiftTimings(original, -2000);
    expect(minus.cues[0].startMs).toBe(0);
    expect(minus.cues[0].endMs).toBe(0);
    expect(minus.cues[1].startMs).toBe(0);
    expect(minus.cues[1].endMs).toBe(2000);
    expect(minus.cues[2].startMs).toBe(3000);
    expect(minus.cues[2].endMs).toBe(5000);

    // Partial index range only shifts cue 2
    const ranged = shiftTimings(original, 500, { startIndex: 2, endIndex: 2 });
    expect(ranged.cues[0].startMs).toBe(500);
    expect(ranged.cues[1].startMs).toBe(2500);
    expect(ranged.cues[1].endMs).toBe(4500);
    expect(ranged.cues[2].startMs).toBe(5000);

    // Immutability verified
    expect(original).toEqual(snapshot);
  });

  it("convertFps scales 23.976 -> 25 accurately and updates doc.fps", () => {
    const doc = makeDoc(
      [makeCue(1, 10000, 20000, "Line 1"), makeCue(2, 60000, 65000, "Line 2")],
      { fps: 23.976 }
    );
    const snapshot = structuredClone(doc);

    const converted = convertFps(doc, 23.976, 25);
    expect(converted.fps).toBe(25);
    expect(converted.cues[0].startMs).toBe(Math.round(10000 * (23.976 / 25)));
    expect(converted.cues[0].endMs).toBe(Math.round(20000 * (23.976 / 25)));
    expect(converted.cues[1].startMs).toBe(Math.round(60000 * (23.976 / 25)));
    expect(doc).toEqual(snapshot);
  });

  it("twoPointSync fixes combined offset and drift and throws on equal anchor points", () => {
    const doc = makeDoc([
      makeCue(1, 10000, 12000, "Start"),
      makeCue(2, 60000, 62000, "Middle"),
      makeCue(3, 110000, 112000, "End"),
    ]);

    // Anchor 1: 10s -> 12s (+2s offset), Anchor 2: 110s -> 122s (+12s = 1.1x scale)
    const synced = twoPointSync(
      doc,
      { currentMs: 10000, targetMs: 12000 },
      { currentMs: 110000, targetMs: 122000 }
    );

    expect(synced.cues[0].startMs).toBe(12000);
    expect(synced.cues[0].endMs).toBe(14200);
    expect(synced.cues[1].startMs).toBe(67000);
    expect(synced.cues[2].startMs).toBe(122000);

    expect(() =>
      twoPointSync(
        doc,
        { currentMs: 5000, targetMs: 6000 },
        { currentMs: 5000, targetMs: 7000 }
      )
    ).toThrow(/distinct anchor points/i);
  });

  it("mergeDocuments shifts part 2, concatenates cues, and renumbers 1..N", () => {
    const doc1 = makeDoc([
      makeCue(1, 1000, 3000, "Part 1 A"),
      makeCue(2, 4000, 6000, "Part 1 B"),
    ]);
    const doc2 = makeDoc([
      makeCue(1, 500, 2000, "Part 2 A"),
      makeCue(2, 3000, 5000, "Part 2 B"),
    ]);

    const merged = mergeDocuments(doc1, doc2, 10000);
    expect(merged.cues).toHaveLength(4);
    expect(merged.cues.map((c) => c.index)).toEqual([1, 2, 3, 4]);
    expect(merged.cues[2].startMs).toBe(10500);
    expect(merged.cues[2].endMs).toBe(12000);
    expect(merged.cues[3].startMs).toBe(13000);
    expect(merged.cues[3].endMs).toBe(15000);
    expect(new Set(merged.cues.map((c) => c.id)).size).toBe(4);
  });

  it("splitDocument splits around splitAtMs and optionally resets part 2 to zero", () => {
    const doc = makeDoc([
      makeCue(1, 1000, 3000, "Before 1"),
      makeCue(2, 8000, 9500, "Before 2"),
      makeCue(3, 10000, 12000, "After 1"),
      makeCue(4, 15000, 18000, "After 2"),
    ]);

    const { part1, part2 } = splitDocument(doc, 10000, {
      resetPart2ToZero: true,
    });
    expect(part1.cues).toHaveLength(2);
    expect(part2.cues).toHaveLength(2);
    expect(part1.cues.map((c) => c.index)).toEqual([1, 2]);
    expect(part2.cues.map((c) => c.index)).toEqual([1, 2]);
    expect(part2.cues[0].startMs).toBe(0);
    expect(part2.cues[0].endMs).toBe(2000);
    expect(part2.cues[1].startMs).toBe(5000);
    expect(part2.cues[1].endMs).toBe(8000);

    const noReset = splitDocument(doc, 10000, { resetPart2ToZero: false });
    expect(noReset.part2.cues[0].startMs).toBe(10000);
  });
});

describe("Auto-Repair & Line Balancing", () => {
  it("autoRepair sorts out-of-order cues, removes empty/duplicates, fixes reversed timings, and clamps overlaps", () => {
    const messy = makeDoc([
      makeCue(1, 5000, 4000, "Reversed timing"),
      makeCue(2, 1000, 3500, "First cue overlapping second"),
      makeCue(3, 1000, 3500, "First cue overlapping second"), // exact duplicate
      makeCue(4, 2500, 2500, "   "), // empty cue
      makeCue(5, 3000, 4800, "Second cue"),
    ]);
    const snapshot = structuredClone(messy);

    const { doc, stats } = autoRepair(messy, {
      minGapMs: 50,
      minDurationMs: 1200,
    });

    expect(stats.reordered).toBe(true);
    expect(stats.removedEmpty).toBe(1);
    expect(stats.removedDuplicates).toBe(1);
    expect(stats.fixedReversed).toBe(1);
    expect(stats.clampedOverlaps).toBe(1);

    expect(doc.cues).toHaveLength(3);
    expect(doc.cues.map((c) => c.index)).toEqual([1, 2, 3]);
    // Cue 1 was [1000, 3500], overlapped Cue 2 [3000, 4800] -> clamped to 3000 - 50 = 2950
    expect(doc.cues[0].startMs).toBe(1000);
    expect(doc.cues[0].endMs).toBe(2950);
    // Cue 2 unchanged
    expect(doc.cues[1].startMs).toBe(3000);
    expect(doc.cues[1].endMs).toBe(4800);
    // Cue 3 was reversed [5000, 4000] -> fixed to [5000, 6200]
    expect(doc.cues[2].startMs).toBe(5000);
    expect(doc.cues[2].endMs).toBe(6200);

    // Immutability verified
    expect(messy).toEqual(snapshot);
  });

  it("balanceLines wraps long single-line cues into balanced 2-line breaks at word boundaries", () => {
    const short = "Short line under limit.";
    expect(balanceLines(short, 42)).toBe(short);

    const long =
      "This is a fairly long subtitle line that definitely exceeds forty-two characters.";
    const balanced = balanceLines(long, 42);
    const lines = balanced.split("\n");
    expect(lines).toHaveLength(2);
    expect(lines[0].length).toBeLessThanOrEqual(42);
    expect(lines[1].length).toBeLessThanOrEqual(42);
    expect(Math.abs(lines[0].length - lines[1].length)).toBeLessThanOrEqual(12);
    expect(lines.join(" ")).toBe(long);

    // Balance document target + source
    const doc = makeDoc([
      makeCue(1, 0, 4000, long, { translatedText: long }),
    ]);
    const balancedDoc = balanceDocumentLines(doc, 42, "both");
    expect(balancedDoc.cues[0].rawText.split("\n")).toHaveLength(2);
    expect(balancedDoc.cues[0].translatedText?.split("\n")).toHaveLength(2);
  });
});

describe("SDH Cleaner & Tag Stripper", () => {
  it("cleanSdh removes brackets, parens, music cues, uppercase speaker labels, and drops empty cues", () => {
    const sdhDoc = makeDoc([
      makeCue(1, 1000, 2500, "[door slams]"),
      makeCue(2, 3000, 5000, "(sighs) ALICE: Hello there!"),
      makeCue(3, 5500, 7500, "♪ soft jazz music playing ♪"),
      makeCue(4, 8000, 10000, "DR. SMITH: Wait [gasps] for me."),
      makeCue(5, 11000, 13000, "Regular dialogue line."),
    ]);
    const snapshot = structuredClone(sdhDoc);

    const result = cleanSdh(sdhDoc, {
      removeBrackets: true,
      removeParens: true,
      removeMusic: true,
      removeSpeakerLabels: true,
      dropEmptyCues: true,
    });

    expect(result.affectedCues).toBe(4);
    expect(result.removedCues).toBe(2);
    expect(result.doc.cues).toHaveLength(3);
    expect(result.doc.cues.map((c) => c.index)).toEqual([1, 2, 3]);
    expect(result.doc.cues[0].plainText).toBe("Hello there!");
    expect(result.doc.cues[1].plainText).toBe("Wait for me.");
    expect(result.doc.cues[2].plainText).toBe("Regular dialogue line.");

    expect(sdhDoc).toEqual(snapshot);
  });

  it("stripDocumentFormatting removes HTML and ASS override tags cleanly without mutating input", () => {
    const doc = makeDoc([
      makeCue(1, 1000, 3000, "{\\an8}<i>Hello</i> <b>world</b>", {
        translatedText: "{\\i1}<font color=\"#fff\">Hola</font>{\\i0}",
      }),
    ]);
    const snapshot = structuredClone(doc);

    const stripped = stripDocumentFormatting(doc, "both");
    expect(stripped.cues[0].rawText).toBe("Hello world");
    expect(stripped.cues[0].plainText).toBe("Hello world");
    expect(stripped.cues[0].translatedText).toBe("Hola");
    expect(doc).toEqual(snapshot);
  });
});

describe("Dual-Subtitle Merger", () => {
  it("matches exact timestamps, offsets within tolerance, and combines multiple secondary cues inside one primary cue", () => {
    const primary = makeDoc([
      makeCue(1, 1000, 3000, "Exact match"),
      makeCue(2, 5000, 7000, "Slight offset match"),
      makeCue(3, 10000, 16000, "Long primary cue"),
    ]);

    const secondary = makeDoc([
      makeCue(1, 1000, 3000, "Coincidencia exacta"),
      // No direct overlap with cue 2 (5000..7000, mid=6000), wait: 7100..7300 has mid=7200 (diff 1200 -> unmatched),
      // while 4800..5000 has mid=4900 -> let's test pure midpoint tolerance within 500ms:
      // Primary cue 2 is 5000..7000 (mid 6000). A short non-overlapping cue right next to a short primary, or shifted:
      // Let's test a slightly offset cue with overlap AND a non-overlapping cue within toleranceMs!
      makeCue(2, 5300, 7300, "Coincidencia desplazada"),
      makeCue(3, 10200, 12500, "Primera parte"),
      makeCue(4, 13000, 15800, "Segunda parte"),
      makeCue(5, 30000, 32000, "Orphan secondary cue"),
    ]);
    const snapshot = structuredClone(primary);

    const merged = mergeDualSubtitles(primary, secondary, { toleranceMs: 500 });
    expect(merged.matchedCount).toBe(4);
    expect(merged.unmatchedSecondaryCount).toBe(1);
    expect(merged.doc.cues[0].translatedText).toBe("Coincidencia exacta");
    expect(merged.doc.cues[1].translatedText).toBe("Coincidencia desplazada");
    expect(merged.doc.cues[2].translatedText).toBe(
      "Primera parte\nSegunda parte"
    );
    expect(primary).toEqual(snapshot);
  });

  it("matches non-overlapping secondary cues via closest midpoint within toleranceMs", () => {
    const primary = makeDoc([makeCue(1, 1000, 1200, "Brief")]);
    const secondary = makeDoc([
      makeCue(1, 1300, 1500, "Breve"), // mid 1400 vs 1100 -> diff 300ms <= 500ms
      makeCue(2, 2500, 2700, "Far away"), // diff 1500ms > 500ms
    ]);

    const merged = mergeDualSubtitles(primary, secondary, { toleranceMs: 500 });
    expect(merged.matchedCount).toBe(1);
    expect(merged.unmatchedSecondaryCount).toBe(1);
    expect(merged.doc.cues[0].translatedText).toBe("Breve");
  });
});

describe("Quality Control (QC) Analyzer", () => {
  it("flags high CPS, too-long lines, too-many-lines, overlaps, invalid timing, missing translations, and tag mismatches", () => {
    const doc = makeDoc([
      // High CPS (30 chars in 1s = 30 cps > 20) + overlap with cue 2
      makeCue(1, 1000, 2000, "This cue is way too fast here!", {
        translatedText: "Esta línea es demasiado rápida aquí!",
      }),
      // Too long (>42 chars) + tag mismatch (source has <i>, target has no tags)
      makeCue(
        2,
        1800,
        6000,
        "<i>This single line is definitely longer than forty-two characters!</i>",
        {
          translatedText:
            "Esta sola línea definitivamente supera los cuarenta y dos caracteres!",
        }
      ),
      // Too many lines (3 lines) + missing translation
      makeCue(3, 7000, 10000, "Line 1\nLine 2\nLine 3"),
      // Invalid timing (endMs <= startMs)
      makeCue(4, 12000, 11000, "Broken timing", {
        translatedText: "Tiempo roto",
      }),
    ]);

    const sourceQc = analyzeDocumentQc(doc, {
      maxCps: 20,
      maxCharsPerLine: 42,
      maxLines: 2,
      checkTarget: false,
    });

    expect(sourceQc.totalCues).toBe(4);
    expect(sourceQc.highCpsCount).toBe(1);
    expect(sourceQc.overlapCount).toBe(1);
    expect(sourceQc.tooLongCount).toBe(1);
    expect(sourceQc.tooManyLinesCount).toBe(1);
    expect(sourceQc.invalidTimingCount).toBe(1);
    expect(sourceQc.tagMismatchCount).toBe(1);
    expect(sourceQc.missingTranslationCount).toBe(0);

    expect(sourceQc.byCueId["cue-1"].issues).toContain("high-cps");
    expect(sourceQc.byCueId["cue-1"].issues).toContain("overlap");
    expect(sourceQc.byCueId["cue-1"].cps).toBe(30);

    expect(sourceQc.byCueId["cue-2"].issues).toContain("too-long");
    expect(sourceQc.byCueId["cue-2"].issues).toContain("tag-mismatch");

    expect(sourceQc.byCueId["cue-3"].issues).toContain("too-many-lines");
    expect(sourceQc.byCueId["cue-3"].lineCount).toBe(3);

    expect(sourceQc.byCueId["cue-4"].issues).toContain("invalid-timing");

    // With checkTarget: true, cue-3 must also flag empty-translation
    const targetQc = analyzeDocumentQc(doc, {
      maxCps: 20,
      maxCharsPerLine: 42,
      maxLines: 2,
      checkTarget: true,
    });
    expect(targetQc.missingTranslationCount).toBe(1);
    expect(targetQc.byCueId["cue-3"].issues).toContain("empty-translation");
    expect(targetQc.byCueId["cue-2"].issues).toContain("tag-mismatch");
  });
});
