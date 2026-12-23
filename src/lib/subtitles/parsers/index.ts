import { decodeWithEncoding, detectAndDecode } from "@/lib/subtitles/encoding";
import type {
  ParseSubtitleOptions,
  ParseWarning,
  SubtitleDocument,
  SubtitleFormat,
} from "@/lib/subtitles/types";
import { createDocumentId } from "@/lib/subtitles/utils";
import { parseAss } from "@/lib/subtitles/parsers/ass";
import { parseLrc } from "@/lib/subtitles/parsers/lrc";
import { parseSbv } from "@/lib/subtitles/parsers/sbv";
import { parseSmi } from "@/lib/subtitles/parsers/smi";
import { parseSrt, type ParsedFormatResult } from "@/lib/subtitles/parsers/srt";
import { parseSub } from "@/lib/subtitles/parsers/sub";
import { parseTtml } from "@/lib/subtitles/parsers/ttml";
import { parseVtt } from "@/lib/subtitles/parsers/vtt";

export {
  parseSrt,
  parseVtt,
  parseAss,
  parseSbv,
  parseSub,
  parseTtml,
  parseSmi,
  parseLrc,
};
export type { ParsedFormatResult };

const EXTENSION_FORMAT_MAP: Record<string, SubtitleFormat> = {
  srt: "srt",
  vtt: "vtt",
  webvtt: "vtt",
  ass: "ass",
  ssa: "ssa",
  sbv: "sbv",
  sub: "sub",
  ttml: "ttml",
  dfxp: "ttml",
  xml: "ttml",
  smi: "smi",
  sami: "smi",
  lrc: "lrc",
  txt: "txt",
  csv: "csv",
  json: "json",
};

function getExtensionFormat(fileName?: string): SubtitleFormat | null {
  if (!fileName) return null;
  const dotIdx = fileName.lastIndexOf(".");
  if (dotIdx === -1 || dotIdx === fileName.length - 1) return null;
  const ext = fileName.slice(dotIdx + 1).trim().toLowerCase();
  return EXTENSION_FORMAT_MAP[ext] ?? null;
}

/**
 * Detect subtitle format from decoded text content signatures, falling back to filename extension.
 */
export function detectFormat(text: string, fileName?: string): SubtitleFormat {
  const trimmed = text.replace(/^\uFEFF/, "").trimStart();
  const extFormat = getExtensionFormat(fileName);

  // 1. WebVTT header
  if (/^WEBVTT(?:[ \t\r\n]|$)/i.test(trimmed)) {
    return "vtt";
  }

  // 2. SAMI (.smi)
  if (/<sami\b/i.test(trimmed) || /<sync\b[^>]*\bstart\s*=/i.test(trimmed)) {
    return "smi";
  }

  // 3. ASS / SSA sections
  if (/^\[Script Info\]/im.test(trimmed) || /^\[V4\+ Styles\]/im.test(trimmed)) {
    return extFormat === "ssa" ? "ssa" : "ass";
  }
  if (/^\[V4 Styles\]/im.test(trimmed)) {
    return "ssa";
  }
  if (/^\[Events\]/im.test(trimmed) && /^Dialogue\s*:/im.test(trimmed)) {
    return extFormat === "ssa" ? "ssa" : "ass";
  }

  // 4. TTML / DFXP XML
  if (
    /<(?:[a-zA-Z0-9_-]+:)?tt\b/i.test(trimmed) ||
    /xmlns(?::[a-zA-Z0-9_-]+)?=["']http:\/\/www\.w3\.org\/ns\/ttml/i.test(trimmed) ||
    (/<(?:[a-zA-Z0-9_-]+:)?p\b[^>]*\bbegin=/i.test(trimmed) &&
      /<\/(?:[a-zA-Z0-9_-]+:)?p>/i.test(trimmed))
  ) {
    return "ttml";
  }

  // 5. MicroDVD .sub ({startFrame}{endFrame}text)
  if (/^\s*\{\d+\}\{\d+\}/m.test(trimmed)) {
    return "sub";
  }

  // 6. YouTube .sbv (H:MM:SS.mmm,H:MM:SS.mmm)
  if (/^\s*\d{1,3}:\d{2}:\d{2}[.,]\d{1,6}\s*,\s*\d{1,3}:\d{2}:\d{2}[.,]\d{1,6}\s*$/m.test(trimmed)) {
    return "sbv";
  }

  // 7. SRT or headerless VTT timestamp arrow
  if (/^\s*\d{1,3}:\d{2}(?::\d{2})?[.,]\d{1,6}\s*-->\s*\d{1,3}:\d{2}(?::\d{2})?[.,]\d{1,6}/m.test(trimmed)) {
    if (extFormat === "vtt") return "vtt";
    return "srt";
  }

  // 8. LRC ([mm:ss.xx] or [mm:ss.xxx])
  if (/^\s*\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]/m.test(trimmed)) {
    return "lrc";
  }

  // 9. Extension fallback
  if (extFormat) {
    return extFormat;
  }

  return "srt";
}

/**
 * Unified entry point: decodes raw bytes into UTF-8, detects format, and parses into the Canonical AST.
 */
export function parseSubtitleBytes(
  bytes: Uint8Array,
  fileName: string,
  options?: ParseSubtitleOptions
): SubtitleDocument {
  let text: string;
  let detectedEncoding: string;
  let encodingConfidence: number;
  let encodingNeedsReview: boolean;

  if (options?.encoding) {
    text = decodeWithEncoding(bytes, options.encoding);
    detectedEncoding = options.encoding.trim().toLowerCase();
    encodingConfidence = 1;
    encodingNeedsReview = text.includes("\uFFFD");
  } else {
    const decoded = detectAndDecode(bytes);
    text = decoded.text;
    detectedEncoding = decoded.encoding;
    encodingConfidence = decoded.confidence;
    encodingNeedsReview = decoded.needsReview;
  }

  const sourceFormat = options?.format ?? detectFormat(text, fileName);

  let parsed: ParsedFormatResult;
  const extraWarnings: ParseWarning[] = [];

  if (encodingNeedsReview) {
    extraWarnings.push({
      code: "ENCODING_NEEDS_REVIEW",
      message: `Detected encoding "${detectedEncoding}" with low confidence (${encodingConfidence}) or replacement characters; consider reviewing encoding.`,
      severity: "warn",
    });
  }

  switch (sourceFormat) {
    case "srt":
      parsed = parseSrt(text);
      break;
    case "vtt":
      parsed = parseVtt(text);
      break;
    case "ass":
    case "ssa":
      parsed = parseAss(text);
      break;
    case "sbv":
      parsed = parseSbv(text);
      break;
    case "sub":
      parsed = parseSub(text, options?.fps);
      break;
    case "ttml":
      parsed = parseTtml(text, options?.fps);
      break;
    case "smi":
      parsed = parseSmi(text);
      break;
    case "lrc":
      parsed = parseLrc(text);
      break;
    default:
      extraWarnings.push({
        code: "UNSUPPORTED_INPUT_FORMAT",
        message: `Format "${sourceFormat}" does not have a dedicated timing parser; attempted SRT fallback.`,
        severity: "warn",
      });
      parsed = parseSrt(text);
      break;
  }

  return {
    id: createDocumentId(),
    fileName,
    sourceFormat,
    detectedEncoding,
    encodingConfidence,
    encodingNeedsReview,
    ...(parsed.fps !== undefined ? { fps: parsed.fps } : options?.fps ? { fps: options.fps } : {}),
    cues: parsed.cues,
    warnings: [...extraWarnings, ...parsed.warnings],
    rawMetadata: parsed.rawMetadata,
  };
}
