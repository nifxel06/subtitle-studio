import type { ExportOptions, SubtitleDocument } from "@/lib/subtitles/types";
import {
  formatVttTimestamp,
  stripSubtitleFormatting,
} from "@/lib/subtitles/utils";
import { resolveCueText } from "@/lib/subtitles/serializers/helpers";

function escapeCsvField(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function serializeTxt(doc: SubtitleDocument, options: ExportOptions): string {
  const stripFormatting = options.stripFormatting ?? true;
  const effectiveOptions: ExportOptions = {
    ...options,
    stripFormatting,
  };
  const isStacked =
    options.bilingualMode === "stacked-source-top" ||
    options.bilingualMode === "stacked-target-top" ||
    options.bilingualMode === "ass-dual";

  const chunks = doc.cues
    .map((cue) => resolveCueText(cue, doc, effectiveOptions).trim())
    .filter((text) => text.length > 0);

  const separator = isStacked ? "\n\n" : "\n";
  return chunks.join(separator) + (chunks.length > 0 ? "\n" : "");
}

export function serializeCsv(doc: SubtitleDocument, options: ExportOptions): string {
  const strip = Boolean(options.stripFormatting);
  const rows: string[] = ["Index,Start,End,Source,Target"];

  for (let i = 0; i < doc.cues.length; i += 1) {
    const cue = doc.cues[i];
    const start = formatVttTimestamp(cue.startMs);
    const end = formatVttTimestamp(cue.endMs);
    const source = strip ? cue.plainText : cue.rawText;
    const target = cue.translatedText
      ? strip
        ? stripSubtitleFormatting(cue.translatedText)
        : cue.translatedText
      : "";

    rows.push(
      [
        String(i + 1),
        escapeCsvField(start),
        escapeCsvField(end),
        escapeCsvField(source),
        escapeCsvField(target),
      ].join(",")
    );
  }

  return rows.join("\n") + "\n";
}

export function serializeJson(doc: SubtitleDocument, options: ExportOptions): string {
  const strip = Boolean(options.stripFormatting);
  const payload = {
    fileName: doc.fileName,
    sourceFormat: doc.sourceFormat,
    detectedEncoding: doc.detectedEncoding,
    ...(doc.fps !== undefined ? { fps: doc.fps } : {}),
    cues: doc.cues.map((cue, i) => ({
      id: cue.id,
      index: i + 1,
      startMs: cue.startMs,
      endMs: cue.endMs,
      start: formatVttTimestamp(cue.startMs),
      end: formatVttTimestamp(cue.endMs),
      text: resolveCueText(cue, doc, options),
      source: strip ? cue.plainText : cue.rawText,
      plainText: cue.plainText,
      ...(cue.translatedText !== undefined
        ? {
            translatedText: strip
              ? stripSubtitleFormatting(cue.translatedText)
              : cue.translatedText,
          }
        : {}),
      ...(cue.styleRef ? { styleRef: cue.styleRef } : {}),
      ...(cue.speaker ? { speaker: cue.speaker } : {}),
    })),
  };

  return JSON.stringify(payload, null, 2) + "\n";
}
