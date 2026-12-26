import JSZip from "jszip";
import { describe, expect, it, vi } from "vitest";
import {
  convertFps,
  mergeDualSubtitles,
  parseSubtitleBytes,
  shiftTimings,
  twoPointSync,
  type SubtitleDocument,
} from "@subtitle-studio/core/subtitles";
import {
  buildZipArchiveBytes,
  convertDocumentsBatch,
  parseTimeOrMsInput,
  replaceSubtitleExtension,
  runRepairAndWrapPipeline,
  runSdhCleanerPipeline,
} from "./convertArchive";
import { saveBinaryFile } from "./nativeFs";

function makeDocFromSrt(srt: string, fileName = "episode01.srt"): SubtitleDocument {
  return parseSubtitleBytes(new TextEncoder().encode(srt), fileName);
}

const SAMPLE_SRT = [
  "1",
  "00:00:01,000 --> 00:00:03,500",
  "<i>[DOOR SLAMS]</i> JOHN: Hello world...",
  "",
  "2",
  "00:00:04,000 --> 00:00:07,000",
  "♪ Singing a song ♪",
  "",
  "3",
  "00:00:08,000 --> 00:00:12,000",
  "This is a very long subtitle line that should wrap cleanly onto two balanced lines for readability.",
  "",
].join("\n");

describe("Native Convert & ZIP Archive helpers", () => {
  it("converts SRT batches to VTT, ASS, and MicroDVD SUB with FPS, tag stripping, CRLF, and UTF-8 BOM", () => {
    const doc = makeDocFromSrt(SAMPLE_SRT, "movie.srt");

    const vttBatch = convertDocumentsBatch([doc], {
      format: "vtt",
      stripFormatting: true,
      lineEnding: "\r\n",
      includeBom: true,
    });
    expect(vttBatch).toHaveLength(1);
    expect(vttBatch[0].outputName).toBe("movie.vtt");
    expect(vttBatch[0].serialized.content.startsWith("\uFEFFWEBVTT\r\n")).toBe(true);
    expect(vttBatch[0].serialized.content).not.toContain("<i>");
    expect(vttBatch[0].serialized.content).toContain("\r\n");

    const assBatch = convertDocumentsBatch([doc], {
      format: "ass",
      stripFormatting: false,
      lineEnding: "\n",
      includeBom: false,
    });
    expect(assBatch[0].outputName).toBe("movie.ass");
    expect(assBatch[0].serialized.content).toContain("[Script Info]");
    expect(assBatch[0].serialized.content).toContain("Dialogue:");

    const subBatch = convertDocumentsBatch([doc], {
      format: "sub",
      fps: 25,
      lineEnding: "\n",
      includeBom: false,
    });
    expect(subBatch[0].outputName).toBe("movie.sub");
    // 1.000s * 25fps = frame 25, 3.500s * 25fps = frame 88
    expect(subBatch[0].serialized.content).toContain("{25}{88}");

    // Full preview by default (no 18-line / 5-cue truncation)
    const manyCuesSrt = Array.from({ length: 12 }, (_, idx) => {
      const n = idx + 1;
      const startSec = String(n * 2).padStart(2, "0");
      const endSec = String(n * 2 + 1).padStart(2, "0");
      return `${n}\n00:00:${startSec},000 --> 00:00:${endSec},000\nLine ${n}\n`;
    }).join("\n");
    const longDoc = makeDocFromSrt(manyCuesSrt, "long.srt");
    const fullPreviewBatch = convertDocumentsBatch([longDoc], {
      format: "srt",
      lineEnding: "\n",
      includeBom: false,
    });
    expect(fullPreviewBatch[0].previewLines).toContain("Line 12");
    expect(fullPreviewBatch[0].previewLines).toBe(
      fullPreviewBatch[0].serialized.content
    );

    const cappedPreviewBatch = convertDocumentsBatch(
      [longDoc],
      { format: "srt", lineEnding: "\n", includeBom: false },
      4
    );
    expect(cappedPreviewBatch[0].previewLines.split("\n")).toHaveLength(4);
    expect(cappedPreviewBatch[0].previewLines).not.toContain("Line 12");
  });

  it("builds a valid PKZIP archive with PK header bytes and deduplicated entries", async () => {
    const zipBytes = await buildZipArchiveBytes([
      { fileName: "ep01.vtt", content: "WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nHi\n" },
      { fileName: "ep01.vtt", content: "WEBVTT\n\n00:00:03.000 --> 00:00:04.000\nSecond\n" },
      { fileName: "../unsafe/path.srt", content: "1\n00:00:01,000 --> 00:00:02,000\nSafe\n" },
    ]);

    // Standard PKZIP local file header signature: 0x50 0x4B 0x03 0x04
    expect(zipBytes[0]).toBe(0x50);
    expect(zipBytes[1]).toBe(0x4b);
    expect(zipBytes[2]).toBe(0x03);
    expect(zipBytes[3]).toBe(0x04);

    const loaded = await JSZip.loadAsync(zipBytes);
    const names = Object.keys(loaded.files).sort();
    expect(names).toEqual(["ep01.vtt", "ep01_2.vtt", "path.srt"]);
    expect(await loaded.file("ep01_2.vtt")?.async("string")).toContain("Second");
  });

  it("replaces file extensions and parses clock or raw ms timestamps safely", () => {
    expect(replaceSubtitleExtension("dir/ep01.ass", "srt", ".clean")).toBe(
      "ep01.clean.srt"
    );
    expect(parseTimeOrMsInput("00:01:02,500")).toBe(62500);
    expect(parseTimeOrMsInput("1500")).toBe(1500);
    expect(parseTimeOrMsInput("not-a-time")).toBeNull();
  });
});

describe("Native Toolkit AST transformations (immutable)", () => {
  it("applies Global Time Shift (clamping at 0ms), FPS conversion, and Two-Point Drift Sync without mutating input", () => {
    const doc = makeDocFromSrt(SAMPLE_SRT);
    const originalSnapshot = JSON.stringify(doc.cues);

    // Negative shift clamps cue 1 cleanly at 0ms
    const shifted = shiftTimings(doc, -2000);
    expect(shifted.cues[0].startMs).toBe(0);
    expect(shifted.cues[0].endMs).toBe(1500);
    expect(shifted.cues[1].startMs).toBe(2000);

    // FPS scaling 25 -> 23.976 stretches timestamps slightly
    const fpsScaled = convertFps(doc, 25, 23.976);
    expect(fpsScaled.cues[2].startMs).toBeGreaterThan(doc.cues[2].startMs);
    expect(fpsScaled.fps).toBe(23.976);

    // Two-point linear sync: anchor1 1000->2000, anchor2 8000->16000 (scale=2)
    const synced = twoPointSync(
      doc,
      { currentMs: 1000, targetMs: 2000 },
      { currentMs: 8000, targetMs: 16000 }
    );
    expect(synced.cues[0].startMs).toBe(2000);
    expect(synced.cues[1].startMs).toBe(8000);
    expect(synced.cues[2].startMs).toBe(16000);

    // Input cues remain 100% untouched
    expect(JSON.stringify(doc.cues)).toBe(originalSnapshot);
  });

  it("runs Auto-Repair + Smart Wrap/Ellipsis, SDH & Tag Cleaner, and Dual-Subtitle Merger immutably", () => {
    const doc = makeDocFromSrt(SAMPLE_SRT);
    const originalSnapshot = JSON.stringify(doc.cues);

    const repaired = runRepairAndWrapPipeline(doc, {
      enableAutoRepair: true,
      enableLineWrap: true,
      enableEllipsisNormalize: true,
      maxCharsPerLine: 42,
    });
    expect(repaired.wrappedCues).toBeGreaterThanOrEqual(1);
    expect(repaired.ellipsisNormalizedCues).toBeGreaterThanOrEqual(1);
    expect(repaired.doc.cues[0].rawText).toContain("…");
    expect(repaired.doc.cues[2].rawText).toContain("\n");

    const cleaned = runSdhCleanerPipeline(doc, {
      removeBrackets: true,
      removeParens: true,
      removeMusic: true,
      removeSpeakerLabels: true,
      dropEmptyCues: true,
      stripTags: true,
    });
    expect(cleaned.removedCues).toBe(1); // music-only cue dropped
    expect(cleaned.doc.cues).toHaveLength(2);
    expect(cleaned.doc.cues[0].rawText).toBe("Hello world...");

    const secondary = makeDocFromSrt(
      [
        "1",
        "00:00:01,100 --> 00:00:03,400",
        "Halo dunia...",
        "",
        "2",
        "00:00:08,100 --> 00:00:11,900",
        "Baris sari kata yang panjang.",
        "",
      ].join("\n"),
      "episode01.ms.srt"
    );

    const dual = mergeDualSubtitles(doc, secondary, { toleranceMs: 500 });
    expect(dual.matchedCount).toBe(2);
    expect(dual.unmatchedSecondaryCount).toBe(0);
    expect(dual.doc.cues[0].translatedText).toBe("Halo dunia...");
    expect(dual.doc.cues[2].translatedText).toBe("Baris sari kata yang panjang.");

    expect(JSON.stringify(doc.cues)).toBe(originalSnapshot);
  });
});

describe("saveBinaryFile native bridge & browser fallback", () => {
  it("writes binary bytes via Tauri saveDialog + writeFile and handles cancellation & Android SAF errors", async () => {
    const payload = new Uint8Array([0x50, 0x4b, 0x03, 0x04]);
    const writeFile = vi.fn().mockResolvedValue(undefined);
    const saveDialog = vi.fn().mockResolvedValue("/tmp/subtitles-vtt.zip");

    const saved = await saveBinaryFile(
      payload,
      "subtitles-vtt.zip",
      "ZIP Archive",
      ["zip"],
      {
        isTauri: () => true,
        saveDialog,
        writeFile,
      }
    );
    expect(saved.saved).toBe(true);
    expect(saved.path).toBe("/tmp/subtitles-vtt.zip");
    expect(saved.fileName).toBe("subtitles-vtt.zip");
    expect(writeFile).toHaveBeenCalledWith("/tmp/subtitles-vtt.zip", payload);

    // Cancelled save dialog
    const cancelled = await saveBinaryFile(
      payload,
      "subtitles-vtt.zip",
      "ZIP Archive",
      ["zip"],
      {
        isTauri: () => true,
        saveDialog: vi.fn().mockResolvedValue(null),
        writeFile,
      }
    );
    expect(cancelled.saved).toBe(false);
    expect(cancelled.cancelled).toBe(true);

    // Android SAF content:// error surfaced clearly
    const safError = await saveBinaryFile(
      payload,
      "subtitles-vtt.zip",
      "ZIP Archive",
      ["zip"],
      {
        isTauri: () => true,
        saveDialog: vi
          .fn()
          .mockResolvedValue("content://com.android.externalstorage/doc/12"),
        writeFile: vi.fn().mockRejectedValue(new Error("Permission denied")),
      }
    );
    expect(safError.saved).toBe(false);
    expect(safError.isAndroidContentUriError).toBe(true);
    expect(safError.error).toContain("Android storage URI");
  });

  it("falls back cleanly in browser preview mode and revokes Object URL", async () => {
    const payload = new Uint8Array([0x50, 0x4b, 0x03, 0x04]);
    const click = vi.fn();
    const appendChild = vi.fn();
    const removeChild = vi.fn();
    const createObjectURL = vi.fn().mockReturnValue("blob:mock-zip");
    const revokeObjectURL = vi.fn();

    const origDocument = globalThis.document;
    const origUrl = globalThis.URL;

    Object.defineProperty(globalThis, "document", {
      configurable: true,
      value: {
        createElement: () => ({ href: "", download: "", click }),
        body: { appendChild, removeChild },
      },
    });
    Object.defineProperty(globalThis, "URL", {
      configurable: true,
      value: { createObjectURL, revokeObjectURL },
    });

    try {
      const res = await saveBinaryFile(
        payload,
        "batch.zip",
        "ZIP Archive",
        ["zip"],
        { isTauri: () => false }
      );
      expect(res.saved).toBe(true);
      expect(res.fileName).toBe("batch.zip");
      expect(createObjectURL).toHaveBeenCalledTimes(1);
      expect(click).toHaveBeenCalledTimes(1);
      expect(revokeObjectURL).toHaveBeenCalledWith("blob:mock-zip");
    } finally {
      Object.defineProperty(globalThis, "document", {
        configurable: true,
        value: origDocument,
      });
      Object.defineProperty(globalThis, "URL", {
        configurable: true,
        value: origUrl,
      });
    }
  });
});
