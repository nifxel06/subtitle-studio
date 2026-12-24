export type SubtitleFormat =
  | "srt"
  | "vtt"
  | "ass"
  | "ssa"
  | "sbv"
  | "sub"
  | "ttml"
  | "smi"
  | "lrc"
  | "txt"
  | "csv"
  | "json";

export type WarningSeverity = "info" | "warn" | "error";

export interface ParseWarning {
  code: string;
  message: string;
  line?: number;
  cueIndex?: number;
  severity: WarningSeverity;
}

export interface SubtitleCue {
  id: string;
  index: number;
  startMs: number;
  endMs: number;
  rawText: string;
  plainText: string;
  translatedText?: string;
  styleRef?: string;
  speaker?: string;
  userEdited?: boolean;
  warnings?: ParseWarning[];
  meta?: Record<string, unknown>;
}

export interface SubtitleRawMetadata {
  assHeader?: string;
  assStyles?: string;
  assEventsFormat?: string;
  vttHeader?: string;
  vttBlocks?: string[];
  ttmlHeader?: string;
  smiHeader?: string;
  lrcMetadata?: Record<string, string>;
  [key: string]: unknown;
}

export interface SubtitleDocument {
  id: string;
  fileName: string;
  sourceFormat: SubtitleFormat;
  detectedEncoding: string;
  encodingConfidence: number;
  encodingNeedsReview: boolean;
  fps?: number;
  cues: SubtitleCue[];
  warnings: ParseWarning[];
  rawMetadata: SubtitleRawMetadata;
}

export type BilingualMode =
  | "none"
  | "stacked-source-top"
  | "stacked-target-top"
  | "ass-dual";

export type BilingualLineOrder = "target-top" | "source-top";

export type AssBilingualLayout = "stacked-bottom" | "split-top-bottom";

export interface AssBilingualStyleOptions {
  /** Dual-style ASS placement: stacked at bottom (Alignment=2) or split top/bottom (Alignment=8 & 2). */
  layout?: AssBilingualLayout;
  /** Secondary font size scale relative to primary font size (e.g. 0.8 = 80%, clamped to 0.5..1.0). */
  secondarySizeScale?: number;
  /** Secondary primary text color as CSS hex `#RRGGBB` (converted to ASS `&H00BBGGRR`). */
  secondaryColorHex?: string;
}

export interface BilingualExportOptions {
  /** Enable bilingual / dual-language export (supported for SRT, VTT, and ASS). */
  enabled?: boolean;
  /** Visual line order: translation above original ("target-top") or original above translation ("source-top"). */
  lineOrder?: BilingualLineOrder;
  /** Styled ASS dual-language configuration. */
  ass?: AssBilingualStyleOptions;
}

export type AssStylePreset =
  | "default"
  | "clean-netflix"
  | "anime-fansub"
  | "high-contrast-dual";

export interface ExportOptions {
  format: SubtitleFormat;
  fps?: number;
  useTranslated?: boolean;
  bilingualMode?: BilingualMode;
  bilingual?: BilingualExportOptions;
  stripFormatting?: boolean;
  lineEnding?: "\n" | "\r\n";
  includeBom?: boolean;
  bidiMode?: "none" | "auto-rtl-marks";
  assStylePreset?: AssStylePreset;
}

export interface EncodingDetectionResult {
  text: string;
  encoding: string;
  confidence: number;
  needsReview: boolean;
  candidates: string[];
}

export interface ParseSubtitleOptions {
  encoding?: string;
  fps?: number;
  format?: SubtitleFormat;
}

export interface SerializedSubtitle {
  content: string;
  mimeType: string;
  extension: string;
}
