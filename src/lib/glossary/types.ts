export interface GlossaryTerm {
  id: string;
  source: string;
  target: string;
  caseSensitive: boolean;
  wholeWord: boolean;
  enabled: boolean;
  note?: string;
}

export interface GlossaryProfile {
  id: string;
  name: string;
  terms: GlossaryTerm[];
  createdAt: number;
  updatedAt: number;
  schemaVersion?: 1;
  revision?: number;
  deletedAt?: number | null;
}

export type GlossaryImportMode = "merge" | "replace";

export interface GlossaryJsonExportV1 {
  version: 1;
  name: string;
  exportedAt: string;
  terms: GlossaryTerm[];
}

export interface GlossaryMergeResult {
  terms: GlossaryTerm[];
  added: number;
  updated: number;
  total: number;
}

export const DEFAULT_GLOSSARY_ID = "default-glossary";
export const DEFAULT_GLOSSARY_NAME = "Default Glossary";

/**
 * Generates a unique ID for a glossary profile or term using Web Crypto when available.
 */
export function generateGlossaryId(prefix = "term"): string {
  if (
    typeof globalThis.crypto !== "undefined" &&
    typeof globalThis.crypto.randomUUID === "function"
  ) {
    return globalThis.crypto.randomUUID();
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Normalizes a GlossaryTerm defensively, trimming whitespace and applying safe defaults.
 * Returns `null` if `source` or `target` is empty after trimming.
 */
export function sanitizeGlossaryTerm(
  raw: Partial<GlossaryTerm> & { source?: unknown; target?: unknown }
): GlossaryTerm | null {
  const source = typeof raw.source === "string" ? raw.source.trim() : "";
  const target = typeof raw.target === "string" ? raw.target.trim() : "";
  if (!source || !target) return null;

  const note = typeof raw.note === "string" ? raw.note.trim() : "";
  const id =
    typeof raw.id === "string" && raw.id.trim().length > 0
      ? raw.id.trim()
      : generateGlossaryId("term");

  return {
    id,
    source,
    target,
    caseSensitive: Boolean(raw.caseSensitive),
    wholeWord: raw.wholeWord === undefined ? true : Boolean(raw.wholeWord),
    enabled: raw.enabled === undefined ? true : Boolean(raw.enabled),
    ...(note ? { note } : {}),
  };
}

/**
 * Normalizes a GlossaryProfile defensively so stored and synced records remain valid.
 */
export function sanitizeGlossaryProfile(profile: GlossaryProfile): GlossaryProfile {
  const now = Date.now();
  const cleanTerms: GlossaryTerm[] = [];
  if (Array.isArray(profile.terms)) {
    for (const item of profile.terms) {
      if (!item || typeof item !== "object") continue;
      const sanitized = sanitizeGlossaryTerm(item);
      if (sanitized) cleanTerms.push(sanitized);
    }
  }

  return {
    id:
      typeof profile.id === "string" && profile.id.trim().length > 0
        ? profile.id.trim()
        : generateGlossaryId("glossary"),
    name:
      typeof profile.name === "string" && profile.name.trim().length > 0
        ? profile.name.trim()
        : DEFAULT_GLOSSARY_NAME,
    terms: cleanTerms,
    createdAt: Number.isFinite(profile.createdAt) ? profile.createdAt : now,
    updatedAt: Number.isFinite(profile.updatedAt) ? profile.updatedAt : now,
    schemaVersion: 1,
    revision: Number.isFinite(profile.revision)
      ? Math.max(1, Math.floor(profile.revision!))
      : 1,
    deletedAt: profile.deletedAt ?? null,
  };
}
