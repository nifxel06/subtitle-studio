import type { ExportOptions, SubtitleDocument } from "@/lib/subtitles/types";
import { formatVttTimestamp } from "@/lib/subtitles/utils";
import {
  resolveCueText,
  sanitizeVttText,
} from "@/lib/subtitles/serializers/helpers";

export function serializeVtt(doc: SubtitleDocument, options: ExportOptions): string {
  const sections: string[] = [];

  const header = doc.rawMetadata.vttHeader?.trim() || "WEBVTT";
  sections.push(header);

  if (Array.isArray(doc.rawMetadata.vttBlocks)) {
    for (const block of doc.rawMetadata.vttBlocks) {
      const trimmed = block.trim();
      if (trimmed) {
        sections.push(trimmed);
      }
    }
  }

  for (const cue of doc.cues) {
    const start = formatVttTimestamp(cue.startMs);
    const end = formatVttTimestamp(cue.endMs);
    const settings =
      typeof cue.meta?.vttSettings === "string" && cue.meta.vttSettings.trim() !== ""
        ? ` ${cue.meta.vttSettings.trim()}`
        : "";
    const vttId =
      typeof cue.meta?.vttId === "string" && cue.meta.vttId.trim() !== ""
        ? cue.meta.vttId.trim()
        : undefined;
    const text = sanitizeVttText(resolveCueText(cue, doc, options));

    const lines: string[] = [];
    if (vttId) {
      lines.push(vttId);
    }
    lines.push(`${start} --> ${end}${settings}`);
    lines.push(text);
    sections.push(lines.join("\n"));
  }

  return sections.join("\n\n") + "\n";
}
