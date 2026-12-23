import { beforeEach, describe, expect, it } from "vitest";
import {
  LANGUAGE_CATALOG,
  findLanguageByCode,
  isCustomLanguageValue,
  isLanguageSupportedByMtProvider,
  mapLanguageForMtProvider,
  resolveLanguagePromptName,
  searchLanguages,
} from "@/lib/ai/languages";
import { MT_LANGUAGES } from "@/lib/ai/mt";
import {
  createMemoryCheckpointAdapter,
  translateDocument,
} from "@/lib/ai/pipeline";
import type { AiMessage, ProviderConfig } from "@/lib/ai/providers";
import {
  LocalProfileStorageAdapter,
  applyProfile,
  clearRecentLanguages,
  getRecentLanguages,
  recordRecentLanguage,
  saveProfile,
  setProfileStorageAdapter,
} from "@/lib/storage";
import type { SubtitleDocument } from "@/lib/subtitles/types";

describe("Step 13: 100+ Language Catalog, Search & Per-Provider ISO Mapping", () => {
  it("contains >= 105 unique languages with non-empty names, nativeNames, and backward-compatible MT_LANGUAGES re-export", () => {
    expect(LANGUAGE_CATALOG.length).toBeGreaterThanOrEqual(105);
    expect(MT_LANGUAGES).toBe(LANGUAGE_CATALOG);

    const seenCodes = new Set<string>();
    for (const lang of LANGUAGE_CATALOG) {
      const lower = lang.code.trim().toLowerCase();
      expect(lower.length).toBeGreaterThan(0);
      expect(seenCodes.has(lower), `Duplicate code: ${lang.code}`).toBe(false);
      seenCodes.add(lower);

      expect(lang.name.trim().length, `Empty name on ${lang.code}`).toBeGreaterThan(0);
      expect(
        lang.nativeName.trim().length,
        `Empty nativeName on ${lang.code}`
      ).toBeGreaterThan(0);
    }

    // Verify RTL flags on key RTL scripts
    for (const rtlCode of ["ar", "he", "fa", "ur", "ps", "ckb", "ug", "sd", "yi", "dv"]) {
      expect(findLanguageByCode(rtlCode)?.rtl, `${rtlCode} should be rtl`).toBe(true);
    }
  });

  it("searches accurately by English name, native script, alias, and ISO code", () => {
    expect(searchLanguages("Cantonese")[0]?.code).toBe("yue");
    expect(searchLanguages("日本語")[0]?.code).toBe("ja");
    expect(searchLanguages("Bahasa Melayu")[0]?.code).toBe("ms");
    expect(searchLanguages("farsi")[0]?.code).toBe("fa");

    const mandarinHits = searchLanguages("mandarin").map((l) => l.code);
    expect(mandarinHits).toContain("zh-CN");
    expect(mandarinHits).toContain("zh-TW");

    expect(searchLanguages("ms")[0]?.code).toBe("ms");
    expect(searchLanguages("pt-BR")[0]?.code).toBe("pt-BR");
  });

  it("maps source vs target codes accurately across DeepL, Azure, Google, MyMemory, LibreTranslate, and Chrome Built-in", () => {
    // DeepL source vs target rules
    expect(mapLanguageForMtProvider("en", "deepl", "source")).toBe("EN");
    expect(mapLanguageForMtProvider("en", "deepl", "target")).toBe("EN-US");
    expect(mapLanguageForMtProvider("en-GB", "deepl", "source")).toBe("EN");
    expect(mapLanguageForMtProvider("en-GB", "deepl", "target")).toBe("EN-GB");
    expect(mapLanguageForMtProvider("pt-BR", "deepl", "source")).toBe("PT");
    expect(mapLanguageForMtProvider("pt-BR", "deepl", "target")).toBe("PT-BR");
    expect(mapLanguageForMtProvider("pt-PT", "deepl", "source")).toBe("PT");
    expect(mapLanguageForMtProvider("pt-PT", "deepl", "target")).toBe("PT-PT");
    expect(mapLanguageForMtProvider("zh-CN", "deepl", "source")).toBe("ZH");
    expect(mapLanguageForMtProvider("zh-CN", "deepl", "target")).toBe("ZH-HANS");
    expect(mapLanguageForMtProvider("zh-TW", "deepl", "source")).toBe("ZH");
    expect(mapLanguageForMtProvider("zh-TW", "deepl", "target")).toBe("ZH-HANT");

    // Microsoft Azure Translator v3
    expect(mapLanguageForMtProvider("zh-CN", "microsoft-translator", "target")).toBe("zh-Hans");
    expect(mapLanguageForMtProvider("zh-TW", "microsoft-translator", "target")).toBe("zh-Hant");
    expect(mapLanguageForMtProvider("yue", "microsoft-translator", "target")).toBe("yue");
    expect(mapLanguageForMtProvider("pt-BR", "microsoft-translator", "target")).toBe("pt");
    expect(mapLanguageForMtProvider("pt-PT", "microsoft-translator", "target")).toBe("pt-pt");
    expect(mapLanguageForMtProvider("sr-Latn", "microsoft-translator", "target")).toBe("sr-Latn");
    expect(mapLanguageForMtProvider("sr-Cyrl", "microsoft-translator", "target")).toBe("sr-Cyrl");

    // Google Cloud Translation v2
    expect(mapLanguageForMtProvider("zh-CN", "google-translate", "target")).toBe("zh-CN");
    expect(mapLanguageForMtProvider("zh-TW", "google-translate", "target")).toBe("zh-TW");
    expect(mapLanguageForMtProvider("yue", "google-translate", "target")).toBe("yue");
    expect(mapLanguageForMtProvider("tl", "google-translate", "target")).toBe("tl");
    expect(mapLanguageForMtProvider("iw", "google-translate", "target")).toBe("he");

    // MyMemory, LibreTranslate, Chrome Built-in
    expect(mapLanguageForMtProvider("yue", "mymemory", "target")).toBe("zh-HK");
    expect(mapLanguageForMtProvider("zh-CN", "libretranslate", "target")).toBe("zh");
    expect(mapLanguageForMtProvider("zh-TW", "libretranslate", "target")).toBe("zt");
    expect(mapLanguageForMtProvider("zh-CN", "chrome-builtin", "target")).toBe("zh");
    expect(mapLanguageForMtProvider("tl", "chrome-builtin", "target")).toBe("fil");

    // Realistic provider support flags
    expect(isLanguageSupportedByMtProvider("ja", "deepl", "target")).toBe(true);
    expect(isLanguageSupportedByMtProvider("ms", "deepl", "target")).toBe(false);
    expect(isLanguageSupportedByMtProvider("yue", "deepl", "target")).toBe(false);
    expect(isLanguageSupportedByMtProvider("yue", "google-translate", "target")).toBe(true);
    expect(isLanguageSupportedByMtProvider("yue", "microsoft-translator", "target")).toBe(true);
    expect(
      isLanguageSupportedByMtProvider("Colloquial Malaysian Malay", "google-translate", "target")
    ).toBe(false);
  });
});

describe("Step 13: Custom Dialects, Recent Languages, Profiles & Prompt Resolution", () => {
  beforeEach(() => {
    clearRecentLanguages();
    setProfileStorageAdapter(new LocalProfileStorageAdapter());
  });

  it("identifies custom dialects, resolves LLM prompt names, and caps recent languages at 6", () => {
    expect(isCustomLanguageValue("")).toBe(false);
    expect(isCustomLanguageValue("auto")).toBe(false);
    expect(isCustomLanguageValue("ms")).toBe(false);
    expect(isCustomLanguageValue("yue")).toBe(false);
    expect(isCustomLanguageValue("Colloquial Malaysian Malay")).toBe(true);
    expect(isCustomLanguageValue("Taglish")).toBe(true);

    expect(resolveLanguagePromptName("ms")).toBe("Malay (Bahasa Melayu)");
    expect(resolveLanguagePromptName("yue")).toBe("Cantonese (粵語)");
    expect(resolveLanguagePromptName("en")).toBe("English");
    expect(resolveLanguagePromptName("  Colloquial Malaysian Malay  ")).toBe(
      "Colloquial Malaysian Malay"
    );

    // Recent languages: ignore auto, dedupe case-insensitively, max 6
    recordRecentLanguage("auto");
    expect(getRecentLanguages()).toEqual([]);

    for (const lang of ["ms", "ja", "ko", "yue", "fr", "de", "es"]) {
      recordRecentLanguage(lang);
    }
    expect(getRecentLanguages()).toEqual(["es", "de", "fr", "yue", "ko", "ja"]);

    // Re-recording an existing entry moves it to front without duplicates
    recordRecentLanguage("YUE");
    expect(getRecentLanguages()).toEqual(["YUE", "es", "de", "fr", "ko", "ja"]);
  });

  it("preserves custom free-text dialects across StudioProfile save/apply and passes resolved prompt names to LLM", async () => {
    const saved = await saveProfile({
      name: "Manglish / Malay Slang",
      engineMode: "ai",
      defaultSourceLang: "en",
      defaultTargetLang: "Colloquial Malaysian Malay",
      qcProfile: "youtube",
    });

    const applied = await applyProfile(saved.id);
    expect(applied?.profile.defaultTargetLang).toBe("Colloquial Malaysian Malay");

    const doc: SubtitleDocument = {
      id: "doc-step13",
      fileName: "clip.srt",
      sourceFormat: "srt",
      detectedEncoding: "utf-8",
      encodingConfidence: 1,
      encodingNeedsReview: false,
      cues: [
        {
          id: "c1",
          index: 1,
          startMs: 1000,
          endMs: 3000,
          rawText: "Let's grab dinner.",
          plainText: "Let's grab dinner.",
        },
      ],
      warnings: [],
      rawMetadata: {},
    };

    const capturedSystemPrompts: string[] = [];
    const mockConfig: ProviderConfig = {
      provider: "gemini",
      apiKey: "test-key",
      model: "gemini-helium",
      geminiThinkingLevel: "low",
      speedPreset: "turbo",
      maxSpendUsd: 2,
    };

    const mockCall = async (_cfg: ProviderConfig, messages: AiMessage[]) => {
      capturedSystemPrompts.push(messages[0]?.content ?? "");
      return {
        content: JSON.stringify({
          translations: [{ id: "c1", text: "Jom makan malam lah." }],
        }),
        inputTokens: 20,
        outputTokens: 10,
        rawStatus: 200,
      };
    };

    await translateDocument({
      doc,
      sourceLang: "en",
      targetLang: "yue",
      config: mockConfig,
      callFn: mockCall,
      checkpointAdapter: createMemoryCheckpointAdapter(),
      batchDelayMs: 0,
      retryDelayBaseMs: 0,
    });
    expect(capturedSystemPrompts[0]).toContain("Cantonese (粵語)");

    await translateDocument({
      doc,
      sourceLang: "en",
      targetLang: "Colloquial Malaysian Malay",
      config: mockConfig,
      callFn: mockCall,
      checkpointAdapter: createMemoryCheckpointAdapter(),
      batchDelayMs: 0,
      retryDelayBaseMs: 0,
    });
    expect(capturedSystemPrompts[1]).toContain("Colloquial Malaysian Malay");
  });
});
