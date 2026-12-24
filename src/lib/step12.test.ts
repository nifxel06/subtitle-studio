import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { MtProviderId } from "@/lib/ai/mt";
import { AI_PROVIDER_LINKS, MT_PROVIDER_LINKS } from "@/lib/ai/provider-links";
import { PROVIDER_DEFAULTS, type ProviderId } from "@/lib/ai/providers";
import {
  LocalProfileStorageAdapter,
  applyProfile,
  clearAllKeys,
  deleteProfile,
  exportWorkspaceBackup,
  generateProfileUuid,
  getActiveProfileId,
  getProfileStorageAdapter,
  getStorageMode,
  hasCompletedSetup,
  listProfiles,
  loadProfileKeys,
  loadProfileWithKeys,
  loadProviderConfig,
  markSetupCompleted,
  renameProfile,
  saveProfile,
  setProfileStorageAdapter,
  setStorageMode,
  type ProfileStorageAdapter,
  type ProfileSyncPayload,
  type StudioProfile,
} from "@/lib/storage";
import type { SubtitleDocument } from "@/lib/subtitles/types";

const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function createMemoryWebStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? (map.get(key) ?? null) : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

describe("Step 12: Provider Portal Links Registry", () => {
  it("provides valid HTTPS keyUrl, buttonLabel, and hint for every AI and MT provider", () => {
    const aiProviders: ProviderId[] = [
      "openrouter",
      "gemini",
      "openai",
      "anthropic",
      "deepseek",
      "custom",
    ];
    for (const pid of aiProviders) {
      const entry = AI_PROVIDER_LINKS[pid];
      expect(entry, `Missing AI link for ${pid}`).toBeDefined();
      expect(entry.keyUrl).toMatch(/^https:\/\//);
      expect(entry.buttonLabel.trim().length).toBeGreaterThan(0);
      expect(entry.hint.trim().length).toBeGreaterThan(0);
    }

    const mtProviders: MtProviderId[] = [
      "mymemory",
      "chrome-builtin",
      "google-translate",
      "microsoft-translator",
      "deepl",
      "libretranslate",
    ];
    for (const pid of mtProviders) {
      const entry = MT_PROVIDER_LINKS[pid];
      expect(entry, `Missing MT link for ${pid}`).toBeDefined();
      expect(entry.keyUrl).toMatch(/^https:\/\//);
      expect(entry.buttonLabel.trim().length).toBeGreaterThan(0);
      expect(entry.hint.trim().length).toBeGreaterThan(0);
    }

    // Spot-check exact canonical URLs
    expect(AI_PROVIDER_LINKS.openrouter.keyUrl).toBe(
      "https://openrouter.ai/settings/keys"
    );
    expect(AI_PROVIDER_LINKS.openrouter.modelsUrl).toBe(
      "https://openrouter.ai/models"
    );
    expect(AI_PROVIDER_LINKS.anthropic.keyUrl).toBe(
      "https://platform.claude.com/keys/api-keys"
    );
    expect(MT_PROVIDER_LINKS["microsoft-translator"].regionUrl).toMatch(
      /^https:\/\/learn\.microsoft\.com\//
    );
  });
});

describe("Step 12: Sync-Ready ProfileStorageAdapter, Tombstones, Merge & Key Isolation", () => {
  const originalWindow = globalThis.window;

  beforeEach(() => {
    setProfileStorageAdapter(new LocalProfileStorageAdapter());
    clearAllKeys();
    setStorageMode("session");
    markSetupCompleted(false);
  });

  afterEach(() => {
    clearAllKeys();
    setProfileStorageAdapter(new LocalProfileStorageAdapter());
    Object.defineProperty(globalThis, "window", {
      value: originalWindow,
      configurable: true,
      writable: true,
    });
  });

  it("generates RFC 4122 UUID v4, sync metadata, increments revision on updates, and handles soft-delete tombstones", async () => {
    const created = await saveProfile(
      {
        name: "Gemini Malay",
        engineMode: "ai",
        aiConfig: {
          provider: "gemini",
          apiKey: "secret-gemini-key-should-never-enter-profile",
          model: PROVIDER_DEFAULTS.gemini.defaultModel,
          geminiThinkingLevel: "low",
          speedPreset: "balanced",
          maxSpendUsd: 1.0,
        },
        defaultSourceLang: "en",
        defaultTargetLang: "Malay",
        qcProfile: "netflix-adult",
      },
      { aiKey: "secret-gemini-key-should-never-enter-profile" }
    );

    expect(created.id).toMatch(UUID_V4_REGEX);
    expect(created.schemaVersion).toBe(1);
    expect(created.ownerId).toBeNull();
    expect(created.syncStatus).toBe("local-only");
    expect(created.revision).toBe(1);
    expect(created.deletedAt).toBeNull();
    expect(JSON.stringify(created)).not.toContain(
      "secret-gemini-key-should-never-enter-profile"
    );

    // Update profile -> revision increments, createdAt preserved
    const updated = await saveProfile({
      id: created.id,
      name: "Gemini Malay Pro",
      engineMode: "ai",
      aiConfig: created.aiConfig,
      defaultSourceLang: "en",
      defaultTargetLang: "Malay",
      qcProfile: "netflix-kids",
    });

    expect(updated.id).toBe(created.id);
    expect(updated.createdAt).toBe(created.createdAt);
    expect(updated.revision).toBe(2);
    expect(updated.updatedAt).toBeGreaterThanOrEqual(created.updatedAt);

    // Rename bumps revision again
    const renamed = await renameProfile(created.id, "Gemini Subtitle Profile");
    expect(renamed?.name).toBe("Gemini Subtitle Profile");
    expect(renamed?.revision).toBe(3);

    // Apply profile hydrates active provider config + key
    const applied = await applyProfile(created.id);
    expect(applied?.aiConfig?.apiKey).toBe(
      "secret-gemini-key-should-never-enter-profile"
    );
    expect(await getActiveProfileId()).toBe(created.id);

    // Soft-delete hides profile from default listProfiles(), keeps tombstone in exportSyncPayload(), wipes keys
    await deleteProfile(created.id);
    expect(await listProfiles()).toEqual([]);
    expect(await getActiveProfileId()).toBeNull();
    expect(loadProfileKeys(created.id)).toEqual({});

    const withDeleted = await listProfiles({ includeDeleted: true });
    expect(withDeleted).toHaveLength(1);
    expect(withDeleted[0].deletedAt).not.toBeNull();
    expect(withDeleted[0].revision).toBe(4);

    const payload = await getProfileStorageAdapter().exportSyncPayload();
    expect(payload.schemaVersion).toBe(1);
    expect(payload.profiles).toHaveLength(1);
    expect(payload.profiles[0].deletedAt).not.toBeNull();
    expect(JSON.stringify(payload)).not.toContain(
      "secret-gemini-key-should-never-enter-profile"
    );
  });

  it("merges remote profiles deterministically (newer remote, newer local, tombstones) with zero key leakage", async () => {
    const adapter = new LocalProfileStorageAdapter();
    setProfileStorageAdapter(adapter);

    const baseTime = 1_750_000_000_000;
    const idRemoteWins = generateProfileUuid();
    const idLocalWins = generateProfileUuid();
    const idTombstone = generateProfileUuid();
    const idNewRemote = generateProfileUuid();

    await adapter.upsertProfile({
      id: idRemoteWins,
      schemaVersion: 1,
      name: "Old Local Name",
      engineMode: "ai",
      defaultSourceLang: "en",
      defaultTargetLang: "Malay",
      qcProfile: "youtube",
      ownerId: null,
      syncStatus: "local-only",
      revision: 1,
      createdAt: baseTime,
      updatedAt: baseTime + 100,
      deletedAt: null,
    });

    await adapter.upsertProfile({
      id: idLocalWins,
      schemaVersion: 1,
      name: "Newer Local Edit",
      engineMode: "mt",
      defaultSourceLang: "en",
      defaultTargetLang: "Spanish",
      qcProfile: "netflix-adult",
      ownerId: null,
      syncStatus: "pending-sync",
      revision: 3,
      createdAt: baseTime,
      updatedAt: baseTime + 5000,
      deletedAt: null,
    });

    await adapter.upsertProfile({
      id: idTombstone,
      schemaVersion: 1,
      name: "Will Be Deleted Remotely",
      engineMode: "mt",
      defaultSourceLang: "en",
      defaultTargetLang: "French",
      qcProfile: "youtube",
      ownerId: null,
      syncStatus: "synced",
      revision: 1,
      createdAt: baseTime,
      updatedAt: baseTime + 200,
      deletedAt: null,
    });
    await adapter.setActiveProfileId(idTombstone);

    // Remote payload tries to smuggle an apiKey inside aiConfig — adapter must strip it!
    const remoteWithSmuggledKey = {
      id: idNewRemote,
      schemaVersion: 1 as const,
      name: "Brand New Remote",
      engineMode: "ai" as const,
      aiConfig: {
        provider: "openai" as const,
        model: "gpt-6-luna",
        speedPreset: "balanced" as const,
        maxSpendUsd: 2,
        apiKey: "smuggled-secret-must-be-stripped",
      },
      defaultSourceLang: "en",
      defaultTargetLang: "Japanese",
      qcProfile: "netflix-adult" as const,
      ownerId: "user-v2-123",
      syncStatus: "synced" as const,
      revision: 1,
      createdAt: baseTime + 1000,
      updatedAt: baseTime + 1000,
      deletedAt: null,
    } as unknown as StudioProfile;

    const result = await adapter.mergeRemoteProfiles([
      {
        id: idRemoteWins,
        schemaVersion: 1,
        name: "Newer Remote Name",
        engineMode: "ai",
        defaultSourceLang: "en",
        defaultTargetLang: "Malay",
        qcProfile: "netflix-adult",
        ownerId: "user-v2-123",
        syncStatus: "synced",
        revision: 2,
        createdAt: baseTime,
        updatedAt: baseTime + 2000,
        deletedAt: null,
      },
      {
        id: idLocalWins,
        schemaVersion: 1,
        name: "Stale Remote Name",
        engineMode: "mt",
        defaultSourceLang: "en",
        defaultTargetLang: "Spanish",
        qcProfile: "youtube",
        ownerId: "user-v2-123",
        syncStatus: "synced",
        revision: 2,
        createdAt: baseTime,
        updatedAt: baseTime + 1500,
        deletedAt: null,
      },
      {
        id: idTombstone,
        schemaVersion: 1,
        name: "Will Be Deleted Remotely",
        engineMode: "mt",
        defaultSourceLang: "en",
        defaultTargetLang: "French",
        qcProfile: "youtube",
        ownerId: "user-v2-123",
        syncStatus: "synced",
        revision: 2,
        createdAt: baseTime,
        updatedAt: baseTime + 3000,
        deletedAt: baseTime + 3000,
      },
      remoteWithSmuggledKey,
    ]);

    // 3 adopted (idRemoteWins, idTombstone, idNewRemote); 2 diverged conflicts (idRemoteWins, idLocalWins)
    expect(result.updatedCount).toBe(3);
    expect(result.conflictCount).toBe(2);

    const byId = new Map(result.merged.map((p) => [p.id, p]));
    expect(byId.get(idRemoteWins)?.name).toBe("Newer Remote Name");
    expect(byId.get(idLocalWins)?.name).toBe("Newer Local Edit");
    expect(byId.get(idTombstone)?.deletedAt).toBe(baseTime + 3000);
    expect(await adapter.getActiveProfileId()).toBeNull();

    // Verify smuggled secret was stripped completely
    expect(JSON.stringify(result.merged)).not.toContain(
      "smuggled-secret-must-be-stripped"
    );
  });

  it("supports swapping ProfileStorageAdapter cleanly via setProfileStorageAdapter", async () => {
    const stored: StudioProfile[] = [];
    let active: string | null = null;

    const mockCloudAdapter: ProfileStorageAdapter = {
      kind: "cloud",
      async listProfiles() {
        return [...stored];
      },
      async getProfile(id) {
        return stored.find((p) => p.id === id) ?? null;
      },
      async getActiveProfileId() {
        return active;
      },
      async setActiveProfileId(id) {
        active = id;
      },
      async upsertProfile(profile) {
        stored.push(profile);
        return profile;
      },
      async deleteProfile(id) {
        const idx = stored.findIndex((p) => p.id === id);
        if (idx >= 0) stored.splice(idx, 1);
      },
      async exportSyncPayload(): Promise<ProfileSyncPayload> {
        return { schemaVersion: 1, exportedAt: Date.now(), profiles: [...stored] };
      },
      async mergeRemoteProfiles() {
        return { merged: [...stored], updatedCount: 0, conflictCount: 0 };
      },
      async listGlossaries() {
        return [];
      },
      async getGlossary() {
        return null;
      },
      async upsertGlossary(g) {
        return g;
      },
      async deleteGlossary() {},
      async getActiveGlossaryId() {
        return null;
      },
      async setActiveGlossaryId() {},
      async getTermLockEnabled() {
        return true;
      },
      async setTermLockEnabled() {},
    };

    setProfileStorageAdapter(mockCloudAdapter);
    expect(getProfileStorageAdapter().kind).toBe("cloud");

    const saved = await saveProfile({
      name: "Cloud Adapter Test",
      engineMode: "mt",
      defaultSourceLang: "en",
      defaultTargetLang: "Malay",
      qcProfile: "youtube",
    });

    expect(stored).toHaveLength(1);
    expect(stored[0].id).toBe(saved.id);
    expect((await listProfiles())[0].name).toBe("Cloud Adapter Test");
  });

  it("keeps keys out of localStorage in session mode, migrates on local mode, wipes on clearAllKeys, and excludes keys from .subproj.json", async () => {
    const mockLocalStorage = createMemoryWebStorage();
    const mockSessionStorage = createMemoryWebStorage();

    Object.defineProperty(globalThis, "window", {
      value: {
        localStorage: mockLocalStorage,
        sessionStorage: mockSessionStorage,
      },
      configurable: true,
      writable: true,
    });

    setProfileStorageAdapter(new LocalProfileStorageAdapter());
    clearAllKeys();
    setStorageMode("session");
    expect(getStorageMode()).toBe("session");

    const secretAiKey = "sk-live-secret-session-only-999";
    const secretMtKey = "deepl-secret-session-only-888";

    const profile = await saveProfile(
      {
        name: "Strict Isolation Profile",
        engineMode: "hybrid",
        aiConfig: {
          provider: "openai",
          model: "gpt-6-luna",
          speedPreset: "balanced",
          maxSpendUsd: 1,
        },
        mtConfig: {
          provider: "deepl",
          deepLApiTier: "free",
          useProxy: true,
          speedPreset: "balanced",
          maxSpendUsd: 1,
        },
        defaultSourceLang: "en",
        defaultTargetLang: "Malay",
        qcProfile: "youtube",
      },
      { aiKey: secretAiKey, mtKey: secretMtKey }
    );

    // Inspect raw localStorage: profile metadata exists there, but ZERO secrets!
    const allLocalValues = Array.from({ length: mockLocalStorage.length }, (_, i) => {
      const k = mockLocalStorage.key(i);
      return k ? mockLocalStorage.getItem(k) : "";
    }).join("\n");
    expect(allLocalValues).toContain("Strict Isolation Profile");
    expect(allLocalValues).not.toContain(secretAiKey);
    expect(allLocalValues).not.toContain(secretMtKey);

    // Keys exist in sessionStorage
    const loadedSession = await loadProfileWithKeys(profile.id);
    expect(loadedSession?.keys.aiKey).toBe(secretAiKey);
    expect(loadedSession?.keys.mtKey).toBe(secretMtKey);

    // Switch to local mode -> keys migrate from sessionStorage to localStorage
    setStorageMode("local");
    expect(getStorageMode()).toBe("local");
    expect(mockSessionStorage.getItem("subtitle_studio_profile_keys")).toBeNull();
    expect(mockLocalStorage.getItem("subtitle_studio_profile_keys")).toContain(
      secretAiKey
    );

    // Exported workspace backup (.subproj.json) NEVER contains any keys
    const sampleDoc: SubtitleDocument = {
      id: "doc-1",
      fileName: "ep01.srt",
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
          rawText: "Hello",
          plainText: "Hello",
        },
      ],
      warnings: [],
      rawMetadata: {},
    };
    const backupJson = exportWorkspaceBackup([sampleDoc], {}, "youtube");
    expect(backupJson).not.toContain(secretAiKey);
    expect(backupJson).not.toContain(secretMtKey);

    // clearAllKeys() wipes both active provider configs AND all per-profile keys
    await applyProfile(profile.id);
    expect(loadProviderConfig("openai")?.apiKey).toBe(secretAiKey);

    clearAllKeys();
    expect(loadProviderConfig("openai")).toBeNull();
    expect(loadProfileKeys(profile.id)).toEqual({});
    expect(mockLocalStorage.getItem("subtitle_studio_profile_keys")).toBeNull();
    expect(mockSessionStorage.getItem("subtitle_studio_profile_keys")).toBeNull();

    // First-run setup flag round-trip
    expect(hasCompletedSetup()).toBe(false);
    markSetupCompleted(true);
    expect(hasCompletedSetup()).toBe(true);
  });
});
