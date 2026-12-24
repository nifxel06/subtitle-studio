import {
  sanitizeGlossaryProfile,
  type GlossaryProfile,
} from "@/lib/glossary/types";
import {
  deleteGlossaryRecord,
  listGlossaryRecords,
  saveGlossaryRecord,
  type GlossaryRecord,
} from "@/lib/storage/db";
import {
  generateProfileUuid,
  mergeProfileCollections,
  sanitizeProfileForStorage,
  type ProfileStorageAdapter,
  type ProfileSyncPayload,
  type ProfileSyncStatus,
  type StudioProfile,
} from "@subtitle-studio/core/storage";

export {
  generateProfileUuid,
  sanitizeProfileForStorage,
  type ProfileStorageAdapter,
  type ProfileSyncPayload,
  type ProfileSyncStatus,
  type StudioProfile,
};

const PROFILES_STORAGE_KEY = "subtitle_studio_profiles_v1";
const ACTIVE_PROFILE_STORAGE_KEY = "subtitle_studio_active_profile_v1";
const GLOSSARIES_FALLBACK_STORAGE_KEY = "subtitle_studio_term_lock_glossaries_v1";
const ACTIVE_GLOSSARY_STORAGE_KEY = "subtitle_studio_active_glossary_v1";
const TERM_LOCK_ENABLED_STORAGE_KEY = "subtitle_studio_term_lock_enabled_v1";

const EMPTY_SHOW_BIBLE_DATA = {
  summary: "",
  tone: "",
  characters: [],
  terms: [],
};

function glossaryProfileToDbRecord(profile: GlossaryProfile): GlossaryRecord {
  const clean = sanitizeGlossaryProfile(profile);
  return {
    id: clean.id,
    name: clean.name,
    updatedAt: clean.updatedAt,
    createdAt: clean.createdAt,
    kind: "term-lock",
    terms: clean.terms,
    revision: clean.revision ?? 1,
    deletedAt: clean.deletedAt ?? null,
    data: EMPTY_SHOW_BIBLE_DATA,
  };
}

function dbRecordToGlossaryProfile(record: GlossaryRecord): GlossaryProfile | null {
  if (record.kind !== "term-lock") return null;
  return sanitizeGlossaryProfile({
    id: record.id,
    name: record.name,
    terms: Array.isArray(record.terms) ? record.terms : [],
    createdAt: record.createdAt ?? record.updatedAt,
    updatedAt: record.updatedAt,
    schemaVersion: 1,
    revision: record.revision ?? 1,
    deletedAt: record.deletedAt ?? null,
  });
}

export class LocalProfileStorageAdapter implements ProfileStorageAdapter {
  readonly kind = "local" as const;

  private memoryProfiles: StudioProfile[] = [];
  private memoryActiveId: string | null = null;
  private memoryGlossaries: GlossaryProfile[] = [];
  private memoryActiveGlossaryId: string | null = null;
  private memoryTermLockEnabled = true;

  private isIndexedDbAvailable(): boolean {
    return typeof indexedDB !== "undefined";
  }

  private readFallbackGlossaries(): GlossaryProfile[] {
    const storage = this.getLocalStorage();
    if (!storage) {
      return this.memoryGlossaries.map((g) => sanitizeGlossaryProfile(g));
    }
    try {
      const raw = storage.getItem(GLOSSARIES_FALLBACK_STORAGE_KEY);
      if (!raw) {
        return this.memoryGlossaries.map((g) => sanitizeGlossaryProfile(g));
      }
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      const sanitized = parsed
        .filter(
          (item): item is GlossaryProfile =>
            Boolean(item) &&
            typeof item === "object" &&
            typeof (item as GlossaryProfile).id === "string"
        )
        .map((item) => sanitizeGlossaryProfile(item));
      this.memoryGlossaries = sanitized;
      return sanitized;
    } catch {
      return this.memoryGlossaries.map((g) => sanitizeGlossaryProfile(g));
    }
  }

  private writeFallbackGlossaries(glossaries: GlossaryProfile[]): void {
    const sanitized = glossaries.map((g) => sanitizeGlossaryProfile(g));
    this.memoryGlossaries = sanitized;
    const storage = this.getLocalStorage();
    if (!storage) return;
    try {
      storage.setItem(GLOSSARIES_FALLBACK_STORAGE_KEY, JSON.stringify(sanitized));
    } catch {
      // Ignore storage quota errors; memory mirror remains consistent
    }
  }

  private async readAllGlossariesRaw(): Promise<GlossaryProfile[]> {
    if (this.isIndexedDbAvailable()) {
      try {
        const records = await listGlossaryRecords();
        const mapped = records
          .map(dbRecordToGlossaryProfile)
          .filter((item): item is GlossaryProfile => item !== null);
        this.memoryGlossaries = mapped;
        return mapped;
      } catch {
        // Fall back cleanly if IndexedDB is blocked (e.g. restricted private mode)
      }
    }
    return this.readFallbackGlossaries();
  }

  private getLocalStorage(): Storage | null {
    if (typeof window === "undefined") return null;
    try {
      return window.localStorage;
    } catch {
      return null;
    }
  }

  private readAllRaw(): StudioProfile[] {
    const storage = this.getLocalStorage();
    if (!storage) {
      return this.memoryProfiles.map((p) => sanitizeProfileForStorage(p));
    }
    try {
      const raw = storage.getItem(PROFILES_STORAGE_KEY);
      if (!raw) return [];
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      const sanitized = parsed
        .filter(
          (item): item is StudioProfile =>
            Boolean(item) &&
            typeof item === "object" &&
            typeof (item as StudioProfile).id === "string" &&
            typeof (item as StudioProfile).name === "string"
        )
        .map((item) => sanitizeProfileForStorage(item));
      this.memoryProfiles = sanitized;
      return sanitized;
    } catch {
      return [];
    }
  }

  private writeAllRaw(profiles: StudioProfile[]): void {
    const sanitized = profiles.map((p) => sanitizeProfileForStorage(p));
    this.memoryProfiles = sanitized;
    const storage = this.getLocalStorage();
    if (!storage) return;
    try {
      storage.setItem(PROFILES_STORAGE_KEY, JSON.stringify(sanitized));
    } catch {
      // Ignore storage quota errors; memory mirror remains consistent
    }
  }

  async listProfiles(options?: {
    includeDeleted?: boolean;
  }): Promise<StudioProfile[]> {
    const all = this.readAllRaw();
    const filtered = options?.includeDeleted
      ? all
      : all.filter((p) => p.deletedAt === null);
    return [...filtered].sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async getProfile(id: string): Promise<StudioProfile | null> {
    const all = this.readAllRaw();
    return all.find((p) => p.id === id) ?? null;
  }

  async getActiveProfileId(): Promise<string | null> {
    const storage = this.getLocalStorage();
    if (!storage) return this.memoryActiveId;
    try {
      const val = storage.getItem(ACTIVE_PROFILE_STORAGE_KEY);
      this.memoryActiveId = val || null;
      return this.memoryActiveId;
    } catch {
      return this.memoryActiveId;
    }
  }

  async setActiveProfileId(id: string | null): Promise<void> {
    this.memoryActiveId = id;
    const storage = this.getLocalStorage();
    if (!storage) return;
    try {
      if (id) {
        storage.setItem(ACTIVE_PROFILE_STORAGE_KEY, id);
      } else {
        storage.removeItem(ACTIVE_PROFILE_STORAGE_KEY);
      }
    } catch {
      // Ignore storage errors
    }
  }

  async upsertProfile(profile: StudioProfile): Promise<StudioProfile> {
    const clean = sanitizeProfileForStorage(profile);
    const all = this.readAllRaw();
    const idx = all.findIndex((p) => p.id === clean.id);
    if (idx === -1) {
      all.push(clean);
    } else {
      all[idx] = clean;
    }
    this.writeAllRaw(all);
    return clean;
  }

  async deleteProfile(id: string, options?: { hard?: boolean }): Promise<void> {
    const all = this.readAllRaw();
    const idx = all.findIndex((p) => p.id === id);
    if (idx === -1) return;

    if (options?.hard) {
      all.splice(idx, 1);
    } else {
      const now = Date.now();
      const current = all[idx];
      all[idx] = {
        ...current,
        deletedAt: now,
        updatedAt: Math.max(now, current.updatedAt + 1),
        revision: current.revision + 1,
        syncStatus:
          current.syncStatus === "synced" ? "pending-sync" : current.syncStatus,
      };
    }

    this.writeAllRaw(all);

    const activeId = await this.getActiveProfileId();
    if (activeId === id) {
      await this.setActiveProfileId(null);
    }
  }

  async exportSyncPayload(): Promise<ProfileSyncPayload> {
    const all = this.readAllRaw();
    const glossaries = await this.listGlossaries({ includeDeleted: true });
    return {
      schemaVersion: 1,
      exportedAt: Date.now(),
      profiles: all.map((p) => sanitizeProfileForStorage(p)),
      glossaries,
    };
  }

  async mergeRemoteProfiles(remoteProfiles: StudioProfile[]): Promise<{
    merged: StudioProfile[];
    updatedCount: number;
    conflictCount: number;
  }> {
    const localList = this.readAllRaw();
    const { merged, byId, updatedCount, conflictCount } =
      mergeProfileCollections(localList, remoteProfiles);

    this.writeAllRaw(merged);

    // Clear active profile if it was soft-deleted during merge
    const activeId = await this.getActiveProfileId();
    if (activeId) {
      const activeProfile = byId.get(activeId);
      if (!activeProfile || activeProfile.deletedAt !== null) {
        await this.setActiveProfileId(null);
      }
    }

    return { merged, updatedCount, conflictCount };
  }

  async listGlossaries(options?: {
    includeDeleted?: boolean;
  }): Promise<GlossaryProfile[]> {
    const all = await this.readAllGlossariesRaw();
    const filtered = options?.includeDeleted
      ? all
      : all.filter((g) => (g.deletedAt ?? null) === null);
    return [...filtered].sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async getGlossary(id: string): Promise<GlossaryProfile | null> {
    const all = await this.readAllGlossariesRaw();
    return all.find((g) => g.id === id) ?? null;
  }

  async upsertGlossary(glossary: GlossaryProfile): Promise<GlossaryProfile> {
    const clean = sanitizeGlossaryProfile(glossary);
    let persistedToIdb = false;

    if (this.isIndexedDbAvailable()) {
      try {
        await saveGlossaryRecord(glossaryProfileToDbRecord(clean));
        persistedToIdb = true;
      } catch {
        // Fall through to fallback storage cleanly
      }
    }

    const existing = this.memoryGlossaries.map((g) => sanitizeGlossaryProfile(g));
    const idx = existing.findIndex((g) => g.id === clean.id);
    if (idx === -1) {
      existing.push(clean);
    } else {
      existing[idx] = clean;
    }
    if (persistedToIdb) {
      this.memoryGlossaries = existing;
    } else {
      this.writeFallbackGlossaries(existing);
    }

    return clean;
  }

  async deleteGlossary(
    id: string,
    options?: { hard?: boolean }
  ): Promise<void> {
    const all = await this.readAllGlossariesRaw();
    const idx = all.findIndex((g) => g.id === id);
    if (idx === -1) return;

    const current = all[idx];
    let updatedInIdb = false;

    if (options?.hard) {
      if (this.isIndexedDbAvailable()) {
        try {
          await deleteGlossaryRecord(id);
          updatedInIdb = true;
        } catch {
          // Fall back below
        }
      }
      all.splice(idx, 1);
    } else {
      const now = Date.now();
      const tombstone = sanitizeGlossaryProfile({
        ...current,
        deletedAt: now,
        updatedAt: Math.max(now, current.updatedAt + 1),
        revision: (current.revision ?? 1) + 1,
      });
      if (this.isIndexedDbAvailable()) {
        try {
          await saveGlossaryRecord(glossaryProfileToDbRecord(tombstone));
          updatedInIdb = true;
        } catch {
          // Fall back below
        }
      }
      all[idx] = tombstone;
    }

    if (updatedInIdb) {
      this.memoryGlossaries = all;
    } else {
      this.writeFallbackGlossaries(all);
    }

    const activeId = await this.getActiveGlossaryId();
    if (activeId === id) {
      await this.setActiveGlossaryId(null);
    }
  }

  async getActiveGlossaryId(): Promise<string | null> {
    const storage = this.getLocalStorage();
    if (!storage) return this.memoryActiveGlossaryId;
    try {
      const val = storage.getItem(ACTIVE_GLOSSARY_STORAGE_KEY);
      this.memoryActiveGlossaryId = val || null;
      return this.memoryActiveGlossaryId;
    } catch {
      return this.memoryActiveGlossaryId;
    }
  }

  async setActiveGlossaryId(id: string | null): Promise<void> {
    this.memoryActiveGlossaryId = id;
    const storage = this.getLocalStorage();
    if (!storage) return;
    try {
      if (id) {
        storage.setItem(ACTIVE_GLOSSARY_STORAGE_KEY, id);
      } else {
        storage.removeItem(ACTIVE_GLOSSARY_STORAGE_KEY);
      }
    } catch {
      // Ignore storage errors
    }
  }

  async getTermLockEnabled(): Promise<boolean> {
    const storage = this.getLocalStorage();
    if (!storage) return this.memoryTermLockEnabled;
    try {
      const raw = storage.getItem(TERM_LOCK_ENABLED_STORAGE_KEY);
      if (raw === "false") {
        this.memoryTermLockEnabled = false;
        return false;
      }
      if (raw === "true") {
        this.memoryTermLockEnabled = true;
        return true;
      }
      return this.memoryTermLockEnabled;
    } catch {
      return this.memoryTermLockEnabled;
    }
  }

  async setTermLockEnabled(enabled: boolean): Promise<void> {
    this.memoryTermLockEnabled = Boolean(enabled);
    const storage = this.getLocalStorage();
    if (!storage) return;
    try {
      storage.setItem(
        TERM_LOCK_ENABLED_STORAGE_KEY,
        this.memoryTermLockEnabled ? "true" : "false"
      );
    } catch {
      // Ignore storage errors
    }
  }
}

let activeProfileAdapter: ProfileStorageAdapter =
  new LocalProfileStorageAdapter();

export function getProfileStorageAdapter(): ProfileStorageAdapter {
  return activeProfileAdapter;
}

export function setProfileStorageAdapter(adapter: ProfileStorageAdapter): void {
  activeProfileAdapter = adapter;
}
