import { describe, expect, it, vi } from "vitest";
import {
  createMemoryCheckpointAdapter,
  estimateTranslationJob,
  extractGlossary,
  maskInlineTags,
  rephraseCue,
  shortenCueForCps,
  translateDocument,
  unmaskInlineTags,
  type Glossary,
  type TranslationProgressEvent,
} from "@/lib/ai/pipeline";
import {
  AiProviderError,
  PROVIDER_DEFAULTS,
  callProvider,
  type AiCompletionResult,
  type AiMessage,
  type ProviderConfig,
} from "@/lib/ai/providers";
import {
  clearAllKeys,
  getStorageMode,
  loadProviderConfig,
  saveProviderConfig,
  setStorageMode,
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
    id: "doc-ai-test",
    fileName: "sample.srt",
    sourceFormat: "srt",
    detectedEncoding: "utf-8",
    encodingConfidence: 1,
    encodingNeedsReview: false,
    cues,
    warnings: [],
    rawMetadata: {},
  };
}

const TEST_CONFIG: ProviderConfig = {
  provider: "openrouter",
  apiKey: "test-key-never-logged",
  model: "google/gemini-helium",
  geminiThinkingLevel: "low",
  speedPreset: "turbo",
  maxSpendUsd: 5.0,
  inputPricePer1M: 1.5,
  outputPricePer1M: 7.5,
};

function parseUserBatch(messages: AiMessage[]): {
  cues: Array<{ id: string; text: string }>;
  previousContextReadOnly?: string[];
  upcomingContextReadOnly?: string[];
} {
  const userMsg = messages.find((m) => m.role === "user");
  if (!userMsg) throw new Error("Missing user message");
  return JSON.parse(userMsg.content);
}

describe("Tag masking and unmasking", () => {
  it("masks and restores mixed HTML and ASS inline override tags cleanly", () => {
    const input = '{\\an8}<i>Hello</i>, <font color="#ffcc00">world</font>!{\\i0}';
    const { masked, tokens } = maskInlineTags(input);

    expect(tokens).toEqual([
      "{\\an8}",
      "<i>",
      "</i>",
      '<font color="#ffcc00">',
      "</font>",
      "{\\i0}",
    ]);
    expect(masked).toBe("<t0><t1>Hello<t2>, <t3>world<t4>!<t5>");

    const translatedMasked = "<t0><t1>Hola<t2>, <t3>mundo<t4>!<t5>";
    const restored = unmaskInlineTags(translatedMasked, tokens);
    expect(restored.missingTokens).toEqual([]);
    expect(restored.extraTokens).toEqual([]);
    expect(restored.text).toBe(
      '{\\an8}<i>Hola</i>, <font color="#ffcc00">mundo</font>!{\\i0}'
    );
  });

  it("detects missing, duplicated, and out-of-range tag placeholders", () => {
    const tokens = ["<i>", "</i>"];
    const bad = unmaskInlineTags("<t0>Hola <t0> <t9>", tokens);

    expect(bad.missingTokens).toEqual(["<t1>"]);
    expect(bad.extraTokens).toContain("<t0>");
    expect(bad.extraTokens).toContain("<t9>");
  });
});

describe("Translation estimator", () => {
  it("returns sensible cue counts, batch counts, token estimates, and cost", () => {
    const cues = Array.from({ length: 52 }, (_, i) =>
      makeCue(i + 1, `This is subtitle line number ${i + 1} with some dialogue.`, {
        userEdited: i < 2, // 2 locked cues should be excluded
      })
    );
    const doc = makeDoc(cues);

    const baseEst = estimateTranslationJob(doc, TEST_CONFIG, { batchSize: 25 });
    expect(baseEst.cueCount).toBe(50);
    expect(baseEst.batchCount).toBe(2);
    expect(baseEst.estimatedInputTokens).toBeGreaterThan(500);
    expect(baseEst.estimatedOutputTokens).toBeGreaterThan(200);
    expect(baseEst.estimatedCostUsd).toBeGreaterThan(0);

    const withGlossary = estimateTranslationJob(doc, TEST_CONFIG, {
      batchSize: 25,
      includeGlossaryPass: true,
    });
    expect(withGlossary.estimatedInputTokens).toBeGreaterThan(
      baseEst.estimatedInputTokens
    );
    expect(withGlossary.estimatedCostUsd).toBeGreaterThan(
      baseEst.estimatedCostUsd
    );
  });
});

describe("Self-healing batch translator (Chaos-Mock Suite)", () => {
  it("1. Happy path: isolates timestamps, supplies sliding context, restores inline tags, and preserves exact IDs", async () => {
    const doc = makeDoc([
      makeCue(1, "<i>Hello, Alice!</i>"),
      makeCue(2, "{\\an8}Welcome to Tokyo."),
      makeCue(3, "Let's check the map."),
      makeCue(4, "See you tomorrow."),
    ]);

    const glossary: Glossary = {
      summary: "Two travelers arrive in Tokyo.",
      tone: "casual",
      characters: [{ name: "Alice", translation: "Alicia" }],
      terms: [{ source: "Tokyo", target: "Tokio" }],
    };

    const recordedPayloads: ReturnType<typeof parseUserBatch>[] = [];
    const progressEvents: TranslationProgressEvent[] = [];

    const mockCall = vi.fn(
      async (
        _cfg: ProviderConfig,
        messages: AiMessage[]
      ): Promise<AiCompletionResult> => {
        // Ensure raw timestamps are NEVER sent to the LLM
        const fullPrompt = messages.map((m) => m.content).join("\n");
        expect(fullPrompt).not.toContain("-->");
        expect(fullPrompt).not.toContain("00:00:");
        expect(fullPrompt).not.toContain("startMs");
        expect(fullPrompt).not.toContain("endMs");

        const payload = parseUserBatch(messages);
        recordedPayloads.push(payload);

        return {
          content: JSON.stringify({
            translations: payload.cues.map((c) => ({
              id: c.id,
              text: `[ES] ${c.text}`,
            })),
          }),
          inputTokens: 120,
          outputTokens: 80,
          rawStatus: 200,
        };
      }
    );

    const result = await translateDocument({
      doc,
      targetLang: "Spanish",
      config: TEST_CONFIG,
      glossary,
      batchSize: 2,
      checkpointAdapter: createMemoryCheckpointAdapter(),
      callFn: mockCall,
      batchDelayMs: 0,
      retryDelayBaseMs: 0,
      onProgress: (ev) => progressEvents.push(ev),
    });

    expect(result.status).toBe("completed");
    expect(result.completedCues).toBe(4);
    expect(result.failedCueIds).toEqual([]);
    expect(mockCall).toHaveBeenCalledTimes(2);

    // Inline HTML and ASS tags restored cleanly
    expect(result.doc.cues[0].translatedText).toBe("[ES] <i>Hello, Alice!</i>");
    expect(result.doc.cues[1].translatedText).toBe("[ES] {\\an8}Welcome to Tokyo.");
    expect(result.doc.cues[2].translatedText).toBe("[ES] Let's check the map.");
    expect(result.doc.cues[3].translatedText).toBe("[ES] See you tomorrow.");

    // Sliding context verified: batch 1 gets upcoming context, batch 2 gets previous translated context
    expect(recordedPayloads[0].upcomingContextReadOnly).toEqual([
      "Let's check the map.",
      "See you tomorrow.",
    ]);
    expect(recordedPayloads[1].previousContextReadOnly).toEqual([
      "[ES] Hello, Alice!",
      "[ES] Welcome to Tokyo.",
    ]);
    expect(progressEvents.some((e) => e.status === "completed")).toBe(true);
  });

  it("2. Recursive bisection: isolates only persistently failing cue #7 while translating all other cues", async () => {
    const cues = Array.from({ length: 10 }, (_, i) =>
      makeCue(i + 1, `Dialogue line ${i + 1}`)
    );
    const doc = makeDoc(cues);

    const mockCall = vi.fn(
      async (
        _cfg: ProviderConfig,
        messages: AiMessage[]
      ): Promise<AiCompletionResult> => {
        const payload = parseUserBatch(messages);
        const containsCue7 = payload.cues.some((c) => c.id === "cue-7");

        if (containsCue7) {
          // Persistent malformed/hallucinated output whenever cue-7 is present
          return {
            content: '{"translations":[{"id":"wrong-id","text":"broken"}]}',
            inputTokens: 50,
            outputTokens: 20,
            rawStatus: 200,
          };
        }

        return {
          content: JSON.stringify({
            translations: payload.cues.map((c) => ({
              id: c.id,
              text: `TR:${c.text}`,
            })),
          }),
          inputTokens: 60,
          outputTokens: 40,
          rawStatus: 200,
        };
      }
    );

    const result = await translateDocument({
      doc,
      targetLang: "French",
      config: TEST_CONFIG,
      batchSize: 10,
      checkpointAdapter: createMemoryCheckpointAdapter(),
      callFn: mockCall,
      batchDelayMs: 0,
      retryDelayBaseMs: 0,
    });

    expect(result.status).toBe("completed_with_errors");
    expect(result.failedCueIds).toEqual(["cue-7"]);
    expect(result.failedReasons["cue-7"]).toBeTruthy();
    expect(result.completedCues).toBe(9);

    for (const cue of result.doc.cues) {
      if (cue.id === "cue-7") {
        expect(cue.translatedText).toBeUndefined();
      } else {
        expect(cue.translatedText).toBe(`TR:${cue.rawText}`);
      }
    }
  });

  it("3. HTTP 429 retry/backoff: recovers cleanly after two rate_limit errors without losing cues", async () => {
    const doc = makeDoc([
      makeCue(1, "First line"),
      makeCue(2, "Second line"),
    ]);

    let attempts = 0;
    const mockCall = vi.fn(
      async (
        _cfg: ProviderConfig,
        messages: AiMessage[]
      ): Promise<AiCompletionResult> => {
        attempts += 1;
        if (attempts === 1) {
          throw new AiProviderError("Too many requests", {
            code: "rate_limit",
            status: 429,
            retryAfterMs: 1,
          });
        }
        if (attempts === 2) {
          throw new AiProviderError("Rate limit hit again", {
            code: "rate_limit",
            status: 429,
          });
        }

        const payload = parseUserBatch(messages);
        return {
          content: JSON.stringify({
            translations: payload.cues.map((c) => ({
              id: c.id,
              text: `OK:${c.text}`,
            })),
          }),
          inputTokens: 40,
          outputTokens: 30,
          rawStatus: 200,
        };
      }
    );

    const result = await translateDocument({
      doc,
      targetLang: "German",
      config: TEST_CONFIG,
      batchSize: 2,
      checkpointAdapter: createMemoryCheckpointAdapter(),
      callFn: mockCall,
      batchDelayMs: 0,
      retryDelayBaseMs: 1,
    });

    expect(result.status).toBe("completed");
    expect(attempts).toBe(3);
    expect(result.completedCues).toBe(2);
    expect(result.doc.cues[0].translatedText).toBe("OK:First line");
    expect(result.doc.cues[1].translatedText).toBe("OK:Second line");
  });

  it("4 & 5. Budget cap circuit breaker saves checkpoint, and resuming skips already-completed batches", async () => {
    const doc = makeDoc([
      makeCue(1, "Batch 1 cue 1"),
      makeCue(2, "Batch 1 cue 2"),
      makeCue(3, "Batch 2 cue 1"),
      makeCue(4, "Batch 2 cue 2"),
      makeCue(5, "Batch 3 cue 1"),
      makeCue(6, "Batch 3 cue 2"),
    ]);

    const checkpointStore = createMemoryCheckpointAdapter();

    // Pricing: $100/1M input, $200/1M output -> 1000 in + 500 out = $0.0001 + $0.0001 = $0.0002 per batch.
    // With maxSpendUsd = 0.0002, batch 1 completes ($0.0002 >= $0.0002) and trips budget_reached before batch 2!
    const tightBudgetConfig: ProviderConfig = {
      ...TEST_CONFIG,
      inputPricePer1M: 100,
      outputPricePer1M: 200,
      maxSpendUsd: 0.0002,
    };

    const calledCueIdsRun1: string[][] = [];
    const mockCallRun1 = vi.fn(
      async (
        _cfg: ProviderConfig,
        messages: AiMessage[]
      ): Promise<AiCompletionResult> => {
        const payload = parseUserBatch(messages);
        calledCueIdsRun1.push(payload.cues.map((c) => c.id));
        return {
          content: JSON.stringify({
            translations: payload.cues.map((c) => ({
              id: c.id,
              text: `JP:${c.text}`,
            })),
          }),
          inputTokens: 1000,
          outputTokens: 500,
          rawStatus: 200,
        };
      }
    );

    const firstRun = await translateDocument({
      doc,
      targetLang: "Japanese",
      config: tightBudgetConfig,
      batchSize: 2,
      jobId: "job-budget-resume",
      checkpointAdapter: checkpointStore,
      callFn: mockCallRun1,
      batchDelayMs: 0,
      retryDelayBaseMs: 0,
    });

    expect(firstRun.status).toBe("budget_reached");
    expect(firstRun.completedCues).toBe(2);
    expect(calledCueIdsRun1).toEqual([["cue-1", "cue-2"]]);

    const savedCheckpoint = await checkpointStore.load("job-budget-resume");
    expect(savedCheckpoint).toBeDefined();
    expect(Object.keys(savedCheckpoint?.completedBatches ?? {})).toEqual(["0"]);

    // Now raise the budget and resume the same job: batch 0 MUST NOT be re-sent!
    const calledCueIdsRun2: string[][] = [];
    const mockCallRun2 = vi.fn(
      async (
        _cfg: ProviderConfig,
        messages: AiMessage[]
      ): Promise<AiCompletionResult> => {
        const payload = parseUserBatch(messages);
        calledCueIdsRun2.push(payload.cues.map((c) => c.id));
        return {
          content: JSON.stringify({
            translations: payload.cues.map((c) => ({
              id: c.id,
              text: `JP:${c.text}`,
            })),
          }),
          inputTokens: 1000,
          outputTokens: 500,
          rawStatus: 200,
        };
      }
    );

    const secondRun = await translateDocument({
      doc,
      targetLang: "Japanese",
      config: { ...tightBudgetConfig, maxSpendUsd: 5.0 },
      batchSize: 2,
      jobId: "job-budget-resume",
      resume: true,
      checkpointAdapter: checkpointStore,
      callFn: mockCallRun2,
      batchDelayMs: 0,
      retryDelayBaseMs: 0,
    });

    expect(secondRun.status).toBe("completed");
    expect(secondRun.completedCues).toBe(6);
    expect(calledCueIdsRun2).toEqual([
      ["cue-3", "cue-4"],
      ["cue-5", "cue-6"],
    ]);
    expect(secondRun.doc.cues[0].translatedText).toBe("JP:Batch 1 cue 1");
    expect(secondRun.doc.cues[5].translatedText).toBe("JP:Batch 3 cue 2");
  });

  it("6. userEdited lock protection: skips locked cues and never overwrites their manual translation", async () => {
    const doc = makeDoc([
      makeCue(1, "Editable first line"),
      makeCue(2, "Locked second line", {
        translatedText: "Manual hand-crafted translation",
        userEdited: true,
      }),
      makeCue(3, "Editable third line"),
    ]);

    const sentIds: string[] = [];
    const mockCall = vi.fn(
      async (
        _cfg: ProviderConfig,
        messages: AiMessage[]
      ): Promise<AiCompletionResult> => {
        const payload = parseUserBatch(messages);
        sentIds.push(...payload.cues.map((c) => c.id));
        return {
          content: JSON.stringify({
            translations: payload.cues.map((c) => ({
              id: c.id,
              text: `AI:${c.text}`,
            })),
          }),
          inputTokens: 50,
          outputTokens: 40,
          rawStatus: 200,
        };
      }
    );

    const result = await translateDocument({
      doc,
      targetLang: "Spanish",
      config: TEST_CONFIG,
      batchSize: 10,
      checkpointAdapter: createMemoryCheckpointAdapter(),
      callFn: mockCall,
      batchDelayMs: 0,
      retryDelayBaseMs: 0,
    });

    expect(result.status).toBe("completed");
    expect(result.lockedCueIds).toEqual(["cue-2"]);
    expect(sentIds).toEqual(["cue-1", "cue-3"]);
    expect(result.doc.cues[0].translatedText).toBe("AI:Editable first line");
    expect(result.doc.cues[1].translatedText).toBe(
      "Manual hand-crafted translation"
    );
    expect(result.doc.cues[2].translatedText).toBe("AI:Editable third line");
  });

  it("pauses with paused_error after 3 consecutive auth/quota errors", async () => {
    const doc = makeDoc([makeCue(1, "Hello")]);
    const mockCall = vi.fn(async () => {
      throw new AiProviderError("Invalid API key", {
        code: "auth",
        status: 401,
      });
    });

    const result = await translateDocument({
      doc,
      targetLang: "Korean",
      config: TEST_CONFIG,
      checkpointAdapter: createMemoryCheckpointAdapter(),
      callFn: mockCall,
      batchDelayMs: 0,
      retryDelayBaseMs: 0,
    });

    expect(result.status).toBe("paused_error");
    expect(mockCall).toHaveBeenCalledTimes(3);
  });
});

describe("Glossary extraction, inline AI micro-actions, and BYOK key storage", () => {
  it("extracts glossary and runs rephraseCue / shortenCueForCps preserving inline tags", async () => {
    const doc = makeDoc([
      makeCue(1, "Captain Maya activated the Hyperdrive."),
    ]);

    const glossaryRes = await extractGlossary(
      doc,
      "Spanish",
      TEST_CONFIG,
      async () => ({
        content: JSON.stringify({
          summary: "Sci-fi crew jumps to light speed.",
          tone: "dramatic",
          characters: [{ name: "Maya", translation: "Maya", gender: "female" }],
          terms: [{ source: "Hyperdrive", target: "Hiperimpulsor" }],
        }),
        inputTokens: 100,
        outputTokens: 60,
        rawStatus: 200,
      })
    );
    expect(glossaryRes.glossary.characters[0].name).toBe("Maya");
    expect(glossaryRes.glossary.terms[0].target).toBe("Hiperimpulsor");

    const rephrased = await rephraseCue(
      "<i>We need to leave right now!</i>",
      "<i>Tenemos que irnos ahora mismo!</i>",
      "Spanish",
      TEST_CONFIG,
      async () => ({
        content: JSON.stringify({
          literal: "<t0>Necesitamos salir ahora mismo!<t1>",
          natural: "<t0>¡Vámonos ya!<t1>",
          short: "<t0>¡Ahora!<t1>",
        }),
        inputTokens: 40,
        outputTokens: 30,
        rawStatus: 200,
      })
    );
    expect(rephrased.natural).toBe("<i>¡Vámonos ya!</i>");
    expect(rephrased.short).toBe("<i>¡Ahora!</i>");

    const shortened = await shortenCueForCps(
      "<i>We really must depart immediately before they arrive.</i>",
      "<i>Realmente debemos marcharnos de inmediato antes de que lleguen.</i>",
      "Spanish",
      28,
      TEST_CONFIG,
      async () => ({
        content: JSON.stringify({ text: "<t0>Debemos irnos ya.<t1>" }),
        inputTokens: 40,
        outputTokens: 20,
        rawStatus: 200,
      })
    );
    expect(shortened).toBe("<i>Debemos irnos ya.</i>");
  });

  it("saves, loads, switches mode, and clears BYOK configs safely in memory fallback", () => {
    clearAllKeys();
    expect(getStorageMode()).toBe("session");

    saveProviderConfig(TEST_CONFIG);
    const loaded = loadProviderConfig("openrouter");
    expect(loaded?.apiKey).toBe(TEST_CONFIG.apiKey);
    expect(loadProviderConfig()?.provider).toBe("openrouter");

    setStorageMode("local");
    expect(getStorageMode()).toBe("local");
    expect(loadProviderConfig("openrouter")?.model).toBe(TEST_CONFIG.model);

    setStorageMode("session");
    expect(getStorageMode()).toBe("session");

    clearAllKeys();
    expect(loadProviderConfig("openrouter")).toBeNull();
  });
});

describe("December 2026 provider defaults, adapters, and retired-model migration", () => {
  it("uses up-to-date Dec 2026 default models with Gemini Helium (low) as default", () => {
    expect(PROVIDER_DEFAULTS.gemini.defaultModel).toBe("gemini-helium");
    expect(PROVIDER_DEFAULTS.gemini.defaultThinkingLevel).toBe("low");
    expect(PROVIDER_DEFAULTS.openrouter.defaultModel).toBe(
      "google/gemini-helium"
    );
    expect(PROVIDER_DEFAULTS.openrouter.defaultThinkingLevel).toBe("low");
    expect(PROVIDER_DEFAULTS.openai.defaultModel).toBe("gpt-6-luna");
    expect(PROVIDER_DEFAULTS.anthropic.defaultModel).toBe("claude-haiku-5-5");
    expect(PROVIDER_DEFAULTS.deepseek.defaultModel).toBe("deepseek-flash");
    expect(PROVIDER_DEFAULTS.custom.defaultModel).toBe("qwen3:14b");
  });

  it("sends thinkingLevel=LOW, omits temperature, and filters thought parts on Gemini Helium", async () => {
    let capturedUrl = "";
    let capturedBody: Record<string, unknown> = {};
    let capturedHeaders: Record<string, string> = {};

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input, init) => {
        capturedUrl = String(input);
        capturedHeaders = (init?.headers ?? {}) as Record<string, string>;
        capturedBody = JSON.parse(String(init?.body ?? "{}"));
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    { text: "internal reasoning...", thought: true },
                    { text: '{"translations":[{"id":"1","text":"Hola"}]}' },
                  ],
                },
              },
            ],
            usageMetadata: {
              promptTokenCount: 50,
              candidatesTokenCount: 20,
              thoughtsTokenCount: 15,
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      });

    try {
      const result = await callProvider(
        {
          provider: "gemini",
          apiKey: "test-gemini-key",
          model: "gemini-helium",
          speedPreset: "balanced",
          maxSpendUsd: 1,
        },
        [
          { role: "system", content: "Translate subtitles." },
          { role: "user", content: '{"cues":[{"id":"1","text":"Hello"}]}' },
        ],
        { jsonMode: true, temperature: 0.2 }
      );

      expect(capturedUrl).toContain("/models/gemini-helium:generateContent");
      expect(capturedUrl).not.toContain("key=");
      expect(capturedHeaders["x-goog-api-key"]).toBe("test-gemini-key");

      const genConfig = capturedBody.generationConfig as Record<
        string,
        unknown
      >;
      expect(genConfig.thinkingConfig).toEqual({ thinkingLevel: "LOW" });
      expect(genConfig.temperature).toBeUndefined();
      expect(genConfig.responseMimeType).toBe("application/json");

      expect(result.content).toBe(
        '{"translations":[{"id":"1","text":"Hola"}]}'
      );
      expect(result.inputTokens).toBe(50);
      expect(result.outputTokens).toBe(35); // 20 candidates + 15 thoughts
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("omits temperature and skips thinking blocks on Anthropic Claude 5.5/5.6", async () => {
    let capturedBody: Record<string, unknown> = {};

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (_input, init) => {
        capturedBody = JSON.parse(String(init?.body ?? "{}"));
        return new Response(
          JSON.stringify({
            content: [
              { type: "thinking", thinking: "Step-by-step reasoning" },
              { type: "text", text: "OK" },
            ],
            usage: { input_tokens: 30, output_tokens: 12 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      });

    try {
      const result = await callProvider(
        {
          provider: "anthropic",
          apiKey: "test-anth-key",
          model: "claude-haiku-5-5",
          speedPreset: "balanced",
          maxSpendUsd: 1,
        },
        [{ role: "user", content: "Reply OK" }],
        { temperature: 0.3, maxTokens: 128 }
      );

      expect(capturedBody.model).toBe("claude-haiku-5-5");
      expect(capturedBody.temperature).toBeUndefined();
      expect(result.content).toBe("OK");
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("uses max_completion_tokens and omits temperature on OpenAI GPT-6, and sends reasoning.effort on OpenRouter Gemini Helium", async () => {
    const capturedBodies: Array<Record<string, unknown>> = [];

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (_input, init) => {
        capturedBodies.push(JSON.parse(String(init?.body ?? "{}")));
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: "OK" } }],
            usage: { prompt_tokens: 10, completion_tokens: 5 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      });

    try {
      await callProvider(
        {
          provider: "openai",
          apiKey: "test-openai-key",
          model: "gpt-6-luna",
          speedPreset: "balanced",
          maxSpendUsd: 1,
        },
        [{ role: "user", content: "Reply OK" }],
        { temperature: 0.2, maxTokens: 256 }
      );

      expect(capturedBodies[0].model).toBe("gpt-6-luna");
      expect(capturedBodies[0].temperature).toBeUndefined();
      expect(capturedBodies[0].max_tokens).toBeUndefined();
      expect(capturedBodies[0].max_completion_tokens).toBe(256);

      await callProvider(
        {
          provider: "openrouter",
          apiKey: "test-or-key",
          model: "google/gemini-helium",
          geminiThinkingLevel: "low",
          speedPreset: "balanced",
          maxSpendUsd: 1,
        },
        [{ role: "user", content: "Reply OK" }],
        { temperature: 0.2 }
      );

      expect(capturedBodies[1].model).toBe("google/gemini-helium");
      expect(capturedBodies[1].reasoning).toEqual({ effort: "low" });
      expect(capturedBodies[1].temperature).toBeUndefined();
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("auto-migrates retired saved models to Dec 2026 equivalents on loadProviderConfig", () => {
    clearAllKeys();

    saveProviderConfig({
      provider: "gemini",
      apiKey: "gem-key",
      model: "gemini-2.5-flash",
      speedPreset: "balanced",
      maxSpendUsd: 1,
    });
    const migratedGem = loadProviderConfig("gemini");
    expect(migratedGem?.model).toBe("gemini-helium");
    expect(migratedGem?.geminiThinkingLevel).toBe("low");

    saveProviderConfig({
      provider: "anthropic",
      apiKey: "anth-key",
      model: "claude-3-5-haiku-latest",
      speedPreset: "balanced",
      maxSpendUsd: 1,
    });
    expect(loadProviderConfig("anthropic")?.model).toBe("claude-haiku-5-5");

    saveProviderConfig({
      provider: "deepseek",
      apiKey: "ds-key",
      model: "deepseek-chat",
      speedPreset: "balanced",
      maxSpendUsd: 1,
    });
    expect(loadProviderConfig("deepseek")?.model).toBe("deepseek-flash");

    clearAllKeys();
  });
});

