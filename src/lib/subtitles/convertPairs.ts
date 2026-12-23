import type { SubtitleFormat } from "@/lib/subtitles/types";

export const OUTPUT_FORMATS: ReadonlyArray<{
  value: SubtitleFormat;
  label: string;
  desc: string;
}> = [
  { value: "srt", label: "SRT", desc: "SubRip (.srt)" },
  { value: "vtt", label: "WebVTT", desc: "Web Video Text Tracks (.vtt)" },
  { value: "ass", label: "ASS", desc: "Advanced SubStation Alpha (.ass)" },
  { value: "ssa", label: "SSA", desc: "SubStation Alpha (.ssa)" },
  { value: "sbv", label: "SBV", desc: "YouTube Captions (.sbv)" },
  { value: "sub", label: "SUB", desc: "MicroDVD Frame-Based (.sub)" },
  { value: "ttml", label: "TTML", desc: "Timed Text Markup XML (.ttml)" },
  { value: "smi", label: "SAMI", desc: "Synchronized Accessible Media (.smi)" },
  { value: "lrc", label: "LRC", desc: "Synchronized Lyrics (.lrc)" },
  { value: "txt", label: "TXT", desc: "Clean Plain Dialogue (.txt)" },
  { value: "csv", label: "CSV", desc: "Spreadsheet RFC-4180 (.csv)" },
  { value: "json", label: "JSON", desc: "Structured Cue JSON (.json)" },
];

export const POPULAR_CONVERT_PAIRS: ReadonlyArray<{
  slug: string;
  from: SubtitleFormat;
  to: SubtitleFormat;
  label: string;
}> = [
  { slug: "ass-to-srt", from: "ass", to: "srt", label: "ASS → SRT" },
  { slug: "vtt-to-srt", from: "vtt", to: "srt", label: "VTT → SRT" },
  { slug: "srt-to-vtt", from: "srt", to: "vtt", label: "SRT → VTT" },
  { slug: "ttml-to-srt", from: "ttml", to: "srt", label: "TTML → SRT" },
  { slug: "sbv-to-srt", from: "sbv", to: "srt", label: "SBV → SRT" },
  { slug: "sub-to-srt", from: "sub", to: "srt", label: "SUB → SRT" },
  { slug: "smi-to-srt", from: "smi", to: "srt", label: "SMI → SRT" },
  { slug: "lrc-to-srt", from: "lrc", to: "srt", label: "LRC → SRT" },
  { slug: "srt-to-ass", from: "srt", to: "ass", label: "SRT → ASS" },
];
