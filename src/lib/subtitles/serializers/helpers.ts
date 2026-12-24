import type {
  AssBilingualLayout,
  BilingualLineOrder,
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

export const BILINGUAL_SUPPORTED_FORMATS: readonly SubtitleFormat[] = [
  "srt",
  "vtt",
  "ass",
];

export function isBilingualFormatSupported(format: SubtitleFormat): boolean {
  return format === "srt" || format === "vtt" || format === "ass";
}

export interface ResolvedBilingualConfig {
  enabled: boolean;
  lineOrder: BilingualLineOrder;
  /** True when caller used legacy `bilingualMode: "ass-dual"` without the v1.0.6 `bilingual` config object. */
  isLegacyAssDual: boolean;
  assLayout: AssBilingualLayout;
  secondarySizeScale?: number;
  secondaryColorHex?: string;
}

export function resolveBilingualConfig(
  options: ExportOptions
): ResolvedBilingualConfig {
  const mode = options.bilingualMode ?? "none";

  if (options.bilingual?.enabled === false) {
    return {
      enabled: false,
      lineOrder: "target-top",
      isLegacyAssDual: false,
      assLayout: "stacked-bottom",
    };
  }

  if (options.bilingual?.enabled === true) {
    const defaultOrder: BilingualLineOrder =
      mode === "stacked-source-top" ? "source-top" : "target-top";
    return {
      enabled: true,
      lineOrder: options.bilingual.lineOrder ?? defaultOrder,
      isLegacyAssDual: false,
      assLayout: options.bilingual.ass?.layout ?? "stacked-bottom",
      secondarySizeScale: options.bilingual.ass?.secondarySizeScale,
      secondaryColorHex: options.bilingual.ass?.secondaryColorHex,
    };
  }

  if (mode === "stacked-source-top") {
    return {
      enabled: true,
      lineOrder: options.bilingual?.lineOrder ?? "source-top",
      isLegacyAssDual: false,
      assLayout: options.bilingual?.ass?.layout ?? "stacked-bottom",
      secondarySizeScale: options.bilingual?.ass?.secondarySizeScale,
      secondaryColorHex: options.bilingual?.ass?.secondaryColorHex,
    };
  }

  if (mode === "stacked-target-top") {
    return {
      enabled: true,
      lineOrder: options.bilingual?.lineOrder ?? "target-top",
      isLegacyAssDual: false,
      assLayout: options.bilingual?.ass?.layout ?? "stacked-bottom",
      secondarySizeScale: options.bilingual?.ass?.secondarySizeScale,
      secondaryColorHex: options.bilingual?.ass?.secondaryColorHex,
    };
  }

  if (mode === "ass-dual") {
    const hasExplicitBilingual = options.bilingual !== undefined;
    return {
      enabled: true,
      lineOrder:
        options.bilingual?.lineOrder ??
        (options.useTranslated === false ? "target-top" : "source-top"),
      isLegacyAssDual: !hasExplicitBilingual,
      assLayout: options.bilingual?.ass?.layout ?? "split-top-bottom",
      secondarySizeScale: options.bilingual?.ass?.secondarySizeScale,
      secondaryColorHex: options.bilingual?.ass?.secondaryColorHex,
    };
  }

  return {
    enabled: false,
    lineOrder: "target-top",
    isLegacyAssDual: false,
    assLayout: "stacked-bottom",
  };
}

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

  // Apply RTL/BiDi marks independently per track so Latin tracks are never affected by RTL tracks.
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

export interface ResolvedBilingualTracks {
  source: string;
  target: string;
  /** Non-null when only one track should be emitted (empty source, empty target, or identical tracks). */
  singleText: string | null;
  /** True only when both tracks are non-empty and distinct after trimming. */
  isDual: boolean;
}

/**
 * Format source and target tracks independently (including per-track RTL/BiDi safety)
 * and resolve bilingual fallback / deduplication rules:
 * - Empty target -> emit source only
 * - Empty source -> emit target only
 * - Identical trimmed source & target -> emit once cleanly
 */
export function resolveBilingualTracks(
  cue: SubtitleCue,
  doc: SubtitleDocument,
  options: ExportOptions
): ResolvedBilingualTracks {
  const source = getSourceCueText(cue, doc, options).trim();
  const target = (getTargetCueText(cue, doc, options) ?? "").trim();

  if (!source && !target) {
    return { source: "", target: "", singleText: "", isDual: false };
  }
  if (!target) {
    return { source, target: "", singleText: source, isDual: false };
  }
  if (!source) {
    return { source: "", target, singleText: target, isDual: false };
  }
  if (source === target) {
    return { source, target, singleText: source, isDual: false };
  }
  return { source, target, singleText: null, isDual: true };
}

/**
 * Resolve final cue text for text-based formats (SRT, VTT, SBV, SUB, TTML, TXT),
 * respecting `useTranslated`, `bilingualMode`, `bilingual`, `bidiMode`, and `stripFormatting`.
 */
export function resolveCueText(
  cue: SubtitleCue,
  doc: SubtitleDocument,
  options: ExportOptions
): string {
  const bilingual = resolveBilingualConfig(options);

  if (bilingual.enabled) {
    const tracks = resolveBilingualTracks(cue, doc, options);
    if (!tracks.isDual) {
      return tracks.singleText ?? "";
    }
    return bilingual.lineOrder === "source-top"
      ? `${tracks.source}\n${tracks.target}`
      : `${tracks.target}\n${tracks.source}`;
  }

  const source = getSourceCueText(cue, doc, options);
  const target = getTargetCueText(cue, doc, options);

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
