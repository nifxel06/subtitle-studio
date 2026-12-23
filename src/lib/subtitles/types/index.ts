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
