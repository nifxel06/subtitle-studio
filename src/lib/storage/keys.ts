import type { MtProviderConfig, MtProviderId } from "@/lib/ai/mt/types";
import type { ProviderConfig, ProviderId } from "@/lib/ai/providers/types";

export type KeyStorageMode = "session" | "local";

const MODE_STORAGE_KEY = "subtitle_studio_key_storage_mode";
const CONFIGS_STORAGE_KEY = "subtitle_studio_provider_configs";
const ACTIVE_PROVIDER_KEY = "subtitle_studio_active_provider";
const MT_CONFIGS_STORAGE_KEY = "subtitle_studio_mt_configs";
const ACTIVE_MT_PROVIDER_KEY = "subtitle_studio_active_mt_provider";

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

function getWebStorage(mode: KeyStorageMode): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return mode === "local" ? window.localStorage : window.sessionStorage;
  } catch {
    return null;
  }
}

function readPayloadFromStorage(storage: Storage | null): StoredProviderPayload | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(CONFIGS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredProviderPayload;
    if (!parsed || typeof parsed !== "object" || typeof parsed.configs !== "object") {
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
    if (!parsed || typeof parsed !== "object" || typeof parsed.configs !== "object") {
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

  memoryMode = mode;
  memoryPayload = currentPayload;
  memoryMtPayload = currentMtPayload;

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
    writePayloadToStorage(nextStorage, currentPayload);
    writeMtPayloadToStorage(nextStorage, currentMtPayload);
  } else {
    writePayloadToStorage(nextStorage, currentPayload);
    writeMtPayloadToStorage(nextStorage, currentMtPayload);
    removePayloadFromStorage(getWebStorage("session"));
    removeMtPayloadFromStorage(getWebStorage("session"));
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
  return found ? { ...found } : null;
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
  return found ? { ...found } : null;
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
 * Permanently wipe all stored BYOK LLM and MT keys from memory, sessionStorage, and localStorage.
 */
export function clearAllKeys(): void {
  memoryPayload = { configs: {} };
  memoryMtPayload = { configs: {} };
  removePayloadFromStorage(getWebStorage("session"));
  removePayloadFromStorage(getWebStorage("local"));
  removeMtPayloadFromStorage(getWebStorage("session"));
  removeMtPayloadFromStorage(getWebStorage("local"));
}
