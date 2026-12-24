export {
  maskInlineTags,
  unmaskInlineTags,
  type MaskedTagsResult,
  type UnmaskedTagsResult,
} from "@subtitle-studio/core/ai/pipeline/tags";

export {
  approximateTokens,
  resolveEffectivePricing,
  calculateTokenCostUsd,
  estimateTranslationJob,
  type EstimateTranslationOptions,
  type TranslationEstimate,
} from "@subtitle-studio/core/ai/pipeline/estimator";

export {
  extractGlossary,
  parseLlmJson,
  type Glossary,
  type GlossaryCharacter,
  type GlossaryTerm,
  type ExtractGlossaryResult,
} from "@subtitle-studio/core/ai/pipeline/glossary";

export {
  dexieCheckpointAdapter,
  createMemoryCheckpointAdapter,
  computeSourceHash,
  translateDocument,
  rephraseCue,
  shortenCueForCps,
  type CheckpointAdapter,
  type CheckpointRecord,
  type TranslationJobStatus,
  type TranslationLogEntry,
  type TranslationProgressEvent,
  type TranslateDocumentParams,
  type TranslateDocumentResult,
} from "@/lib/ai/pipeline/translator";

export {
  polishTranslatedDocument,
  compareEnginesOnSample,
  type PolishScope,
  type PolishTranslatedDocumentParams,
  type PolishTranslatedDocumentResult,
  type CompareSampleRow,
  type CompareEngineSummary,
  type CompareEnginesResult,
  type CompareEnginesParams,
} from "@subtitle-studio/core/ai/pipeline/hybrid";
