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

const VTT_TIMESTAMP_RE =
  /^\s*(\d{1,3}:\d{2}(?::\d{2})?[.,]\d{1,6})\s*-->\s*(\d{1,3}:\d{2}(?::\d{2})?[.,]\d{1,6})(?:\s+(.*))?$/;

const VTT_VOICE_TAG_RE = /<v(?:\.[^>\s]+)*\s+([^>]+)>/i;

interface VttBlock {
  startLine: number;
  lines: string[];
}

function splitVttBlocks(text: string): VttBlock[] {
  const rawLines = text.split("\n");
  const blocks: VttBlock[] = [];
  let current: VttBlock | null = null;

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

function isVttMetadataBlock(firstLine: string): boolean {
  const trimmed = firstLine.trim();
  return (
    trimmed === "STYLE" ||
    trimmed === "REGION" ||
    trimmed === "NOTE" ||
    trimmed.startsWith("NOTE ") ||
    trimmed.startsWith("NOTE\t")
  );
}

export function parseVtt(text: string): ParsedFormatResult {
  const cues: SubtitleCue[] = [];
  const warnings: ParseWarning[] = [];
  const rawMetadata: SubtitleRawMetadata = {
    vttBlocks: [],
  };

  const blocks = splitVttBlocks(normalizeParserInput(text));
  if (blocks.length === 0) {
    return { cues, warnings, rawMetadata };
  }

  let startIdx = 0;
  const firstBlock = blocks[0];
  const firstLineTrimmed = firstBlock.lines[0].trim();

  if (
    firstLineTrimmed === "WEBVTT" ||
    firstLineTrimmed.startsWith("WEBVTT ") ||
    firstLineTrimmed.startsWith("WEBVTT\t")
  ) {
    rawMetadata.vttHeader = firstBlock.lines.join("\n");
    startIdx = 1;
  } else {
    warnings.push({
      code: "VTT_MISSING_HEADER",
      message: "Missing WEBVTT file header; attempting fault-tolerant cue parsing.",
      line: firstBlock.startLine,
      severity: "warn",
    });
  }

  for (let i = startIdx; i < blocks.length; i += 1) {
    const block = blocks[i];
    const { lines, startLine } = block;

    if (isVttMetadataBlock(lines[0])) {
      rawMetadata.vttBlocks?.push(lines.join("\n"));
      continue;
    }

    let timeLineIdx = -1;
    let vttId: string | undefined;

    if (lines[0].includes("-->")) {
      timeLineIdx = 0;
    } else if (lines.length >= 2 && lines[1].includes("-->")) {
      vttId = lines[0].trim();
      timeLineIdx = 1;
    }

    if (timeLineIdx === -1) {
      warnings.push({
        code: "VTT_MALFORMED_BLOCK",
        message: `Quarantined malformed WebVTT block at line ${startLine}.`,
        line: startLine,
        severity: "warn",
      });
      continue;
    }

    const match = VTT_TIMESTAMP_RE.exec(lines[timeLineIdx]);
    if (!match) {
      warnings.push({
        code: "VTT_INVALID_TIMESTAMP",
        message: `Quarantined WebVTT cue with invalid timestamp at line ${startLine + timeLineIdx}.`,
        line: startLine + timeLineIdx,
        severity: "warn",
      });
      continue;
    }

    const startMs = parseClockTimestamp(match[1]);
    const endMs = parseClockTimestamp(match[2]);
    const vttSettings = match[3]?.trim();

    if (startMs === null || endMs === null) {
      warnings.push({
        code: "VTT_INVALID_TIMESTAMP",
        message: `Quarantined WebVTT cue with out-of-range timestamp at line ${startLine + timeLineIdx}.`,
        line: startLine + timeLineIdx,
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
            ? `WebVTT cue ${cueIndex} has zero duration.`
            : `WebVTT cue ${cueIndex} ends before it starts.`,
        line: startLine + timeLineIdx,
        cueIndex,
        severity: "warn",
      };
      cueWarnings.push(warn);
      warnings.push(warn);
    }

    const rawText = lines.slice(timeLineIdx + 1).join("\n").trimEnd();
    const plainText = stripSubtitleFormatting(rawText);
    const voiceMatch = VTT_VOICE_TAG_RE.exec(rawText);
    const speaker = voiceMatch ? voiceMatch[1].trim() : undefined;

    const meta: Record<string, unknown> = {};
    if (vttId) {
      meta.vttId = vttId;
    }
    if (vttSettings) {
      meta.vttSettings = vttSettings;
    }

    const cue: SubtitleCue = {
      id: createCueId(cueIndex),
      index: cueIndex,
      startMs,
      endMs,
      rawText,
      plainText,
      ...(speaker ? { speaker } : {}),
      ...(cueWarnings.length > 0 ? { warnings: cueWarnings } : {}),
      ...(Object.keys(meta).length > 0 ? { meta } : {}),
    };

    cues.push(cue);
  }

  return {
    cues,
    warnings,
    rawMetadata,
  };
}
