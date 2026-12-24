export function createDocumentId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `doc-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function createCueId(index: number): string {
  return `cue-${index}`;
}

/**
 * Strip a leading UTF-8 BOM (U+FEFF) and normalize CRLF/CR line endings to LF.
 * Keeps direct parser calls consistent with parseSubtitleBytes.
 */
export function normalizeParserInput(text: string): string {
  return text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
}

/**
 * Unescape standard XML/HTML character entities used in VTT and TTML files.
 * Guards numeric code points against RangeError on malformed/hostile inputs.
 */
export function unescapeXmlEntities(input: string): string {
  return input.replace(
    /&(#x[0-9a-fA-F]+|#[0-9]+|amp|lt|gt|quot|apos|nbsp|lrm|rlm);/g,
    (match, entity: string) => {
      switch (entity) {
        case "amp":
          return "&";
        case "lt":
          return "<";
        case "gt":
          return ">";
        case "quot":
          return '"';
        case "apos":
          return "'";
        case "nbsp":
          return "\u00A0";
        case "lrm":
          return "\u200E";
        case "rlm":
          return "\u200F";
        default: {
          if (entity.startsWith("#x") || entity.startsWith("#X")) {
            const codePoint = Number.parseInt(entity.slice(2), 16);
            return Number.isFinite(codePoint) &&
              codePoint >= 0 &&
              codePoint <= 0x10ffff
              ? String.fromCodePoint(codePoint)
              : match;
          }
          if (entity.startsWith("#")) {
            const codePoint = Number.parseInt(entity.slice(1), 10);
            return Number.isFinite(codePoint) &&
              codePoint >= 0 &&
              codePoint <= 0x10ffff
              ? String.fromCodePoint(codePoint)
              : match;
          }
          return match;
        }
      }
    }
  );
}

/**
 * Escape XML special characters for safe TTML serialization.
 */
export function escapeXmlEntities(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * Strip ASS/SSA `{...}` override tags, MicroDVD `{...}` formatting tags,
 * HTML/SRT/VTT tags (`<i>`, `<b>`, `<font>`, `<c>`, `<v>`, `<00:00:01.000>`),
 * and normalize ASS line breaks to clean plain text.
 */
export function stripSubtitleFormatting(input: string): string {
  return unescapeXmlEntities(
    input
      // Convert ASS hard/soft breaks & hard space
      .replace(/\\N/g, "\n")
      .replace(/\\n/g, "\n")
      .replace(/\\h/g, " ")
      // Strip ASS / MicroDVD curly-brace override tags
      .replace(/\{[^}\n]*\}/g, "")
      // Strip VTT inline timestamp tags like <00:01:02.345>
      .replace(/<\d{1,2}:\d{2}(?::\d{2})?[.,]\d{1,3}>/g, "")
      // Strip HTML / VTT formatting tags like <i>, </i>, <font color="...">, <c.yellow>, <v Alice>
      .replace(/<\/?[a-zA-Z][^>\n]*>/g, "")
  )
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n[ \t]+/g, "\n")
    .trim();
}

/**
 * Strip ASS/MicroDVD `{...}` tags while keeping HTML tags intact (for cross-format export to SRT/VTT).
 */
export function stripAssOverrideTags(input: string): string {
  return input
    .replace(/\\N/g, "\n")
    .replace(/\\n/g, "\n")
    .replace(/\\h/g, " ")
    .replace(/\{[^}\n]*\}/g, "");
}

/**
 * Parse a fractional second string (e.g. "5" -> 500ms, "05" -> 50ms, "123" -> 123ms).
 */
export function parseFractionalMs(fraction: string | undefined): number {
  if (!fraction) return 0;
  const digits = fraction.slice(0, 3).padEnd(3, "0");
  const parsed = Number.parseInt(digits, 10);
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Parse `HH:MM:SS[.,]mmm` or `MM:SS[.,]mmm` timestamp into milliseconds.
 */
export function parseClockTimestamp(raw: string): number | null {
  const trimmed = raw.trim();
  // HH:MM:SS.mmm or HH:MM:SS,mmm or H:MM:SS.cc (1-3 digit fractional, optional fractional)
  const hmsMatch = /^(\d{1,3}):(\d{2}):(\d{2})(?:[.,](\d{1,6}))?$/.exec(trimmed);
  if (hmsMatch) {
    const hours = Number.parseInt(hmsMatch[1], 10);
    const minutes = Number.parseInt(hmsMatch[2], 10);
    const seconds = Number.parseInt(hmsMatch[3], 10);
    const ms = parseFractionalMs(hmsMatch[4]);
    if (minutes > 59 || seconds > 59) return null;
    return ((hours * 60 + minutes) * 60 + seconds) * 1000 + ms;
  }

  // MM:SS.mmm or MM:SS,mmm
  const msMatch = /^(\d{1,2}):(\d{2})(?:[.,](\d{1,6}))?$/.exec(trimmed);
  if (msMatch) {
    const minutes = Number.parseInt(msMatch[1], 10);
    const seconds = Number.parseInt(msMatch[2], 10);
    const ms = parseFractionalMs(msMatch[3]);
    if (seconds > 59) return null;
    return (minutes * 60 + seconds) * 1000 + ms;
  }

  return null;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function pad3(n: number): string {
  return String(n).padStart(3, "0");
}

function sanitizeFiniteMs(ms: number): number {
  return Number.isFinite(ms) ? Math.max(0, Math.round(ms)) : 0;
}

/**
 * Format milliseconds as `HH:MM:SS,mmm` (SRT).
 */
export function formatSrtTimestamp(ms: number): string {
  const totalMs = sanitizeFiniteMs(ms);
  const millis = totalMs % 1000;
  const totalSec = Math.floor(totalMs / 1000);
  const seconds = totalSec % 60;
  const totalMin = Math.floor(totalSec / 60);
  const minutes = totalMin % 60;
  const hours = Math.floor(totalMin / 60);
  return `${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)},${pad3(millis)}`;
}

/**
 * Format milliseconds as `HH:MM:SS.mmm` (WebVTT / TTML).
 */
export function formatVttTimestamp(ms: number): string {
  const totalMs = sanitizeFiniteMs(ms);
  const millis = totalMs % 1000;
  const totalSec = Math.floor(totalMs / 1000);
  const seconds = totalSec % 60;
  const totalMin = Math.floor(totalSec / 60);
  const minutes = totalMin % 60;
  const hours = Math.floor(totalMin / 60);
  return `${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}.${pad3(millis)}`;
}

/**
 * Format milliseconds as `H:MM:SS.cc` (ASS/SSA centiseconds with rollover safety).
 */
export function formatAssTimestamp(ms: number): string {
  const totalCs = Number.isFinite(ms) ? Math.max(0, Math.round(ms / 10)) : 0;
  const cs = totalCs % 100;
  const totalSec = Math.floor(totalCs / 100);
  const seconds = totalSec % 60;
  const totalMin = Math.floor(totalSec / 60);
  const minutes = totalMin % 60;
  const hours = Math.floor(totalMin / 60);
  return `${hours}:${pad2(minutes)}:${pad2(seconds)}.${pad2(cs)}`;
}

/**
 * Format milliseconds as `H:MM:SS.mmm` (YouTube SBV).
 */
export function formatSbvTimestamp(ms: number): string {
  const totalMs = sanitizeFiniteMs(ms);
  const millis = totalMs % 1000;
  const totalSec = Math.floor(totalMs / 1000);
  const seconds = totalSec % 60;
  const totalMin = Math.floor(totalSec / 60);
  const minutes = totalMin % 60;
  const hours = Math.floor(totalMin / 60);
  return `${hours}:${pad2(minutes)}:${pad2(seconds)}.${pad3(millis)}`;
}

// Hebrew, Arabic, Persian, Urdu, and Arabic Presentation Forms Unicode blocks
const RTL_CHAR_RE = /[\u0590-\u05FF\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;
const LTR_ALNUM_RE = /[A-Za-z0-9]/;
const RLM = "\u200F";
const LEADING_ASS_TAGS_RE = /^((?:\{[^}\n]*\})+)/;

/**
 * Prefix lines containing mixed RTL (Arabic/Hebrew/Persian/Urdu) and Latin/digit
 * characters with a Unicode Right-to-Left Mark (RLM, U+200F) if not already present.
 * Ignores Latin characters belonging solely to inline HTML/ASS tags and keeps leading
 * ASS `{...}` override tags intact at the start of the line.
 */
export function applyAutoRtlMarks(text: string): string {
  if (!text || !RTL_CHAR_RE.test(text)) {
    return text;
  }

  return text
    .split("\n")
    .map((line) => {
      const visible = stripSubtitleFormatting(line);
      if (!RTL_CHAR_RE.test(visible) || !LTR_ALNUM_RE.test(visible)) {
        return line;
      }

      const assTagMatch = LEADING_ASS_TAGS_RE.exec(line);
      if (assTagMatch) {
        const prefix = assTagMatch[1];
        const rest = line.slice(prefix.length);
        if (rest.startsWith(RLM)) return line;
        return `${prefix}${RLM}${rest}`;
      }

      if (line.startsWith(RLM)) {
        return line;
      }
      return `${RLM}${line}`;
    })
    .join("\n");
}
