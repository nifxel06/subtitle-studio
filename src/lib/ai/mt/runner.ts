import {
  translateDocumentWithMt as coreTranslateDocumentWithMt,
  type TranslateDocumentWithMtParams,
  type TranslateDocumentWithMtResult,
} from "@subtitle-studio/core/ai/mt/runner";
import { dexieCheckpointAdapter } from "@/lib/ai/pipeline/translator";

export {
  decodeCueFromMt,
  encodeCueForMt,
  estimateMtJob,
  groupStitchableCues,
  splitStitchedTranslation,
  type MtJobEstimate,
  type TranslateDocumentWithMtParams,
  type TranslateDocumentWithMtResult,
} from "@subtitle-studio/core/ai/mt/runner";

export async function translateDocumentWithMt(
  params: TranslateDocumentWithMtParams
): Promise<TranslateDocumentWithMtResult> {
  return coreTranslateDocumentWithMt({
    ...params,
    checkpointAdapter: params.checkpointAdapter ?? dexieCheckpointAdapter,
  });
}
