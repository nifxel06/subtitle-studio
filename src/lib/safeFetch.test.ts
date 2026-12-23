import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildDefaultMtConfig,
  translateBatchWithMt,
  translateDocumentWithMt,
} from "@/lib/ai/mt";
import {
  compareEnginesOnSample,
  createMemoryCheckpointAdapter,
} from "@/lib/ai/pipeline";
import { callProvider, type ProviderConfig } from "@/lib/ai/providers";
import { isIllegalInvocationError, resolveSafeFetch } from "@/lib/ai/safeFetch";
import type { SubtitleDocument } from "@/lib/subtitles/types";

/**
 * Simulates Chromium's Window.prototype.fetch brand check:
 * throws `TypeError: Failed to execute 'fetch' on 'Window': Illegal invocation`
 * if `this` is bound to any non-global object (such as `params` or `options`).
 */
function createStrictThisGuardFetch(
  handler: (url: string, init?: RequestInit) => Response | Promise<Response>
): typeof fetch {
  return async function strictBrowserFetch(
    this: unknown,
    input: RequestInfo | URL,
    init?: RequestInit
  ): Promise<Response> {
    if (this !== undefined && this !== globalThis) {
      throw new TypeError(
        "Failed to execute 'fetch' on 'Window': Illegal invocation"
      );
    }
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    return handler(url, init);
  };
}

function makeSampleDoc(): SubtitleDocument {
  return {
    id: "doc-safe-fetch",
    fileName: "sample.srt",
    sourceFormat: "srt",
    detectedEncoding: "utf-8",
    encodingConfidence: 1,
    encodingNeedsReview: false,
    cues: [
      {
        id: "cue-1",
        index: 1,
        startMs: 1000,
        endMs: 3500,
        rawText: "Hello world.",
        plainText: "Hello world.",
      },
      {
        id: "cue-2",
        index: 2,
        startMs: 4000,
        endMs: 6500,
        rawText: "How are you?",
        plainText: "How are you?",
      },
    ],
    warnings: [],
    rawMetadata: {},
  };
}

const TEST_AI_CONFIG: ProviderConfig = {
  provider: "openai",
  apiKey: "test-key",
  model: "gpt-6-luna",
  speedPreset: "turbo",
  maxSpendUsd: 2.0,
};

function createMultiEndpointStrictFetch(): typeof fetch {
  return createStrictThisGuardFetch((url, init) => {
    if (url.startsWith("https://api.mymemory.translated.net/get")) {
      const parsed = new URL(url);
      const q = parsed.searchParams.get("q") ?? "";
      return new Response(
        JSON.stringify({
          responseStatus: 200,
          responseData: { translatedText: `[MM] ${q}` },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }

    if (url.includes("/chat/completions")) {
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        messages?: Array<{ role: string; content: string }>;
      };
      const userMsg = body.messages?.find((m) => m.role === "user");
      let content = "OK";
      if (userMsg) {
        try {
          const parsedUser = JSON.parse(userMsg.content) as {
            cues?: Array<{ id: string; text: string }>;
          };
          if (Array.isArray(parsedUser.cues)) {
            content = JSON.stringify({
              translations: parsedUser.cues.map((c) => ({
                id: c.id,
                text: `[AI] ${c.text}`,
              })),
            });
          }
        } catch {
          content = "OK";
        }
      }
      return new Response(
        JSON.stringify({
          choices: [{ message: { content } }],
          usage: { prompt_tokens: 40, completion_tokens: 20 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }

    return new Response("Not Found", { status: 404 });
  });
}

describe("Safe Fetch & Strict Browser `this`-Guard Regression Suite", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("prevents Illegal invocation even when the returned function is stored on an options object", async () => {
    // Direct method call on raw strictFetch fails (proving our guard faithfully models Chromium)
    const rawStrict = createStrictThisGuardFetch(() => new Response("ok"));
    const badHolder = { fetchFn: rawStrict };
    await expect(badHolder.fetchFn("https://example.com")).rejects.toThrow(
      /Illegal invocation/i
    );

    // Wrapping with resolveSafeFetch prevents binding `this` to the holder object
    const safeHolder = { fetchFn: resolveSafeFetch(rawStrict) };
    const res1 = await safeHolder.fetchFn("https://example.com");
    expect(res1.status).toBe(200);

    // Also verify globalThis.fetch path requires globalThis as `this`
    const strictGlobal = function (this: unknown): Promise<Response> {
      if (this !== globalThis) {
        return Promise.reject(
          new TypeError(
            "Failed to execute 'fetch' on 'Window': Illegal invocation"
          )
        );
      }
      return Promise.resolve(new Response("global-ok", { status: 200 }));
    } as unknown as typeof fetch;

    vi.stubGlobal("fetch", strictGlobal);

    const globalHolder = {
      fetchFn: resolveSafeFetch(globalThis.fetch),
      defaultFn: resolveSafeFetch(),
    };
    expect((await globalHolder.fetchFn("https://example.com")).status).toBe(200);
    expect((await globalHolder.defaultFn("https://example.com")).status).toBe(200);
  });

  it("translateBatchWithMt (MyMemory) succeeds with both injected strict fetchFn and strict globalThis.fetch", async () => {
    const strictFetch = createMultiEndpointStrictFetch();
    const myMemoryCfg = buildDefaultMtConfig("mymemory");

    const resInjected = await translateBatchWithMt(
      ["Hello world."],
      "en",
      "ms",
      myMemoryCfg,
      { fetchFn: strictFetch }
    );
    expect(resInjected.translations).toEqual(["[MM] Hello world."]);

    // Also verify when fetchFn is omitted (falling back to strict globalThis.fetch)
    vi.stubGlobal("fetch", strictFetch);
    const resGlobal = await translateBatchWithMt(
      ["Good morning."],
      "en",
      "ms",
      myMemoryCfg
    );
    expect(resGlobal.translations).toEqual(["[MM] Good morning."]);
  });

  it("translateDocumentWithMt, callProvider, and compareEnginesOnSample succeed under strict this-guard fetch", async () => {
    const strictFetch = createMultiEndpointStrictFetch();
    vi.stubGlobal("fetch", strictFetch);

    const doc = makeSampleDoc();
    const mtCfg = buildDefaultMtConfig("mymemory");

    // 1. translateDocumentWithMt
    const mtDocRes = await translateDocumentWithMt({
      doc,
      sourceLang: "en",
      targetLang: "ms",
      config: mtCfg,
      fetchFn: strictFetch,
      checkpointAdapter: createMemoryCheckpointAdapter(),
      batchDelayMs: 0,
      retryDelayBaseMs: 0,
    });
    expect(mtDocRes.status).toBe("completed");
    expect(mtDocRes.doc.cues[0].translatedText).toBe("[MM] Hello world.");

    // 2. callProvider
    const aiRes = await callProvider(
      TEST_AI_CONFIG,
      [{ role: "user", content: "Reply OK" }],
      { fetchFn: strictFetch }
    );
    expect(aiRes.content).toBe("OK");

    // 3. compareEnginesOnSample (both Engine A MyMemory + Engine B OpenAI)
    const compareRes = await compareEnginesOnSample({
      doc,
      sourceLang: "en",
      targetLang: "ms",
      mtConfig: mtCfg,
      aiConfig: TEST_AI_CONFIG,
      fetchFn: strictFetch,
      sampleSize: 2,
    });
    expect(compareRes.summaryA.error).toBeUndefined();
    expect(compareRes.summaryB.error).toBeUndefined();
    expect(compareRes.rows).toHaveLength(2);
    expect(compareRes.rows[0].outputA).toBe("[MM] Hello world.");
    expect(compareRes.rows[0].outputB).toBe("[AI] Hello world.");
  });

  it("surfaces Illegal invocation TypeErrors cleanly without masking them as retryable network/CORS errors", async () => {
    const throwingFetch = (() =>
      Promise.reject(
        new TypeError(
          "Failed to execute 'fetch' on 'Window': Illegal invocation"
        )
      )) as unknown as typeof fetch;

    expect(
      isIllegalInvocationError(
        new TypeError("Failed to execute 'fetch' on 'Window': Illegal invocation")
      )
    ).toBe(true);

    await expect(
      translateBatchWithMt(
        ["Hello"],
        "en",
        "ms",
        buildDefaultMtConfig("mymemory"),
        { fetchFn: throwingFetch }
      )
    ).rejects.toThrow(TypeError);

    await expect(
      callProvider(TEST_AI_CONFIG, [{ role: "user", content: "Hi" }], {
        fetchFn: throwingFetch,
      })
    ).rejects.toThrow(TypeError);
  });
});
