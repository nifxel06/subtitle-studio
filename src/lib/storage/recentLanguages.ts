const RECENT_LANGUAGES_KEY = "subtitle_studio_recent_languages_v1";
const MAX_RECENT_LANGUAGES = 6;

let memoryRecentLanguages: string[] = [];

function getLocalStorageSafe(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * Return up to 6 most recently selected language codes or custom dialects.
 */
export function getRecentLanguages(): string[] {
  const storage = getLocalStorageSafe();
  if (!storage) {
    return [...memoryRecentLanguages];
  }
  try {
    const raw = storage.getItem(RECENT_LANGUAGES_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const cleaned = parsed
      .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
      .slice(0, MAX_RECENT_LANGUAGES);
    memoryRecentLanguages = cleaned;
    return [...cleaned];
  } catch {
    return [];
  }
}

/**
 * Record a newly selected language code or custom dialect.
 * Deduplicates case-insensitively, ignores `'auto'` and empty values, and caps at 6 entries.
 */
export function recordRecentLanguage(codeOrCustom: string): string[] {
  const trimmed = codeOrCustom.trim();
  if (!trimmed || trimmed.toLowerCase() === "auto") {
    return getRecentLanguages();
  }

  const current = getRecentLanguages();
  const deduped = current.filter(
    (item) => item.toLowerCase() !== trimmed.toLowerCase()
  );
  const next = [trimmed, ...deduped].slice(0, MAX_RECENT_LANGUAGES);

  memoryRecentLanguages = next;
  const storage = getLocalStorageSafe();
  if (storage) {
    try {
      storage.setItem(RECENT_LANGUAGES_KEY, JSON.stringify(next));
    } catch {
      // Ignore quota errors
    }
  }

  return [...next];
}

/**
 * Clear all pinned/recently used languages from memory and localStorage.
 */
export function clearRecentLanguages(): void {
  memoryRecentLanguages = [];
  const storage = getLocalStorageSafe();
  if (storage) {
    try {
      storage.removeItem(RECENT_LANGUAGES_KEY);
    } catch {
      // Ignore
    }
  }
}
