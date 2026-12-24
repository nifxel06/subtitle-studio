import type { ParseWarning, SubtitleCue } from "@/lib/subtitles/types";
import {
  createCueId,
  normalizeParserInput,
  stripSubtitleFormatting,
} from "@/lib/subtitles/utils";
import type { ParsedFormatResult } from "@/lib/subtitles/parsers/srt";

const MICRODVD_LINE_RE = /^\s*\{(\d+)\}\{(\d+)\}(.*)$/;

export const DEFAULT_MICRODVD_FPS = 23.976;

export function parseSub(text: string, fpsOption?: number): ParsedFormatResult {
  const fps = fpsOption && Number.isFinite(fpsOption) && fpsOption > 0
    ? fpsOption
    : DEFAULT_MICRODVD_FPS;
  const cues: SubtitleCue[] = [];
  const warnings: ParseWarning[] = [];

  const lines = normalizeParserInput(text).split("\n");
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const lineNo = i + 1;
    if (line.trim() === "") continue;

    const match = MICRODVD_LINE_RE.exec(line);
    if (!match) {
      warnings.push({
        code: "SUB_MALFORMED_LINE",
        message: `Quarantined malformed MicroDVD line at line ${lineNo}.`,
        line: lineNo,
        severity: "warn",
      });
      continue;
    }

    const startFrame = Number.parseInt(match[1], 10);
    const endFrame = Number.parseInt(match[2], 10);
    const startMs = Math.round((startFrame / fps) * 1000);
    const endMs = Math.round((endFrame / fps) * 1000);

    const cueIndex = cues.length + 1;
    const cueWarnings: ParseWarning[] = [];
    if (endFrame <= startFrame) {
      const warn: ParseWarning = {
        code: "INVALID_TIME_RANGE",
        message:
          endFrame === startFrame
            ? `MicroDVD cue ${cueIndex} has zero duration (frame ${startFrame}).`
            : `MicroDVD cue ${cueIndex} end frame (${endFrame}) is before start frame (${startFrame}).`,
        line: lineNo,
        cueIndex,
        severity: "warn",
      };
      cueWarnings.push(warn);
      warnings.push(warn);
    }

    const rawText = match[3].replace(/\|/g, "\n").trimEnd();
    const plainText = stripSubtitleFormatting(rawText);

    cues.push({
      id: createCueId(cueIndex),
      index: cueIndex,
      startMs,
      endMs,
      rawText,
      plainText,
      ...(cueWarnings.length > 0 ? { warnings: cueWarnings } : {}),
      meta: {
        startFrame,
        endFrame,
      },
    });
  }

  return {
    cues,
    warnings,
    rawMetadata: {},
    fps,
  };
}
