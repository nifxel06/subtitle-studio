import {
  DEFAULT_GLOSSARY_ID,
  DEFAULT_GLOSSARY_NAME,
  generateGlossaryId,
  sanitizeGlossaryProfile,
  type GlossaryProfile,
  type GlossaryTerm,
} from "@/lib/glossary/types";
import { getProfileStorageAdapter } from "@/lib/storage/profileAdapter";

export interface HydratedGlossariesState {
  glossaries: GlossaryProfile[];
  activeGlossaryId: string;
  termLockEnabled: boolean;
}

export async function listTermLockGlossaries(options?: {
  includeDeleted?: boolean;
}): Promise<GlossaryProfile[]> {
  return getProfileStorageAdapter().listGlossaries(options);
}

/**
 * Loads all active Term Lock glossaries and guarantees at least one default
 * glossary exists out of the box, returning a valid activeGlossaryId and
 * persisted termLockEnabled flag.
 */
export async function ensureDefaultGlossary(): Promise<HydratedGlossariesState> {
  const adapter = getProfileStorageAdapter();
  const [existing, storedActiveId, termLockEnabled] = await Promise.all([
    adapter.listGlossaries(),
    adapter.getActiveGlossaryId(),
    adapter.getTermLockEnabled(),
  ]);

  let glossaries = existing;
  if (glossaries.length === 0) {
    const now = Date.now();
    const created = await adapter.upsertGlossary(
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

  const activeGlossaryId =
    storedActiveId && glossaries.some((g) => g.id === storedActiveId)
      ? storedActiveId
      : glossaries[0].id;

  if (activeGlossaryId !== storedActiveId) {
    await adapter.setActiveGlossaryId(activeGlossaryId);
  }

  return {
    glossaries,
    activeGlossaryId,
    termLockEnabled,
  };
}

export async function createTermLockGlossary(
  name: string,
  initialTerms: GlossaryTerm[] = []
): Promise<GlossaryProfile> {
  const adapter = getProfileStorageAdapter();
  const now = Date.now();
  const profile = sanitizeGlossaryProfile({
    id: generateGlossaryId("glossary"),
    name: name.trim() || "New Glossary",
    terms: initialTerms,
    createdAt: now,
    updatedAt: now,
    schemaVersion: 1,
    revision: 1,
    deletedAt: null,
  });
  return adapter.upsertGlossary(profile);
}

export async function saveTermLockGlossary(
  glossary: GlossaryProfile
): Promise<GlossaryProfile> {
  const adapter = getProfileStorageAdapter();
  const existing = await adapter.getGlossary(glossary.id);
  const now = Date.now();
  const next = sanitizeGlossaryProfile({
    ...glossary,
    createdAt: existing?.createdAt ?? glossary.createdAt ?? now,
    updatedAt: existing ? Math.max(now, existing.updatedAt + 1) : now,
    revision: existing ? (existing.revision ?? 1) + 1 : (glossary.revision ?? 1),
    deletedAt: null,
  });
  return adapter.upsertGlossary(next);
}

export async function renameTermLockGlossary(
  id: string,
  newName: string
): Promise<GlossaryProfile | null> {
  const adapter = getProfileStorageAdapter();
  const existing = await adapter.getGlossary(id);
  if (!existing || existing.deletedAt !== null) return null;
  const trimmed = newName.trim();
  if (!trimmed) return existing;
  return saveTermLockGlossary({
    ...existing,
    name: trimmed,
  });
}

export async function deleteTermLockGlossary(
  id: string,
  options?: { hard?: boolean }
): Promise<void> {
  await getProfileStorageAdapter().deleteGlossary(id, options);
}

export async function getActiveGlossaryId(): Promise<string | null> {
  return getProfileStorageAdapter().getActiveGlossaryId();
}

export async function setActiveGlossaryId(id: string | null): Promise<void> {
  await getProfileStorageAdapter().setActiveGlossaryId(id);
}

export async function getTermLockEnabled(): Promise<boolean> {
  return getProfileStorageAdapter().getTermLockEnabled();
}

export async function setTermLockEnabled(enabled: boolean): Promise<void> {
  await getProfileStorageAdapter().setTermLockEnabled(enabled);
}
