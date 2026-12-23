import type { ExportOptions, SubtitleDocument } from "@/lib/subtitles/types";
import { formatSrtTimestamp } from "@/lib/subtitles/utils";
import {
  resolveCueText,
  sanitizeSrtText,
} from "@/lib/subtitles/serializers/helpers";

export function serializeSrt(doc: SubtitleDocument, options: ExportOptions): string {
  const blocks: string[] = [];

  for (let i = 0; i < doc.cues.length; i += 1) {
    const cue = doc.cues[i];
    const start = formatSrtTimestamp(cue.startMs);
    const end = formatSrtTimestamp(cue.endMs);
    const settings =
      typeof cue.meta?.srtSettings === "string" && cue.meta.srtSettings.trim() !== ""
        ? ` ${cue.meta.srtSettings.trim()}`
        : "";
    const text = sanitizeSrtText(resolveCueText(cue, doc, options));
    blocks.push(`${i + 1}\n${start} --> ${end}${settings}\n${text}`);
  }

  return blocks.join("\n\n") + (blocks.length > 0 ? "\n" : "");
}
