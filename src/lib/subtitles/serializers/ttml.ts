import type { ExportOptions, SubtitleDocument } from "@/lib/subtitles/types";
import { escapeXmlEntities, formatVttTimestamp } from "@/lib/subtitles/utils";
import { resolveCueText } from "@/lib/subtitles/serializers/helpers";

const DEFAULT_TTML_HEADER = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<tt xmlns="http://www.w3.org/ns/ttml" xmlns:tts="http://www.w3.org/ns/ttml#styling" xml:lang="en">',
  "  <head>",
  "    <styling>",
  '      <style xml:id="defaultStyle" tts:fontFamily="sansSerif" tts:fontSize="100%" tts:color="white"/>',
  "    </styling>",
  "  </head>",
].join("\n");

export function serializeTtml(doc: SubtitleDocument, options: ExportOptions): string {
  const header = doc.rawMetadata.ttmlHeader?.trim() || DEFAULT_TTML_HEADER;

  const cueLines: string[] = [];
  for (let i = 0; i < doc.cues.length; i += 1) {
    const cue = doc.cues[i];
    const begin = formatVttTimestamp(cue.startMs);
    const end = formatVttTimestamp(cue.endMs);
    const raw = resolveCueText(cue, doc, options);
    const escapedBody = raw
      .replace(/\r\n/g, "\n")
      .replace(/\r/g, "\n")
      .split("\n")
      .map((line) => escapeXmlEntities(line))
      .join("<br/>");
    const styleAttr = cue.styleRef ? ` style="${escapeXmlEntities(cue.styleRef)}"` : "";
    cueLines.push(`      <p begin="${begin}" end="${end}"${styleAttr}>${escapedBody}</p>`);
  }

  return [header, "  <body>", "    <div>", ...cueLines, "    </div>", "  </body>", "</tt>"].join(
    "\n"
  ) + "\n";
}
