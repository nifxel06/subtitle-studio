import { invoke } from "@tauri-apps/api/core";
import {
  DEFAULT_GLOSSARY_ID,
  DEFAULT_GLOSSARY_NAME,
  sanitizeGlossaryProfile,
  type GlossaryProfile,
} from "@subtitle-studio/core/glossary";
import {
  mergeProfileCollections,
  sanitizeProfileForStorage,
  type ProfileStorageAdapter,
  type ProfileSyncPayload,
  type ProjectRecord,
  type StudioProfile,
} from "@subtitle-studio/core/storage";
import type { MtProviderConfig, ProviderConfig } from "@subtitle-studio/core/ai";
import {
  DEFAULT_MAX_SNAPSHOTS,
  pruneSnapshots,
  type DocumentSnapshotRecord,
} from "@subtitle-studio/core/subtitles";
import { isTauriRuntime } from "../tauriRuntime";
import { DEFAULT_OLLAMA_BASE_URL, normalizeOllamaBaseUrl } from "./nativeHttp";
import {
  sanitizeSubtitleStyle,
  type SubtitleStyleSettings,
} from "./subtitleStyle";

export interface TauriStorageBridge {
  readJson(namespace: string, key: string): Promise<string | null>;
  writeJson(
    namespace: string,
    key: string,
    payload: string,
    expectedMinRevision?: number
  ): Promise<number>;
  deleteJson(namespace: string, key: string): Promise<boolean>;
  listKeys(namespace: string): Promise<string[]>;
}

export type StudioSplitPreset = "compact" | "balanced" | "wide";

export interface NativeDeviceSettings {
  theme?: "light" | "dark" | "system";
  engineMode?: "ollama" | "ai" | "mt" | "hybrid";
  ollamaBaseUrl?: string;
  ollamaModel?: string;
  localAiApiKey?: string;
  sourceLang?: string;
  targetLang?: string;
  defaultSourceLang?: string;
  defaultTargetLang?: string;
  preferredStartMode?: "watch" | "studio";
  hasCompletedSetup?: boolean;
  aiConfig?: ProviderConfig;
  mtConfig?: MtProviderConfig;
  videoEnginePreference?: "auto" | "gstreamer" | "mpv" | "media3" | "libvlc";
  studioSplitPreset?: StudioSplitPreset;
  studioVideoCollapsed?: boolean;
  subtitleStyle?: SubtitleStyleSettings;
}

interface StoredProfilesDocument {
  activeProfileId: string | null;
  profiles: StudioProfile[];
}

interface StoredGlossariesDocument {
  activeGlossaryId: string | null;
  termLockEnabled: boolean;
  glossaries: GlossaryProfile[];
}

interface StoredProjectsIndex {
  items: Array<{
    id: string;
    storageKey: string;
    fileName: string;
    filePath?: string;
    updatedAt: number;
    revision: number;
  }>;
}

const FALLBACK_PREFIX = "subtitle_studio_native_v1:";

/**
 * Sanitize an arbitrary ID into a valid Rust storage identifier (`[A-Za-z0-9_-]{1,128}`).
 */
export function sanitizeStorageKey(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 128);
  return cleaned.length > 0 ? cleaned : "default";
}

function createTauriInvokeBridge(): TauriStorageBridge {
  return {
    async readJson(namespace: string, key: string): Promise<string | null> {
      const result = await invoke<string | null>("storage_read_json", {
        namespace,
        key,
      });
      return result ?? null;
    },
    async writeJson(
      namespace: string,
      key: string,
      payload: string,
      expectedMinRevision?: number
    ): Promise<number> {
      return invoke<number>("storage_write_json", {
        namespace,
        key,
        payload,
        expectedMinRevision: expectedMinRevision ?? null,
      });
    },
    async deleteJson(namespace: string, key: string): Promise<boolean> {
      return invoke<boolean>("storage_delete_json", {
        namespace,
        key,
      });
    },
    async listKeys(namespace: string): Promise<string[]> {
      return invoke<string[]>("storage_list_keys", { namespace });
    },
  };
}

/**
 * Browser preview fallback implementing the exact same revision-checked atomic
 * JSON storage semantics using localStorage + an in-memory mirror.
 */
function createBrowserFallbackBridge(): TauriStorageBridge {
  const memory = new Map<string, { revision: number; payload: string }>();

  const fullKey = (namespace: string, key: string) =>
    `${FALLBACK_PREFIX}${namespace}:${key}`;

  const getStorage = (): Storage | null => {
    if (typeof window === "undefined") return null;
    try {
      return window.localStorage;
    } catch {
      return null;
    }
  };

  const readEntry = (
    namespace: string,
    key: string
  ): { revision: number; payload: string } | null => {
    const k = fullKey(namespace, key);
    const storage = getStorage();
    if (storage) {
      try {
        const raw = storage.getItem(k);
        if (raw) {
          const parsed = JSON.parse(raw) as {
            revision?: number;
            payload?: string;
          };
          if (typeof parsed.payload === "string") {
            const entry = {
              revision: typeof parsed.revision === "number" ? parsed.revision : 0,
              payload: parsed.payload,
            };
            memory.set(k, entry);
            return entry;
          }
        }
      } catch {
        // Fall through to memory cache
      }
    }
    return memory.get(k) ?? null;
  };

  return {
    async readJson(namespace: string, key: string): Promise<string | null> {
      return readEntry(namespace, key)?.payload ?? null;
    },
    async writeJson(
      namespace: string,
      key: string,
      payload: string,
      expectedMinRevision?: number
    ): Promise<number> {
      JSON.parse(payload);
      const existing = readEntry(namespace, key);
      const currentRev = existing?.revision ?? 0;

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

      const entry = { revision: nextRev, payload };
      const k = fullKey(namespace, key);
      memory.set(k, entry);

      const storage = getStorage();
      if (storage) {
        try {
          storage.setItem(k, JSON.stringify(entry));
        } catch {
          // Quota error — memory mirror remains consistent
        }
      }
      return nextRev;
    },
    async deleteJson(namespace: string, key: string): Promise<boolean> {
      const k = fullKey(namespace, key);
      const existed = memory.delete(k);
      const storage = getStorage();
      if (storage) {
        try {
          const had = storage.getItem(k) !== null;
          storage.removeItem(k);
          return existed || had;
        } catch {
          return existed;
        }
      }
      return existed;
    },
    async listKeys(namespace: string): Promise<string[]> {
      const prefix = `${FALLBACK_PREFIX}${namespace}:`;
      const keys = new Set<string>();
      for (const k of memory.keys()) {
        if (k.startsWith(prefix)) keys.add(k.slice(prefix.length));
      }
      const storage = getStorage();
      if (storage) {
        try {
          for (let i = 0; i < storage.length; i += 1) {
            const k = storage.key(i);
            if (k && k.startsWith(prefix)) {
              keys.add(k.slice(prefix.length));
            }
          }
        } catch {
          // Ignore storage enumeration failures
        }
      }
      return Array.from(keys).sort();
    },
  };
}

export class NativeProfileStorageAdapter implements ProfileStorageAdapter {
  readonly kind = "local" as const;
  private readonly bridge: TauriStorageBridge;

  constructor(bridge?: TauriStorageBridge) {
    if (bridge) {
      this.bridge = bridge;
    } else if (isTauriRuntime()) {
      this.bridge = createTauriInvokeBridge();
    } else {
      this.bridge = createBrowserFallbackBridge();
    }
  }

  private async readProfilesDoc(): Promise<StoredProfilesDocument> {
    try {
      const raw = await this.bridge.readJson("root", "profile");
      if (!raw) {
        return { activeProfileId: null, profiles: [] };
      }
      const parsed = JSON.parse(raw) as Partial<StoredProfilesDocument>;
      const profiles = Array.isArray(parsed.profiles)
        ? parsed.profiles
            .filter(
              (p): p is StudioProfile =>
                Boolean(p) &&
                typeof p === "object" &&
                typeof p.id === "string" &&
                typeof p.name === "string"
            )
            .map((p) => sanitizeProfileForStorage(p))
        : [];
      return {
        activeProfileId:
          typeof parsed.activeProfileId === "string"
            ? parsed.activeProfileId
            : null,
        profiles,
      };
    } catch {
      return { activeProfileId: null, profiles: [] };
    }
  }

  private async writeProfilesDoc(doc: StoredProfilesDocument): Promise<void> {
    const clean: StoredProfilesDocument = {
      activeProfileId: doc.activeProfileId,
      profiles: doc.profiles.map((p) => sanitizeProfileForStorage(p)),
    };
    await this.bridge.writeJson("root", "profile", JSON.stringify(clean));
  }

  private async readGlossariesDoc(): Promise<StoredGlossariesDocument> {
    try {
      const raw = await this.bridge.readJson("root", "glossaries");
      if (!raw) {
        return {
          activeGlossaryId: null,
          termLockEnabled: true,
          glossaries: [],
        };
      }
      const parsed = JSON.parse(raw) as Partial<StoredGlossariesDocument>;
      const glossaries = Array.isArray(parsed.glossaries)
        ? parsed.glossaries
            .filter(
              (g): g is GlossaryProfile =>
                Boolean(g) && typeof g === "object" && typeof g.id === "string"
            )
            .map((g) => sanitizeGlossaryProfile(g))
        : [];
      return {
        activeGlossaryId:
          typeof parsed.activeGlossaryId === "string"
            ? parsed.activeGlossaryId
            : null,
        termLockEnabled:
          typeof parsed.termLockEnabled === "boolean"
            ? parsed.termLockEnabled
            : true,
        glossaries,
      };
    } catch {
      return {
        activeGlossaryId: null,
        termLockEnabled: true,
        glossaries: [],
      };
    }
  }

  private async writeGlossariesDoc(doc: StoredGlossariesDocument): Promise<void> {
    const clean: StoredGlossariesDocument = {
      activeGlossaryId: doc.activeGlossaryId,
      termLockEnabled: Boolean(doc.termLockEnabled),
      glossaries: doc.glossaries.map((g) => sanitizeGlossaryProfile(g)),
    };
    await this.bridge.writeJson("root", "glossaries", JSON.stringify(clean));
  }

  // ---- ProfileStorageAdapter contract ----

  async listProfiles(options?: {
    includeDeleted?: boolean;
  }): Promise<StudioProfile[]> {
    const doc = await this.readProfilesDoc();
    const filtered = options?.includeDeleted
      ? doc.profiles
      : doc.profiles.filter((p) => p.deletedAt === null);
    return [...filtered].sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async getProfile(id: string): Promise<StudioProfile | null> {
    const doc = await this.readProfilesDoc();
    return doc.profiles.find((p) => p.id === id) ?? null;
  }

  async getActiveProfileId(): Promise<string | null> {
    const doc = await this.readProfilesDoc();
    return doc.activeProfileId;
  }

  async setActiveProfileId(id: string | null): Promise<void> {
    const doc = await this.readProfilesDoc();
    await this.writeProfilesDoc({ ...doc, activeProfileId: id });
  }

  async upsertProfile(profile: StudioProfile): Promise<StudioProfile> {
    const clean = sanitizeProfileForStorage(profile);
    const doc = await this.readProfilesDoc();
    const next = [...doc.profiles];
    const idx = next.findIndex((p) => p.id === clean.id);
    if (idx === -1) {
      next.push(clean);
    } else {
      next[idx] = clean;
    }
    await this.writeProfilesDoc({ ...doc, profiles: next });
    return clean;
  }

  async deleteProfile(
    id: string,
    options?: { hard?: boolean }
  ): Promise<void> {
    const doc = await this.readProfilesDoc();
    const next = [...doc.profiles];
    const idx = next.findIndex((p) => p.id === id);
    if (idx === -1) return;

    if (options?.hard) {
      next.splice(idx, 1);
    } else {
      const now = Date.now();
      const current = next[idx];
      next[idx] = {
        ...current,
        deletedAt: now,
        updatedAt: Math.max(now, current.updatedAt + 1),
        revision: current.revision + 1,
        syncStatus:
          current.syncStatus === "synced" ? "pending-sync" : current.syncStatus,
      };
    }

    const activeProfileId =
      doc.activeProfileId === id ? null : doc.activeProfileId;
    await this.writeProfilesDoc({ activeProfileId, profiles: next });
  }

  async exportSyncPayload(): Promise<ProfileSyncPayload> {
    const [profilesDoc, glossaries] = await Promise.all([
      this.readProfilesDoc(),
      this.listGlossaries({ includeDeleted: true }),
    ]);
    return {
      schemaVersion: 1,
      exportedAt: Date.now(),
      profiles: profilesDoc.profiles.map((p) => sanitizeProfileForStorage(p)),
      glossaries,
    };
  }

  async mergeRemoteProfiles(remoteProfiles: StudioProfile[]): Promise<{
    merged: StudioProfile[];
    updatedCount: number;
    conflictCount: number;
  }> {
    const doc = await this.readProfilesDoc();
    const { merged, byId, updatedCount, conflictCount } =
      mergeProfileCollections(doc.profiles, remoteProfiles);

    let activeProfileId = doc.activeProfileId;
    if (activeProfileId) {
      const active = byId.get(activeProfileId);
      if (!active || active.deletedAt !== null) {
        activeProfileId = null;
      }
    }

    await this.writeProfilesDoc({ activeProfileId, profiles: merged });
    return { merged, updatedCount, conflictCount };
  }

  async listGlossaries(options?: {
    includeDeleted?: boolean;
  }): Promise<GlossaryProfile[]> {
    const doc = await this.readGlossariesDoc();
    const filtered = options?.includeDeleted
      ? doc.glossaries
      : doc.glossaries.filter((g) => (g.deletedAt ?? null) === null);
    return [...filtered].sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async getGlossary(id: string): Promise<GlossaryProfile | null> {
    const doc = await this.readGlossariesDoc();
    return doc.glossaries.find((g) => g.id === id) ?? null;
  }

  async upsertGlossary(glossary: GlossaryProfile): Promise<GlossaryProfile> {
    const clean = sanitizeGlossaryProfile(glossary);
    const doc = await this.readGlossariesDoc();
    const next = [...doc.glossaries];
    const idx = next.findIndex((g) => g.id === clean.id);
    if (idx === -1) {
      next.push(clean);
    } else {
      next[idx] = clean;
    }
    await this.writeGlossariesDoc({ ...doc, glossaries: next });
    return clean;
  }

  async deleteGlossary(
    id: string,
    options?: { hard?: boolean }
  ): Promise<void> {
    const doc = await this.readGlossariesDoc();
    const next = [...doc.glossaries];
    const idx = next.findIndex((g) => g.id === id);
    if (idx === -1) return;

    if (options?.hard) {
      next.splice(idx, 1);
    } else {
      const now = Date.now();
      const current = next[idx];
      next[idx] = sanitizeGlossaryProfile({
        ...current,
        deletedAt: now,
        updatedAt: Math.max(now, current.updatedAt + 1),
        revision: (current.revision ?? 1) + 1,
      });
    }

    const activeGlossaryId =
      doc.activeGlossaryId === id ? null : doc.activeGlossaryId;
    await this.writeGlossariesDoc({
      ...doc,
      activeGlossaryId,
      glossaries: next,
    });
  }

  async getActiveGlossaryId(): Promise<string | null> {
    const doc = await this.readGlossariesDoc();
    return doc.activeGlossaryId;
  }

  async setActiveGlossaryId(id: string | null): Promise<void> {
    const doc = await this.readGlossariesDoc();
    await this.writeGlossariesDoc({ ...doc, activeGlossaryId: id });
  }

  async getTermLockEnabled(): Promise<boolean> {
    const doc = await this.readGlossariesDoc();
    return doc.termLockEnabled;
  }

  async setTermLockEnabled(enabled: boolean): Promise<void> {
    const doc = await this.readGlossariesDoc();
    await this.writeGlossariesDoc({ ...doc, termLockEnabled: Boolean(enabled) });
  }

  /**
   * Ensure at least one Term Lock glossary exists and return hydrated state.
   */
  async ensureDefaultGlossary(): Promise<{
    glossaries: GlossaryProfile[];
    activeGlossaryId: string;
    termLockEnabled: boolean;
  }> {
    let glossaries = await this.listGlossaries();
    if (glossaries.length === 0) {
      const now = Date.now();
      const created = await this.upsertGlossary(
        sanitizeGlossaryProfile({
          id: DEFAULT_GLOSSARY_ID,
          name: DEFAULT_GLOSSARY_NAME,
          terms: [],
          createdAt: now,
          updatedAt: now,
          schemaVersion: 1,
          revision: 1,
          deletedAt: null,
        })
      );
      glossaries = [created];
    }

    const storedActive = await this.getActiveGlossaryId();
    const activeGlossaryId =
      storedActive && glossaries.some((g) => g.id === storedActive)
        ? storedActive
        : glossaries[0].id;
    if (activeGlossaryId !== storedActive) {
      await this.setActiveGlossaryId(activeGlossaryId);
    }

    const termLockEnabled = await this.getTermLockEnabled();
    return { glossaries, activeGlossaryId, termLockEnabled };
  }

  // ---- Atomic Project Persistence with Monotonic Revision Guard ----

  private async readProjectsIndex(): Promise<StoredProjectsIndex> {
    try {
      const raw = await this.bridge.readJson("root", "projects-index");
      if (!raw) return { items: [] };
      const parsed = JSON.parse(raw) as Partial<StoredProjectsIndex>;
      return {
        items: Array.isArray(parsed.items) ? parsed.items : [],
      };
    } catch {
      return { items: [] };
    }
  }

  /**
   * Persist a ProjectRecord atomically. Rejects stale writes when `record.revision`
   * is older than the revision currently committed on disk, returning `false`.
   */
  async saveProject(record: ProjectRecord): Promise<boolean> {
    const storageKey = sanitizeStorageKey(record.id);
    const expectedMinRevision =
      typeof record.revision === "number" && Number.isFinite(record.revision)
        ? Math.max(1, Math.floor(record.revision))
        : undefined;

    let committedRevision: number;
    try {
      committedRevision = await this.bridge.writeJson(
        "projects",
        storageKey,
        JSON.stringify(record),
        expectedMinRevision
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (message.includes("STALE_REVISION")) {
        return false;
      }
      throw err;
    }

    const index = await this.readProjectsIndex();
    const nextItems = index.items.filter((item) => item.id !== record.id);
    nextItems.unshift({
      id: record.id,
      storageKey,
      fileName: record.fileName,
      ...(record.filePath ? { filePath: record.filePath } : {}),
      updatedAt: record.updatedAt,
      revision: committedRevision,
    });
    nextItems.sort((a, b) => b.updatedAt - a.updatedAt);

    await this.bridge.writeJson(
      "root",
      "projects-index",
      JSON.stringify({ items: nextItems.slice(0, 50) })
    );
    return true;
  }

  async loadProject(id: string): Promise<ProjectRecord | null> {
    const raw = await this.bridge.readJson("projects", sanitizeStorageKey(id));
    if (!raw) return null;
    try {
      return JSON.parse(raw) as ProjectRecord;
    } catch {
      return null;
    }
  }

  async listProjects(): Promise<ProjectRecord[]> {
    const keys = await this.bridge.listKeys("projects");
    const records: ProjectRecord[] = [];
    for (const key of keys) {
      const raw = await this.bridge.readJson("projects", key);
      if (!raw) continue;
      try {
        const parsed = JSON.parse(raw) as ProjectRecord;
        if (parsed && typeof parsed.id === "string" && parsed.doc) {
          records.push(parsed);
        }
      } catch {
        // Ignore corrupted individual files
      }
    }
    return records.sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async deleteProject(id: string): Promise<void> {
    await this.bridge.deleteJson("projects", sanitizeStorageKey(id));
    const index = await this.readProjectsIndex();
    const filtered = index.items.filter((item) => item.id !== id);
    await this.bridge.writeJson(
      "root",
      "projects-index",
      JSON.stringify({ items: filtered })
    );
  }

  // ---- Device-Local Settings & Provider Configs (never exported in sync payload) ----

  async loadDeviceSettings(): Promise<NativeDeviceSettings> {
    let parsed: NativeDeviceSettings = {};
    try {
      const raw = await this.bridge.readJson("root", "settings");
      if (raw) {
        const candidate = JSON.parse(raw) as NativeDeviceSettings;
        if (candidate && typeof candidate === "object") {
          parsed = candidate;
        }
      }
    } catch {
      parsed = {};
    }

    let hasCompletedSetup = parsed.hasCompletedSetup;
    if (typeof hasCompletedSetup !== "boolean") {
      const hasAiKey = Boolean(parsed.aiConfig?.apiKey?.trim());
      const hasMtKey = Boolean(parsed.mtConfig?.apiKey?.trim());
      const normalizedOllama = parsed.ollamaBaseUrl?.trim()
        ? normalizeOllamaBaseUrl(parsed.ollamaBaseUrl)
        : "";
      const hasCustomOllama =
        Boolean(normalizedOllama) && normalizedOllama !== DEFAULT_OLLAMA_BASE_URL;

      let hasGlossaryTerms = false;
      if (!hasAiKey && !hasMtKey && !hasCustomOllama) {
        const glossariesDoc = await this.readGlossariesDoc();
        hasGlossaryTerms = glossariesDoc.glossaries.some(
          (g) => (g.deletedAt ?? null) === null && g.terms.length > 0
        );
      }

      hasCompletedSetup =
        hasAiKey || hasMtKey || hasCustomOllama || hasGlossaryTerms;
    }

    const defaultSourceLang =
      parsed.defaultSourceLang ?? parsed.sourceLang ?? "en";
    const defaultTargetLang =
      parsed.defaultTargetLang ?? parsed.targetLang ?? "ms";
    const preferredStartMode =
      parsed.preferredStartMode === "watch" ||
      parsed.preferredStartMode === "studio"
        ? parsed.preferredStartMode
        : "studio";

    return {
      ...parsed,
      hasCompletedSetup,
      preferredStartMode,
      defaultSourceLang,
      defaultTargetLang,
      sourceLang: parsed.sourceLang ?? defaultSourceLang,
      targetLang: parsed.targetLang ?? defaultTargetLang,
      subtitleStyle: sanitizeSubtitleStyle(parsed.subtitleStyle),
    };
  }

  async saveDeviceSettings(
    settings: NativeDeviceSettings
  ): Promise<NativeDeviceSettings> {
    const current = await this.loadDeviceSettings();
    const merged: NativeDeviceSettings = {
      ...current,
      ...settings,
    };
    if (settings.defaultSourceLang && !settings.sourceLang) {
      merged.sourceLang = settings.defaultSourceLang;
    }
    if (settings.defaultTargetLang && !settings.targetLang) {
      merged.targetLang = settings.defaultTargetLang;
    }
    merged.subtitleStyle = sanitizeSubtitleStyle(
      settings.subtitleStyle ?? current.subtitleStyle
    );
    await this.bridge.writeJson("root", "settings", JSON.stringify(merged));
    return merged;
  }

  // ---- Atomic Per-Document Snapshots (reusing Rust storage.rs `snapshots` namespace) ----

  async listSnapshots(docId: string): Promise<DocumentSnapshotRecord[]> {
    const key = sanitizeStorageKey(docId);
    try {
      const raw = await this.bridge.readJson("snapshots", key);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as {
        snapshots?: DocumentSnapshotRecord[];
      };
      if (!Array.isArray(parsed.snapshots)) return [];
      const valid = parsed.snapshots.filter(
        (s): s is DocumentSnapshotRecord =>
          Boolean(s) &&
          typeof s === "object" &&
          typeof s.id === "string" &&
          typeof s.label === "string" &&
          typeof s.createdAt === "number" &&
          Boolean(s.doc) &&
          Array.isArray(s.doc.cues)
      );
      return pruneSnapshots(valid, DEFAULT_MAX_SNAPSHOTS);
    } catch {
      return [];
    }
  }

  async saveSnapshots(
    docId: string,
    snapshots: DocumentSnapshotRecord[],
    maxSnapshots = DEFAULT_MAX_SNAPSHOTS
  ): Promise<DocumentSnapshotRecord[]> {
    const key = sanitizeStorageKey(docId);
    const pruned = pruneSnapshots(snapshots, maxSnapshots);
    await this.bridge.writeJson(
      "snapshots",
      key,
      JSON.stringify({ docId, snapshots: pruned })
    );
    return pruned;
  }

  async deleteSnapshotsForDoc(docId: string): Promise<void> {
    await this.bridge.deleteJson("snapshots", sanitizeStorageKey(docId));
  }
}

export const nativeProfileAdapter = new NativeProfileStorageAdapter();
