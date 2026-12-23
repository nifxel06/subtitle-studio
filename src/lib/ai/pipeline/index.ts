export {
  maskInlineTags,
  unmaskInlineTags,
  type MaskedTagsResult,
  type UnmaskedTagsResult,
} from "@/lib/ai/pipeline/tags";

export {
  approximateTokens,
  resolveEffectivePricing,
  calculateTokenCostUsd,
  estimateTranslationJob,
  type EstimateTranslationOptions,
  type TranslationEstimate,
} from "@/lib/ai/pipeline/estimator";

export {
  extractGlossary,
  parseLlmJson,
  type Glossary,
  type GlossaryCharacter,
  type GlossaryTerm,
  type ExtractGlossaryResult,
} from "@/lib/ai/pipeline/glossary";

export {
  dexieCheckpointAdapter,
  createMemoryCheckpointAdapter,
  computeSourceHash,
  translateDocument,
  rephraseCue,
  shortenCueForCps,
  type CheckpointAdapter,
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
} from "@/lib/ai/pipeline/hybrid";
