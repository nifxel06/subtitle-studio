import { afterEach, describe, expect, it, vi } from "vitest";
import {
  checkProxyRateLimit,
  detectSourceLanguageOnDevice,
  groupStitchableCues,
  isChromeLanguageDetectorAvailable,
  resetProxyRateLimiter,
  splitStitchedTranslation,
  translateDocumentWithMt,
  validateProxyOrigin,
  type MtProviderConfig,
} from "@/lib/ai/mt";
import {
  compareEnginesOnSample,
  createMemoryCheckpointAdapter,
  estimateTranslationJob,
  polishTranslatedDocument,
  type Glossary,
} from "@/lib/ai/pipeline";
import {
  AiProviderError,
  callProvider,
  clampBatchSize,
  clampRequestTimeoutMs,
  type ProviderConfig,
} from "@/lib/ai/providers";
import { serializeSubtitle } from "@/lib/subtitles/serializers";
import {
  QC_PROFILES,
  analyzeDocumentQc,
  balanceLinesLinguistic,
  normalizeDocumentEllipsis,
  normalizeEllipsis,
} from "@/lib/subtitles/tools";
import type { SubtitleCue, SubtitleDocument } from "@/lib/subtitles/types";
import { applyAutoRtlMarks } from "@/lib/subtitles/utils";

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
    plainText: rawText.replace(/<[^>]+>/g, "").replace(/\{[^}]+\}/g, ""),
    ...extra,
  };
}

function makeDoc(cues: SubtitleCue[]): SubtitleDocument {
  return {
    id: "doc-step9",
    fileName: "episode01.srt",
    sourceFormat: "srt",
    detectedEncoding: "utf-8",
    encodingConfidence: 1,
    encodingNeedsReview: false,
    cues,
    warnings: [],
    rawMetadata: {},
  };
}

const SAMPLE_AI_CONFIG: ProviderConfig = {
  provider: "openai",
  apiKey: "sk-test-step9",
  model: "gpt-4o-mini",
  speedPreset: "turbo",
  maxSpendUsd: 2,
  inputPricePer1M: 0.15,
  outputPricePer1M: 0.6,
};

const SAMPLE_MT_CONFIG: MtProviderConfig = {
  provider: "google-translate",
  apiKey: "mt-test-step9",
  speedPreset: "turbo",
  maxSpendUsd: 2,
  useProxy: false,
};

afterEach(() => {
  resetProxyRateLimiter();
  vi.restoreAllMocks();
});

describe("Step 9: Pro QC Style Profiles & Glossary Drift", () => {
  it("enforces Netflix Adult (17 CPS) vs Netflix Kids (13 CPS) and duration/gap bounds", () => {
    const doc = makeDoc([
      // 15 chars in 1.0s => 15.0 CPS (OK for YouTube & Netflix Adult, high-cps for Netflix Kids)
      makeCue(1, 1000, 2000, "Fifteen chars!!"),
      // 600ms duration => OK for YouTube (min 500), duration-too-short for Netflix (min 833)
      // Gap from cue 1 is 50ms => OK for YouTube (min 40), gap-too-small for Netflix (min 83)
      makeCue(2, 2050, 2650, "Short."),
      // 7500ms duration => OK for YouTube (max 8000), duration-too-long for Netflix (max 7000)
      makeCue(3, 4000, 11500, "Long sustained subtitle line."),
      // 18 chars in 1.0s => 18.0 CPS (OK for YouTube 20, high-cps for Netflix Adult 17)
      makeCue(4, 12000, 13000, "Eighteen chars!!!!"),
    ]);

    expect(QC_PROFILES["netflix-adult"].maxCps).toBe(17);
    expect(QC_PROFILES["netflix-kids"].maxCps).toBe(13);

    const yt = analyzeDocumentQc(doc, { profile: "youtube" });
    expect(yt.highCpsCount).toBe(0);
    expect(yt.durationTooShortCount).toBe(0);
    expect(yt.durationTooLongCount).toBe(0);
    expect(yt.gapTooSmallCount).toBe(0);

    const adult = analyzeDocumentQc(doc, { profile: "netflix-adult" });
    expect(adult.highCpsCount).toBe(1);
    expect(adult.byCueId["cue-4"].issues).toContain("high-cps");
    expect(adult.byCueId["cue-1"].issues).not.toContain("high-cps");
    expect(adult.byCueId["cue-1"].issues).toContain("gap-too-small");
    expect(adult.gapTooSmallCount).toBe(1);
    expect(adult.durationTooShortCount).toBe(1);
    expect(adult.byCueId["cue-2"].issues).toContain("duration-too-short");
    expect(adult.durationTooLongCount).toBe(1);
    expect(adult.byCueId["cue-3"].issues).toContain("duration-too-long");

    const kids = analyzeDocumentQc(doc, { profile: "netflix-kids" });
    expect(kids.highCpsCount).toBe(2);
    expect(kids.byCueId["cue-1"].issues).toContain("high-cps");
    expect(kids.byCueId["cue-4"].issues).toContain("high-cps");
  });

  it("flags glossary-drift when character names or terms are missing from translatedText", () => {
    const glossary: Glossary = {
      summary: "Sci-fi drama",
      tone: "Natural",
      characters: [{ name: "Commander Lin", translation: "Komander Lin" }],
      terms: [{ source: "Warp Core", target: "Teras Warp" }],
    };

    const doc = makeDoc([
      makeCue(1, 0, 3000, "Commander Lin stabilized the Warp Core.", {
        translatedText: "Kapten Lin menstabilkan enjin utama.",
      }),
      makeCue(2, 4000, 7000, "Commander Lin checked the Warp Core.", {
        translatedText: "Komander Lin memeriksa Teras Warp.",
      }),
    ]);

    const summary = analyzeDocumentQc(doc, {
      profile: "youtube",
      checkTarget: true,
      glossary,
    });

    expect(summary.glossaryDriftCount).toBe(1);
    expect(summary.byCueId["cue-1"].issues).toContain("glossary-drift");
    expect(summary.byCueId["cue-1"].glossaryDrifts).toEqual([
      { source: "Commander Lin", expected: "Komander Lin" },
      { source: "Warp Core", expected: "Teras Warp" },
    ]);
    expect(summary.byCueId["cue-2"].issues).not.toContain("glossary-drift");
  });
});

describe("Step 9: Ellipsis Normalization, Linguistic Wrapping & RTL BiDi Marks", () => {
  it("normalizes triple-dot ellipsis without corrupting URLs or decimal numbers", () => {
    expect(normalizeEllipsis("Wait... what happened...")).toBe(
      "Wait… what happened…"
    );
    expect(
      normalizeEllipsis("Visit https://example.com/a...b and wait... 3.14")
    ).toBe("Visit https://example.com/a...b and wait… 3.14");

    const doc = makeDoc([
      makeCue(1, 0, 2000, "Hold on...", { translatedText: "Tunggu..." }),
    ]);
    const updated = normalizeDocumentEllipsis(doc, "both");
    expect(updated.cues[0].rawText).toBe("Hold on…");
    expect(updated.cues[0].translatedText).toBe("Tunggu…");
    // Immutable check
    expect(doc.cues[0].rawText).toBe("Hold on...");
  });

  it("avoids breaking after weak articles/prepositions/conjunctions in linguistic line wrap", () => {
    const wrappedEn = balanceLinesLinguistic(
      "We walked through the quiet forest at midnight together.",
      42
    );
    const [topEn, bottomEn] = wrappedEn.split("\n");
    expect(topEn).toBeTruthy();
    expect(bottomEn).toBeTruthy();
    expect(topEn.length).toBeLessThanOrEqual(42);
    expect(bottomEn.length).toBeLessThanOrEqual(42);
    expect(topEn.split(" ").pop()?.toLowerCase()).not.toBe("the");

    const wrappedMs = balanceLinesLinguistic(
      "Mereka berjalan terus di sepanjang jambatan kayu yang lama.",
      42
    );
    const [topMs] = wrappedMs.split("\n");
    expect(topMs.split(" ").pop()?.toLowerCase()).not.toBe("di");
    expect(topMs.split(" ").pop()?.toLowerCase()).not.toBe("yang");
  });

  it("applies RLM idempotently on mixed RTL+Latin/digit lines and integrates into serializers", () => {
    const mixed = "مرحبا بالعالم 2026!";
    const marked = applyAutoRtlMarks(mixed);
    expect(marked.startsWith("\u200F")).toBe(true);
    expect(applyAutoRtlMarks(marked)).toBe(marked);

    // Pure LTR and pure RTL lines remain untouched
    expect(applyAutoRtlMarks("Hello world 2026")).toBe("Hello world 2026");
    expect(applyAutoRtlMarks("مرحبا بالعالم")).toBe("مرحبا بالعالم");

    const doc = makeDoc([
      makeCue(1, 0, 2500, "Hello 2026", { translatedText: mixed }),
    ]);
    const srt = serializeSubtitle(doc, {
      format: "srt",
      useTranslated: true,
      bidiMode: "auto-rtl-marks",
    });
    expect(srt.content).toContain(`\u200F${mixed}`);
  });
});

describe("Step 9: /api/mt-proxy Origin & Sliding-Window Rate Limiter", () => {
  it("rejects cross-site, foreign Origin, and foreign Referer while allowing same-origin", () => {
    const crossSite = new Headers({
      host: "studio.example.com",
      "sec-fetch-site": "cross-site",
      origin: "https://studio.example.com",
    });
    expect(validateProxyOrigin(crossSite).ok).toBe(false);

    const foreignOrigin = new Headers({
      host: "studio.example.com",
      origin: "https://evil.example.com",
    });
    expect(validateProxyOrigin(foreignOrigin).ok).toBe(false);

    const foreignReferer = new Headers({
      host: "studio.example.com",
      referer: "https://evil.example.com/attack",
    });
    expect(validateProxyOrigin(foreignReferer).ok).toBe(false);

    const sameOrigin = new Headers({
      host: "localhost:3456",
      "sec-fetch-site": "same-origin",
      origin: "http://localhost:3456",
    });
    expect(validateProxyOrigin(sameOrigin)).toEqual({ ok: true });

    const viaForwardedHost = new Headers({
      host: "127.0.0.1:3000",
      "x-forwarded-host": "subtitles.myapp.dev",
      origin: "https://subtitles.myapp.dev",
    });
    expect(validateProxyOrigin(viaForwardedHost)).toEqual({ ok: true });
  });

  it("allows up to limit requests per window, blocks limit+1 with retryAfterSec, and resets after window", () => {
    resetProxyRateLimiter();
    const ip = "203.0.113.42";
    const t0 = 1_700_000_000_000;

    expect(checkProxyRateLimit(ip, { limit: 3, windowMs: 10_000, nowMs: t0 })).toEqual({
      allowed: true,
      remaining: 2,
      retryAfterSec: 0,
    });
    expect(
      checkProxyRateLimit(ip, { limit: 3, windowMs: 10_000, nowMs: t0 + 1000 })
    ).toEqual({
      allowed: true,
      remaining: 1,
      retryAfterSec: 0,
    });
    expect(
      checkProxyRateLimit(ip, { limit: 3, windowMs: 10_000, nowMs: t0 + 2000 })
    ).toEqual({
      allowed: true,
      remaining: 0,
      retryAfterSec: 0,
    });

    const blocked = checkProxyRateLimit(ip, {
      limit: 3,
      windowMs: 10_000,
      nowMs: t0 + 2500,
    });
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.retryAfterSec).toBeGreaterThan(0);

    // After sliding window expires, requests are allowed again
    const afterWindow = checkProxyRateLimit(ip, {
      limit: 3,
      windowMs: 10_000,
      nowMs: t0 + 11_000,
    });
    expect(afterWindow.allowed).toBe(true);
  });
});

describe("Step 9: Hybrid MT->AI Polish & A/B Sample Compare", () => {
  it("polishes only QC/glossary-flagged unlocked cues in flagged-only mode while preserving userEdited cues", async () => {
    const glossary: Glossary = {
      summary: "Mystery show",
      tone: "Crisp",
      characters: [{ name: "Inspector Maya", translation: "Inspektor Maya" }],
      terms: [],
    };

    const doc = makeDoc([
      // Cue 1: Clean, short, no glossary drift -> should NOT be sent in flagged-only mode
      makeCue(1, 0, 3000, "Good morning.", { translatedText: "Selamat pagi." }),
      // Cue 2: Glossary drift -> SHOULD be sent
      makeCue(2, 3500, 6500, "Inspector Maya arrived.", {
        translatedText: "Detektif Maya sudah tiba.",
      }),
      // Cue 3: High CPS & locked by user -> MUST NOT be overwritten
      makeCue(3, 7000, 7900, "Run quickly now!", {
        translatedText: "Lari sangat cepat sekarang juga tanpa henti!",
        userEdited: true,
      }),
      // Cue 4: High CPS (unlocked) -> SHOULD be sent
      makeCue(4, 9000, 10000, "We need to leave immediately.", {
        translatedText: "Kita perlu meninggalkan tempat ini dengan segera sekarang.",
      }),
    ]);

    const sentIds: string[] = [];
    const mockCallFn: typeof callProvider = async (_cfg, messages) => {
      const payload = JSON.parse(messages[1].content) as {
        cues: Array<{ id: string; source: string; draft: string }>;
      };
      const translations = payload.cues.map((c) => {
        sentIds.push(c.id);
        if (c.id === "cue-2") {
          return { id: c.id, text: "Inspektor Maya sudah tiba." };
        }
        return { id: c.id, text: "Kita mesti pergi." };
      });
      return {
        content: JSON.stringify({ translations }),
        inputTokens: 120,
        outputTokens: 60,
        rawStatus: 200,
      };
    };

    const result = await polishTranslatedDocument({
      doc,
      targetLang: "Malay",
      aiConfig: SAMPLE_AI_CONFIG,
      glossary,
      qcProfile: "netflix-adult",
      scope: "flagged-only",
      callFn: mockCallFn,
      batchDelayMs: 0,
      retryDelayBaseMs: 5,
    });

    expect(result.status).toBe("completed");
    expect(sentIds).toEqual(["cue-2", "cue-4"]);
    expect(result.lockedCueIds).toEqual(["cue-3"]);
    expect(result.doc.cues[0].translatedText).toBe("Selamat pagi.");
    expect(result.doc.cues[1].translatedText).toBe("Inspektor Maya sudah tiba.");
    expect(result.doc.cues[2].translatedText).toBe(
      "Lari sangat cepat sekarang juga tanpa henti!"
    );
    expect(result.doc.cues[3].translatedText).toBe("Kita mesti pergi.");
  });

  it("compares MT and AI on a sample without mutating the input document", async () => {
    const doc = makeDoc([
      makeCue(1, 0, 2000, "Hello there."),
      makeCue(2, 2500, 4500, "How are you doing?"),
      makeCue(3, 5000, 7000, "   "), // empty cue skipped
      makeCue(4, 7500, 9500, "Let's move out."),
    ]);

    const mockMtBatch = async (texts: string[]) => ({
      translations: texts.map((t) => `[MT] ${t}`),
      charactersUsed: texts.join("").length,
      costUsd: 0.001,
    });

    const mockCallFn: typeof callProvider = async (_cfg, messages) => {
      const payload = JSON.parse(messages[1].content) as {
        cues: Array<{ id: string; text: string }>;
      };
      return {
        content: JSON.stringify({
          translations: payload.cues.map((c) => ({
            id: c.id,
            text: `[AI] ${c.text}`,
          })),
        }),
        inputTokens: 80,
        outputTokens: 40,
        rawStatus: 200,
      };
    };

    const comparison = await compareEnginesOnSample({
      doc,
      sourceLang: "en",
      targetLang: "Malay",
      mtConfig: SAMPLE_MT_CONFIG,
      aiConfig: SAMPLE_AI_CONFIG,
      sampleSize: 15,
      translateBatchFn: mockMtBatch,
      callFn: mockCallFn,
    });

    expect(comparison.rows).toHaveLength(3);
    expect(comparison.rows[0].outputA).toBe("[MT] Hello there.");
    expect(comparison.rows[0].outputB).toBe("[AI] Hello there.");
    expect(comparison.rows[0].cpsA).toBeGreaterThan(0);
    expect(comparison.rows[0].cpsB).toBeGreaterThan(0);
    expect(comparison.summaryA.error).toBeUndefined();
    expect(comparison.summaryB.error).toBeUndefined();
    // Original doc remains untouched
    expect(doc.cues[0].translatedText).toBeUndefined();
  });
});

describe("Step 9: MT Sentence-Stitching, On-Device LanguageDetector & Custom Batch/Timeout", () => {
  it("groups stitchable cues, translates joined sentences, and splits proportionally across cues", async () => {
    const doc = makeDoc([
      // Cue 1 + Cue 2 lack terminal punctuation on cue 1 and gap is 200ms => stitched
      makeCue(1, 0, 2000, "I told you yesterday"),
      makeCue(2, 2200, 4200, "that we should leave early."),
      // Cue 3 has terminal punctuation on cue 2 and large gap => separate
      makeCue(3, 7000, 9000, "<i>Whispering</i> carefully."),
    ]);

    const groups = groupStitchableCues(doc.cues);
    expect(groups).toHaveLength(2);
    expect(groups[0].map((c) => c.id)).toEqual(["cue-1", "cue-2"]);
    expect(groups[1].map((c) => c.id)).toEqual(["cue-3"]);

    const split = splitStitchedTranslation(
      "Saya beritahu awak semalam bahawa kita patut bertolak awal.",
      [20, 27]
    );
    expect(split).toHaveLength(2);
    expect(split?.[0].length).toBeGreaterThan(0);
    expect(split?.[1].length).toBeGreaterThan(0);

    const seenBatches: string[][] = [];
    const res = await translateDocumentWithMt({
      doc,
      sourceLang: "en",
      targetLang: "ms",
      config: { ...SAMPLE_MT_CONFIG, provider: "libretranslate", baseUrl: "http://localhost:5000" },
      stitchIncompleteSentences: true,
      checkpointAdapter: createMemoryCheckpointAdapter(),
      batchDelayMs: 0,
      retryDelayBaseMs: 5,
      translateBatchFn: async (texts) => {
        seenBatches.push(texts);
        return {
          translations: texts.map((t) => {
            if (t.includes("yesterday") && t.includes("early")) {
              return "Saya beritahu awak semalam bahawa kita patut bertolak awal.";
            }
            return t.replace("Whispering", "Berbisik").replace("carefully.", "dengan teliti.");
          }),
          charactersUsed: texts.join("").length,
          costUsd: 0,
        };
      },
    });

    expect(res.status).toBe("completed");
    // Cue 1 and Cue 2 were stitched into a single MT input string
    expect(seenBatches.flat().some((s) => s.includes("yesterday that we"))).toBe(true);
    expect(res.doc.cues[0].translatedText?.length).toBeGreaterThan(0);
    expect(res.doc.cues[1].translatedText?.length).toBeGreaterThan(0);
    expect(res.doc.cues[2].translatedText).toContain("<i>");
    expect(res.doc.cues[2].translatedText).toContain("</i>");
  });

  it("gracefully returns null when LanguageDetector is absent and calls .destroy() when mocked", async () => {
    const g = globalThis as unknown as { LanguageDetector?: unknown };
    const original = g.LanguageDetector;
    try {
      delete g.LanguageDetector;
      expect(isChromeLanguageDetectorAvailable()).toBe(false);
      expect(await detectSourceLanguageOnDevice("Hello world")).toBeNull();

      const destroySpy = vi.fn();
      g.LanguageDetector = {
        availability: async () => "available",
        create: async () => ({
          detect: async () => [{ detectedLanguage: "ms", confidence: 0.94 }],
          destroy: destroySpy,
        }),
      };

      expect(isChromeLanguageDetectorAvailable()).toBe(true);
      const detected = await detectSourceLanguageOnDevice("Selamat pagi semua!");
      expect(detected).toEqual({ language: "ms", confidence: 0.94 });
      expect(destroySpy).toHaveBeenCalledTimes(1);
    } finally {
      if (original === undefined) {
        delete g.LanguageDetector;
      } else {
        g.LanguageDetector = original;
      }
    }
  });

  it("clamps custom batchSize & requestTimeoutMs, honors batchSize in estimator, and enforces timeout in callProvider", async () => {
    expect(clampBatchSize(2)).toBe(5);
    expect(clampBatchSize(100)).toBe(50);
    expect(clampBatchSize(undefined)).toBe(25);

    expect(clampRequestTimeoutMs(1000)).toBe(15_000);
    expect(clampRequestTimeoutMs(999_999)).toBe(300_000);
    expect(clampRequestTimeoutMs(undefined)).toBe(60_000);

    const cues = Array.from({ length: 20 }, (_, i) =>
      makeCue(i + 1, i * 2000, i * 2000 + 1500, `Subtitle line number ${i + 1}`)
    );
    const est = estimateTranslationJob(makeDoc(cues), {
      ...SAMPLE_AI_CONFIG,
      batchSize: 5,
    });
    expect(est.batchCount).toBe(4);

    // Verify callProvider aborts cleanly as AiProviderError(code: 'network') on timeout
    vi.useFakeTimers();
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        })
    );

    try {
      const promise = callProvider(
        { ...SAMPLE_AI_CONFIG, requestTimeoutMs: 15_000 },
        [{ role: "user", content: "hi" }]
      );
      const caught = promise.catch((err) => err);
      await vi.advanceTimersByTimeAsync(15_100);
      const err = await caught;
      expect(err).toBeInstanceOf(AiProviderError);
      expect((err as AiProviderError).code).toBe("network");
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
