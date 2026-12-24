import type {
  ParseWarning,
  SubtitleCue,
  SubtitleRawMetadata,
} from "@/lib/subtitles/types";
import {
  createCueId,
  normalizeParserInput,
  parseClockTimestamp,
  unescapeXmlEntities,
} from "@/lib/subtitles/utils";
import type { ParsedFormatResult } from "@/lib/subtitles/parsers/srt";

const DEFAULT_TTML_FPS = 30;
const DEFAULT_TTML_TICK_RATE = 10_000_000;

function parseXmlAttributes(attrSource: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRe = /([a-zA-Z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let match: RegExpExecArray | null;

  while ((match = attrRe.exec(attrSource)) !== null) {
    const key = match[1].toLowerCase();
    const value = unescapeXmlEntities(match[2] ?? match[3] ?? "");
    attrs[key] = value;
  }

  return attrs;
}

function getLineNumberAt(text: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i += 1) {
    if (text.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

export function parseTtmlTime(
  expr: string | undefined,
  fps: number,
  tickRate: number
): number | null {
  if (!expr) return null;
  const trimmed = expr.trim();
  if (!trimmed) return null;

  // Offset time: e.g. 12.5s, 12500ms, 2m, 1h, 150f, 10000000t
  const offsetMatch = /^(\d+(?:\.\d+)?)(ms|h|m|s|f|t)$/i.exec(trimmed);
  if (offsetMatch) {
    const value = Number.parseFloat(offsetMatch[1]);
    if (!Number.isFinite(value)) return null;
    const unit = offsetMatch[2].toLowerCase();
    switch (unit) {
      case "h":
        return Math.round(value * 3_600_000);
      case "m":
        return Math.round(value * 60_000);
      case "s":
        return Math.round(value * 1000);
      case "ms":
        return Math.round(value);
      case "f":
        return Math.round((value / fps) * 1000);
      case "t":
        return Math.round((value / tickRate) * 1000);
      default:
        return null;
    }
  }

  // Frame-based clock time: HH:MM:SS:FF or HH:MM:SS:FF.subframes
  const frameClockMatch = /^(\d{1,3}):(\d{2}):(\d{2}):(\d{1,3})(?:\.(\d+))?$/.exec(trimmed);
  if (frameClockMatch) {
    const hours = Number.parseInt(frameClockMatch[1], 10);
    const minutes = Number.parseInt(frameClockMatch[2], 10);
    const seconds = Number.parseInt(frameClockMatch[3], 10);
    const frames = Number.parseInt(frameClockMatch[4], 10);
    if (minutes > 59 || seconds > 59) return null;
    const baseMs = ((hours * 60 + minutes) * 60 + seconds) * 1000;
    const frameMs = Math.round((frames / fps) * 1000);
    return baseMs + frameMs;
  }

  // Standard clock time: HH:MM:SS.mmm or HH:MM:SS
  return parseClockTimestamp(trimmed);
}

function extractTtmlHeader(text: string): string | undefined {
  const bodyIdx = text.search(/<(?:[a-zA-Z0-9_-]+:)?body\b/i);
  if (bodyIdx > 0) {
    return text.slice(0, bodyIdx).trim();
  }
  const headMatch = /<(?:[a-zA-Z0-9_-]+:)?head\b[^>]*>[\s\S]*?<\/(?:[a-zA-Z0-9_-]+:)?head>/i.exec(
    text
  );
  return headMatch ? headMatch[0].trim() : undefined;
}

function normalizeTtmlInnerText(innerXml: string): { rawText: string; plainText: string } {
  // In XML, raw source newlines/indentation between elements are collapsible whitespace,
  // while explicit <br/> tags denote real subtitle line breaks.
  const collapsed = innerXml
    .replace(/\s*\n\s*/g, " ")
    .replace(/<(?:[a-zA-Z0-9_-]+:)?br\s*\/?>/gi, "\n");

  const normalizeLines = (value: string) =>
    value
      .split("\n")
      .map((line) => line.replace(/[ \t]{2,}/g, " ").trim())
      .join("\n")
      .trim();

  // Strip XML tags BEFORE unescaping entities so escaped literal text like &lt;Best Friends&gt;
  // is preserved intact in plainText.
  const withoutTags = collapsed.replace(/<\/?[a-zA-Z][^>\n]*>/g, "");
  const plainText = normalizeLines(
    unescapeXmlEntities(
      withoutTags
        .replace(/\\N/g, "\n")
        .replace(/\\n/g, "\n")
        .replace(/\\h/g, " ")
        .replace(/\{[^}\n]*\}/g, "")
    )
  );

  const rawText = normalizeLines(unescapeXmlEntities(collapsed));
  return { rawText, plainText };
}

export function parseTtml(rawInput: string, fpsOption?: number): ParsedFormatResult {
  const text = normalizeParserInput(rawInput);
  const cues: SubtitleCue[] = [];
  const warnings: ParseWarning[] = [];
  const rawMetadata: SubtitleRawMetadata = {};

  const header = extractTtmlHeader(text);
  if (header) {
    rawMetadata.ttmlHeader = header;
  }

  // Extract optional frameRate and tickRate from root <tt> element
  let fps = fpsOption && fpsOption > 0 ? fpsOption : DEFAULT_TTML_FPS;
  let tickRate = DEFAULT_TTML_TICK_RATE;

  const ttTagMatch = /<(?:[a-zA-Z0-9_-]+:)?tt\b([^>]*)>/i.exec(text);
  if (ttTagMatch) {
    const ttAttrs = parseXmlAttributes(ttTagMatch[1]);
    const frameRateAttr = ttAttrs["ttp:framerate"] ?? ttAttrs.framerate;
    if (frameRateAttr && !fpsOption) {
      const parsedFps = Number.parseFloat(frameRateAttr);
      if (Number.isFinite(parsedFps) && parsedFps > 0) {
        const multAttr = ttAttrs["ttp:frameratemultiplier"] ?? ttAttrs.frameratemultiplier;
        if (multAttr) {
          const parts = multAttr.trim().split(/\s+/).map(Number);
          if (parts.length === 2 && parts[0] > 0 && parts[1] > 0) {
            fps = parsedFps * (parts[0] / parts[1]);
          } else {
            fps = parsedFps;
          }
        } else {
          fps = parsedFps;
        }
      }
    }
    const tickRateAttr = ttAttrs["ttp:tickrate"] ?? ttAttrs.tickrate;
    if (tickRateAttr) {
      const parsedTick = Number.parseFloat(tickRateAttr);
      if (Number.isFinite(parsedTick) && parsedTick > 0) {
        tickRate = parsedTick;
      }
    }
  }

  // Mask XML comments with spaces/newlines of equal length so line numbers stay accurate
  const uncommented = text.replace(/<!--[\s\S]*?-->/g, (comment) =>
    comment.replace(/[^\n]/g, " ")
  );

  const pTagRe = /<(?:[a-zA-Z0-9_-]+:)?p\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:[a-zA-Z0-9_-]+:)?p>)/gi;
  let match: RegExpExecArray | null;

  while ((match = pTagRe.exec(uncommented)) !== null) {
    const lineNo = getLineNumberAt(uncommented, match.index);
    const attrs = parseXmlAttributes(match[1]);
    const innerXml = match[2] ?? "";

    const startMs = parseTtmlTime(attrs.begin, fps, tickRate);
    let endMs = parseTtmlTime(attrs.end, fps, tickRate);

    if (endMs === null && startMs !== null && attrs.dur) {
      const durMs = parseTtmlTime(attrs.dur, fps, tickRate);
      if (durMs !== null) {
        endMs = startMs + durMs;
      }
    }

    if (startMs === null || endMs === null) {
      warnings.push({
        code: "TTML_INVALID_TIMESTAMP",
        message: `Quarantined TTML <p> cue with missing or invalid timing attributes at line ${lineNo}.`,
        line: lineNo,
        severity: "warn",
      });
      continue;
    }

    const cueIndex = cues.length + 1;
    const cueWarnings: ParseWarning[] = [];

    if (endMs <= startMs) {
      const warn: ParseWarning = {
        code: "INVALID_TIME_RANGE",
        message:
          endMs === startMs
            ? `TTML cue ${cueIndex} has zero duration.`
            : `TTML cue ${cueIndex} ends before it starts.`,
        line: lineNo,
        cueIndex,
        severity: "warn",
      };
      cueWarnings.push(warn);
      warnings.push(warn);
    }

    const { rawText, plainText } = normalizeTtmlInnerText(innerXml);
    const styleRef = attrs.style || undefined;
    const meta: Record<string, unknown> = {};
    if (attrs["xml:id"] || attrs.id) {
      meta.xmlId = attrs["xml:id"] ?? attrs.id;
    }
    if (attrs.region) {
      meta.region = attrs.region;
    }

    cues.push({
      id: createCueId(cueIndex),
      index: cueIndex,
      startMs,
      endMs,
      rawText,
      plainText,
      ...(styleRef ? { styleRef } : {}),
      ...(cueWarnings.length > 0 ? { warnings: cueWarnings } : {}),
      ...(Object.keys(meta).length > 0 ? { meta } : {}),
    });
  }

  return {
    cues,
    warnings,
    rawMetadata,
    fps,
  };
}
