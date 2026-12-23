import type { MtProviderConfig } from "@/lib/ai/mt/types";
import type { ProviderConfig } from "@/lib/ai/providers/types";
import {
  deleteProfileKeys,
  loadMtConfig,
  loadProfileKeys,
  loadProviderConfig,
  saveMtConfig,
  saveProfileKeys,
  saveProviderConfig,
  type ProfileKeyBundle,
} from "@/lib/storage/keys";
import {
  generateProfileUuid,
  getProfileStorageAdapter,
  sanitizeProfileForStorage,
  type StudioProfile,
} from "@/lib/storage/profileAdapter";
import type { QcProfileId } from "@/lib/subtitles/tools/qc";

const SETUP_COMPLETED_KEY = "subtitle_studio_setup_completed_v1";
let memorySetupCompleted = false;

export interface SaveProfileInput {
  id?: string;
  name: string;
  engineMode: "ai" | "mt" | "hybrid";
  aiConfig?: ProviderConfig | Omit<ProviderConfig, "apiKey">;
  mtConfig?: MtProviderConfig | Omit<MtProviderConfig, "apiKey">;
  defaultSourceLang: string;
  defaultTargetLang: string;
  qcProfile: QcProfileId;
  styleNote?: string;
}

export interface AppliedProfileResult {
  profile: StudioProfile;
  aiConfig: ProviderConfig | null;
  mtConfig: MtProviderConfig | null;
}

/**
 * Strip `apiKey` from an AI provider config before storing inside a StudioProfile.
 */
function stripAiApiKey(
  cfg?: ProviderConfig | Omit<ProviderConfig, "apiKey">
): Omit<ProviderConfig, "apiKey"> | undefined {
  if (!cfg) return undefined;
  const copy = { ...(cfg as Record<string, unknown>) };
  delete copy.apiKey;
  return copy as Omit<ProviderConfig, "apiKey">;
}

/**
 * Strip `apiKey` from an MT provider config before storing inside a StudioProfile.
 */
function stripMtApiKey(
  cfg?: MtProviderConfig | Omit<MtProviderConfig, "apiKey">
): Omit<MtProviderConfig, "apiKey"> | undefined {
  if (!cfg) return undefined;
  const copy = { ...(cfg as Record<string, unknown>) };
  delete copy.apiKey;
  return copy as Omit<MtProviderConfig, "apiKey">;
}

export async function listProfiles(options?: {
  includeDeleted?: boolean;
}): Promise<StudioProfile[]> {
  return getProfileStorageAdapter().listProfiles(options);
}

export async function getActiveProfileId(): Promise<string | null> {
  return getProfileStorageAdapter().getActiveProfileId();
}

/**
 * Save a new or updated StudioProfile via the active ProfileStorageAdapter.
 * - Generates a fresh RFC 4122 UUID v4 and revision 1 on creation.
 * - Preserves createdAt/ownerId and increments revision on update.
 * - Strictly strips API keys from the profile object and stores keys separately
 *   in the user's selected key storage tier (sessionStorage or opt-in localStorage).
 */
export async function saveProfile(
  input: SaveProfileInput,
  keys?: ProfileKeyBundle
): Promise<StudioProfile> {
  const adapter = getProfileStorageAdapter();
  const now = Date.now();
  const existing = input.id ? await adapter.getProfile(input.id) : null;

  const trimmedName = input.name.trim() || "Untitled Profile";

  const profile: StudioProfile = sanitizeProfileForStorage({
    id: existing?.id ?? input.id ?? generateProfileUuid(),
    schemaVersion: 1,
    name: trimmedName,
    engineMode: input.engineMode,
    aiConfig: stripAiApiKey(input.aiConfig),
    mtConfig: stripMtApiKey(input.mtConfig),
    defaultSourceLang: input.defaultSourceLang.trim() || "en",
    defaultTargetLang: input.defaultTargetLang.trim() || "ms",
    qcProfile: input.qcProfile || "youtube",
    ...(input.styleNote !== undefined ? { styleNote: input.styleNote } : {}),
    ownerId: existing?.ownerId ?? null,
    syncStatus:
      existing && existing.syncStatus === "synced"
        ? "pending-sync"
        : (existing?.syncStatus ?? "local-only"),
    revision: existing ? existing.revision + 1 : 1,
    createdAt: existing?.createdAt ?? now,
    updatedAt: existing ? Math.max(now, existing.updatedAt + 1) : now,
    deletedAt: null,
  });

  const saved = await adapter.upsertProfile(profile);

  // Extract keys either from explicit `keys` argument or fallback to stripped input configs
  const aiKeyCandidate =
    keys?.aiKey !== undefined
      ? keys.aiKey
      : input.aiConfig && "apiKey" in input.aiConfig
        ? input.aiConfig.apiKey
        : undefined;
  const mtKeyCandidate =
    keys?.mtKey !== undefined
      ? keys.mtKey
      : input.mtConfig && "apiKey" in input.mtConfig
        ? input.mtConfig.apiKey
        : undefined;

  if (aiKeyCandidate !== undefined || mtKeyCandidate !== undefined) {
    const prevKeys = loadProfileKeys(saved.id);
    saveProfileKeys(saved.id, {
      aiKey: aiKeyCandidate !== undefined ? aiKeyCandidate : prevKeys.aiKey,
      mtKey: mtKeyCandidate !== undefined ? mtKeyCandidate : prevKeys.mtKey,
    });
  }

  return saved;
}

export async function loadProfileWithKeys(
  id: string
): Promise<{ profile: StudioProfile; keys: ProfileKeyBundle } | null> {
  const profile = await getProfileStorageAdapter().getProfile(id);
  if (!profile || profile.deletedAt !== null) return null;
  return {
    profile,
    keys: loadProfileKeys(profile.id),
  };
}

/**
 * Activate a saved profile: hydrates active LLM and MT provider configs with
 * the profile's stored keys (falling back to existing provider keys if blank)
 * and marks the profile as active in the adapter.
 */
export async function applyProfile(
  id: string
): Promise<AppliedProfileResult | null> {
  const loaded = await loadProfileWithKeys(id);
  if (!loaded) return null;

  const { profile, keys } = loaded;
  let appliedAi: ProviderConfig | null = loadProviderConfig();
  let appliedMt: MtProviderConfig | null = loadMtConfig();

  if (profile.aiConfig) {
    const existingProvider = loadProviderConfig(profile.aiConfig.provider);
    const fullAi: ProviderConfig = {
      ...profile.aiConfig,
      apiKey: keys.aiKey ?? existingProvider?.apiKey ?? "",
    };
    saveProviderConfig(fullAi);
    appliedAi = fullAi;
  }

  if (profile.mtConfig) {
    const existingMt = loadMtConfig(profile.mtConfig.provider);
    const fullMt: MtProviderConfig = {
      ...profile.mtConfig,
      apiKey: keys.mtKey ?? existingMt?.apiKey,
    };
    saveMtConfig(fullMt);
    appliedMt = fullMt;
  }

  await getProfileStorageAdapter().setActiveProfileId(profile.id);

  return {
    profile,
    aiConfig: appliedAi,
    mtConfig: appliedMt,
  };
}

export async function renameProfile(
  id: string,
  newName: string
): Promise<StudioProfile | null> {
  const adapter = getProfileStorageAdapter();
  const existing = await adapter.getProfile(id);
  if (!existing || existing.deletedAt !== null) return null;

  const trimmed = newName.trim();
  if (!trimmed) return existing;

  const now = Date.now();
  return adapter.upsertProfile({
    ...existing,
    name: trimmed,
    revision: existing.revision + 1,
    updatedAt: Math.max(now, existing.updatedAt + 1),
    syncStatus:
      existing.syncStatus === "synced" ? "pending-sync" : existing.syncStatus,
  });
}

export async function deleteProfile(
  id: string,
  options?: { hard?: boolean }
): Promise<void> {
  await getProfileStorageAdapter().deleteProfile(id, options);
  deleteProfileKeys(id);
}

export function hasCompletedSetup(): boolean {
  if (typeof window === "undefined") {
    return memorySetupCompleted;
  }
  try {
    const raw = window.localStorage.getItem(SETUP_COMPLETED_KEY);
    if (raw === "true") {
      memorySetupCompleted = true;
      return true;
    }
    if (raw === "false") {
      memorySetupCompleted = false;
      return false;
    }
  } catch {
    // Fall back to memory flag
  }
  return memorySetupCompleted;
}

export function markSetupCompleted(done: boolean): void {
  memorySetupCompleted = done;
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SETUP_COMPLETED_KEY, done ? "true" : "false");
  } catch {
    // Ignore storage errors
  }
}
