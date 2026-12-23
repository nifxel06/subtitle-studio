import { describe, expect, it, vi } from "vitest";
import {
  buildDefaultMtConfig,
  decodeCueFromMt,
  encodeCueForMt,
  estimateMtJob,
  filterProxyHeaders,
  mapLanguageForMtProvider,
  translateBatchWithMt,
  translateDocumentWithMt,
  validateProxyTargetUrl,
  type MtProviderConfig,
} from "@/lib/ai/mt";
import { createMemoryCheckpointAdapter } from "@/lib/ai/pipeline";
import {
  clearAllKeys,
  loadMtConfig,
  saveMtConfig,
} from "@/lib/storage";
import type { SubtitleCue, SubtitleDocument } from "@/lib/subtitles/types";

function makeCue(
  index: number,
  rawText: string,
  extra?: Partial<SubtitleCue>
): SubtitleCue {
  return {
    id: `cue-${index}`,
    index,
    startMs: (index - 1) * 3000 + 500,
    endMs: index * 3000,
    rawText,
    plainText: rawText
      .replace(/\{[^}\n]*\}/g, "")
      .replace(/<\/?[a-zA-Z][^>\n]*>/g, "")
      .trim(),
    ...extra,
  };
}

function makeDoc(cues: SubtitleCue[]): SubtitleDocument {
  return {
    id: "doc-mt-test",
    fileName: "movie.srt",
    sourceFormat: "srt",
    detectedEncoding: "utf-8",
    encodingConfidence: 1,
    encodingNeedsReview: false,
    cues,
    warnings: [],
    rawMetadata: {},
  };
}

describe("MT estimator, language mapping, and key storage", () => {
  it("estimates character count, cost, and MyMemory daily-cap warnings", () => {
    const longCues = Array.from({ length: 120 }, (_, i) =>
      makeCue(
        i + 1,
        "This is a sample subtitle line with sixty characters total!!"
      )
    );
    const doc = makeDoc(longCues);

    const googleEst = estimateMtJob(doc, {
      ...buildDefaultMtConfig("google-translate"),
      apiKey: "test-key",
    });
    expect(googleEst.cueCount).toBe(120);
    expect(googleEst.totalCharacters).toBe(120 * 60);
    expect(googleEst.estimatedCostUsd).toBeCloseTo(
      ((120 * 60) / 1_000_000) * 20,
      6
    );
    expect(googleEst.quotaWarning).toBeUndefined();

    // MyMemory anonymous daily cap (~5,000 chars) should trigger warning
    const myMemoryEst = estimateMtJob(doc, buildDefaultMtConfig("mymemory"));
    expect(myMemoryEst.estimatedCostUsd).toBe(0);
    expect(myMemoryEst.quotaWarning).toMatch(/5,000/);

    // Adding an email raises cap to 50,000 -> warning clears for 7,200 chars
    const myMemoryWithEmail = estimateMtJob(doc, {
      ...buildDefaultMtConfig("mymemory"),
      email: "user@example.com",
    });
    expect(myMemoryWithEmail.quotaWarning).toBeUndefined();
  });

  it("maps provider-specific language codes cleanly", () => {
    expect(mapLanguageForMtProvider("en", "deepl", "target")).toBe("EN-US");
    expect(mapLanguageForMtProvider("pt", "deepl", "target")).toBe("PT-BR");
    expect(mapLanguageForMtProvider("zh-CN", "microsoft-translator", "target")).toBe(
      "zh-Hans"
    );
    expect(mapLanguageForMtProvider("Malay", "google-translate", "target")).toBe(
      "ms"
    );
  });

  it("persists and clears MT configs alongside clearAllKeys()", () => {
    clearAllKeys();
    const cfg: MtProviderConfig = {
      ...buildDefaultMtConfig("deepl"),
      apiKey: "deepl-secret-test",
      deepLApiTier: "free",
    };
    saveMtConfig(cfg);
    expect(loadMtConfig("deepl")?.apiKey).toBe("deepl-secret-test");
    expect(loadMtConfig()?.provider).toBe("deepl");

    clearAllKeys();
    expect(loadMtConfig("deepl")).toBeNull();
  });
});

describe("/api/mt-proxy SSRF allowlist & header filtering", () => {
  it("allows official HTTPS MT endpoints and rejects HTTP, localhost, metadata IPs, userinfo, non-443 ports, and unknown hosts", () => {
    expect(
      validateProxyTargetUrl("https://api-free.deepl.com/v2/translate").ok
    ).toBe(true);
    expect(
      validateProxyTargetUrl("https://api.deepl.com/v2/translate").ok
    ).toBe(true);
    expect(
      validateProxyTargetUrl(
        "https://api.cognitive.microsofttranslator.com/translate?api-version=3.0&to=ms"
      ).ok
    ).toBe(true);
    expect(
      validateProxyTargetUrl(
        "https://translation.googleapis.com/language/translate/v2"
      ).ok
    ).toBe(true);

    // Rejected targets
    expect(
      validateProxyTargetUrl("http://api-free.deepl.com/v2/translate").ok
    ).toBe(false);
    expect(validateProxyTargetUrl("https://localhost/translate").ok).toBe(
      false
    );
    expect(
      validateProxyTargetUrl("https://169.254.169.254/latest/meta-data/").ok
    ).toBe(false);
    expect(
      validateProxyTargetUrl("https://evil.example.com/v2/translate").ok
    ).toBe(false);
    expect(
      validateProxyTargetUrl("https://user:pass@api-free.deepl.com/v2/translate")
        .ok
    ).toBe(false);
    expect(
      validateProxyTargetUrl("https://api-free.deepl.com:8443/v2/translate").ok
    ).toBe(false);
  });

  it("filters outbound proxy headers strictly to the safe allowlist", () => {
    const filtered = filterProxyHeaders({
      "Content-Type": "application/json",
      Authorization: "DeepL-Auth-Key test",
      "X-Goog-Api-Key": "goog-test",
      "Ocp-Apim-Subscription-Key": "az-test",
      "Ocp-Apim-Subscription-Region": "southeastasia",
      Cookie: "session=evil",
      Host: "169.254.169.254",
      "X-Forwarded-For": "127.0.0.1",
    });

    expect(filtered).toEqual({
      "content-type": "application/json",
      authorization: "DeepL-Auth-Key test",
      "x-goog-api-key": "goog-test",
      "ocp-apim-subscription-key": "az-test",
      "ocp-apim-subscription-region": "southeastasia",
    });
  });
});

describe("MT runner & provider adapter integration tests", () => {
  it("1. Happy path: preserves HTML & ASS tags via Google Cloud Translation v2 HTML mode", async () => {
    const doc = makeDoc([
      makeCue(1, "{\\an8}<i>Hello & welcome!</i>"),
      makeCue(2, "Second line\nThird line"),
    ]);

    const mockFetch = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          q: string[];
          format: string;
        };
        expect(body.format).toBe("html");
        return new Response(
          JSON.stringify({
            data: {
              translations: body.q.map((item) => ({
                translatedText: `[MS] ${item}`,
              })),
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
    );

    const res = await translateDocumentWithMt({
      doc,
      sourceLang: "en",
      targetLang: "ms",
      config: {
        ...buildDefaultMtConfig("google-translate"),
        apiKey: "mock-google-key",
        useProxy: false,
      },
      fetchFn: mockFetch as unknown as typeof fetch,
      checkpointAdapter: createMemoryCheckpointAdapter(),
      batchDelayMs: 0,
      retryDelayBaseMs: 0,
    });

    expect(res.status).toBe("completed");
    expect(res.failedCueIds).toEqual([]);
    expect(res.doc.cues[0].translatedText).toBe(
      "[MS] {\\an8}<i>Hello & welcome!</i>"
    );
    expect(res.doc.cues[1].translatedText).toBe("[MS] Second line\nThird line");
  });

  it("2. MyMemory HTTP-200-with-quotaFinished trips quota error & circuit breaker cleanly", async () => {
    const doc = makeDoc([makeCue(1, "Hello world")]);

    const mockFetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          responseStatus: 200,
          quotaFinished: true,
          responseDetails: "MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE TRANSLATIONS FOR TODAY.",
          responseData: {
            translatedText: "MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE TRANSLATIONS",
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    });

    const res = await translateDocumentWithMt({
      doc,
      sourceLang: "en",
      targetLang: "es",
      config: buildDefaultMtConfig("mymemory"),
      fetchFn: mockFetch as unknown as typeof fetch,
      checkpointAdapter: createMemoryCheckpointAdapter(),
      batchDelayMs: 0,
      retryDelayBaseMs: 0,
    });

    expect(res.status).toBe("paused_error");
    expect(mockFetch).toHaveBeenCalledTimes(3);
    expect(res.logs.some((l) => /quota/i.test(l.message))).toBe(true);
  });

  it("3. Array length mismatch triggers recursive bisection down to single cue recovery", async () => {
    const doc = makeDoc([
      makeCue(1, "One"),
      makeCue(2, "Two"),
      makeCue(3, "Three"),
      makeCue(4, "Four"),
    ]);

    const mockBatch = vi.fn(async (texts: string[]) => {
      // Simulate a provider returning wrong array length whenever batch has > 1 item
      if (texts.length > 1) {
        return {
          translations: ["MERGED_WRONG_COUNT"],
          charactersUsed: 10,
          costUsd: 0,
        };
      }
      return {
        translations: texts.map((t) => `OK:${t}`),
        charactersUsed: texts[0].length,
        costUsd: 0,
      };
    });

    const res = await translateDocumentWithMt({
      doc,
      sourceLang: "en",
      targetLang: "fr",
      config: buildDefaultMtConfig("libretranslate"),
      batchSize: 4,
      translateBatchFn: mockBatch,
      checkpointAdapter: createMemoryCheckpointAdapter(),
      batchDelayMs: 0,
      retryDelayBaseMs: 0,
    });

    expect(res.status).toBe("completed");
    expect(res.failedCueIds).toEqual([]);
    expect(res.logs.some((l) => /bisect/i.test(l.message))).toBe(true);
    expect(res.doc.cues.map((c) => c.translatedText)).toEqual([
      "OK:One",
      "OK:Two",
      "OK:Three",
      "OK:Four",
    ]);
  });

  it("4. Respects userEdited lock protection and skips completed batches on checkpoint resume", async () => {
    const doc = makeDoc([
      makeCue(1, "Batch 1 A"),
      makeCue(2, "Locked Cue", {
        translatedText: "Manual lock stays intact",
        userEdited: true,
      }),
      makeCue(3, "Batch 1 B"),
      makeCue(4, "Batch 2 A"),
      makeCue(5, "Batch 2 B"),
    ]);

    const checkpoint = createMemoryCheckpointAdapter();
    const sentBatchesRun1: string[][] = [];

    // Tight budget cap stops after batch 1 ($0.001 >= $0.001)
    const run1 = await translateDocumentWithMt({
      doc,
      sourceLang: "en",
      targetLang: "ja",
      config: {
        ...buildDefaultMtConfig("google-translate"),
        apiKey: "key",
        maxSpendUsd: 0.001,
      },
      batchSize: 2,
      jobId: "mt-resume-job",
      checkpointAdapter: checkpoint,
      batchDelayMs: 0,
      retryDelayBaseMs: 0,
      translateBatchFn: async (texts) => {
        sentBatchesRun1.push(texts);
        return {
          translations: texts.map((t) => `JA:${t}`),
          charactersUsed: 50,
          costUsd: 0.001,
        };
      },
    });

    expect(run1.status).toBe("budget_reached");
    expect(run1.lockedCueIds).toEqual(["cue-2"]);
    expect(sentBatchesRun1).toHaveLength(1);
    expect(run1.doc.cues[1].translatedText).toBe("Manual lock stays intact");

    // Resume with higher budget -> batch 0 must NOT be re-sent
    const sentBatchesRun2: string[][] = [];
    const run2 = await translateDocumentWithMt({
      doc,
      sourceLang: "en",
      targetLang: "ja",
      config: {
        ...buildDefaultMtConfig("google-translate"),
        apiKey: "key",
        maxSpendUsd: 5.0,
      },
      batchSize: 2,
      jobId: "mt-resume-job",
      resume: true,
      checkpointAdapter: checkpoint,
      batchDelayMs: 0,
      retryDelayBaseMs: 0,
      translateBatchFn: async (texts) => {
        sentBatchesRun2.push(texts);
        return {
          translations: texts.map((t) => `JA:${t}`),
          charactersUsed: 50,
          costUsd: 0.001,
        };
      },
    });

    expect(run2.status).toBe("completed");
    expect(sentBatchesRun2).toHaveLength(1);
    expect(run2.doc.cues[0].translatedText).toBe("JA:Batch 1 A");
    expect(run2.doc.cues[1].translatedText).toBe("Manual lock stays intact");
    expect(run2.doc.cues[4].translatedText).toBe("JA:Batch 2 B");
  });

  it("5. Masks and restores DeepL XML <x id='N'/> tags losslessly including XML entities", async () => {
    const raw = '{\\an8}<i>Tom & Jerry <3</i>';
    const { payloadText, tokens } = encodeCueForMt(raw, "deepl");
    expect(payloadText).toBe('<x id="0"/><x id="1"/>Tom &amp; Jerry &lt;3<x id="2"/>');

    const decoded = decodeCueFromMt(
      '<x id="0"/><x id="1"/>Tom &amp; Jerry &lt;3<x id="2"/>',
      tokens,
      "deepl"
    );
    expect(decoded.missingTokens).toEqual([]);
    expect(decoded.extraTokens).toEqual([]);
    expect(decoded.text).toBe(raw);

    // Verify DeepL adapter sends tag_handling: 'xml' and ignore_tags: ['x']
    const mockFetch = vi.fn(
      async (_url: RequestInfo | URL, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          text: string[];
          tag_handling: string;
          ignore_tags: string[];
          target_lang: string;
        };
        expect(body.tag_handling).toBe("xml");
        expect(body.ignore_tags).toEqual(["x"]);
        expect(body.target_lang).toBe("EN-US");
        return new Response(
          JSON.stringify({
            translations: body.text.map((t) => ({ text: t })),
          }),
          { status: 200 }
        );
      }
    );

    const out = await translateBatchWithMt(
      [payloadText],
      "de",
      "en",
      {
        ...buildDefaultMtConfig("deepl"),
        apiKey: "deepl-mock",
        useProxy: false,
      },
      { fetchFn: mockFetch as unknown as typeof fetch }
    );
    expect(out.translations[0]).toBe(payloadText);
  });

  it("6. Handles Chrome Built-in Translator unavailability with a clear fallback error", async () => {
    await expect(
      translateBatchWithMt(
        ["Hello"],
        "en",
        "es",
        buildDefaultMtConfig("chrome-builtin")
      )
    ).rejects.toThrow(/Chrome Built-in Translator API is not available/i);
  });
});
