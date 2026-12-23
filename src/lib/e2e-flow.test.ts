import { describe, expect, it, vi } from "vitest";
import {
  createMemoryCheckpointAdapter,
  translateDocument,
} from "@/lib/ai/pipeline";
import {
  AiProviderError,
  type AiCompletionResult,
  type AiMessage,
  type ProviderConfig,
} from "@/lib/ai/providers";
import { parseSubtitleBytes } from "@/lib/subtitles/parsers";
import { serializeSubtitle } from "@/lib/subtitles/serializers";
import {
  analyzeDocumentQc,
  autoRepair,
  cleanSdh,
  shiftTimings,
} from "@/lib/subtitles/tools";

function withUtf8Bom(text: string): Uint8Array {
  const body = new TextEncoder().encode(text);
  const out = new Uint8Array(body.length + 3);
  out[0] = 0xef;
  out[1] = 0xbb;
  out[2] = 0xbf;
  out.set(body, 3);
  return out;
}

describe("End-to-end subtitle lifecycle integration", () => {
  it("parses hostile UTF-8 BOM SRT -> repairs -> cleans SDH -> shifts -> translates with bisection & 429 retry -> QC -> exports SRT/VTT/ASS-dual/CSV -> round-trips", async () => {
    // 1. Hostile UTF-8 BOM SRT with malformed block, overlapping times, SDH tags, and <i> inline formatting
    const hostileSrt = [
      "1",
      "00:00:01,000 --> 00:00:04,500",
      "[thunder rumbling]",
      "<i>Welcome home, detective.</i>",
      "",
      "BROKEN BLOCK",
      "00:00:xx,000 --> 00:00:05,000",
      "Quarantined cue",
      "",
      "2",
      "00:00:04,000 --> 00:00:06,500",
      "ALICE: We found the hidden key.",
      "",
      "3",
      "00:00:07,000 --> 00:00:08,500",
      "[dramatic music plays]",
      "",
      "4",
      "00:00:09,000 --> 00:00:12,000",
      "<i>Do not open that door!</i>",
      "",
      "5",
      "00:00:13,000 --> 00:00:16,000",
      "Check the ledger on the desk.",
      "",
    ].join("\r\n");

    const parsed = parseSubtitleBytes(withUtf8Bom(hostileSrt), "episode01.srt");
    expect(parsed.sourceFormat).toBe("srt");
    expect(parsed.detectedEncoding).toBe("utf-8");
    expect(parsed.encodingNeedsReview).toBe(false);
    expect(parsed.warnings.some((w) => w.code === "SRT_INVALID_TIMESTAMP")).toBe(
      true
    );
    expect(parsed.cues).toHaveLength(5);

    // 2. Auto-Repair -> Clean SDH -> Shift Timings (+500ms)
    const repaired = autoRepair(parsed, { minGapMs: 50 });
    expect(repaired.stats.clampedOverlaps).toBe(1);
    expect(repaired.doc.cues[0].endMs).toBe(3950);

    const cleaned = cleanSdh(repaired.doc, {
      removeBrackets: true,
      removeParens: true,
      removeMusic: true,
      removeSpeakerLabels: true,
      dropEmptyCues: true,
    });
    expect(cleaned.removedCues).toBe(1); // [dramatic music plays] dropped
    expect(cleaned.doc.cues).toHaveLength(4);
    expect(cleaned.doc.cues[0].rawText).toBe("<i>Welcome home, detective.</i>");
    expect(cleaned.doc.cues[1].rawText).toBe("We found the hidden key.");

    const shifted = shiftTimings(cleaned.doc, 500);
    expect(shifted.cues[0].startMs).toBe(1500);
    expect(shifted.cues[0].endMs).toBe(4450);

    // 3. Lock cue #2 (userEdited: true) with a manual translation, then run translateDocument
    //    with a mock AI provider that injects:
    //    - one HTTP 429 rate_limit error on call #1
    //    - malformed output whenever a batch has > 2 cues (forcing recursive bisection!)
    const lockedCueId = shifted.cues[1].id;
    const docWithLock = {
      ...shifted,
      cues: shifted.cues.map((cue) =>
        cue.id === lockedCueId
          ? {
              ...cue,
              translatedText: "Manual locked line — do not touch.",
              userEdited: true,
            }
          : cue
      ),
    };

    const config: ProviderConfig = {
      provider: "openrouter",
      apiKey: "e2e-mock-key",
      model: "google/gemini-2.5-flash",
      speedPreset: "turbo",
      maxSpendUsd: 2.0,
      inputPricePer1M: 0.15,
      outputPricePer1M: 0.6,
    };

    let rateLimitInjected = false;
    const mockCall = vi.fn(
      async (
        _cfg: ProviderConfig,
        messages: AiMessage[]
      ): Promise<AiCompletionResult> => {
        if (!rateLimitInjected) {
          rateLimitInjected = true;
          throw new AiProviderError("Rate limit exceeded", {
            code: "rate_limit",
            status: 429,
            retryAfterMs: 1,
          });
        }

        const userMsg = messages.find((m) => m.role === "user");
        const payload = JSON.parse(userMsg?.content ?? "{}") as {
          cues: Array<{ id: string; text: string }>;
        };

        // Force recursive bisection whenever batch has 3 or more cues
        if (payload.cues.length >= 3) {
          return {
            content: '{"translations":[{"id":"wrong","text":"broken"}]}',
            inputTokens: 80,
            outputTokens: 30,
            rawStatus: 200,
          };
        }

        return {
          content: JSON.stringify({
            translations: payload.cues.map((c) => ({
              id: c.id,
              text: `[MS] ${c.text}`,
            })),
          }),
          inputTokens: 90,
          outputTokens: 60,
          rawStatus: 200,
        };
      }
    );

    const translated = await translateDocument({
      doc: docWithLock,
      targetLang: "Malay",
      config,
      batchSize: 10,
      checkpointAdapter: createMemoryCheckpointAdapter(),
      callFn: mockCall,
      batchDelayMs: 0,
      retryDelayBaseMs: 1,
    });

    // 4. Verify bisection occurred, tags preserved, locked cue untouched, and QC clean
    expect(translated.status).toBe("completed");
    expect(translated.failedCueIds).toEqual([]);
    expect(translated.lockedCueIds).toEqual([lockedCueId]);
    expect(translated.logs.some((l) => /bisect/i.test(l.message))).toBe(true);
    expect(translated.logs.some((l) => /rate_limit/i.test(l.message))).toBe(true);

    expect(translated.doc.cues[0].translatedText).toBe(
      "[MS] <i>Welcome home, detective.</i>"
    );
    expect(translated.doc.cues[1].translatedText).toBe(
      "Manual locked line — do not touch."
    );
    expect(translated.doc.cues[2].translatedText).toBe(
      "[MS] <i>Do not open that door!</i>"
    );
    expect(translated.doc.cues[3].translatedText).toBe(
      "[MS] Check the ledger on the desk."
    );

    const qc = analyzeDocumentQc(translated.doc, { checkTarget: true });
    expect(qc.invalidTimingCount).toBe(0);
    expect(qc.overlapCount).toBe(0);
    expect(qc.missingTranslationCount).toBe(0);
    expect(qc.tagMismatchCount).toBe(0);

    // 5. Serialize to SRT, VTT, ASS (ass-dual), and CSV, then round-trip SRT & VTT
    const srtOut = serializeSubtitle(translated.doc, {
      format: "srt",
      useTranslated: true,
    });
    const vttOut = serializeSubtitle(translated.doc, {
      format: "vtt",
      useTranslated: true,
    });
    const assDualOut = serializeSubtitle(translated.doc, {
      format: "ass",
      bilingualMode: "ass-dual",
      stripFormatting: true,
    });
    const csvOut = serializeSubtitle(translated.doc, {
      format: "csv",
      stripFormatting: true,
    });

    expect(assDualOut.content).toContain("Style: Default,");
    expect(assDualOut.content).toContain("Style: Secondary,");
    expect(csvOut.content.startsWith("Index,Start,End,Source,Target\n")).toBe(
      true
    );

    const reparsedSrt = parseSubtitleBytes(
      new TextEncoder().encode(srtOut.content),
      "episode01.translated.srt"
    );
    expect(reparsedSrt.cues).toHaveLength(4);
    expect(reparsedSrt.cues[0].startMs).toBe(1500);
    expect(reparsedSrt.cues[0].rawText).toBe(
      "[MS] <i>Welcome home, detective.</i>"
    );
    expect(reparsedSrt.cues[1].plainText).toBe(
      "Manual locked line — do not touch."
    );

    const reparsedVtt = parseSubtitleBytes(
      new TextEncoder().encode(vttOut.content),
      "episode01.translated.vtt"
    );
    expect(reparsedVtt.sourceFormat).toBe("vtt");
    expect(reparsedVtt.cues).toHaveLength(4);
    expect(reparsedVtt.cues[2].startMs).toBe(9500);
    expect(reparsedVtt.cues[2].rawText).toBe("[MS] <i>Do not open that door!</i>");
  });
});
