import type { MtProviderConfig, MtProviderId } from "@/lib/ai/mt/types";
import type { ProviderConfig, ProviderId } from "@/lib/ai/providers/types";

export type KeyStorageMode = "session" | "local";

const MODE_STORAGE_KEY = "subtitle_studio_key_storage_mode";
const CONFIGS_STORAGE_KEY = "subtitle_studio_provider_configs";
const ACTIVE_PROVIDER_KEY = "subtitle_studio_active_provider";
const MT_CONFIGS_STORAGE_KEY = "subtitle_studio_mt_configs";
const ACTIVE_MT_PROVIDER_KEY = "subtitle_studio_active_mt_provider";
const PROFILE_KEYS_STORAGE_KEY = "subtitle_studio_profile_keys";

export interface ProfileKeyBundle {
  aiKey?: string;
  mtKey?: string;
}

type StoredProfileKeysMap = Record<string, ProfileKeyBundle>;

interface StoredProviderPayload {
  activeProvider?: ProviderId;
  configs: Partial<Record<ProviderId, ProviderConfig>>;
}

interface StoredMtPayload {
  activeProvider?: MtProviderId;
  configs: Partial<Record<MtProviderId, MtProviderConfig>>;
}

// In-memory fallback for SSR / Node / restricted browser storage
let memoryMode: KeyStorageMode = "session";
let memoryPayload: StoredProviderPayload = { configs: {} };
let memoryMtPayload: StoredMtPayload = { configs: {} };
let memoryProfileKeys: StoredProfileKeysMap = {};

function getWebStorage(mode: KeyStorageMode): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return mode === "local" ? window.localStorage : window.sessionStorage;
  } catch {
    return null;
  }
}

function readProfileKeysFromStorage(
  storage: Storage | null
): StoredProfileKeysMap | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(PROFILE_KEYS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredProfileKeysMap;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writeProfileKeysToStorage(
  storage: Storage | null,
  keysMap: StoredProfileKeysMap
): void {
  if (!storage) return;
  try {
    storage.setItem(PROFILE_KEYS_STORAGE_KEY, JSON.stringify(keysMap));
  } catch {
    // Ignore quota/security storage errors and rely on in-memory store
  }
}

function removeProfileKeysFromStorage(storage: Storage | null): void {
  if (!storage) return;
  try {
    storage.removeItem(PROFILE_KEYS_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

function readPayloadFromStorage(storage: Storage | null): StoredProviderPayload | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(CONFIGS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredProviderPayload;
    if (
      !parsed ||
      typeof parsed !== "object" ||
      Array.isArray(parsed) ||
      !parsed.configs ||
      typeof parsed.configs !== "object" ||
      Array.isArray(parsed.configs)
    ) {
      return null;
    }
    const activeRaw = storage.getItem(ACTIVE_PROVIDER_KEY) as ProviderId | null;
    return {
      activeProvider: activeRaw ?? parsed.activeProvider,
      configs: parsed.configs,
    };
  } catch {
    return null;
  }
}

function writePayloadToStorage(
  storage: Storage | null,
  payload: StoredProviderPayload
): void {
  if (!storage) return;
  try {
    storage.setItem(CONFIGS_STORAGE_KEY, JSON.stringify(payload));
    if (payload.activeProvider) {
      storage.setItem(ACTIVE_PROVIDER_KEY, payload.activeProvider);
    } else {
      storage.removeItem(ACTIVE_PROVIDER_KEY);
    }
  } catch {
    // Ignore quota/security storage errors and rely on in-memory store
  }
}

function removePayloadFromStorage(storage: Storage | null): void {
  if (!storage) return;
  try {
    storage.removeItem(CONFIGS_STORAGE_KEY);
    storage.removeItem(ACTIVE_PROVIDER_KEY);
  } catch {
    // Ignore
  }
}

function readMtPayloadFromStorage(storage: Storage | null): StoredMtPayload | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(MT_CONFIGS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredMtPayload;
    if (
      !parsed ||
      typeof parsed !== "object" ||
      Array.isArray(parsed) ||
      !parsed.configs ||
      typeof parsed.configs !== "object" ||
      Array.isArray(parsed.configs)
    ) {
      return null;
    }
    const activeRaw = storage.getItem(ACTIVE_MT_PROVIDER_KEY) as MtProviderId | null;
    return {
      activeProvider: activeRaw ?? parsed.activeProvider,
      configs: parsed.configs,
    };
  } catch {
    return null;
  }
}

function writeMtPayloadToStorage(
  storage: Storage | null,
  payload: StoredMtPayload
): void {
  if (!storage) return;
  try {
    storage.setItem(MT_CONFIGS_STORAGE_KEY, JSON.stringify(payload));
    if (payload.activeProvider) {
      storage.setItem(ACTIVE_MT_PROVIDER_KEY, payload.activeProvider);
    } else {
      storage.removeItem(ACTIVE_MT_PROVIDER_KEY);
    }
  } catch {
    // Ignore quota/security storage errors and rely on in-memory store
  }
}

function removeMtPayloadFromStorage(storage: Storage | null): void {
  if (!storage) return;
  try {
    storage.removeItem(MT_CONFIGS_STORAGE_KEY);
    storage.removeItem(ACTIVE_MT_PROVIDER_KEY);
  } catch {
    // Ignore
  }
}

/**
 * Get the current BYOK key storage mode (`'session'` default or opt-in `'local'`).
 */
export function getStorageMode(): KeyStorageMode {
  if (typeof window === "undefined") {
    return memoryMode;
  }
  try {
    const saved = window.localStorage.getItem(MODE_STORAGE_KEY);
    if (saved === "local" || saved === "session") {
      memoryMode = saved;
      return saved;
    }
  } catch {
    // Fall back to memoryMode
  }
  return memoryMode;
}

/**
 * Switch BYOK key storage mode between `'session'` and opt-in `'local'`.
 * When switching back to `'session'`, immediately purges keys from `localStorage`.
 */
export function setStorageMode(mode: KeyStorageMode): void {
  const prevMode = getStorageMode();
  const prevStorage = getWebStorage(prevMode);
  const nextStorage = getWebStorage(mode);

  const currentPayload =
    readPayloadFromStorage(prevStorage) ??
    ({
      activeProvider: memoryPayload.activeProvider,
      configs: { ...memoryPayload.configs },
    } satisfies StoredProviderPayload);

  const currentMtPayload =
    readMtPayloadFromStorage(prevStorage) ??
    ({
      activeProvider: memoryMtPayload.activeProvider,
      configs: { ...memoryMtPayload.configs },
    } satisfies StoredMtPayload);

  const currentProfileKeys =
    readProfileKeysFromStorage(prevStorage) ?? { ...memoryProfileKeys };

  memoryMode = mode;
  memoryPayload = currentPayload;
  memoryMtPayload = currentMtPayload;
  memoryProfileKeys = currentProfileKeys;

  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(MODE_STORAGE_KEY, mode);
    } catch {
      // Ignore
    }
  }

  if (mode === "session") {
    removePayloadFromStorage(getWebStorage("local"));
    removeMtPayloadFromStorage(getWebStorage("local"));
    removeProfileKeysFromStorage(getWebStorage("local"));
    writePayloadToStorage(nextStorage, currentPayload);
    writeMtPayloadToStorage(nextStorage, currentMtPayload);
    writeProfileKeysToStorage(nextStorage, currentProfileKeys);
  } else {
    writePayloadToStorage(nextStorage, currentPayload);
    writeMtPayloadToStorage(nextStorage, currentMtPayload);
    writeProfileKeysToStorage(nextStorage, currentProfileKeys);
    removePayloadFromStorage(getWebStorage("session"));
    removeMtPayloadFromStorage(getWebStorage("session"));
    removeProfileKeysFromStorage(getWebStorage("session"));
  }
}

/**
 * Persist an AI/LLM provider configuration in the currently selected storage backend
 * (sessionStorage by default, or opt-in localStorage). Never logs keys.
 */
export function saveProviderConfig(config: ProviderConfig): void {
  const mode = getStorageMode();
  const storage = getWebStorage(mode);
  const existing = readPayloadFromStorage(storage) ?? {
    activeProvider: memoryPayload.activeProvider,
    configs: { ...memoryPayload.configs },
  };

  const nextPayload: StoredProviderPayload = {
    activeProvider: config.provider,
    configs: {
      ...existing.configs,
      [config.provider]: { ...config },
    },
  };

  memoryPayload = nextPayload;
  writePayloadToStorage(storage, nextPayload);
}

const RETIRED_MODEL_MIGRATIONS: Record<
  string,
  { model: string; inPrice: number; outPrice: number; geminiThinkingLevel?: "low" }
> = {
  "gemini-2.5-flash": {
    model: "gemini-helium",
    inPrice: 1.5,
    outPrice: 7.5,
    geminiThinkingLevel: "low",
  },
  "gemini-2.5-flash-lite": {
    model: "gemini-3.5-flash-lite",
    inPrice: 0.3,
    outPrice: 2.5,
  },
  "gemini-2.5-pro": {
    model: "gemini-4-neon",
    inPrice: 3.0,
    outPrice: 15.0,
  },
  "google/gemini-2.5-flash": {
    model: "google/gemini-helium",
    inPrice: 1.5,
    outPrice: 7.5,
    geminiThinkingLevel: "low",
  },
  "claude-3-5-haiku-latest": {
    model: "claude-haiku-5-5",
    inPrice: 0.1,
    outPrice: 0.5,
  },
  "anthropic/claude-3.5-haiku": {
    model: "anthropic/claude-haiku-5.5",
    inPrice: 0.1,
    outPrice: 0.5,
  },
  "claude-sonnet-4-20250514": {
    model: "claude-sonnet-5-6",
    inPrice: 2.0,
    outPrice: 10.0,
  },
  "deepseek-chat": {
    model: "deepseek-flash",
    inPrice: 0.15,
    outPrice: 0.6,
  },
  "deepseek-reasoner": {
    model: "deepseek-v4-pro",
    inPrice: 0.55,
    outPrice: 1.65,
  },
  "deepseek/deepseek-chat": {
    model: "deepseek/deepseek-v4.1-flash-1214",
    inPrice: 0.05,
    outPrice: 0.48,
  },
};

function migrateRetiredProviderConfig(config: ProviderConfig): ProviderConfig {
  const modelStr = typeof config.model === "string" ? config.model.trim() : "";
  const safeConfig: ProviderConfig = {
    ...config,
    apiKey: typeof config.apiKey === "string" ? config.apiKey : "",
    model: modelStr,
    maxSpendUsd:
      typeof config.maxSpendUsd === "number" && Number.isFinite(config.maxSpendUsd)
        ? Math.max(0, config.maxSpendUsd)
        : 0.5,
  };
  const migration = RETIRED_MODEL_MIGRATIONS[modelStr];
  if (migration) {
    return {
      ...safeConfig,
      model: migration.model,
      inputPricePer1M: migration.inPrice,
      outputPricePer1M: migration.outPrice,
      ...(migration.geminiThinkingLevel && !safeConfig.geminiThinkingLevel
        ? { geminiThinkingLevel: migration.geminiThinkingLevel }
        : {}),
    };
  }
  if (safeConfig.provider === "gemini" && !safeConfig.geminiThinkingLevel) {
    return { ...safeConfig, geminiThinkingLevel: "low" };
  }
  return safeConfig;
}

/**
 * Load a saved AI/LLM provider configuration (for a specific provider or the last active provider).
 */
export function loadProviderConfig(provider?: ProviderId): ProviderConfig | null {
  const mode = getStorageMode();
  const storage = getWebStorage(mode);
  const payload = readPayloadFromStorage(storage) ?? memoryPayload;

  const targetProvider = provider ?? payload.activeProvider;
  if (!targetProvider) return null;

  const found = payload.configs[targetProvider];
  if (!found || typeof found !== "object" || Array.isArray(found)) {
    return null;
  }
  return migrateRetiredProviderConfig(found);
}

/**
 * Persist a Machine Translation (MT) provider configuration in the currently selected storage mode.
 */
export function saveMtConfig(config: MtProviderConfig): void {
  const mode = getStorageMode();
  const storage = getWebStorage(mode);
  const existing = readMtPayloadFromStorage(storage) ?? {
    activeProvider: memoryMtPayload.activeProvider,
    configs: { ...memoryMtPayload.configs },
  };

  const nextPayload: StoredMtPayload = {
    activeProvider: config.provider,
    configs: {
      ...existing.configs,
      [config.provider]: { ...config },
    },
  };

  memoryMtPayload = nextPayload;
  writeMtPayloadToStorage(storage, nextPayload);
}

/**
 * Load a saved Machine Translation (MT) provider configuration.
 */
export function loadMtConfig(provider?: MtProviderId): MtProviderConfig | null {
  const mode = getStorageMode();
  const storage = getWebStorage(mode);
  const payload = readMtPayloadFromStorage(storage) ?? memoryMtPayload;

  const targetProvider = provider ?? payload.activeProvider;
  if (!targetProvider) return null;

  const found = payload.configs[targetProvider];
  if (!found || typeof found !== "object" || Array.isArray(found)) {
    return null;
  }
  return {
    ...found,
    maxSpendUsd:
      typeof found.maxSpendUsd === "number" && Number.isFinite(found.maxSpendUsd)
        ? Math.max(0, found.maxSpendUsd)
        : found.maxSpendUsd,
  };
}

/**
 * Clear stored MT provider configurations from memory, sessionStorage, and localStorage.
 */
export function clearMtConfig(): void {
  memoryMtPayload = { configs: {} };
  removeMtPayloadFromStorage(getWebStorage("session"));
  removeMtPayloadFromStorage(getWebStorage("local"));
}

/**
 * Store per-profile API keys strictly in the active key storage tier
 * (sessionStorage by default, or opt-in localStorage). Never logs keys.
 */
export function saveProfileKeys(
  profileId: string,
  keys: ProfileKeyBundle
): void {
  const mode = getStorageMode();
  const storage = getWebStorage(mode);
  const existing = readProfileKeysFromStorage(storage) ?? {
    ...memoryProfileKeys,
  };

  const cleaned: ProfileKeyBundle = {};
  if (keys.aiKey && keys.aiKey.trim().length > 0) {
    cleaned.aiKey = keys.aiKey.trim();
  }
  if (keys.mtKey && keys.mtKey.trim().length > 0) {
    cleaned.mtKey = keys.mtKey.trim();
  }

  const next: StoredProfileKeysMap = { ...existing };
  if (cleaned.aiKey || cleaned.mtKey) {
    next[profileId] = cleaned;
  } else {
    delete next[profileId];
  }

  memoryProfileKeys = next;
  writeProfileKeysToStorage(storage, next);
}

/**
 * Load per-profile API keys from the active key storage tier.
 */
export function loadProfileKeys(profileId: string): ProfileKeyBundle {
  const mode = getStorageMode();
  const storage = getWebStorage(mode);
  const map = readProfileKeysFromStorage(storage) ?? memoryProfileKeys;
  const found = map[profileId];
  return found ? { ...found } : {};
}

/**
 * Remove stored API keys for a specific profile from memory, sessionStorage, and localStorage.
 */
export function deleteProfileKeys(profileId: string): void {
  const nextMem = { ...memoryProfileKeys };
  delete nextMem[profileId];
  memoryProfileKeys = nextMem;

  for (const mode of ["session", "local"] as const) {
    const storage = getWebStorage(mode);
    const existing = readProfileKeysFromStorage(storage);
    if (existing && profileId in existing) {
      const next = { ...existing };
      delete next[profileId];
      writeProfileKeysToStorage(storage, next);
    }
  }
}

/**
 * Permanently wipe all stored BYOK LLM, MT, and per-profile keys from memory,
 * sessionStorage, and localStorage.
 */
export function clearAllKeys(): void {
  memoryPayload = { configs: {} };
  memoryMtPayload = { configs: {} };
  memoryProfileKeys = {};
  removePayloadFromStorage(getWebStorage("session"));
  removePayloadFromStorage(getWebStorage("local"));
  removeMtPayloadFromStorage(getWebStorage("session"));
  removeMtPayloadFromStorage(getWebStorage("local"));
  removeProfileKeysFromStorage(getWebStorage("session"));
  removeProfileKeysFromStorage(getWebStorage("local"));
}
