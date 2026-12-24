import type { ParseWarning, SubtitleCue, SubtitleRawMetadata } from "@/lib/subtitles/types";
import type { ParsedFormatResult } from "@/lib/subtitles/parsers/srt";
import {
  createCueId,
  normalizeParserInput,
  stripSubtitleFormatting,
} from "@/lib/subtitles/utils";

const DEFAULT_LRC_FINAL_DURATION_MS = 3000;

// Matches [mm:ss.xx], [mm:ss.xxx], [mm:ss:xx], or [mm:ss]
const LRC_TIMESTAMP_RE = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
// Matches metadata tags like [ti:Song Title], [ar:Artist], [al:Album], [by:Creator], [offset:+200]
const LRC_METADATA_RE = /^\[([a-zA-Z]{2,12}):([^\]]*)\]$/;

function parseLrcTimestampMs(
  minutesStr: string,
  secondsStr: string,
  fracStr?: string
): number | null {
  const minutes = Number.parseInt(minutesStr, 10);
  const seconds = Number.parseInt(secondsStr, 10);
  if (!Number.isFinite(minutes) || !Number.isFinite(seconds) || seconds >= 60) {
    return null;
  }
  let ms = 0;
  if (fracStr !== undefined && fracStr.length > 0) {
    if (fracStr.length === 1) {
      ms = Number.parseInt(fracStr, 10) * 100;
    } else if (fracStr.length === 2) {
      ms = Number.parseInt(fracStr, 10) * 10;
    } else {
      ms = Number.parseInt(fracStr.slice(0, 3), 10);
    }
  }
  return minutes * 60_000 + seconds * 1000 + ms;
}

/**
 * Fault-tolerant pure-TypeScript LRC (Synchronized Lyrics) parser.
 * Supports [mm:ss.xx] and [mm:ss.xxx], multi-timestamp lyric lines,
 * preserves [ti:]/[ar:]/[al:] metadata headers in rawMetadata, sorts chronologically,
 * and derives endMs from the next cue's startMs (or +3000ms for the final cue).
 */
export function parseLrc(text: string): ParsedFormatResult {
  const warnings: ParseWarning[] = [];
  const lrcMetadata: Record<string, string> = {};
  const lines = normalizeParserInput(text).split("\n");

  interface RawTimedEvent {
    startMs: number;
    text: string;
    order: number;
    isClear: boolean;
  }

  const events: RawTimedEvent[] = [];
  let orderCounter = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i].trim();
    if (!rawLine) continue;

    // Reset global regex
    LRC_TIMESTAMP_RE.lastIndex = 0;
    const timestamps: number[] = [];
    let lastMatchEnd = 0;
    let m: RegExpExecArray | null;

    while ((m = LRC_TIMESTAMP_RE.exec(rawLine)) !== null) {
      const ms = parseLrcTimestampMs(m[1], m[2], m[3]);
      if (ms === null) {
        warnings.push({
          code: "LRC_INVALID_TIMESTAMP",
          message: `Ignored malformed LRC timestamp "${m[0]}".`,
          line: i + 1,
          severity: "warn",
        });
      } else {
        timestamps.push(ms);
      }
      lastMatchEnd = m.index + m[0].length;
    }

    if (timestamps.length > 0) {
      // Remove any leading/interspersed timestamps to extract the lyric payload cleanly
      const lyricText = rawLine
        .slice(lastMatchEnd)
        .replace(LRC_TIMESTAMP_RE, "")
        .trim();

      for (const startMs of timestamps) {
        events.push({
          startMs,
          text: lyricText,
          order: orderCounter,
          isClear: lyricText.length === 0,
        });
        orderCounter += 1;
      }
      continue;
    }

    // Metadata tag check (e.g., [ti:Title], [ar:Artist], [al:Album])
    const metaMatch = LRC_METADATA_RE.exec(rawLine);
    if (metaMatch) {
      const key = metaMatch[1].toLowerCase();
      const value = metaMatch[2].trim();
      lrcMetadata[key] = value;
      continue;
    }

    warnings.push({
      code: "LRC_UNPARSED_LINE",
      message: `Skipped non-timestamp LRC line: "${rawLine.slice(0, 60)}"`,
      line: i + 1,
      severity: "info",
    });
  }

  // Sort chronologically, preserving original order on ties
  events.sort((a, b) => a.startMs - b.startMs || a.order - b.order);

  const cues: SubtitleCue[] = [];
  for (let i = 0; i < events.length; i += 1) {
    const ev = events[i];
    if (ev.isClear) {
      // Empty timestamp line ends the previous lyric line if valid
      if (cues.length > 0) {
        const prev = cues[cues.length - 1];
        if (ev.startMs > prev.startMs) {
          prev.endMs = ev.startMs;
        }
      }
      continue;
    }

    const next = i + 1 < events.length ? events[i + 1] : undefined;
    const endMs =
      next && next.startMs > ev.startMs
        ? next.startMs
        : ev.startMs + DEFAULT_LRC_FINAL_DURATION_MS;

    const cueIndex = cues.length + 1;
    cues.push({
      id: createCueId(cueIndex),
      index: cueIndex,
      startMs: ev.startMs,
      endMs,
      rawText: ev.text,
      plainText: stripSubtitleFormatting(ev.text),
    });
  }

  const rawMetadata: SubtitleRawMetadata =
    Object.keys(lrcMetadata).length > 0 ? { lrcMetadata } : {};

  return { cues, warnings, rawMetadata };
}
