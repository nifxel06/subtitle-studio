import { describe, expect, it } from "vitest";
import { parseAss, parseSrt, parseVtt } from "@/lib/subtitles/parsers";
import {
  cssHexToAssColor,
  isBilingualFormatSupported,
  serializeSubtitle,
} from "@/lib/subtitles/serializers";
import type { SubtitleCue, SubtitleDocument } from "@/lib/subtitles/types";

function makeCue(
  index: number,
  startMs: number,
  endMs: number,
  rawText: string,
  translatedText?: string
): SubtitleCue {
  return {
    id: `cue-${index}`,
    index,
    startMs,
    endMs,
    rawText,
    plainText: rawText.replace(/\{[^}]*\}/g, "").replace(/<[^>]*>/g, ""),
    translatedText,
  };
}

function makeDoc(
  cues: SubtitleCue[],
  overrides?: Partial<SubtitleDocument>
): SubtitleDocument {
  return {
    id: "doc-bilingual",
    fileName: "episode01.srt",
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

describe("v1.0.6 Bilingual / Dual-Language Export", () => {
  it("reports format eligibility cleanly for SRT, VTT, and ASS only", () => {
    expect(isBilingualFormatSupported("srt")).toBe(true);
    expect(isBilingualFormatSupported("vtt")).toBe(true);
    expect(isBilingualFormatSupported("ass")).toBe(true);
    expect(isBilingualFormatSupported("ttml")).toBe(false);
    expect(isBilingualFormatSupported("sbv")).toBe(false);
    expect(isBilingualFormatSupported("txt")).toBe(false);
    expect(isBilingualFormatSupported("json")).toBe(false);
  });

  it("converts CSS hex colors accurately to ASS &HAABBGGRR BGR format", () => {
    expect(cssHexToAssColor("#FFE082")).toBe("&H0082E0FF");
    expect(cssHexToAssColor("#FF0000")).toBe("&H000000FF");
    expect(cssHexToAssColor("#0000FF")).toBe("&H00FF0000");
    expect(cssHexToAssColor("#38BDF8")).toBe("&H00F8BD38");
    expect(cssHexToAssColor("#f80")).toBe("&H000088FF");
    expect(cssHexToAssColor("not-a-color")).toBe("&H0082E0FF");
  });

  it("serializes bilingual SRT in both line orders with multiline preservation and clean fallbacks", () => {
    const doc = makeDoc([
      // Normal multiline cue
      makeCue(1, 1000, 3500, "Line A\nLine B", "Baris A\nBaris B"),
      // Untranslated cue (whitespace-only target) -> emit source only, no dangling blank line
      makeCue(2, 4000, 6000, "Untranslated line", "   "),
      // Empty source cue -> emit target only
      makeCue(3, 6500, 8000, "   ", "Target only line"),
      // Identical trimmed source & target -> deduplicated (emitted once)
      makeCue(4, 8500, 10000, "  OK! ", "OK!"),
    ]);

    const targetTop = serializeSubtitle(doc, {
      format: "srt",
      bilingual: { enabled: true, lineOrder: "target-top" },
    });
    const parsedTargetTop = parseSrt(targetTop.content);
    expect(parsedTargetTop.cues).toHaveLength(4);
    expect(parsedTargetTop.cues[0].startMs).toBe(1000);
    expect(parsedTargetTop.cues[0].endMs).toBe(3500);
    expect(parsedTargetTop.cues[0].rawText).toBe(
      "Baris A\nBaris B\nLine A\nLine B"
    );
    expect(parsedTargetTop.cues[1].rawText).toBe("Untranslated line");
    expect(parsedTargetTop.cues[2].rawText).toBe("Target only line");
    expect(parsedTargetTop.cues[3].rawText).toBe("OK!");

    const sourceTop = serializeSubtitle(doc, {
      format: "srt",
      bilingual: { enabled: true, lineOrder: "source-top" },
    });
    const parsedSourceTop = parseSrt(sourceTop.content);
    expect(parsedSourceTop.cues[0].rawText).toBe(
      "Line A\nLine B\nBaris A\nBaris B"
    );
    expect(parsedSourceTop.cues[1].rawText).toBe("Untranslated line");
    expect(parsedSourceTop.cues[2].rawText).toBe("Target only line");
    expect(parsedSourceTop.cues[3].rawText).toBe("OK!");
  });

  it("serializes bilingual WebVTT in both line orders with identical fallback rules", () => {
    const doc = makeDoc([
      makeCue(1, 500, 2500, "Good morning", "Selamat pagi"),
      makeCue(2, 3000, 5000, "No translation yet"),
      makeCue(3, 5500, 7000, "Tokyo", "Tokyo"),
    ]);

    const vttTargetTop = serializeSubtitle(doc, {
      format: "vtt",
      bilingual: { enabled: true, lineOrder: "target-top" },
    });
    const parsed = parseVtt(vttTargetTop.content);
    expect(parsed.cues).toHaveLength(3);
    expect(parsed.cues[0].startMs).toBe(500);
    expect(parsed.cues[0].endMs).toBe(2500);
    expect(parsed.cues[0].rawText).toBe("Selamat pagi\nGood morning");
    expect(parsed.cues[1].rawText).toBe("No translation yet");
    expect(parsed.cues[2].rawText).toBe("Tokyo");

    const vttSourceTop = serializeSubtitle(doc, {
      format: "vtt",
      bilingual: { enabled: true, lineOrder: "source-top" },
    });
    expect(parseVtt(vttSourceTop.content).cues[0].rawText).toBe(
      "Good morning\nSelamat pagi"
    );
  });

  it("serializes styled bilingual ASS in stacked-bottom mode with libass bottom-up Dialogue ordering and BGR colors", () => {
    const doc = makeDoc([
      makeCue(1, 1000, 3500, "Original line", "Translated line"),
      makeCue(2, 4000, 6000, "Only original"),
      makeCue(3, 6500, 8000, "Same", "Same"),
    ]);

    // target-top + stacked-bottom:
    // Both styles Alignment=2; Secondary (Source) emitted FIRST [bottom], Default (Target) emitted SECOND [top].
    const targetTopAss = serializeSubtitle(doc, {
      format: "ass",
      assStylePreset: "clean-netflix", // Primary 48px
      bilingual: {
        enabled: true,
        lineOrder: "target-top",
        ass: {
          layout: "stacked-bottom",
          secondarySizeScale: 0.75, // 48 * 0.75 = 36px
          secondaryColorHex: "#38BDF8", // BGR -> &H00F8BD38
        },
      },
    });

    // Check dual [V4+ Styles] with Alignment=2 for both, 36px Secondary, and BGR color
    expect(targetTopAss.content).toMatch(
      /Style: Default,Arial,48,&H00FFFFFF,.*,2,80,80,54,1/
    );
    expect(targetTopAss.content).toMatch(
      /Style: Secondary,Arial,36,&H00F8BD38,.*,2,80,80,54,1/
    );

    const dialogueLines = targetTopAss.content
      .split("\n")
      .filter((l) => l.startsWith("Dialogue:"));
    // Cue 1 -> 2 Dialogue lines; Cue 2 (untranslated) -> 1; Cue 3 (identical) -> 1 => total 4
    expect(dialogueLines).toHaveLength(4);
    expect(dialogueLines[0]).toBe(
      "Dialogue: 0,0:00:01.00,0:00:03.50,Secondary,,0,0,0,,Original line"
    );
    expect(dialogueLines[1]).toBe(
      "Dialogue: 0,0:00:01.00,0:00:03.50,Default,,0,0,0,,Translated line"
    );
    expect(dialogueLines[2]).toBe(
      "Dialogue: 0,0:00:04.00,0:00:06.00,Default,,0,0,0,,Only original"
    );
    expect(dialogueLines[3]).toBe(
      "Dialogue: 0,0:00:06.50,0:00:08.00,Default,,0,0,0,,Same"
    );

    // source-top + stacked-bottom:
    // Default (Target) emitted FIRST [bottom], Secondary (Source) emitted SECOND [top].
    const sourceTopAss = serializeSubtitle(doc, {
      format: "ass",
      bilingual: {
        enabled: true,
        lineOrder: "source-top",
        ass: {
          layout: "stacked-bottom",
          secondarySizeScale: 0.8,
          secondaryColorHex: "#FFE082", // BGR -> &H0082E0FF
        },
      },
    });
    expect(sourceTopAss.content).toMatch(
      /Style: Secondary,Arial,42,&H0082E0FF,.*,2,40,40,40,1/
    );
    const sourceTopDialogues = sourceTopAss.content
      .split("\n")
      .filter((l) => l.startsWith("Dialogue:"));
    expect(sourceTopDialogues[0]).toBe(
      "Dialogue: 0,0:00:01.00,0:00:03.50,Default,,0,0,0,,Translated line"
    );
    expect(sourceTopDialogues[1]).toBe(
      "Dialogue: 0,0:00:01.00,0:00:03.50,Secondary,,0,0,0,,Original line"
    );
  });

  it("serializes styled bilingual ASS in split-top-bottom mode with Alignment=8 top and Alignment=2 bottom", () => {
    const doc = makeDoc([
      makeCue(1, 1000, 3000, "Original text", "Translated text"),
    ]);

    const splitTargetTop = serializeSubtitle(doc, {
      format: "ass",
      bilingual: {
        enabled: true,
        lineOrder: "target-top",
        ass: {
          layout: "split-top-bottom",
          secondarySizeScale: 0.8,
          secondaryColorHex: "#FFE082",
        },
      },
    });
    // Target on top => Default uses Alignment=8, Secondary (Source) uses Alignment=2
    expect(splitTargetTop.content).toMatch(/Style: Default,Arial,52,.*,8,\d+,\d+,\d+,1/);
    expect(splitTargetTop.content).toMatch(
      /Style: Secondary,Arial,42,&H0082E0FF,.*,2,\d+,\d+,\d+,1/
    );

    const splitSourceTop = serializeSubtitle(doc, {
      format: "ass",
      bilingual: {
        enabled: true,
        lineOrder: "source-top",
        ass: {
          layout: "split-top-bottom",
          secondarySizeScale: 0.8,
          secondaryColorHex: "#FFE082",
        },
      },
    });
    // Source on top => Secondary uses Alignment=8, Default (Target) uses Alignment=2
    expect(splitSourceTop.content).toMatch(/Style: Default,Arial,52,.*,2,\d+,\d+,\d+,1/);
    expect(splitSourceTop.content).toMatch(
      /Style: Secondary,Arial,42,&H0082E0FF,.*,8,\d+,\d+,\d+,1/
    );
  });

  it("applies RTL/BiDi marks independently per track without corrupting Latin tracks or ASS override tags", () => {
    const doc = makeDoc(
      [
        makeCue(
          1,
          1000,
          4000,
          "Welcome to Tokyo 2026",
          "{\\an8}مرحبا بكم في 2026"
        ),
      ],
      { sourceFormat: "ass" }
    );

    // ASS export preserves {\an8} and puts RLM only on the Arabic track, leaving English untouched
    const assOut = serializeSubtitle(doc, {
      format: "ass",
      bidiMode: "auto-rtl-marks",
      bilingual: {
        enabled: true,
        lineOrder: "target-top",
        ass: { layout: "stacked-bottom" },
      },
    });
    const reparsedAss = parseAss(assOut.content);
    expect(reparsedAss.cues).toHaveLength(2);
    // 1st Dialogue: Secondary (Latin source) -> zero RLM
    expect(reparsedAss.cues[0].rawText).toBe("Welcome to Tokyo 2026");
    expect(reparsedAss.cues[0].rawText.includes("\u200F")).toBe(false);
    // 2nd Dialogue: Default (RTL target with ASS override tag) -> {\an8} preserved + RLM inserted right after
    expect(reparsedAss.cues[1].rawText).toBe("{\\an8}\u200Fمرحبا بكم في 2026");

    // SRT export strips ASS override tags, keeps RLM strictly on Arabic line, zero RLM on English line
    const srtOut = serializeSubtitle(doc, {
      format: "srt",
      bidiMode: "auto-rtl-marks",
      bilingual: {
        enabled: true,
        lineOrder: "target-top",
      },
    });
    const reparsedSrt = parseSrt(srtOut.content);
    expect(reparsedSrt.cues).toHaveLength(1);
    const [topLine, bottomLine] = reparsedSrt.cues[0].rawText.split("\n");
    expect(topLine).toBe("\u200Fمرحبا بكم في 2026");
    expect(bottomLine).toBe("Welcome to Tokyo 2026");
    expect(bottomLine.includes("\u200F")).toBe(false);
  });
});
