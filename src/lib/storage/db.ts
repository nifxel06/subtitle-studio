import Dexie, { type EntityTable } from "dexie";
import type { Glossary } from "@/lib/ai/pipeline/glossary";
import type { SubtitleDocument } from "@/lib/subtitles/types";

export interface ProjectRecord {
  id: string;
  fileName: string;
  updatedAt: number;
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

export async function saveProject(record: ProjectRecord): Promise<void> {
  await getStudioDb().projects.put(record);
}

export async function loadProject(id: string): Promise<ProjectRecord | undefined> {
  return getStudioDb().projects.get(id);
}

export async function listProjects(): Promise<ProjectRecord[]> {
  return getStudioDb().projects.orderBy("updatedAt").reverse().toArray();
}

export async function deleteProject(id: string): Promise<void> {
  await getStudioDb().projects.delete(id);
}

export async function saveGlossaryRecord(record: GlossaryRecord): Promise<void> {
  await getStudioDb().glossaries.put(record);
}

export async function listGlossaryRecords(): Promise<GlossaryRecord[]> {
  return getStudioDb().glossaries.orderBy("updatedAt").reverse().toArray();
}

export async function deleteGlossaryRecord(id: string): Promise<void> {
  await getStudioDb().glossaries.delete(id);
}
