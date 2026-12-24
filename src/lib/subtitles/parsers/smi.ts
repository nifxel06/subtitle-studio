import type { ParseWarning, SubtitleCue, SubtitleRawMetadata } from "@/lib/subtitles/types";
import type { ParsedFormatResult } from "@/lib/subtitles/parsers/srt";
import {
  createCueId,
  normalizeParserInput,
  stripSubtitleFormatting,
  unescapeXmlEntities,
} from "@/lib/subtitles/utils";

const DEFAULT_SMI_CUE_DURATION_MS = 2500;

function decodeSamiEntities(text: string): string {
  return unescapeXmlEntities(
    text.replace(/&nbsp;/gi, " ")
  );
}

function cleanSamiBlockText(blockHtml: string): {
  rawText: string;
  plainText: string;
  isClearMarker: boolean;
  className?: string;
} {
  let content = blockHtml.replace(/<!--[\s\S]*?-->/g, "");
  // Remove closing </SYNC>, </BODY>, </SAMI> tags if present
  content = content.replace(/<\/(?:sync|body|sami)\s*>/gi, "");

  let className: string | undefined;
  const pMatch = /<p\b([^>]*)>/i.exec(content);
  if (pMatch) {
    const classAttr = /\bclass\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(
      pMatch[1]
    );
    className = (classAttr?.[1] ?? classAttr?.[2] ?? classAttr?.[3])?.trim();
  }

  // Remove outer <P ...> and </P> wrapper tags
  content = content.replace(/<\/?p\b[^>]*>/gi, "");

  // Convert <br> variants to newlines
  content = content.replace(/<br\s*\/?>/gi, "\n");

  const trimmedForClear = content.trim();
  const strippedCheck = stripSubtitleFormatting(
    decodeSamiEntities(trimmedForClear)
  )
    .replace(/\u00A0/g, " ")
    .trim();

  if (!strippedCheck) {
    return {
      rawText: "",
      plainText: "",
      isClearMarker: true,
      className,
    };
  }

  const normalizedRaw = content
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => decodeSamiEntities(line).trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  // Strip HTML tags BEFORE unescaping entities so escaped literal angle brackets survive
  const plainText = decodeSamiEntities(
    stripSubtitleFormatting(content.replace(/\r\n?/g, "\n"))
  )
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return {
    rawText: normalizedRaw,
    plainText,
    isClearMarker: plainText.length === 0,
    className,
  };
}

/**
 * Fault-tolerant pure-TypeScript SAMI (.smi) parser.
 * Parses <SYNC Start=ms> blocks, treats &nbsp;/empty sync blocks as clear/end-time markers,
 * converts <br> to newlines, preserves <HEAD> metadata, and defaults missing end times cleanly.
 */
export function parseSmi(rawInput: string): ParsedFormatResult {
  const text = normalizeParserInput(rawInput);
  const warnings: ParseWarning[] = [];
  const rawMetadata: SubtitleRawMetadata = {};

  const headMatch = /<head\b[^>]*>[\s\S]*?<\/head>/i.exec(text);
  if (headMatch) {
    rawMetadata.smiHeader = headMatch[0].trim();
  }

  const syncTagRe = /<sync\b([^>]*)>/gi;
  const matches: Array<{
    attrs: string;
    tagStart: number;
    contentStart: number;
  }> = [];

  let m: RegExpExecArray | null;
  while ((m = syncTagRe.exec(text)) !== null) {
    matches.push({
      attrs: m[1] ?? "",
      tagStart: m.index,
      contentStart: m.index + m[0].length,
    });
  }

  if (matches.length === 0) {
    if (text.trim().length > 0) {
      warnings.push({
        code: "SMI_NO_SYNC_TAGS",
        message: "No <SYNC Start=...> cues were found in this SAMI file.",
        severity: "warn",
      });
    }
    return { cues: [], warnings, rawMetadata };
  }

  interface RawSyncEntry {
    startMs: number;
    explicitEndMs?: number;
    rawText: string;
    plainText: string;
    isClearMarker: boolean;
    className?: string;
    lineNumber: number;
  }

  const entries: RawSyncEntry[] = [];

  for (let i = 0; i < matches.length; i += 1) {
    const current = matches[i];
    const nextStart = i + 1 < matches.length ? matches[i + 1].tagStart : text.length;
    const lineNumber = text.slice(0, current.tagStart).split("\n").length;

    const startAttr = /\bstart\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(
      current.attrs
    );
    const startRaw = (startAttr?.[1] ?? startAttr?.[2] ?? startAttr?.[3] ?? "").trim();
    const startMs = Number.parseInt(startRaw, 10);

    if (!startRaw || !Number.isFinite(startMs) || startMs < 0) {
      warnings.push({
        code: "SMI_INVALID_SYNC_START",
        message: `Quarantined malformed <SYNC> tag with invalid Start attribute "${startRaw || "(missing)"}".`,
        line: lineNumber,
        severity: "warn",
      });
      continue;
    }

    const endAttr = /\bend\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(
      current.attrs
    );
    const endRaw = (endAttr?.[1] ?? endAttr?.[2] ?? endAttr?.[3] ?? "").trim();
    const parsedEnd = endRaw ? Number.parseInt(endRaw, 10) : NaN;
    const explicitEndMs =
      Number.isFinite(parsedEnd) && parsedEnd > startMs ? parsedEnd : undefined;

    const bodySlice = text.slice(current.contentStart, nextStart);
    const cleaned = cleanSamiBlockText(bodySlice);

    entries.push({
      startMs,
      explicitEndMs,
      rawText: cleaned.rawText,
      plainText: cleaned.plainText,
      isClearMarker: cleaned.isClearMarker,
      className: cleaned.className,
      lineNumber,
    });
  }

  const cues: SubtitleCue[] = [];

  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    if (entry.isClearMarker) {
      // Clear marker (&nbsp; or empty <SYNC>) sets the previous cue's endMs if valid
      if (cues.length > 0) {
        const prev = cues[cues.length - 1];
        if (entry.startMs > prev.startMs) {
          prev.endMs = entry.startMs;
        }
      }
      continue;
    }

    let endMs: number;
    if (entry.explicitEndMs !== undefined) {
      endMs = entry.explicitEndMs;
    } else {
      const next = i + 1 < entries.length ? entries[i + 1] : undefined;
      if (next && next.startMs > entry.startMs) {
        endMs = next.startMs;
      } else {
        endMs = entry.startMs + DEFAULT_SMI_CUE_DURATION_MS;
      }
    }

    const cueIndex = cues.length + 1;
    cues.push({
      id: createCueId(cueIndex),
      index: cueIndex,
      startMs: entry.startMs,
      endMs,
      rawText: entry.rawText,
      plainText: entry.plainText,
      ...(entry.className ? { styleRef: entry.className } : {}),
    });
  }

  return { cues, warnings, rawMetadata };
}
