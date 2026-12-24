export {
  DEFAULT_GLOSSARY_ID,
  DEFAULT_GLOSSARY_NAME,
  generateGlossaryId,
  sanitizeGlossaryProfile,
  sanitizeGlossaryTerm,
  type GlossaryImportMode,
  type GlossaryJsonExportV1,
  type GlossaryMergeResult,
  type GlossaryProfile,
  type GlossaryTerm,
} from "@/lib/glossary/types";

export {
  buildTermMatchRegex,
  codePointLength,
  doesTermMatchText,
  escapeRegExp,
  findGlossaryViolations,
  findMatchingGlossaryTerms,
  sortTermsLongestFirst,
  stripTagsForGlossaryMatch,
} from "@/lib/glossary/matcher";

export {
  escapeCsvCell,
  exportGlossaryCsv,
  exportGlossaryJson,
  mergeGlossaryTerms,
  parseGlossaryCsv,
  parseGlossaryJson,
} from "@/lib/glossary/io";

export {
  DEFAULT_MAX_BATCH_GLOSSARY_TERMS,
  formatGlossaryPromptBlock,
  selectBatchGlossaryTerms,
  type SelectBatchGlossaryOptions,
} from "@/lib/glossary/prompt";
