import type { ParseWarning, SubtitleCue } from "@/lib/subtitles/types";
import {
  createCueId,
  normalizeParserInput,
  parseClockTimestamp,
  stripSubtitleFormatting,
} from "@/lib/subtitles/utils";
import type { ParsedFormatResult } from "@/lib/subtitles/parsers/srt";

const SBV_TIMESTAMP_RE =
  /^\s*(\d{1,3}:\d{2}:\d{2}[.,]\d{1,6})\s*,\s*(\d{1,3}:\d{2}:\d{2}[.,]\d{1,6})\s*$/;

interface SbvBlock {
  startLine: number;
  lines: string[];
}

function splitSbvBlocks(text: string): SbvBlock[] {
  const rawLines = text.split("\n");
  const blocks: SbvBlock[] = [];
  let current: SbvBlock | null = null;

  for (let i = 0; i < rawLines.length; i += 1) {
    const line = rawLines[i];
    if (line.trim() === "") {
      if (current) {
        blocks.push(current);
        current = null;
      }
      continue;
    }

    if (!current) {
      current = { startLine: i + 1, lines: [line] };
    } else {
      current.lines.push(line);
    }
  }

  if (current) {
    blocks.push(current);
  }

  return blocks;
}

export function parseSbv(text: string): ParsedFormatResult {
  const cues: SubtitleCue[] = [];
  const warnings: ParseWarning[] = [];
  const blocks = splitSbvBlocks(normalizeParserInput(text));

  for (const block of blocks) {
    const { lines, startLine } = block;
    const match = SBV_TIMESTAMP_RE.exec(lines[0]);
    if (!match) {
      warnings.push({
        code: "SBV_MALFORMED_BLOCK",
        message: `Quarantined malformed SBV block at line ${startLine}.`,
        line: startLine,
        severity: "warn",
      });
      continue;
    }

    const startMs = parseClockTimestamp(match[1]);
    const endMs = parseClockTimestamp(match[2]);
    if (startMs === null || endMs === null) {
      warnings.push({
        code: "SBV_INVALID_TIMESTAMP",
        message: `Quarantined SBV block with invalid timestamp at line ${startLine}.`,
        line: startLine,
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
            ? `SBV cue ${cueIndex} has zero duration.`
            : `SBV cue ${cueIndex} ends before it starts.`,
        line: startLine,
        cueIndex,
        severity: "warn",
      };
      cueWarnings.push(warn);
      warnings.push(warn);
    }

    const rawText = lines.slice(1).join("\n").trimEnd();
    const plainText = stripSubtitleFormatting(rawText);

    cues.push({
      id: createCueId(cueIndex),
      index: cueIndex,
      startMs,
      endMs,
      rawText,
      plainText,
      ...(cueWarnings.length > 0 ? { warnings: cueWarnings } : {}),
    });
  }

  return {
    cues,
    warnings,
    rawMetadata: {},
  };
}
