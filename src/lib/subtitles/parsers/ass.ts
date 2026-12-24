import type {
  ParseWarning,
  SubtitleCue,
  SubtitleRawMetadata,
} from "@/lib/subtitles/types";
import {
  createCueId,
  normalizeParserInput,
  parseClockTimestamp,
  stripSubtitleFormatting,
} from "@/lib/subtitles/utils";
import type { ParsedFormatResult } from "@/lib/subtitles/parsers/srt";

const DEFAULT_ASS_EVENTS_COLUMNS = [
  "layer",
  "start",
  "end",
  "style",
  "name",
  "marginl",
  "marginr",
  "marginv",
  "effect",
  "text",
];

function splitLimited(input: string, delimiter: string, maxParts: number): string[] {
  if (maxParts <= 1) return [input];
  const parts: string[] = [];
  let start = 0;

  for (let i = 0; i < maxParts - 1; i += 1) {
    const idx = input.indexOf(delimiter, start);
    if (idx === -1) {
      parts.push(input.slice(start));
      return parts;
    }
    parts.push(input.slice(start, idx));
    start = idx + delimiter.length;
  }

  parts.push(input.slice(start));
  return parts;
}

export function parseAss(text: string): ParsedFormatResult {
  const cues: SubtitleCue[] = [];
  const warnings: ParseWarning[] = [];
  const rawMetadata: SubtitleRawMetadata = {};

  const lines = normalizeParserInput(text).split("\n");
  let currentSection = "";
  const sectionBuffers = new Map<string, string[]>();
  const extraSections: Record<string, string> = {};
  const commentLines: string[] = [];
  let eventColumns = [...DEFAULT_ASS_EVENTS_COLUMNS];

  const flushSection = (sectionKey: string) => {
    const buf = sectionBuffers.get(sectionKey);
    if (!buf || buf.length === 0) return;
    const content = buf.join("\n").trimEnd();
    const lower = sectionKey.toLowerCase();
    if (lower === "[script info]") {
      rawMetadata.assHeader = content;
    } else if (lower === "[v4+ styles]" || lower === "[v4 styles]") {
      rawMetadata.assStyles = content;
    } else if (lower !== "[events]" && lower !== "") {
      extraSections[sectionKey] = content;
    }
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const lineNo = i + 1;
    const trimmed = line.trim();

    if (/^\[[^\]]+\]$/.test(trimmed)) {
      if (currentSection) {
        flushSection(currentSection);
      }
      currentSection = trimmed;
      if (currentSection.toLowerCase() !== "[events]") {
        sectionBuffers.set(currentSection, [trimmed]);
      }
      continue;
    }

    if (currentSection.toLowerCase() !== "[events]") {
      if (currentSection) {
        sectionBuffers.get(currentSection)?.push(line);
      }
      continue;
    }

    // Inside [Events] section
    if (trimmed === "" || trimmed.startsWith(";")) {
      continue;
    }

    if (/^format\s*:/i.test(trimmed)) {
      rawMetadata.assEventsFormat = trimmed;
      const colonIdx = trimmed.indexOf(":");
      const parsedCols = trimmed
        .slice(colonIdx + 1)
        .split(",")
        .map((col) => col.trim().toLowerCase())
        .filter((col) => col.length > 0);
      if (parsedCols.length > 0) {
        eventColumns = parsedCols;
      }
      continue;
    }

    if (/^comment\s*:/i.test(trimmed)) {
      commentLines.push(trimmed);
      continue;
    }

    if (!/^dialogue\s*:/i.test(trimmed)) {
      continue;
    }

    const colonIdx = line.indexOf(":");
    const payload = line.slice(colonIdx + 1).replace(/^\s/, "");
    const fields = splitLimited(payload, ",", eventColumns.length);

    if (fields.length < eventColumns.length) {
      warnings.push({
        code: "ASS_MALFORMED_DIALOGUE",
        message: `Quarantined ASS Dialogue line at line ${lineNo}: expected ${eventColumns.length} fields, found ${fields.length}.`,
        line: lineNo,
        severity: "warn",
      });
      continue;
    }

    const row: Record<string, string> = {};
    for (let colIdx = 0; colIdx < eventColumns.length; colIdx += 1) {
      row[eventColumns[colIdx]] = fields[colIdx];
    }

    const startRaw = row.start?.trim() ?? "";
    const endRaw = row.end?.trim() ?? "";
    const startMs = parseClockTimestamp(startRaw);
    const endMs = parseClockTimestamp(endRaw);

    if (startMs === null || endMs === null) {
      warnings.push({
        code: "ASS_INVALID_TIMESTAMP",
        message: `Quarantined ASS Dialogue with invalid timestamp at line ${lineNo} (${startRaw} -> ${endRaw}).`,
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
            ? `ASS cue ${cueIndex} has zero duration (${startRaw} -> ${endRaw}).`
            : `ASS cue ${cueIndex} ends before it starts (${startRaw} -> ${endRaw}).`,
        line: lineNo,
        cueIndex,
        severity: "warn",
      };
      cueWarnings.push(warn);
      warnings.push(warn);
    }

    const dialogueText = row.text ?? "";
    // Convert ASS line break escapes (\N, \n) into real newlines while preserving {...} override tags in rawText
    const rawText = dialogueText.replace(/\\N/g, "\n").replace(/\\n/g, "\n");
    const plainText = stripSubtitleFormatting(rawText);

    const styleRef = row.style?.trim() || undefined;
    const speaker = row.name?.trim() || undefined;

    const meta: Record<string, unknown> = {};
    if (row.layer !== undefined) meta.layer = row.layer.trim();
    if (row.marked !== undefined) meta.marked = row.marked.trim();
    if (row.marginl !== undefined) meta.marginL = row.marginl.trim();
    if (row.marginr !== undefined) meta.marginR = row.marginr.trim();
    if (row.marginv !== undefined) meta.marginV = row.marginv.trim();
    if (row.effect !== undefined && row.effect.trim() !== "") {
      meta.effect = row.effect.trim();
    }

    const cue: SubtitleCue = {
      id: createCueId(cueIndex),
      index: cueIndex,
      startMs,
      endMs,
      rawText,
      plainText,
      ...(styleRef ? { styleRef } : {}),
      ...(speaker ? { speaker } : {}),
      ...(cueWarnings.length > 0 ? { warnings: cueWarnings } : {}),
      ...(Object.keys(meta).length > 0 ? { meta } : {}),
    };

    cues.push(cue);
  }

  if (currentSection) {
    flushSection(currentSection);
  }

  if (Object.keys(extraSections).length > 0) {
    rawMetadata.assExtraSections = extraSections;
  }
  if (commentLines.length > 0) {
    rawMetadata.assComments = commentLines;
  }

  return {
    cues,
    warnings,
    rawMetadata,
  };
}
