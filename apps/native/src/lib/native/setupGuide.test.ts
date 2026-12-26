import { describe, expect, it } from "vitest";
import {
  DEFAULT_GLOSSARY_ID,
  DEFAULT_GLOSSARY_NAME,
  sanitizeGlossaryProfile,
} from "@subtitle-studio/core/glossary";
import {
  NativeProfileStorageAdapter,
  type TauriStorageBridge,
} from "./nativeProfileAdapter";
import {
  detectDevicePlatform,
  evaluateSetupReadiness,
  getDefaultControlsTab,
  getPlatformVideoEngines,
  getProviderGuideSteps,
  shouldAutoCompleteReturningUser,
} from "./setupGuide";

function createInMemoryStorageBridge(): TauriStorageBridge {
  const store = new Map<string, { revision: number; payload: string }>();
  const keyOf = (ns: string, k: string) => `${ns}::${k}`;

  return {
    async readJson(namespace, key) {
      return store.get(keyOf(namespace, key))?.payload ?? null;
    },
    async writeJson(namespace, key, payload, expectedMinRevision) {
      JSON.parse(payload);
      const id = keyOf(namespace, key);
      const currentRev = store.get(id)?.revision ?? 0;
      const nextRev =
        typeof expectedMinRevision === "number"
          ? Math.max(expectedMinRevision, currentRev)
          : currentRev + 1;
      store.set(id, { revision: nextRev, payload });
      return nextRev;
    },
    async deleteJson(namespace, key) {
      return store.delete(keyOf(namespace, key));
    },
    async listKeys(namespace) {
      const prefix = `${namespace}::`;
      return Array.from(store.keys())
        .filter((k) => k.startsWith(prefix))
        .map((k) => k.slice(prefix.length))
        .sort();
    },
  };
}

describe("setupGuide platform & controls helpers", () => {
  it("returns strictly platform-appropriate video engine lists", () => {
    const androidEngines = getPlatformVideoEngines("android").map((e) => e.id);
    expect(androidEngines).toEqual(["media3", "libvlc"]);
    expect(androidEngines).not.toContain("gstreamer");
    expect(androidEngines).not.toContain("mpv");

    const linuxEngines = getPlatformVideoEngines("linux").map((e) => e.id);
    expect(linuxEngines).toEqual(["gstreamer", "mpv"]);
    expect(linuxEngines).not.toContain("media3");

    const windowsEngines = getPlatformVideoEngines("windows").map((e) => e.id);
    expect(windowsEngines).toEqual(["gstreamer"]);
  });

  it("defaults controls cheat sheet to touch on Android and keyboard on Desktop", () => {
    expect(getDefaultControlsTab("android")).toBe("touch");
    expect(getDefaultControlsTab("linux")).toBe("keyboard");
    expect(getDefaultControlsTab("windows")).toBe("keyboard");
    expect(getDefaultControlsTab("web")).toBe("keyboard");
  });

  it("detects platform strings accurately", () => {
    expect(detectDevicePlatform("android")).toBe("android");
    expect(detectDevicePlatform("linux")).toBe("linux");
    expect(detectDevicePlatform("windows")).toBe("windows");
    expect(detectDevicePlatform("browser", "Mozilla/5.0 (Linux; Android 15)")).toBe(
      "android"
    );
    expect(detectDevicePlatform("browser", "Mozilla/5.0 (X11; Ubuntu)")).toBe(
      "web"
    );
  });

  it("provides plain-English setup steps for all four translation modes", () => {
    for (const kind of ["ollama", "byok", "mt", "hybrid"] as const) {
      const guide = getProviderGuideSteps(kind);
      expect(guide.title.length).toBeGreaterThan(4);
      expect(guide.steps.length).toBeGreaterThanOrEqual(3);
    }
  });
});

describe("setupGuide readiness & returning-user migration", () => {
  it("evaluates fresh install vs Ollama vs BYOK vs Direct MT readiness", () => {
    const fresh = evaluateSetupReadiness({
      settings: {},
      glossaryTermCount: 0,
    });
    expect(fresh.videoReady).toBe(true);
    expect(fresh.translationReady).toBe(false);
    expect(fresh.activeEngineLabel).toContain("BYOK AI");
    expect(fresh.hasCompletedSetup).toBe(false);
    expect(fresh.preferredStartMode).toBe("studio");
    expect(fresh.defaultSourceLang).toBe("en");
    expect(fresh.defaultTargetLang).toBe("ms");

    const localAiReady = evaluateSetupReadiness({
      settings: {
        engineMode: "ollama",
        ollamaBaseUrl: "https://ollama.example.com",
        ollamaModel: "qwen3:14b",
        hasCompletedSetup: true,
        preferredStartMode: "watch",
      },
      glossaryTermCount: 3,
    });
    expect(localAiReady.translationReady).toBe(true);
    expect(localAiReady.activeEngineLabel).toBe("Local AI");
    expect(localAiReady.translationSummary).toContain("qwen3:14b");
    expect(localAiReady.preferredStartMode).toBe("watch");
    expect(localAiReady.glossaryCount).toBe(3);

    const byokMissingKey = evaluateSetupReadiness({
      settings: {
        engineMode: "ai",
        aiConfig: {
          provider: "gemini",
          apiKey: "",
          model: "gemini-2.5-flash",
          baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
          speedPreset: "balanced",
          maxSpendUsd: 5,
        },
      },
      glossaryTermCount: 0,
    });
    expect(byokMissingKey.translationReady).toBe(false);

    const byokReady = evaluateSetupReadiness({
      settings: {
        engineMode: "ai",
        aiConfig: {
          provider: "gemini",
          apiKey: "test-local-key",
          model: "gemini-2.5-flash",
          baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
          speedPreset: "balanced",
          maxSpendUsd: 5,
        },
      },
      glossaryTermCount: 0,
    });
    expect(byokReady.translationReady).toBe(true);
    expect(byokReady.hasCompletedSetup).toBe(true);

    const mtZeroSetup = evaluateSetupReadiness({
      settings: {
        engineMode: "mt",
        mtConfig: {
          provider: "mymemory",
          useProxy: false,
          speedPreset: "balanced",
        },
      },
      glossaryTermCount: 0,
    });
    expect(mtZeroSetup.translationReady).toBe(true);
    expect(mtZeroSetup.translationSummary).toContain("5k/day");

    const mtWithEmail = evaluateSetupReadiness({
      settings: {
        engineMode: "mt",
        mtConfig: {
          provider: "mymemory",
          email: "user@example.com",
          useProxy: false,
          speedPreset: "balanced",
        },
      },
      glossaryTermCount: 0,
    });
    expect(mtWithEmail.translationReady).toBe(true);
    expect(mtWithEmail.translationSummary).toContain("50k/day");
  });

  it("auto-completes setup for returning users with saved keys, custom Ollama URL, or glossary terms", async () => {
    expect(shouldAutoCompleteReturningUser({}, 0)).toBe(false);
    expect(
      shouldAutoCompleteReturningUser(
        { ollamaBaseUrl: "http://127.0.0.1:11434" },
        0
      )
    ).toBe(false);
    expect(
      shouldAutoCompleteReturningUser(
        { ollamaBaseUrl: "https://ollama.nifael06.site" },
        0
      )
    ).toBe(true);
    expect(shouldAutoCompleteReturningUser({}, 2)).toBe(true);
    expect(
      shouldAutoCompleteReturningUser({ hasCompletedSetup: false }, 5)
    ).toBe(false);

    // Verify NativeProfileStorageAdapter.loadDeviceSettings() migrates returning users cleanly
    const freshAdapter = new NativeProfileStorageAdapter(
      createInMemoryStorageBridge()
    );
    const freshLoaded = await freshAdapter.loadDeviceSettings();
    expect(freshLoaded.hasCompletedSetup).toBe(false);
    expect(freshLoaded.preferredStartMode).toBe("studio");
    expect(freshLoaded.defaultSourceLang).toBe("en");
    expect(freshLoaded.defaultTargetLang).toBe("ms");

    const returningAdapter = new NativeProfileStorageAdapter(
      createInMemoryStorageBridge()
    );
    await returningAdapter.upsertGlossary(
      sanitizeGlossaryProfile({
        id: DEFAULT_GLOSSARY_ID,
        name: DEFAULT_GLOSSARY_NAME,
        terms: [
          {
            id: "term-1",
            source: "Aether",
            target: "Aether",
            caseSensitive: false,
            wholeWord: true,
            enabled: true,
          },
        ],
        createdAt: 1000,
        updatedAt: 1000,
        schemaVersion: 1,
        revision: 1,
        deletedAt: null,
      })
    );
    const returningLoaded = await returningAdapter.loadDeviceSettings();
    expect(returningLoaded.hasCompletedSetup).toBe(true);
  });
});
