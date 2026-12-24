import type { MtProviderConfig } from "../ai/mt/types";
import type { Glossary } from "../ai/pipeline/glossary";
import type { ProviderConfig } from "../ai/providers/types";
import type { GlossaryProfile, GlossaryTerm } from "../glossary/types";
import type { QcProfileId } from "../subtitles/tools/qc";
import type { SubtitleDocument } from "../subtitles/types";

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

export interface ProjectRecord {
  id: string;
  fileName: string;
  updatedAt: number;
  /** Monotonic per-document write revision used to reject stale debounced writes atomically. */
  revision?: number;
  doc: SubtitleDocument;
  glossary?: Glossary;
  /** Optional native file path on desktop/mobile when opened or saved via native dialog. */
  filePath?: string;
}

export interface GlossaryRecord {
  id: string;
  name: string;
  updatedAt: number;
  data: Glossary;
  /** Distinguishes Term Lock glossaries from legacy Show Bible records. */
  kind?: "show-bible" | "term-lock";
  createdAt?: number;
  terms?: GlossaryTerm[];
  revision?: number;
  deletedAt?: number | null;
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
    revision: Number.isFinite(profile.revision)
      ? Math.max(1, Math.floor(profile.revision))
      : 1,
    createdAt: Number.isFinite(profile.createdAt) ? profile.createdAt : Date.now(),
    updatedAt: Number.isFinite(profile.updatedAt) ? profile.updatedAt : Date.now(),
    deletedAt: profile.deletedAt ?? null,
  };
}

export function profilesDifferInContent(
  a: StudioProfile,
  b: StudioProfile
): boolean {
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

export function isRemoteProfileNewer(
  local: StudioProfile,
  remote: StudioProfile
): boolean {
  if (remote.updatedAt !== local.updatedAt) {
    return remote.updatedAt > local.updatedAt;
  }
  return remote.revision > local.revision;
}

/**
 * Pure last-write-wins merge for StudioProfile arrays with conflict counting.
 */
export function mergeProfileCollections(
  localList: StudioProfile[],
  remoteProfiles: StudioProfile[]
): {
  merged: StudioProfile[];
  byId: Map<string, StudioProfile>;
  updatedCount: number;
  conflictCount: number;
} {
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

    if (isRemoteProfileNewer(local, remote)) {
      byId.set(remote.id, remote);
      updatedCount += 1;
    }
  }

  const merged = Array.from(byId.values()).sort(
    (a, b) => b.updatedAt - a.updatedAt
  );

  return { merged, byId, updatedCount, conflictCount };
}
