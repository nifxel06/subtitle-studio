import type { MtProviderConfig } from "@/lib/ai/mt/types";
import type { ProviderConfig } from "@/lib/ai/providers/types";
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
import type { QcProfileId } from "@/lib/subtitles/tools/qc";

export type ProfileSyncStatus = "local-only" | "pending-sync" | "synced";

export interface StudioProfile {
  id: string; // RFC 4122 UUID v4
  schemaVersion: 1;
  name: string;
  engineMode: "ai" | "mt" | "hybrid";
  aiConfig?: Omit<ProviderConfig, "apiKey">;
  mtConfig?: Omit<MtProviderConfig, "apiKey">;
  defaultSourceLang: string;
  defaultTargetLang: string;
  qcProfile: QcProfileId;
  styleNote?: string;
  ownerId: string | null; // null for local guest profiles; populated in v2 accounts
  syncStatus: ProfileSyncStatus;
  revision: number; // starts at 1, increments on every mutation
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null; // soft-delete tombstone for v2 multi-device sync
}

export interface ProfileSyncPayload {
  schemaVersion: 1;
  exportedAt: number;
  profiles: StudioProfile[]; // includes soft-deleted tombstones, strictly zero secrets
  glossaries?: GlossaryProfile[]; // sync-ready term-lock glossaries (strictly zero secrets)
}

export interface ProfileStorageAdapter {
  readonly kind: "local" | "cloud";
  listProfiles(options?: { includeDeleted?: boolean }): Promise<StudioProfile[]>;
  getProfile(id: string): Promise<StudioProfile | null>;
  getActiveProfileId(): Promise<string | null>;
  setActiveProfileId(id: string | null): Promise<void>;
  upsertProfile(profile: StudioProfile): Promise<StudioProfile>;
  deleteProfile(id: string, options?: { hard?: boolean }): Promise<void>;
  exportSyncPayload(): Promise<ProfileSyncPayload>;
  mergeRemoteProfiles(remoteProfiles: StudioProfile[]): Promise<{
    merged: StudioProfile[];
    updatedCount: number;
    conflictCount: number;
  }>;
  listGlossaries(options?: {
    includeDeleted?: boolean;
  }): Promise<GlossaryProfile[]>;
  getGlossary(id: string): Promise<GlossaryProfile | null>;
  upsertGlossary(glossary: GlossaryProfile): Promise<GlossaryProfile>;
  deleteGlossary(id: string, options?: { hard?: boolean }): Promise<void>;
  getActiveGlossaryId(): Promise<string | null>;
  setActiveGlossaryId(id: string | null): Promise<void>;
  getTermLockEnabled(): Promise<boolean>;
  setTermLockEnabled(enabled: boolean): Promise<void>;
}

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

/**
 * Generates an RFC 4122 UUID v4 using Web Crypto when available, with a compliant fallback.
 */
export function generateProfileUuid(): string {
  if (
    typeof globalThis.crypto !== "undefined" &&
    typeof globalThis.crypto.randomUUID === "function"
  ) {
    return globalThis.crypto.randomUUID();
  }

  const bytes = new Uint8Array(16);
  if (
    typeof globalThis.crypto !== "undefined" &&
    typeof globalThis.crypto.getRandomValues === "function"
  ) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }

  // RFC 4122 v4 version and variant bits
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * Defensively strips any accidental `apiKey` fields from a StudioProfile so
 * secrets can NEVER enter profile storage, localStorage, or cloud sync payloads.
 */
export function sanitizeProfileForStorage(profile: StudioProfile): StudioProfile {
  let cleanAiConfig: Omit<ProviderConfig, "apiKey"> | undefined;
  if (profile.aiConfig && typeof profile.aiConfig === "object") {
    const rest = { ...(profile.aiConfig as Record<string, unknown>) };
    delete rest.apiKey;
    cleanAiConfig = rest as Omit<ProviderConfig, "apiKey">;
  }

  let cleanMtConfig: Omit<MtProviderConfig, "apiKey"> | undefined;
  if (profile.mtConfig && typeof profile.mtConfig === "object") {
    const rest = { ...(profile.mtConfig as Record<string, unknown>) };
    delete rest.apiKey;
    cleanMtConfig = rest as Omit<MtProviderConfig, "apiKey">;
  }

  return {
    id: profile.id,
    schemaVersion: 1,
    name: profile.name,
    engineMode: profile.engineMode,
    ...(cleanAiConfig ? { aiConfig: cleanAiConfig } : {}),
    ...(cleanMtConfig ? { mtConfig: cleanMtConfig } : {}),
    defaultSourceLang: profile.defaultSourceLang,
    defaultTargetLang: profile.defaultTargetLang,
    qcProfile: profile.qcProfile,
    ...(profile.styleNote !== undefined ? { styleNote: profile.styleNote } : {}),
    ownerId: profile.ownerId ?? null,
    syncStatus: profile.syncStatus ?? "local-only",
    revision: Number.isFinite(profile.revision) ? Math.max(1, Math.floor(profile.revision)) : 1,
    createdAt: Number.isFinite(profile.createdAt) ? profile.createdAt : Date.now(),
    updatedAt: Number.isFinite(profile.updatedAt) ? profile.updatedAt : Date.now(),
    deletedAt: profile.deletedAt ?? null,
  };
}

function profilesDifferInContent(a: StudioProfile, b: StudioProfile): boolean {
  return (
    a.name !== b.name ||
    a.engineMode !== b.engineMode ||
    a.defaultSourceLang !== b.defaultSourceLang ||
    a.defaultTargetLang !== b.defaultTargetLang ||
    a.qcProfile !== b.qcProfile ||
    (a.styleNote ?? "") !== (b.styleNote ?? "") ||
    a.deletedAt !== b.deletedAt ||
    JSON.stringify(a.aiConfig ?? null) !== JSON.stringify(b.aiConfig ?? null) ||
    JSON.stringify(a.mtConfig ?? null) !== JSON.stringify(b.mtConfig ?? null)
  );
}

function isRemoteNewer(local: StudioProfile, remote: StudioProfile): boolean {
  if (remote.updatedAt !== local.updatedAt) {
    return remote.updatedAt > local.updatedAt;
  }
  return remote.revision > local.revision;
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
    const byId = new Map<string, StudioProfile>(
      localList.map((p) => [p.id, sanitizeProfileForStorage(p)])
    );

    let updatedCount = 0;
    let conflictCount = 0;

    for (const rawRemote of remoteProfiles) {
      if (!rawRemote || typeof rawRemote.id !== "string") continue;
      const remote = sanitizeProfileForStorage(rawRemote);
      const local = byId.get(remote.id);

      if (!local) {
        byId.set(remote.id, remote);
        updatedCount += 1;
        continue;
      }

      const contentChanged = profilesDifferInContent(local, remote);
      const metadataChanged =
        local.updatedAt !== remote.updatedAt ||
        local.revision !== remote.revision ||
        local.syncStatus !== remote.syncStatus;

      if (!contentChanged && !metadataChanged) {
        continue;
      }

      const localHasUnsyncedChanges = local.syncStatus !== "synced";
      const bothDiverged =
        contentChanged &&
        (localHasUnsyncedChanges ||
          (local.revision === remote.revision &&
            local.updatedAt !== remote.updatedAt));

      if (bothDiverged) {
        conflictCount += 1;
      }

      if (isRemoteNewer(local, remote)) {
        byId.set(remote.id, remote);
        updatedCount += 1;
      }
    }

    const merged = Array.from(byId.values()).sort(
      (a, b) => b.updatedAt - a.updatedAt
    );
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
