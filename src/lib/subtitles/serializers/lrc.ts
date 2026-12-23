import type { ExportOptions, SubtitleDocument } from "@/lib/subtitles/types";
import { resolveCueText } from "@/lib/subtitles/serializers/helpers";
import { stripSubtitleFormatting } from "@/lib/subtitles/utils";

function formatLrcTimestamp(ms: number): string {
  const safeMs = Math.max(0, Math.round(ms));
  const totalSeconds = Math.floor(safeMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  const millis = safeMs % 1000;

  const mm = String(minutes).padStart(2, "0");
  const ss = String(seconds).padStart(2, "0");

  // Use standard centiseconds [mm:ss.xx] when divisible by 10, else [mm:ss.xxx] for exact ms preservation
  if (millis % 10 === 0) {
    const cc = String(Math.floor(millis / 10)).padStart(2, "0");
    return `[${mm}:${ss}.${cc}]`;
  }
  const mmm = String(millis).padStart(3, "0");
  return `[${mm}:${ss}.${mmm}]`;
}

/**
 * Serialize Canonical AST document to Synchronized Lyrics (.lrc) format.
 */
export function serializeLrc(
  doc: SubtitleDocument,
  options: ExportOptions
): string {
  const lines: string[] = [];

  const meta = doc.rawMetadata.lrcMetadata;
  if (meta && typeof meta === "object") {
    const orderedKeys = ["ti", "ar", "al", "by", "length", "offset"];
    const seen = new Set<string>();
    for (const key of orderedKeys) {
      if (typeof meta[key] === "string" && meta[key].length > 0) {
        lines.push(`[${key}:${meta[key].replace(/[\r\n\]]/g, " ")}]`);
        seen.add(key);
      }
    }
    for (const [key, val] of Object.entries(meta)) {
      if (seen.has(key) || typeof val !== "string" || !val) continue;
      if (/^[a-zA-Z]{2,12}$/.test(key)) {
        lines.push(`[${key}:${val.replace(/[\r\n\]]/g, " ")}]`);
      }
    }
    if (lines.length > 0) {
      lines.push("");
    }
  }

  for (const cue of doc.cues) {
    const raw = resolveCueText(cue, doc, options);
    const cleaned = stripSubtitleFormatting(raw)
      .replace(/\r?\n+/g, " ")
      .replace(/[ \t]+/g, " ")
      .trim();
    lines.push(`${formatLrcTimestamp(cue.startMs)}${cleaned}`);
  }

  return lines.join("\n") + "\n";
}
