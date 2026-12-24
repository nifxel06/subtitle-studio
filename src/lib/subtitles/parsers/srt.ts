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

export interface ParsedFormatResult {
  cues: SubtitleCue[];
  warnings: ParseWarning[];
  rawMetadata: SubtitleRawMetadata;
  fps?: number;
}

const STRICT_SRT_TIMESTAMP_RE =
  /^\s*(\d{1,3}:\d{2}(?::\d{2})?[.,]\d{1,6})\s*-->\s*(\d{1,3}:\d{2}(?::\d{2})?[.,]\d{1,6})(?:\s+(.*))?$/;

const PURE_INTEGER_RE = /^\s*\d+\s*$/;

interface LineBlock {
  startLine: number;
  lines: string[];
}

function splitIntoSrtBlocks(text: string): LineBlock[] {
  const rawLines = text.split("\n");
  const blocks: LineBlock[] = [];
  let current: LineBlock | null = null;
  let currentHasTimestamp = false;

  for (let i = 0; i < rawLines.length; i += 1) {
    const line = rawLines[i];
    const lineNo = i + 1;

    if (line.trim() === "") {
      if (current) {
        blocks.push(current);
        current = null;
        currentHasTimestamp = false;
      }
      continue;
    }

    // Handle missing blank line between cues when a strict timestamp or (index + strict timestamp) starts
    if (current && currentHasTimestamp) {
      const nextLine = i + 1 < rawLines.length ? rawLines[i + 1] : "";
      const startsNewWithTimestamp = STRICT_SRT_TIMESTAMP_RE.test(line);
      const startsNewWithIndexAndTimestamp =
        PURE_INTEGER_RE.test(line) && STRICT_SRT_TIMESTAMP_RE.test(nextLine);

      if (startsNewWithTimestamp || startsNewWithIndexAndTimestamp) {
        blocks.push(current);
        current = { startLine: lineNo, lines: [line] };
        currentHasTimestamp = startsNewWithTimestamp;
        continue;
      }
    }

    if (!current) {
      current = { startLine: lineNo, lines: [line] };
      currentHasTimestamp = STRICT_SRT_TIMESTAMP_RE.test(line);
    } else {
      current.lines.push(line);
      if (!currentHasTimestamp && STRICT_SRT_TIMESTAMP_RE.test(line)) {
        currentHasTimestamp = true;
      }
    }
  }

  if (current) {
    blocks.push(current);
  }

  return blocks;
}

export function parseSrt(text: string): ParsedFormatResult {
  const cues: SubtitleCue[] = [];
  const warnings: ParseWarning[] = [];
  const blocks = splitIntoSrtBlocks(normalizeParserInput(text));

  for (const block of blocks) {
    const { lines, startLine } = block;
    let timeLineIdx = -1;
    let strictMatch: RegExpExecArray | null = null;

    // Look for a valid timestamp at line 0 (missing index) or line 1 (with index)
    const firstMatch = STRICT_SRT_TIMESTAMP_RE.exec(lines[0]);
    if (firstMatch) {
      timeLineIdx = 0;
      strictMatch = firstMatch;
    } else if (lines.length >= 2) {
      const secondMatch = STRICT_SRT_TIMESTAMP_RE.exec(lines[1]);
      if (secondMatch) {
        timeLineIdx = 1;
        strictMatch = secondMatch;
      }
    }

    if (timeLineIdx === -1 || !strictMatch) {
      // Check if line 0 or line 1 looked like a broken timestamp attempt
      const hasBrokenArrow =
        lines[0].includes("-->") || (lines.length >= 2 && lines[1].includes("-->"));
      warnings.push({
        code: hasBrokenArrow ? "SRT_INVALID_TIMESTAMP" : "SRT_MALFORMED_BLOCK",
        message: hasBrokenArrow
          ? `Quarantined SRT block with malformed timestamp at line ${startLine}.`
          : `Quarantined malformed SRT block without valid timestamp at line ${startLine}.`,
        line: startLine,
        severity: "warn",
      });
      continue;
    }

    const startMs = parseClockTimestamp(strictMatch[1]);
    const endMs = parseClockTimestamp(strictMatch[2]);
    const settings = strictMatch[3]?.trim();

    if (startMs === null || endMs === null) {
      warnings.push({
        code: "SRT_INVALID_TIMESTAMP",
        message: `Quarantined SRT block with out-of-range timestamp at line ${startLine + timeLineIdx}.`,
        line: startLine + timeLineIdx,
        severity: "warn",
      });
      continue;
    }

    const cueIndex = cues.length + 1;
    const cueWarnings: ParseWarning[] = [];

    if (timeLineIdx === 1 && !PURE_INTEGER_RE.test(lines[0])) {
      const warn: ParseWarning = {
        code: "SRT_BROKEN_INDEX",
        message: `Non-numeric cue index "${lines[0].trim()}" at line ${startLine}; normalized to ${cueIndex}.`,
        line: startLine,
        cueIndex,
        severity: "info",
      };
      cueWarnings.push(warn);
      warnings.push(warn);
    }

    if (endMs <= startMs) {
      const warn: ParseWarning = {
        code: "INVALID_TIME_RANGE",
        message:
          endMs === startMs
            ? `Cue ${cueIndex} has zero duration (${strictMatch[1]} --> ${strictMatch[2]}).`
            : `Cue ${cueIndex} ends before it starts (${strictMatch[1]} --> ${strictMatch[2]}).`,
        line: startLine + timeLineIdx,
        cueIndex,
        severity: "warn",
      };
      cueWarnings.push(warn);
      warnings.push(warn);
    }

    const textLines = lines.slice(timeLineIdx + 1);
    const rawText = textLines.join("\n").trimEnd();
    const plainText = stripSubtitleFormatting(rawText);

    const meta: Record<string, unknown> = {};
    if (settings) {
      meta.srtSettings = settings;
    }
    if (timeLineIdx === 1 && PURE_INTEGER_RE.test(lines[0])) {
      meta.originalIndex = Number.parseInt(lines[0].trim(), 10);
    }

    const cue: SubtitleCue = {
      id: createCueId(cueIndex),
      index: cueIndex,
      startMs,
      endMs,
      rawText,
      plainText,
      ...(cueWarnings.length > 0 ? { warnings: cueWarnings } : {}),
      ...(Object.keys(meta).length > 0 ? { meta } : {}),
    };

    cues.push(cue);
  }

  return {
    cues,
    warnings,
    rawMetadata: {},
  };
}
