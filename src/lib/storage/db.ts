import Dexie, { type EntityTable } from "dexie";
import type { Glossary } from "@/lib/ai/pipeline/glossary";
import type { GlossaryTerm } from "@/lib/glossary/types";
import type { SubtitleDocument } from "@/lib/subtitles/types";

export interface ProjectRecord {
  id: string;
  fileName: string;
  updatedAt: number;
  /** Monotonic per-document write revision used to reject stale debounced writes atomically. */
  revision?: number;
  doc: SubtitleDocument;
  glossary?: Glossary;
}

export interface CheckpointRecord {
  jobId: string;
  docId: string;
  sourceHash: string;
  targetLang: string;
  completedBatches: Record<number, Record<string, string>>;
  spentUsd: number;
  inputTokens: number;
  outputTokens: number;
  updatedAt: number;
}

export interface GlossaryRecord {
  id: string;
  name: string;
  updatedAt: number;
  data: Glossary;
  /** Distinguishes Term Lock glossaries from legacy Show Bible records in db.glossaries. */
  kind?: "show-bible" | "term-lock";
  createdAt?: number;
  terms?: GlossaryTerm[];
  revision?: number;
  deletedAt?: number | null;
}

export class SubtitleStudioDB extends Dexie {
  projects!: EntityTable<ProjectRecord, "id">;
  checkpoints!: EntityTable<CheckpointRecord, "jobId">;
  glossaries!: EntityTable<GlossaryRecord, "id">;

  constructor() {
    super("SubtitleStudioDB");
    this.version(1).stores({
      projects: "id, fileName, updatedAt",
      checkpoints: "jobId, docId, sourceHash, targetLang, updatedAt",
      glossaries: "id, name, updatedAt",
    });
  }
}

let dbInstance: SubtitleStudioDB | null = null;

/**
 * Lazily instantiate the Dexie IndexedDB database so importing this module
 * is safe in SSR and Node/Vitest environments where `indexedDB` is absent.
 */
export function getStudioDb(): SubtitleStudioDB {
  if (!dbInstance) {
    dbInstance = new SubtitleStudioDB();
  }
  return dbInstance;
}

/**
 * Atomically persist a project record inside a Dexie read-write transaction.
 * Rejects stale writes when `record.revision` is older than the currently stored
 * revision so an older debounced typing save can never clobber a newer Split,
 * Merge, Undo, or Redo write. Errors propagate untouched so Dexie aborts cleanly.
 */
export async function saveProject(record: ProjectRecord): Promise<boolean> {
  const db = getStudioDb();
  let written = false;

  await db.transaction("rw", db.projects, async () => {
    if (typeof record.revision === "number") {
      const existing = await db.projects.get(record.id);
      if (
        existing &&
        typeof existing.revision === "number" &&
        record.revision < existing.revision
      ) {
        written = false;
        return;
      }
    }
    await db.projects.put(record);
    written = true;
  });

  return written;
}

export async function loadProject(id: string): Promise<ProjectRecord | undefined> {
  return getStudioDb().projects.get(id);
}

export async function listProjects(): Promise<ProjectRecord[]> {
  return getStudioDb().projects.orderBy("updatedAt").reverse().toArray();
}

export async function deleteProject(id: string): Promise<void> {
  const db = getStudioDb();
  await db.transaction("rw", db.projects, async () => {
    await db.projects.delete(id);
  });
}

export async function deleteProjects(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const db = getStudioDb();
  await db.transaction("rw", db.projects, async () => {
    await db.projects.bulkDelete(ids);
  });
}

export async function saveGlossaryRecord(record: GlossaryRecord): Promise<void> {
  const db = getStudioDb();
  await db.transaction("rw", db.glossaries, async () => {
    await db.glossaries.put(record);
  });
}

export async function listGlossaryRecords(): Promise<GlossaryRecord[]> {
  return getStudioDb().glossaries.orderBy("updatedAt").reverse().toArray();
}

export async function getGlossaryRecord(
  id: string
): Promise<GlossaryRecord | undefined> {
  return getStudioDb().glossaries.get(id);
}

export async function deleteGlossaryRecord(id: string): Promise<void> {
  const db = getStudioDb();
  await db.transaction("rw", db.glossaries, async () => {
    await db.glossaries.delete(id);
  });
}
