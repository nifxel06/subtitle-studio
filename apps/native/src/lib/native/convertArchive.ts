import JSZip from "jszip";
import {
  autoRepair,
  balanceDocumentLines,
  cleanSdh,
  normalizeDocumentEllipsis,
  parseClockTimestamp,
  serializeSubtitle,
  stripDocumentFormatting,
  type AutoRepairOptions,
  type AutoRepairStats,
  type CleanSdhOptions,
  type ExportOptions,
  type SerializedSubtitle,
  type SubtitleCue,
  type SubtitleDocument,
  type SubtitleFormat,
} from "@subtitle-studio/core/subtitles";
import { sanitizeExportFileName } from "./nativeFs";

export interface BatchConvertItemResult {
  doc: SubtitleDocument;
  serialized: SerializedSubtitle;
  outputName: string;
  previewLines: string;
}

export interface ArchiveFileEntry {
  fileName: string;
  content: string;
}

export function replaceSubtitleExtension(
  fileName: string,
  newExtension: SubtitleFormat | string,
  suffix = ""
): string {
  const safeInput = sanitizeExportFileName(fileName || "subtitles");
  const dotIdx = safeInput.lastIndexOf(".");
  const base = dotIdx > 0 ? safeInput.slice(0, dotIdx) : safeInput;
  const safeExt =
    newExtension.replace(/^\./, "").replace(/[^a-zA-Z0-9_-]/g, "") || "srt";
  const safeSuffix = suffix.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_");
  return sanitizeExportFileName(`${base}${safeSuffix}.${safeExt}`);
}

export function deduplicateArchiveEntries(
  files: readonly ArchiveFileEntry[]
): ArchiveFileEntry[] {
  const usedNames = new Map<string, number>();
  const entries: ArchiveFileEntry[] = [];

  for (const file of files) {
    const safeName = sanitizeExportFileName(file.fileName);
    const count = usedNames.get(safeName) ?? 0;
    usedNames.set(safeName, count + 1);
    let uniqueName = safeName;
    if (count > 0) {
      const dotIdx = safeName.lastIndexOf(".");
      uniqueName =
        dotIdx > 0
          ? `${safeName.slice(0, dotIdx)}_${count + 1}${safeName.slice(dotIdx)}`
          : `${safeName}_${count + 1}`;
    }
    entries.push({ fileName: uniqueName, content: file.content });
  }

  return entries;
}

/**
 * Convert a batch of Canonical AST documents into the requested target format,
 * returning serialized outputs, sanitized output names, and escaped preview snippets.
 */
export function convertDocumentsBatch(
  docs: readonly SubtitleDocument[],
  options: ExportOptions,
  previewLineLimit?: number
): BatchConvertItemResult[] {
  return docs.map((doc) => {
    const serialized = serializeSubtitle(doc, options);
    const outputName = replaceSubtitleExtension(
      doc.fileName,
      serialized.extension
    );
    const cleanContent = serialized.content.replace(/^\uFEFF/, "");
    const previewLines =
      typeof previewLineLimit === "number" &&
      Number.isFinite(previewLineLimit) &&
      previewLineLimit > 0
        ? cleanContent.split(/\r?\n/).slice(0, previewLineLimit).join("\n")
        : cleanContent;

    return {
      doc,
      serialized,
      outputName,
      previewLines,
    };
  });
}

/**
 * Pack converted text files into a standard PKZIP archive (`Uint8Array`)
 * entirely in-memory with zero Rust/C dependencies.
 */
export async function buildZipArchiveBytes(
  files: readonly ArchiveFileEntry[]
): Promise<Uint8Array> {
  const zip = new JSZip();
  const deduped = deduplicateArchiveEntries(files);

  for (const entry of deduped) {
    zip.file(entry.fileName, entry.content);
  }

  return zip.generateAsync({
    type: "uint8array",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
  });
}

/**
 * Parse a user-entered timestamp (`HH:MM:SS,mmm`, `MM:SS.mmm`) or raw integer milliseconds.
 */
export function parseTimeOrMsInput(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^-?\d+$/.test(trimmed)) {
    return Number.parseInt(trimmed, 10);
  }
  return parseClockTimestamp(trimmed);
}

export interface RepairAndWrapPipelineOptions extends AutoRepairOptions {
  enableAutoRepair?: boolean;
  enableLineWrap?: boolean;
  enableEllipsisNormalize?: boolean;
  maxCharsPerLine?: number;
}

export interface RepairAndWrapPipelineResult {
  doc: SubtitleDocument;
  stats: AutoRepairStats;
  wrappedCues: number;
  ellipsisNormalizedCues: number;
  changedPairs: Array<{ before: SubtitleCue; after: SubtitleCue }>;
}

/**
 * Immutable combined Auto-Repair + Smart Line Balancing + Ellipsis Normalization pipeline.
 */
export function runRepairAndWrapPipeline(
  doc: SubtitleDocument,
  options: RepairAndWrapPipelineOptions
): RepairAndWrapPipelineResult {
  const enableAutoRepair = options.enableAutoRepair ?? true;
  const enableLineWrap = options.enableLineWrap ?? false;
  const enableEllipsisNormalize = options.enableEllipsisNormalize ?? false;
  const maxCharsPerLine = Math.min(80, Math.max(20, options.maxCharsPerLine ?? 42));

  let working = doc;
  let stats: AutoRepairStats = {
    removedEmpty: 0,
    removedDuplicates: 0,
    fixedReversed: 0,
    clampedOverlaps: 0,
    reordered: false,
  };

  if (enableAutoRepair) {
    const repaired = autoRepair(working, {
      minGapMs: options.minGapMs,
      minDurationMs: options.minDurationMs,
      removeEmpty: options.removeEmpty,
      dedupeExact: options.dedupeExact,
    });
    working = repaired.doc;
    stats = repaired.stats;
  }

  let wrappedCues = 0;
  if (enableLineWrap) {
    const prev = working;
    const balanced = balanceDocumentLines(working, maxCharsPerLine, "source");
    for (let i = 0; i < prev.cues.length; i += 1) {
      if (balanced.cues[i] && prev.cues[i].rawText !== balanced.cues[i].rawText) {
        wrappedCues += 1;
      }
    }
    working = balanced;
  }

  let ellipsisNormalizedCues = 0;
  if (enableEllipsisNormalize) {
    const prev = working;
    const normalized = normalizeDocumentEllipsis(working, "source");
    for (let i = 0; i < prev.cues.length; i += 1) {
      if (
        normalized.cues[i] &&
        prev.cues[i].rawText !== normalized.cues[i].rawText
      ) {
        ellipsisNormalizedCues += 1;
      }
    }
    working = normalized;
  }

  const afterById = new Map(working.cues.map((c) => [c.id, c]));
  const changedPairs: Array<{ before: SubtitleCue; after: SubtitleCue }> = [];
  for (const before of doc.cues) {
    const after = afterById.get(before.id);
    if (
      after &&
      (before.rawText !== after.rawText ||
        before.startMs !== after.startMs ||
        before.endMs !== after.endMs)
    ) {
      changedPairs.push({ before, after });
    }
  }

  return {
    doc: working,
    stats,
    wrappedCues,
    ellipsisNormalizedCues,
    changedPairs,
  };
}

export interface SdhCleanerPipelineOptions extends CleanSdhOptions {
  stripTags?: boolean;
}

export interface SdhCleanerPipelineResult {
  doc: SubtitleDocument;
  affectedCues: number;
  removedCues: number;
  previewPairs: Array<{ before: SubtitleCue; after: SubtitleCue | null }>;
}

/**
 * Immutable SDH & formatting tag cleaner pipeline with before/after preview pairs.
 */
export function runSdhCleanerPipeline(
  doc: SubtitleDocument,
  options: SdhCleanerPipelineOptions,
  previewLimit = 5
): SdhCleanerPipelineResult {
  const preppedDoc = options.stripTags
    ? stripDocumentFormatting(doc, options.target ?? "source")
    : doc;

  const cleaned = cleanSdh(preppedDoc, {
    removeBrackets: options.removeBrackets,
    removeParens: options.removeParens,
    removeMusic: options.removeMusic,
    removeSpeakerLabels: options.removeSpeakerLabels,
    dropEmptyCues: options.dropEmptyCues,
    target: options.target ?? "source",
  });

  const finalDoc = cleaned.doc;

  const afterById = new Map(finalDoc.cues.map((c) => [c.id, c]));
  const modifiedPairs = doc.cues
    .map((before) => ({
      before,
      after: afterById.get(before.id) ?? null,
    }))
    .filter(
      ({ before, after }) =>
        after === null || before.rawText !== after.rawText
    );

  return {
    doc: finalDoc,
    affectedCues: modifiedPairs.length,
    removedCues: cleaned.removedCues,
    previewPairs: modifiedPairs.slice(0, previewLimit),
  };
}
