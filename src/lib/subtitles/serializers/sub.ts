import type { ExportOptions, SubtitleDocument } from "@/lib/subtitles/types";
import { DEFAULT_MICRODVD_FPS } from "@/lib/subtitles/parsers/sub";
import { resolveCueText } from "@/lib/subtitles/serializers/helpers";

export function serializeSub(doc: SubtitleDocument, options: ExportOptions): string {
  const fps =
    options.fps && options.fps > 0
      ? options.fps
      : doc.fps && doc.fps > 0
        ? doc.fps
        : DEFAULT_MICRODVD_FPS;

  const lines: string[] = [];
  for (const cue of doc.cues) {
    const startFrame = Math.max(0, Math.round((cue.startMs / 1000) * fps));
    const endFrame = Math.max(startFrame, Math.round((cue.endMs / 1000) * fps));
    const text = resolveCueText(cue, doc, options)
      .replace(/\r\n/g, "\n")
      .replace(/\r/g, "\n")
      .replace(/\n/g, "|");
    lines.push(`{${startFrame}}{${endFrame}}${text}`);
  }

  return lines.join("\n") + (lines.length > 0 ? "\n" : "");
}
