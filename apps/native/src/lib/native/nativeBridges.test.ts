import { describe, expect, it, vi } from "vitest";
import { parseSubtitles } from "@subtitle-studio/core/subtitles";
import {
  generateProfileUuid,
  type ProjectRecord,
  type StudioProfile,
} from "@subtitle-studio/core/storage";
import {
  NativeProfileStorageAdapter,
  sanitizeStorageKey,
  type TauriStorageBridge,
} from "./nativeProfileAdapter";
import {
  DEFAULT_OLLAMA_BASE_URL,
  buildOllamaOpenAiBaseUrl,
  createNativeFetch,
  fetchLocalAiModels,
  fetchOllamaModels,
  normalizeOllamaBaseUrl,
  translateBatchWithMtDirect,
  translateDocumentDirect,
} from "./nativeHttp";
import {
  extractBaseFileName,
  openSubtitleFile,
  openVideoFile,
  saveSubtitleFile,
} from "./nativeFs";

function createMockTauriStorageBridge(): TauriStorageBridge {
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
      let nextRev: number;
      if (typeof expectedMinRevision === "number") {
        if (expectedMinRevision < currentRev) {
          throw new Error(
            `STALE_REVISION: incoming revision ${expectedMinRevision} is older than stored revision ${currentRev}.`
          );
        }
        nextRev = Math.max(expectedMinRevision, currentRev);
      } else {
        nextRev = currentRev + 1;
      }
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

describe("NativeProfileStorageAdapter", () => {
  it("persists profiles, strips secrets from sync payloads, and supports soft-delete + merge", async () => {
    const adapter = new NativeProfileStorageAdapter(
      createMockTauriStorageBridge()
    );
    const id = generateProfileUuid();
    const now = Date.now();

    const profileWithAccidentalKey = {
      id,
      schemaVersion: 1 as const,
      name: "Ollama Local",
      engineMode: "ai" as const,
      aiConfig: {
        provider: "custom" as const,
        model: "qwen3:14b",
        baseUrl: "http://127.0.0.1:11434/v1",
        speedPreset: "balanced" as const,
        maxSpendUsd: 0,
        apiKey: "sk-must-be-stripped",
      },
      defaultSourceLang: "en",
      defaultTargetLang: "ms",
      qcProfile: "netflix-adult" as const,
      ownerId: null,
      syncStatus: "local-only" as const,
      revision: 1,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    } as unknown as StudioProfile;

    await adapter.upsertProfile(profileWithAccidentalKey);
    await adapter.setActiveProfileId(id);

    const listed = await adapter.listProfiles();
    expect(listed).toHaveLength(1);
    expect(listed[0].name).toBe("Ollama Local");
    expect("apiKey" in (listed[0].aiConfig ?? {})).toBe(false);
    expect(await adapter.getActiveProfileId()).toBe(id);

    const syncPayload = await adapter.exportSyncPayload();
    expect(JSON.stringify(syncPayload)).not.toContain("sk-must-be-stripped");

    await adapter.deleteProfile(id);
    expect(await adapter.listProfiles()).toHaveLength(0);
    expect(await adapter.listProfiles({ includeDeleted: true })).toHaveLength(1);
    expect(await adapter.getActiveProfileId()).toBeNull();
  });

  it("enforces monotonic revision guard on project saves and rejects stale writes", async () => {
    const adapter = new NativeProfileStorageAdapter(
      createMockTauriStorageBridge()
    );
    const sampleDoc = parseSubtitles(
      new TextEncoder().encode("1\n00:00:01,000 --> 00:00:03,000\nHello world\n"),
      "demo.srt"
    );

    const rev2Record: ProjectRecord = {
      id: sampleDoc.id,
      fileName: "demo.srt",
      updatedAt: 2000,
      revision: 2,
      doc: sampleDoc,
    };
    const rev1StaleRecord: ProjectRecord = {
      id: sampleDoc.id,
      fileName: "demo.srt",
      updatedAt: 1500,
      revision: 1,
      doc: { ...sampleDoc, fileName: "stale.srt" },
    };

    expect(await adapter.saveProject(rev2Record)).toBe(true);
    expect(await adapter.saveProject(rev1StaleRecord)).toBe(false);

    const loaded = await adapter.loadProject(sampleDoc.id);
    expect(loaded?.fileName).toBe("demo.srt");
    expect(loaded?.revision).toBe(2);
  });

  it("persists Term Lock glossaries and falls back cleanly in browser preview mode", async () => {
    const fallbackAdapter = new NativeProfileStorageAdapter();
    const hydrated = await fallbackAdapter.ensureDefaultGlossary();
    expect(hydrated.glossaries).toHaveLength(1);
    expect(hydrated.termLockEnabled).toBe(true);

    const updated = await fallbackAdapter.upsertGlossary({
      ...hydrated.glossaries[0],
      terms: [
        {
          id: "t1",
          source: "Aether Gate",
          target: "Gerbang Aether",
          caseSensitive: false,
          wholeWord: true,
          enabled: true,
        },
      ],
    });
    expect(updated.terms).toHaveLength(1);

    await fallbackAdapter.setTermLockEnabled(false);
    expect(await fallbackAdapter.getTermLockEnabled()).toBe(false);
    expect(sanitizeStorageKey("../bad/key name!")).toBe("___bad_key_name_");
  });
});

describe("nativeHttp transport & Ollama helpers", () => {
  it("normalizes local, LAN, and HTTPS Ollama URLs consistently", () => {
    expect(normalizeOllamaBaseUrl("")).toBe(DEFAULT_OLLAMA_BASE_URL);
    expect(normalizeOllamaBaseUrl("http://127.0.0.1:11434/v1/")).toBe(
      "http://127.0.0.1:11434"
    );
    expect(normalizeOllamaBaseUrl("https://ollama.nifael06.site/api/tags")).toBe(
      "https://ollama.nifael06.site"
    );
    expect(normalizeOllamaBaseUrl("192.168.1.50:11434")).toBe(
      "http://192.168.1.50:11434"
    );
    expect(buildOllamaOpenAiBaseUrl("https://ollama.nifael06.site/")).toBe(
      "https://ollama.nifael06.site/v1"
    );
  });

  it("parses Ollama /api/tags model catalog cleanly", async () => {
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      expect(String(input)).toBe("https://ollama.nifael06.site/api/tags");
      return new Response(
        JSON.stringify({
          models: [
            {
              name: "qwen3:14b",
              size: 9_000_000_000,
              details: {
                parameter_size: "14.8B",
                quantization_level: "Q4_K_M",
                family: "qwen3",
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as unknown as typeof fetch;

    const result = await fetchOllamaModels("https://ollama.nifael06.site/v1", {
      fetchFn: mockFetch,
    });
    expect(result.ok).toBe(true);
    expect(result.models).toHaveLength(1);
    expect(result.models[0]).toMatchObject({
      name: "qwen3:14b",
      parameterSize: "14.8B",
    });
  });

  it("discovers OpenAI-compatible Local AI models (/v1/models) for LM Studio / llama.cpp with optional Bearer auth", async () => {
    const requestedUrls: string[] = [];
    let authHeader: string | null = null;
    const mockFetch = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        requestedUrls.push(url);
        const headers = new Headers(init?.headers);
        authHeader = headers.get("Authorization");
        if (url.endsWith("/v1/models")) {
          return new Response(
            JSON.stringify({
              data: [
                { id: "qwen2.5-7b-instruct", owned_by: "lmstudio" },
                { id: "gemma-3-12b-it", owned_by: "llama.cpp" },
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        return new Response("Not Found", { status: 404 });
      }
    ) as unknown as typeof fetch;

    const result = await fetchLocalAiModels("http://127.0.0.1:1234", {
      apiKey: "local-secret-token",
      fetchFn: mockFetch,
    });

    expect(result.ok).toBe(true);
    expect(result.protocol).toBe("openai");
    expect(requestedUrls[0]).toBe("http://127.0.0.1:1234/v1/models");
    expect(authHeader).toBe("Bearer local-secret-token");
    expect(result.models.map((m) => m.name)).toEqual([
      "qwen2.5-7b-instruct",
      "gemma-3-12b-it",
    ]);
  });

  it("routes Direct MT (including DeepL) and Direct AI through native Rust HTTP without ever calling /api/mt-proxy", async () => {
    const calls: string[] = [];
    const mockTauriFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      if (url.includes("api-free.deepl.com")) {
        return new Response(
          JSON.stringify({ translations: [{ text: "Helo dunia" }] }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  translations: [{ id: "cue-1", text: "Helo dunia" }],
                }),
              },
            },
          ],
          usage: { prompt_tokens: 20, completion_tokens: 10 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as unknown as typeof fetch;

    const deps = { isTauri: () => true, tauriFetch: mockTauriFetch };

    // Direct DeepL MT call must hit api-free.deepl.com directly, NEVER /api/mt-proxy
    const mtRes = await translateBatchWithMtDirect(
      ["Hello world"],
      "en",
      "ms",
      {
        provider: "deepl",
        apiKey: "test-key:fx",
        deepLApiTier: "free",
        useProxy: true, // must be forced false by native direct bridge
        speedPreset: "turbo",
      },
      {},
      deps
    );
    expect(mtRes.translations).toEqual(["Helo dunia"]);
    expect(calls[0]).toBe("https://api-free.deepl.com/v2/translate");
    expect(calls.some((u) => u.includes("/api/mt-proxy"))).toBe(false);

    // Direct AI call uses tauriFetch
    const doc = parseSubtitles(
      new TextEncoder().encode("1\n00:00:01,000 --> 00:00:03,000\nHello world\n"),
      "test.srt"
    );
    const cueId = doc.cues[0].id;
    const aiFetch = vi.fn(async (input: RequestInfo | URL) => {
      calls.push(String(input));
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  translations: [{ id: cueId, text: "Helo dunia" }],
                }),
              },
            },
          ],
          usage: { prompt_tokens: 12, completion_tokens: 8 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as unknown as typeof fetch;

    const aiRes = await translateDocumentDirect(
      {
        doc,
        targetLang: "ms",
        config: {
          provider: "custom",
          apiKey: "",
          model: "qwen3:14b",
          baseUrl: "http://127.0.0.1:11434/v1",
          speedPreset: "turbo",
          maxSpendUsd: 0,
        },
        batchDelayMs: 0,
      },
      { isTauri: () => true, tauriFetch: aiFetch }
    );
    expect(aiRes.status).toBe("completed");
    expect(aiRes.doc.cues[0].translatedText).toBe("Helo dunia");
    expect(calls).toContain("http://127.0.0.1:11434/v1/chat/completions");

    // Browser fallback delegates cleanly
    const browserFetch = vi.fn(async () => new Response("ok")) as unknown as typeof fetch;
    const fn = createNativeFetch({ isTauri: () => false, browserFetch });
    await fn("https://example.com");
    expect(browserFetch).toHaveBeenCalledTimes(1);
  });
});

describe("nativeFs open/save/cancel/error handling", () => {
  it("opens subtitle raw bytes cleanly and handles dialog cancel", async () => {
    const raw = new TextEncoder().encode("1\n00:00:01,000 --> 00:00:02,000\nHi\n");
    const opened = await openSubtitleFile({
      isTauri: () => true,
      openDialog: vi.fn(async () => "/home/user/episode_01.srt") as never,
      readFile: vi.fn(async () => raw) as never,
    });
    expect(opened.cancelled).toBe(false);
    if (!opened.cancelled) {
      expect(opened.fileName).toBe("episode_01.srt");
      expect(opened.filePath).toBe("/home/user/episode_01.srt");
      expect(opened.bytes.byteLength).toBe(raw.byteLength);
    }

    const cancelled = await openSubtitleFile({
      isTauri: () => true,
      openDialog: vi.fn(async () => null) as never,
      readFile: vi.fn() as never,
    });
    expect(cancelled.cancelled).toBe(true);
  });

  it("supports quick-save overwrite, Save As cancel, and Android content:// write errors", async () => {
    const writeSpy = vi.fn(async () => {});
    const saveDialogSpy = vi.fn(async () => "/tmp/exported.ass");

    // Quick-save overwrites existing desktop path without prompting save dialog
    const quickRes = await saveSubtitleFile(
      {
        defaultName: "ep01.srt",
        content: "1\n00:00:01,000 --> 00:00:02,000\nHi\n",
        currentPath: "/home/user/ep01.srt",
      },
      {
        isTauri: () => true,
        saveDialog: saveDialogSpy as never,
        writeTextFile: writeSpy as never,
      }
    );
    expect(quickRes.saved).toBe(true);
    expect(saveDialogSpy).not.toHaveBeenCalled();
    expect(writeSpy).toHaveBeenCalledWith(
      "/home/user/ep01.srt",
      expect.stringContaining("Hi")
    );

    // Cancelled Save As
    const cancelRes = await saveSubtitleFile(
      { defaultName: "ep01.ass", content: "[Script Info]", forceSaveAs: true },
      {
        isTauri: () => true,
        saveDialog: vi.fn(async () => null) as never,
        writeTextFile: writeSpy as never,
      }
    );
    expect(cancelRes.saved).toBe(false);
    expect(cancelRes.cancelled).toBe(true);

    // Android content:// URI write error surfaces actionable notice
    const androidErrRes = await saveSubtitleFile(
      {
        defaultName: "ep01.srt",
        content: "1\n00:00:01,000 --> 00:00:02,000\nHi\n",
        forceSaveAs: true,
      },
      {
        isTauri: () => true,
        saveDialog: vi.fn(
          async () => "content://com.android.externalstorage.documents/document/primary%3ADownload%2Fep01.srt"
        ) as never,
        writeTextFile: vi.fn(async () => {
          throw new Error("Permission denied on content:// URI");
        }) as never,
      }
    );
    expect(androidErrRes.saved).toBe(false);
    expect(androidErrRes.isAndroidContentUriError).toBe(true);
    expect(androidErrRes.error).toContain("Save As");
    expect(
      extractBaseFileName(
        "content://com.android.externalstorage.documents/document/primary%3ADownload%2Fep01.srt"
      )
    ).toBe("ep01.srt");
  });

  it("prefers Android SAF pickVideoDocument for real video filenames and falls back to desktop dialog", async () => {
    const openDialogSpy = vi.fn(async () => "/home/user/movie.mkv");
    const safUri =
      "content://com.android.externalstorage.documents/document/primary%3AMovies%2FFrieren%20-%2001.mkv";

    const androidOpened = await openVideoFile({
      isTauri: () => true,
      pickVideoDocument: async () => ({
        supported: true,
        cancelled: false,
        uri: safUri,
        name: "Frieren - 01.mkv",
      }),
      openDialog: openDialogSpy as never,
    });
    expect(androidOpened.cancelled).toBe(false);
    if (!androidOpened.cancelled) {
      expect(androidOpened.name).toBe("Frieren - 01.mkv");
      expect(androidOpened.uri).toBe(safUri);
      expect(androidOpened.rawPath).toBe(safUri);
    }
    expect(openDialogSpy).not.toHaveBeenCalled();

    const androidCancelled = await openVideoFile({
      isTauri: () => true,
      pickVideoDocument: async () => ({
        supported: true,
        cancelled: true,
        uri: null,
        name: null,
      }),
      openDialog: openDialogSpy as never,
    });
    expect(androidCancelled.cancelled).toBe(true);
    expect(openDialogSpy).not.toHaveBeenCalled();

    const desktopOpened = await openVideoFile({
      isTauri: () => true,
      pickVideoDocument: async () => ({
        supported: false,
        cancelled: false,
        uri: null,
        name: null,
      }),
      openDialog: openDialogSpy as never,
    });
    expect(desktopOpened.cancelled).toBe(false);
    if (!desktopOpened.cancelled) {
      expect(desktopOpened.name).toBe("movie.mkv");
      expect(desktopOpened.rawPath).toBe("/home/user/movie.mkv");
    }
    expect(openDialogSpy).toHaveBeenCalledTimes(1);
  });
});
