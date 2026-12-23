import type { ExportOptions, SubtitleDocument } from "@/lib/subtitles/types";
import { formatSbvTimestamp } from "@/lib/subtitles/utils";
import {
  resolveCueText,
  sanitizeSbvText,
} from "@/lib/subtitles/serializers/helpers";

export function serializeSbv(doc: SubtitleDocument, options: ExportOptions): string {
  const blocks: string[] = [];

  for (const cue of doc.cues) {
    const start = formatSbvTimestamp(cue.startMs);
    const end = formatSbvTimestamp(cue.endMs);
    const text = sanitizeSbvText(resolveCueText(cue, doc, options));
    blocks.push(`${start},${end}\n${text}`);
  }

  return blocks.join("\n\n") + (blocks.length > 0 ? "\n" : "");
}
