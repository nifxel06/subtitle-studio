import type {
  ExportOptions,
  SubtitleCue,
  SubtitleDocument,
  SubtitleFormat,
} from "@/lib/subtitles/types";
import {
  applyAutoRtlMarks,
  stripAssOverrideTags,
  stripSubtitleFormatting,
} from "@/lib/subtitles/utils";

function formatSingleTrackText(
  text: string,
  sourceFormat: SubtitleFormat,
  targetFormat: SubtitleFormat,
  stripFormatting: boolean,
  bidiMode?: ExportOptions["bidiMode"]
): string {
  let result: string;
  if (stripFormatting) {
    result = stripSubtitleFormatting(text);
  } else {
    const isSourceAss =
      sourceFormat === "ass" || sourceFormat === "ssa" || sourceFormat === "sub";
    const isTargetAss = targetFormat === "ass" || targetFormat === "ssa";
    result = isSourceAss && !isTargetAss ? stripAssOverrideTags(text).trim() : text;
  }

  return bidiMode === "auto-rtl-marks" ? applyAutoRtlMarks(result) : result;
}

export function getSourceCueText(
  cue: SubtitleCue,
  doc: SubtitleDocument,
  options: ExportOptions
): string {
  const strip = Boolean(options.stripFormatting);
  return formatSingleTrackText(
    cue.rawText,
    doc.sourceFormat,
    options.format,
    strip,
    options.bidiMode
  );
}

export function getTargetCueText(
  cue: SubtitleCue,
  doc: SubtitleDocument,
  options: ExportOptions
): string | undefined {
  if (!cue.translatedText || cue.translatedText.trim() === "") {
    return undefined;
  }
  const strip = Boolean(options.stripFormatting);
  return formatSingleTrackText(
    cue.translatedText,
    doc.sourceFormat,
    options.format,
    strip,
    options.bidiMode
  );
}

/**
 * Resolve final cue text for text-based formats (SRT, VTT, SBV, SUB, TTML, TXT),
 * respecting `useTranslated`, `bilingualMode`, and `stripFormatting`.
 */
export function resolveCueText(
  cue: SubtitleCue,
  doc: SubtitleDocument,
  options: ExportOptions
): string {
  const source = getSourceCueText(cue, doc, options);
  const target = getTargetCueText(cue, doc, options);
  const mode = options.bilingualMode ?? "none";

  if (mode === "stacked-source-top") {
    return target ? `${source}\n${target}` : source;
  }

  if (mode === "stacked-target-top" || mode === "ass-dual") {
    return target ? `${target}\n${source}` : source;
  }

  if (options.useTranslated && target) {
    return target;
  }

  return source;
}

/**
 * Sanitize cue text for SRT so dialogue never breaks block boundaries or timestamp arrows.
 */
export function sanitizeSrtText(text: string): string {
  return text
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/-->/g, "-- >")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

/**
 * Sanitize cue text for WebVTT so dialogue never contains bare `-->` or blank lines.
 */
export function sanitizeVttText(text: string): string {
  return text
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/-->/g, "--&gt;")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

/**
 * Sanitize cue text for ASS/SSA Dialogue events by converting newlines to `\N`.
 */
export function sanitizeAssText(text: string): string {
  return text
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/\n/g, "\\N");
}

/**
 * Sanitize cue text for YouTube SBV so blank lines don't split blocks.
 */
export function sanitizeSbvText(text: string): string {
  return text
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

/**
 * Apply requested line endings (`\n` or `\r\n`) and optional UTF-8 BOM prefix.
 */
export function finalizeSerializedText(content: string, options: ExportOptions): string {
  const normalized = content.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const withEndings =
    options.lineEnding === "\r\n" ? normalized.replace(/\n/g, "\r\n") : normalized;
  return options.includeBom ? `\uFEFF${withEndings}` : withEndings;
}
