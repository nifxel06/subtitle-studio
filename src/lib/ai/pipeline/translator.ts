import {
  translateDocument as coreTranslateDocument,
  type CheckpointAdapter,
  type CheckpointRecord,
  type TranslateDocumentParams,
  type TranslateDocumentResult,
} from "@subtitle-studio/core/ai/pipeline/translator";
import { getStudioDb } from "@/lib/storage/db";

export {
  createMemoryCheckpointAdapter,
  computeSourceHash,
  rephraseCue,
  shortenCueForCps,
  type CheckpointAdapter,
  type CheckpointRecord,
  type TranslationJobStatus,
  type TranslationLogEntry,
  type TranslationProgressEvent,
  type TranslateDocumentParams,
  type TranslateDocumentResult,
} from "@subtitle-studio/core/ai/pipeline/translator";

export const dexieCheckpointAdapter: CheckpointAdapter = {
  async load(jobId: string) {
    return getStudioDb().checkpoints.get(jobId);
  },
  async save(record: CheckpointRecord) {
    await getStudioDb().checkpoints.put(record);
  },
  async clear(jobId: string) {
    await getStudioDb().checkpoints.delete(jobId);
  },
};

export async function translateDocument(
  params: TranslateDocumentParams
): Promise<TranslateDocumentResult> {
  return coreTranslateDocument({
    ...params,
    checkpointAdapter: params.checkpointAdapter ?? dexieCheckpointAdapter,
  });
}
