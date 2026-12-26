export {
  shiftTimings,
  convertFps,
  twoPointSync,
  mergeDocuments,
  splitDocument,
} from "./sync";

export {
  autoRepair,
  balanceLines,
  balanceLinesLinguistic,
  balanceDocumentLines,
  normalizeEllipsis,
  normalizeDocumentEllipsis,
  type AutoRepairOptions,
  type AutoRepairStats,
} from "./repair";

export {
  cleanSdh,
  stripDocumentFormatting,
  type CleanSdhOptions,
  type CleanSdhResult,
} from "./clean";

export {
  mergeDualSubtitles,
  type MergeDualSubtitlesOptions,
  type MergeDualSubtitlesResult,
} from "./dual";

export {
  QC_PROFILES,
  analyzeDocumentQc,
  type QcProfileId,
  type QcProfileSettings,
  type CueQcIssue,
  type GlossaryDriftItem,
  type GlossaryMismatchItem,
  type CueQcResult,
  type DocumentQcSummary,
  type AnalyzeQcOptions,
} from "./qc";

export {
  MIN_SPLIT_DURATION_MS,
  areSelectedCueIdsContiguous,
  canSplitCue,
  computeProportionalSplitMs,
  generateUniqueCueId,
  mergeCueGroup,
  mergeCueWithNext,
  splitCue,
  splitCueInList,
  splitTextSmart,
  type MergeCuesResult,
  type SplitCueInListResult,
  type SplitCueOptions,
} from "./edit";

export {
  analyzeFindMatches,
  buildFindReplaceRegex,
  escapeFindReplaceRegExp,
  replaceAllInDocument,
  replaceInCue,
  type FindReplaceAnalysis,
  type FindReplaceCueMatch,
  type FindReplaceOptions,
  type FindReplaceScope,
  type ReplaceResult,
} from "./findReplace";

export {
  DEFAULT_MAX_SNAPSHOTS,
  computeDocumentCueDiff,
  createDocumentSnapshot,
  pruneSnapshots,
  summarizeSnapshotDiff,
  type CueDiffRow,
  type DocumentSnapshotKind,
  type DocumentSnapshotRecord,
  type SnapshotDiffSummary,
} from "./snapshots";
