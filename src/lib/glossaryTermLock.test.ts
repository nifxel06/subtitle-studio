import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_GLOSSARY_ID,
  DEFAULT_GLOSSARY_NAME,
  doesTermMatchText,
  escapeCsvCell,
  exportGlossaryCsv,
  exportGlossaryJson,
  findGlossaryViolations,
  findMatchingGlossaryTerms,
  formatGlossaryPromptBlock,
  mergeGlossaryTerms,
  parseGlossaryCsv,
  parseGlossaryJson,
  selectBatchGlossaryTerms,
  type GlossaryProfile,
  type GlossaryTerm,
} from "@/lib/glossary";
import {
  LocalProfileStorageAdapter,
  createTermLockGlossary,
  deleteTermLockGlossary,
  ensureDefaultGlossary,
  getActiveGlossaryId,
  getProfileStorageAdapter,
  getTermLockEnabled,
  listTermLockGlossaries,
  renameTermLockGlossary,
  saveTermLockGlossary,
  setActiveGlossaryId,
  setProfileStorageAdapter,
  setTermLockEnabled,
} from "@/lib/storage";
import {
  compareEnginesOnSample,
  createMemoryCheckpointAdapter,
  polishTranslatedDocument,
  translateDocument,
} from "@/lib/ai/pipeline";
import type { AiMessage, ProviderConfig } from "@/lib/ai/providers";
import { buildDefaultMtConfig } from "@/lib/ai/mt";
import { analyzeDocumentQc } from "@/lib/subtitles/tools/qc";
import type { SubtitleCue, SubtitleDocument } from "@/lib/subtitles/types";

function makeTerm(
  overrides: Partial<GlossaryTerm> & { source: string; target: string }
): GlossaryTerm {
  return {
    id: overrides.id ?? `term-${overrides.source}`,
    caseSensitive: false,
    wholeWord: true,
    enabled: true,
    ...overrides,
  };
}

function makeDoc(cues: Array<Partial<SubtitleCue> & { id: string; rawText: string }>): SubtitleDocument {
  return {
    id: "doc-glossary-test",
    fileName: "episode01.srt",
    sourceFormat: "srt",
    detectedEncoding: "utf-8",
    encodingConfidence: 1,
    encodingNeedsReview: false,
    cues: cues.map((c, idx) => ({
      index: idx + 1,
      startMs: idx * 3000 + 1000,
      endMs: idx * 3000 + 3500,
      plainText: c.plainText ?? c.rawText,
      ...c,
    })),
    warnings: [],
    rawMetadata: {},
  };
}

const TEST_AI_CONFIG: ProviderConfig = {
  provider: "openai",
  apiKey: "test-key",
  model: "gpt-4o-mini",
  speedPreset: "turbo",
  maxSpendUsd: 1,
};

describe("Glossary Matching Engine (src/lib/glossary/matcher.ts)", () => {
  it("handles case-sensitive vs case-insensitive matching cleanly", () => {
    expect(
      doesTermMatchText("Visit the studio today", "Studio", {
        caseSensitive: false,
        wholeWord: true,
      })
    ).toBe(true);
    expect(
      doesTermMatchText("Visit the studio today", "Studio", {
        caseSensitive: true,
        wholeWord: true,
      })
    ).toBe(false);
    expect(
      doesTermMatchText("Visit the Studio today", "Studio", {
        caseSensitive: true,
        wholeWord: true,
      })
    ).toBe(true);
  });

  it("enforces Unicode whole-word boundaries across Latin, accented Latin, Cyrillic, Arabic, and CJK", () => {
    // Latin word boundary
    expect(
      doesTermMatchText("The category is open", "cat", {
        caseSensitive: false,
        wholeWord: true,
      })
    ).toBe(false);
    expect(
      doesTermMatchText("The cat is open", "cat", {
        caseSensitive: false,
        wholeWord: true,
      })
    ).toBe(true);
    // Whole word disabled matches substring
    expect(
      doesTermMatchText("The category is open", "cat", {
        caseSensitive: false,
        wholeWord: false,
      })
    ).toBe(true);

    // Accented Latin (café vs cafés)
    expect(
      doesTermMatchText("Allons au café!", "café", {
        caseSensitive: false,
        wholeWord: true,
      })
    ).toBe(true);
    expect(
      doesTermMatchText("Les cafés sont ouverts", "café", {
        caseSensitive: false,
        wholeWord: true,
      })
    ).toBe(false);

    // Cyrillic
    expect(
      doesTermMatchText("Привет, Москва!", "Москва", {
        caseSensitive: false,
        wholeWord: true,
      })
    ).toBe(true);
    expect(
      doesTermMatchText("Москвариум открыт", "Москва", {
        caseSensitive: false,
        wholeWord: true,
      })
    ).toBe(false);

    // Arabic (spaced RTL script)
    expect(
      doesTermMatchText("قال مرحبا بكم", "مرحبا", {
        caseSensitive: false,
        wholeWord: true,
      })
    ).toBe(true);

    // CJK (non-spaced script still matches reliably with wholeWord: true)
    expect(
      doesTermMatchText("今日は東京タワーに行きます", "東京", {
        caseSensitive: false,
        wholeWord: true,
      })
    ).toBe(true);
  });

  it("strips ASS {...} override tags and HTML/VTT inline tags before matching", () => {
    const assText = "{\\an8\\b1}Welcome to {\\i1}Subtitle Studio{\\i0}!{\\b0}";
    expect(
      doesTermMatchText(assText, "Subtitle Studio", {
        caseSensitive: true,
        wholeWord: true,
      })
    ).toBe(true);

    const vttText = "<c.yellow><i>Project</i> <b>Aegis</b></c>";
    expect(
      doesTermMatchText(vttText, "Project Aegis", {
        caseSensitive: true,
        wholeWord: true,
      })
    ).toBe(true);
  });

  it("safely escapes regex metacharacters like C++, (test), $100, and [HQ] without throwing", () => {
    expect(
      doesTermMatchText("We build engines in C++ every day.", "C++", {
        caseSensitive: true,
        wholeWord: true,
      })
    ).toBe(true);
    expect(
      doesTermMatchText("Avoid matching xC++ accidentally.", "C++", {
        caseSensitive: true,
        wholeWord: true,
      })
    ).toBe(false);
    expect(
      doesTermMatchText("Run (test) suite now", "(test)", {
        caseSensitive: false,
        wholeWord: true,
      })
    ).toBe(true);
    expect(
      doesTermMatchText("Budget is $100.50 [HQ]", "$100.50 [HQ]", {
        caseSensitive: true,
        wholeWord: true,
      })
    ).toBe(true);
  });

  it("sorts matched terms longest-source-first and ignores disabled terms", () => {
    const terms = [
      makeTerm({ source: "Studio", target: "Studio" }),
      makeTerm({ source: "Subtitle Studio", target: "Studio Sarikata" }),
      makeTerm({ source: "Welcome", target: "Selamat Datang", enabled: false }),
    ];

    const matched = findMatchingGlossaryTerms(
      "Welcome to Subtitle Studio!",
      terms
    );
    expect(matched.map((t) => t.source)).toEqual(["Subtitle Studio", "Studio"]);
  });
});

describe("Glossary JSON & CSV Import/Export (src/lib/glossary/io.ts)", () => {
  it("round-trips versioned JSON cleanly, supports bare arrays, and rejects malformed JSON", () => {
    const profile: GlossaryProfile = {
      id: "g-1",
      name: "Sci-Fi Terms",
      createdAt: 1000,
      updatedAt: 2000,
      terms: [
        makeTerm({
          id: "t1",
          source: "Hyperdrive",
          target: "Hiperpacu",
          caseSensitive: true,
          wholeWord: true,
          enabled: true,
          note: "Ship propulsion",
        }),
        makeTerm({
          id: "t2",
          source: "C++",
          target: "C++",
          caseSensitive: true,
          wholeWord: true,
          enabled: false,
        }),
      ],
    };

    const json = exportGlossaryJson(profile);
    const parsedObj = JSON.parse(json) as { version: number; name: string; terms: GlossaryTerm[] };
    expect(parsedObj.version).toBe(1);
    expect(parsedObj.name).toBe("Sci-Fi Terms");

    const imported = parseGlossaryJson(json);
    expect(imported.name).toBe("Sci-Fi Terms");
    expect(imported.terms).toEqual(profile.terms);

    // Bare array support with whitespace trimming & empty row skipping
    const bare = parseGlossaryJson(
      JSON.stringify([
        { source: "  Alice  ", target: "  Alis  " },
        { source: "   ", target: "Empty" },
      ])
    );
    expect(bare.terms).toHaveLength(1);
    expect(bare.terms[0].source).toBe("Alice");
    expect(bare.terms[0].target).toBe("Alis");
    expect(bare.terms[0].wholeWord).toBe(true);
    expect(bare.terms[0].enabled).toBe(true);

    // Malformed rejections
    expect(() => parseGlossaryJson("{bad json")).toThrow(/Invalid JSON/i);
    expect(() => parseGlossaryJson('{"foo":"bar"}')).toThrow(/terms/i);
    expect(() => parseGlossaryJson("[]")).toThrow(/No valid glossary terms/i);
  });

  it("handles RFC 4180 CSV round-trip, BOM/CRLF, quoted commas/quotes, formula neutralization, 2-col fallback, and Merge vs Replace", () => {
    const terms: GlossaryTerm[] = [
      makeTerm({
        source: 'Dr. "Zero", PhD',
        target: 'Dr. "Sifar", PhD',
        caseSensitive: true,
        wholeWord: false,
        enabled: true,
        note: "Contains, comma & \"quotes\"",
      }),
      makeTerm({
        source: "C++",
        target: "C++",
        caseSensitive: true,
        wholeWord: true,
        enabled: true,
      }),
    ];

    const csv = exportGlossaryCsv(terms);
    expect(csv.startsWith("source,target,caseSensitive,wholeWord,enabled,note\r\n")).toBe(
      true
    );

    // Formula neutralization on leading =, +, -, @
    expect(escapeCsvCell("=SUM(A1)")).toBe("'=SUM(A1)");
    expect(escapeCsvCell("@cmd")).toBe("'@cmd");

    // Parse with UTF-8 BOM + CRLF round-trip
    const roundTripped = parseGlossaryCsv(`\uFEFF${csv}`);
    expect(roundTripped).toHaveLength(2);
    expect(roundTripped[0].source).toBe('Dr. "Zero", PhD');
    expect(roundTripped[0].target).toBe('Dr. "Sifar", PhD');
    expect(roundTripped[0].caseSensitive).toBe(true);
    expect(roundTripped[0].wholeWord).toBe(false);
    expect(roundTripped[0].note).toBe('Contains, comma & "quotes"');

    // Simple 2-column headerless CSV fallback
    const twoCol = parseGlossaryCsv("Warp Core,Teras Meleding\nBridge,Jambatan");
    expect(twoCol).toHaveLength(2);
    expect(twoCol[0].source).toBe("Warp Core");
    expect(twoCol[0].target).toBe("Teras Meleding");
    expect(twoCol[0].wholeWord).toBe(true);
    expect(twoCol[0].enabled).toBe(true);

    // Merge vs Replace
    const existing = [
      makeTerm({ id: "orig-1", source: "Warp Core", target: "Old Target" }),
      makeTerm({ id: "orig-2", source: "Shields", target: "Perisai" }),
    ];
    const merged = mergeGlossaryTerms(existing, twoCol, "merge");
    expect(merged.added).toBe(1);
    expect(merged.updated).toBe(1);
    expect(merged.terms).toHaveLength(3);
    expect(merged.terms.find((t) => t.source === "Warp Core")?.id).toBe("orig-1");
    expect(merged.terms.find((t) => t.source === "Warp Core")?.target).toBe(
      "Teras Meleding"
    );

    const replaced = mergeGlossaryTerms(existing, twoCol, "replace");
    expect(replaced.terms).toHaveLength(2);
    expect(replaced.terms.some((t) => t.source === "Shields")).toBe(false);

    // Unterminated quote error
    expect(() => parseGlossaryCsv('"unclosed,value')).toThrow(/unterminated/i);
  });
});

describe("ProfileStorageAdapter Glossary Persistence", () => {
  beforeEach(() => {
    setProfileStorageAdapter(new LocalProfileStorageAdapter());
  });

  afterEach(() => {
    setProfileStorageAdapter(new LocalProfileStorageAdapter());
  });

  it("saves, loads, renames, deletes glossaries, persists active ID & termLockEnabled, and exports sync payload", async () => {
    const initial = await ensureDefaultGlossary();
    expect(initial.glossaries).toHaveLength(1);
    expect(initial.glossaries[0].id).toBe(DEFAULT_GLOSSARY_ID);
    expect(initial.glossaries[0].name).toBe(DEFAULT_GLOSSARY_NAME);
    expect(initial.activeGlossaryId).toBe(DEFAULT_GLOSSARY_ID);
    expect(initial.termLockEnabled).toBe(true);

    // Update terms on default glossary
    const updatedDefault = await saveTermLockGlossary({
      ...initial.glossaries[0],
      terms: [makeTerm({ source: "Subtitle Studio", target: "Studio Sarikata" })],
    });
    expect(updatedDefault.terms).toHaveLength(1);
    expect(updatedDefault.revision).toBe(2);

    // Create second named glossary and switch active
    const created = await createTermLockGlossary("Anime Ep 1", [
      makeTerm({ source: "Senpai", target: "Senior" }),
    ]);
    await setActiveGlossaryId(created.id);
    await setTermLockEnabled(false);

    expect(await getActiveGlossaryId()).toBe(created.id);
    expect(await getTermLockEnabled()).toBe(false);
    expect(await listTermLockGlossaries()).toHaveLength(2);

    // Rename
    const renamed = await renameTermLockGlossary(created.id, "Anime Season 1");
    expect(renamed?.name).toBe("Anime Season 1");

    // Sync payload contains glossaries with zero secrets
    const syncPayload = await getProfileStorageAdapter().exportSyncPayload();
    expect(syncPayload.glossaries?.length).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(syncPayload)).not.toContain("apiKey");

    // Soft-delete clears active ID if deleted was active
    await deleteTermLockGlossary(created.id);
    expect(await getActiveGlossaryId()).toBeNull();
    expect(await listTermLockGlossaries()).toHaveLength(1);
  });
});

describe("AI, Hybrid & A/B Compare Batch-Scoped Term Lock Prompt Injection", () => {
  it("selectBatchGlossaryTerms filters to matched batch terms, sorts by frequency then length, and enforces cap", () => {
    const cues = [
      { rawText: "{\\i1}Starship Enterprise{\\i0} enters orbit.", plainText: "Starship Enterprise enters orbit." },
      { rawText: "Enterprise shields at 50%.", plainText: "Enterprise shields at 50%." },
      { rawText: "Enterprise bridge standing by.", plainText: "Enterprise bridge standing by." },
    ];
    const terms: GlossaryTerm[] = [
      makeTerm({ source: "Enterprise", target: "Enterprise-Locked" }), // freq 3
      makeTerm({ source: "Starship Enterprise", target: "Kapal Enterprise" }), // freq 1, len 19
      makeTerm({ source: "orbit", target: "orbit-ms" }), // freq 1, len 5
      makeTerm({ source: "Unrelated Term", target: "Never Included" }), // freq 0
      makeTerm({ source: "shields", target: "perisai", enabled: false }), // disabled
    ];

    const selected = selectBatchGlossaryTerms(cues, terms);
    expect(selected.map((t) => t.source)).toEqual([
      "Enterprise",
      "Starship Enterprise",
      "orbit",
    ]);

    // Enforces batch cap
    const capped = selectBatchGlossaryTerms(cues, terms, { maxTerms: 2 });
    expect(capped).toHaveLength(2);

    // Prompt block formatting with data delimiters
    const block = formatGlossaryPromptBlock(capped);
    expect(block).toContain("<term_lock_glossary>");
    expect(block).toContain("</term_lock_glossary>");
    expect(block).toContain("Enterprise-Locked");
    expect(formatGlossaryPromptBlock([])).toBe("");
  });

  it("injects Term Lock block into AI, Hybrid, and A/B Compare Engine B only when enabled and matched", async () => {
    const doc = makeDoc([
      {
        id: "c1",
        rawText: "Welcome to Subtitle Studio.",
        translatedText: "Selamat datang ke aplikasi.",
      },
    ]);
    const termLockTerms = [
      makeTerm({ source: "Subtitle Studio", target: "Studio Sarikata", note: "Brand" }),
      makeTerm({ source: "Unused Term", target: "Should Not Appear" }),
    ];

    // 1. AI translateDocument with Term Lock enabled
    const aiCaptured: AiMessage[][] = [];
    const mockAiCall = vi.fn(async (_cfg: ProviderConfig, messages: AiMessage[]) => {
      aiCaptured.push(messages);
      return {
        content: JSON.stringify({
          translations: [{ id: "c1", text: "Selamat datang ke Studio Sarikata." }],
        }),
        inputTokens: 50,
        outputTokens: 20,
        rawStatus: 200,
      };
    });

    await translateDocument({
      doc,
      targetLang: "ms",
      config: TEST_AI_CONFIG,
      termLockTerms,
      termLockEnabled: true,
      checkpointAdapter: createMemoryCheckpointAdapter(),
      callFn: mockAiCall,
      batchDelayMs: 0,
    });

    expect(aiCaptured[0][0].content).toContain("<term_lock_glossary>");
    expect(aiCaptured[0][0].content).toContain("Studio Sarikata");
    expect(aiCaptured[0][0].content).not.toContain("Unused Term");

    // 2. AI translateDocument with Term Lock disabled -> block omitted
    aiCaptured.length = 0;
    await translateDocument({
      doc,
      targetLang: "ms",
      config: TEST_AI_CONFIG,
      termLockTerms,
      termLockEnabled: false,
      checkpointAdapter: createMemoryCheckpointAdapter(),
      callFn: mockAiCall,
      batchDelayMs: 0,
    });
    expect(aiCaptured[0][0].content).not.toContain("<term_lock_glossary>");

    // 3. Hybrid polishTranslatedDocument ("flagged-only" picks up glossary-mismatch & injects block)
    aiCaptured.length = 0;
    const hybridRes = await polishTranslatedDocument({
      doc,
      targetLang: "ms",
      aiConfig: TEST_AI_CONFIG,
      scope: "flagged-only",
      termLockTerms,
      termLockEnabled: true,
      callFn: mockAiCall,
      batchDelayMs: 0,
    });
    expect(hybridRes.polishedCueIds).toEqual(["c1"]);
    expect(aiCaptured[0][0].content).toContain("<term_lock_glossary>");
    expect(aiCaptured[0][0].content).toContain("Studio Sarikata");

    // 4. A/B Compare injects into Engine B while leaving Engine A (MT) untouched
    aiCaptured.length = 0;
    const mockMtBatch = vi.fn(async (texts: string[]) => ({
      translations: texts.map((t) => `MT:${t}`),
      charactersUsed: 20,
      costUsd: 0,
    }));
    await compareEnginesOnSample({
      doc,
      sourceLang: "en",
      targetLang: "ms",
      mtConfig: buildDefaultMtConfig("mymemory"),
      aiConfig: TEST_AI_CONFIG,
      termLockTerms,
      termLockEnabled: true,
      callFn: mockAiCall,
      translateBatchFn: mockMtBatch,
    });
    expect(mockMtBatch).toHaveBeenCalledTimes(1);
    expect(mockMtBatch.mock.calls[0][0]).toEqual(["Welcome to Subtitle Studio."]);
    expect(aiCaptured[0][0].content).toContain("<term_lock_glossary>");
    expect(aiCaptured[0][0].content).toContain("Studio Sarikata");
  });
});

describe("QC Engine Term Lock Verification (src/lib/subtitles/tools/qc.ts)", () => {
  it("flags glossary-mismatch when target omits locked term, clears when present, and skips untranslated/disabled", () => {
    const terms: GlossaryTerm[] = [
      makeTerm({
        id: "t-brand",
        source: "Subtitle Studio",
        target: "Studio Sarikata",
        caseSensitive: true,
        wholeWord: true,
        enabled: true,
      }),
      makeTerm({
        id: "t-disabled",
        source: "Rain",
        target: "Hujan",
        enabled: false,
      }),
    ];

    const doc = makeDoc([
      {
        id: "c1",
        rawText: "{\\i1}Welcome to Subtitle Studio.{\\i0}",
        translatedText: "Selamat datang ke aplikasi.", // Missing locked target
      },
      {
        id: "c2",
        rawText: "Subtitle Studio is local-first.",
        translatedText: "<i>Studio Sarikata</i> beroperasi secara tempatan.", // Contains locked target
      },
      {
        id: "c3",
        rawText: "Subtitle Studio untranslated cue.",
        translatedText: "", // Untranslated -> must be skipped
      },
      {
        id: "c4",
        rawText: "Rain is falling.",
        translatedText: "Air jatuh.", // Disabled term -> must be skipped
      },
    ]);

    const qc = analyzeDocumentQc(doc, {
      checkTarget: true,
      termLockTerms: terms,
      termLockEnabled: true,
    });

    expect(qc.glossaryMismatchCount).toBe(1);
    expect(qc.byCueId["c1"].issues).toContain("glossary-mismatch");
    expect(qc.byCueId["c1"].glossaryMismatches).toEqual([
      {
        termId: "t-brand",
        source: "Subtitle Studio",
        expected: "Studio Sarikata",
        message: 'Term Lock: expected "Studio Sarikata" for "Subtitle Studio"',
      },
    ]);
    expect(qc.byCueId["c2"].issues).not.toContain("glossary-mismatch");
    expect(qc.byCueId["c3"].issues).not.toContain("glossary-mismatch");
    expect(qc.byCueId["c4"].issues).not.toContain("glossary-mismatch");

    // When termLockEnabled is false -> zero glossary-mismatch flags
    const qcDisabled = analyzeDocumentQc(doc, {
      checkTarget: true,
      termLockTerms: terms,
      termLockEnabled: false,
    });
    expect(qcDisabled.glossaryMismatchCount).toBe(0);
    expect(qcDisabled.byCueId["c1"].issues).not.toContain("glossary-mismatch");

    // Direct findGlossaryViolations check with case sensitivity
    expect(
      findGlossaryViolations(
        "Welcome to Subtitle Studio",
        "Selamat datang ke studio sarikata", // wrong case for caseSensitive: true
        terms
      )
    ).toHaveLength(1);
  });
});
