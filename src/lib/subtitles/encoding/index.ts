import jschardet from "jschardet";
import type { EncodingDetectionResult } from "@/lib/subtitles/types";

export const DEFAULT_ENCODING_CANDIDATES: readonly string[] = [
  "utf-8",
  "windows-1252",
  "shift_jis",
  "gb18030",
  "big5",
  "euc-kr",
  "windows-1256",
];

const ENCODING_ALIAS_MAP: Record<string, string> = {
  ascii: "utf-8",
  "us-ascii": "utf-8",
  utf8: "utf-8",
  "utf-8": "utf-8",
  "utf-8-sig": "utf-8",
  "utf-16le": "utf-16le",
  "utf-16be": "utf-16be",
  "utf-16": "utf-16le",
  "iso-8859-1": "windows-1252",
  latin1: "windows-1252",
  "latin-1": "windows-1252",
  cp1252: "windows-1252",
  "windows-1252": "windows-1252",
  "windows-1250": "windows-1250",
  cp1250: "windows-1250",
  "windows-1251": "windows-1251",
  cp1251: "windows-1251",
  "windows-1253": "windows-1253",
  "windows-1254": "windows-1254",
  "windows-1255": "windows-1255",
  "windows-1256": "windows-1256",
  cp1256: "windows-1256",
  "windows-1257": "windows-1257",
  "windows-1258": "windows-1258",
  "windows-874": "windows-874",
  "tis-620": "windows-874",
  "iso-8859-2": "iso-8859-2",
  "iso-8859-5": "iso-8859-5",
  "iso-8859-6": "iso-8859-6",
  "iso-8859-7": "iso-8859-7",
  "iso-8859-8": "iso-8859-8",
  "iso-8859-9": "windows-1254",
  "koi8-r": "koi8-r",
  "koi8-u": "koi8-u",
  shift_jis: "shift_jis",
  "shift-jis": "shift_jis",
  sjis: "shift_jis",
  cp932: "shift_jis",
  "windows-31j": "shift_jis",
  "euc-jp": "euc-jp",
  "iso-2022-jp": "iso-2022-jp",
  gb2312: "gb18030",
  gbk: "gb18030",
  gb18030: "gb18030",
  big5: "big5",
  "big5-hkscs": "big5",
  "euc-kr": "euc-kr",
  cp949: "euc-kr",
  macroman: "macintosh",
  macintosh: "macintosh",
};

export function normalizeEncodingLabel(label: string | null | undefined): string {
  if (!label) return "utf-8";
  const cleaned = label.trim().toLowerCase();
  return ENCODING_ALIAS_MAP[cleaned] ?? cleaned;
}

function isSupportedByTextDecoder(encoding: string): boolean {
  try {
    new TextDecoder(encoding);
    return true;
  } catch {
    return false;
  }
}

export function normalizeTextOutput(raw: string): string {
  return raw
    .replace(/^\uFEFF/, "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n");
}

/**
 * Decode raw bytes with an explicit encoding label, falling back safely to UTF-8
 * if the runtime TextDecoder does not support the requested label.
 */
export function decodeWithEncoding(bytes: Uint8Array, encoding: string): string {
  const normalized = normalizeEncodingLabel(encoding);
  const safeEncoding = isSupportedByTextDecoder(normalized) ? normalized : "utf-8";
  const decoder = new TextDecoder(safeEncoding, { fatal: false });
  return normalizeTextOutput(decoder.decode(bytes));
}

function detectBomEncoding(bytes: Uint8Array): string | null {
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return "utf-8";
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    // Avoid misclassifying UTF-32LE BOM (FF FE 00 00) when followed by non-zero
    if (!(bytes.length >= 4 && bytes[2] === 0x00 && bytes[3] === 0x00)) {
      return "utf-16le";
    }
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return "utf-16be";
  }
  return null;
}

function tryStrictUtf8Decode(bytes: Uint8Array): string | null {
  try {
    const decoder = new TextDecoder("utf-8", { fatal: true });
    return decoder.decode(bytes);
  } catch {
    return null;
  }
}

function hasNonAsciiBytes(bytes: Uint8Array): boolean {
  for (let i = 0; i < bytes.length; i += 1) {
    if (bytes[i] >= 0x80) {
      return true;
    }
  }
  return false;
}

function buildCandidates(primary: string, detectedAll: string[]): string[] {
  const seen = new Set<string>();
  const ordered: string[] = [];

  const pushIfSupported = (enc: string) => {
    const normalized = normalizeEncodingLabel(enc);
    if (!seen.has(normalized) && isSupportedByTextDecoder(normalized)) {
      seen.add(normalized);
      ordered.push(normalized);
    }
  };

  pushIfSupported(primary);
  for (const enc of detectedAll) {
    pushIfSupported(enc);
  }
  for (const enc of DEFAULT_ENCODING_CANDIDATES) {
    pushIfSupported(enc);
  }

  return ordered;
}

/**
 * Detect character encoding from raw bytes (BOM first, then jschardet with UTF-8 validation)
 * and decode into normalized UTF-8 text with `\n` line endings.
 */
export function detectAndDecode(bytes: Uint8Array): EncodingDetectionResult {
  if (bytes.length === 0) {
    return {
      text: "",
      encoding: "utf-8",
      confidence: 1,
      needsReview: false,
      candidates: [...DEFAULT_ENCODING_CANDIDATES],
    };
  }

  // 1. Check BOM first
  const bomEncoding = detectBomEncoding(bytes);
  if (bomEncoding) {
    const text = decodeWithEncoding(bytes, bomEncoding);
    return {
      text,
      encoding: bomEncoding,
      confidence: 1,
      needsReview: text.includes("\uFFFD"),
      candidates: buildCandidates(bomEncoding, []),
    };
  }

  // 2. Pure ASCII is valid UTF-8 with full confidence
  if (!hasNonAsciiBytes(bytes)) {
    const text = decodeWithEncoding(bytes, "utf-8");
    return {
      text,
      encoding: "utf-8",
      confidence: 1,
      needsReview: false,
      candidates: [...DEFAULT_ENCODING_CANDIDATES],
    };
  }

  // 3. Run jschardet detection
  const primaryResult = jschardet.detect(bytes);
  const allResults = jschardet.detectAll(bytes);
  const extraDetected = allResults
    .map((item) => item.encoding)
    .filter((enc): enc is string => Boolean(enc));

  let encoding = normalizeEncodingLabel(primaryResult.encoding);
  let confidence = typeof primaryResult.confidence === "number" ? primaryResult.confidence : 0;

  // If bytes are strictly valid UTF-8 with multibyte sequences and jschardet is uncertain,
  // prefer UTF-8 since valid multi-byte UTF-8 sequences rarely happen by accident.
  const strictUtf8 = tryStrictUtf8Decode(bytes);
  if (strictUtf8 !== null) {
    if (encoding === "utf-8") {
      confidence = Math.max(confidence, 0.99);
    } else if (confidence < 0.85) {
      encoding = "utf-8";
      confidence = 0.95;
    }
  }

  // Ensure TextDecoder supports the chosen encoding; otherwise fall back safely to UTF-8.
  if (!isSupportedByTextDecoder(encoding)) {
    encoding = "utf-8";
    confidence = Math.min(confidence, 0.5);
  }

  const text = decodeWithEncoding(bytes, encoding);
  const hasReplacementChar = text.includes("\uFFFD");
  const needsReview = confidence < 0.7 || hasReplacementChar;

  return {
    text,
    encoding,
    confidence: Math.round(confidence * 1000) / 1000,
    needsReview,
    candidates: buildCandidates(encoding, extraDetected),
  };
}
