import type { ExportOptions, SubtitleDocument } from "@/lib/subtitles/types";
import { resolveCueText } from "@/lib/subtitles/serializers/helpers";
import { escapeXmlEntities } from "@/lib/subtitles/utils";

const DEFAULT_SMI_HEAD = [
  "<HEAD>",
  "  <TITLE>Subtitle Studio Export</TITLE>",
  '  <STYLE TYPE="text/css">',
  "    <!--",
  "    P { font-family: Arial, sans-serif; font-size: 18pt; text-align: center; color: #FFFFFF; }",
  "    .ENCC { Name: English; lang: en-US; SAMIType: CC; }",
  "    -->",
  "  </STYLE>",
  "</HEAD>",
].join("\n");

function formatSamiText(text: string): string {
  // Preserve basic inline tags (<i>, <b>, <u>) if present, escape bare angle brackets/entities safely
  const escaped = escapeXmlEntities(text)
    .replace(/&lt;(\/?)(i|b|u)&gt;/gi, "<$1$2>")
    .replace(/\n/g, "<br>");
  return escaped || "&nbsp;";
}

/**
 * Serialize Canonical AST document to SAMI (.smi) format.
 */
export function serializeSmi(
  doc: SubtitleDocument,
  options: ExportOptions
): string {
  const head =
    typeof doc.rawMetadata.smiHeader === "string" &&
    doc.rawMetadata.smiHeader.trim().length > 0
      ? doc.rawMetadata.smiHeader.trim()
      : DEFAULT_SMI_HEAD;

  const lines: string[] = ["<SAMI>", head, "<BODY>"];

  for (let i = 0; i < doc.cues.length; i += 1) {
    const cue = doc.cues[i];
    const nextCue = i + 1 < doc.cues.length ? doc.cues[i + 1] : undefined;
    const text = resolveCueText(cue, doc, options);
    const className =
      cue.styleRef && /^[a-zA-Z0-9_-]+$/.test(cue.styleRef)
        ? cue.styleRef
        : "ENCC";

    const startMs = Math.max(0, Math.round(cue.startMs));
    const endMs = Math.max(startMs + 1, Math.round(cue.endMs));

    lines.push(`<SYNC Start=${startMs}><P Class=${className}>${formatSamiText(text)}`);

    // Emit explicit &nbsp; clear marker if there is a gap before the next cue or this is the last cue
    if (!nextCue || nextCue.startMs > endMs) {
      lines.push(`<SYNC Start=${endMs}><P Class=${className}>&nbsp;`);
    }
  }

  lines.push("</BODY>", "</SAMI>", "");
  return lines.join("\n");
}
