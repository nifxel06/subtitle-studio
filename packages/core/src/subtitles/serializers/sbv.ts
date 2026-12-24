import type { ExportOptions, SubtitleDocument } from "../types";
import { formatSbvTimestamp } from "../utils";
import {
  resolveCueText,
  sanitizeSbvText,
} from "./helpers";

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
