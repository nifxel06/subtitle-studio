import type {
  ExportOptions,
  SerializedSubtitle,
  SubtitleDocument,
  SubtitleFormat,
} from "@/lib/subtitles/types";
import {
  ASS_STYLE_PRESETS,
  DEFAULT_ASS_SECONDARY_COLOR_HEX,
  DEFAULT_ASS_SECONDARY_SIZE_SCALE,
  cssHexToAssColor,
  serializeAss,
  type AssStylePresetDefinition,
} from "@/lib/subtitles/serializers/ass";
import {
  serializeCsv,
  serializeJson,
  serializeTxt,
} from "@/lib/subtitles/serializers/data";
import {
  BILINGUAL_SUPPORTED_FORMATS,
  finalizeSerializedText,
  isBilingualFormatSupported,
} from "@/lib/subtitles/serializers/helpers";
import { serializeLrc } from "@/lib/subtitles/serializers/lrc";
import { serializeSbv } from "@/lib/subtitles/serializers/sbv";
import { serializeSmi } from "@/lib/subtitles/serializers/smi";
import { serializeSrt } from "@/lib/subtitles/serializers/srt";
import { serializeSub } from "@/lib/subtitles/serializers/sub";
import { serializeTtml } from "@/lib/subtitles/serializers/ttml";
import { serializeVtt } from "@/lib/subtitles/serializers/vtt";

export {
  ASS_STYLE_PRESETS,
  BILINGUAL_SUPPORTED_FORMATS,
  DEFAULT_ASS_SECONDARY_COLOR_HEX,
  DEFAULT_ASS_SECONDARY_SIZE_SCALE,
  cssHexToAssColor,
  isBilingualFormatSupported,
  serializeSrt,
  serializeVtt,
  serializeAss,
  serializeSbv,
  serializeSub,
  serializeTtml,
  serializeSmi,
  serializeLrc,
  serializeTxt,
  serializeCsv,
  serializeJson,
  type AssStylePresetDefinition,
};

const FORMAT_META: Record<SubtitleFormat, { mimeType: string; extension: string }> = {
  srt: { mimeType: "application/x-subrip;charset=utf-8", extension: "srt" },
  vtt: { mimeType: "text/vtt;charset=utf-8", extension: "vtt" },
  ass: { mimeType: "text/x-ssa;charset=utf-8", extension: "ass" },
  ssa: { mimeType: "text/x-ssa;charset=utf-8", extension: "ssa" },
  sbv: { mimeType: "text/plain;charset=utf-8", extension: "sbv" },
  sub: { mimeType: "text/plain;charset=utf-8", extension: "sub" },
  ttml: { mimeType: "application/ttml+xml;charset=utf-8", extension: "ttml" },
  smi: { mimeType: "application/smil+xml;charset=utf-8", extension: "smi" },
  lrc: { mimeType: "text/plain;charset=utf-8", extension: "lrc" },
  txt: { mimeType: "text/plain;charset=utf-8", extension: "txt" },
  csv: { mimeType: "text/csv;charset=utf-8", extension: "csv" },
  json: { mimeType: "application/json;charset=utf-8", extension: "json" },
};

/**
 * Unified serializer converting a Canonical AST `SubtitleDocument` into any supported output format.
 */
export function serializeSubtitle(
  doc: SubtitleDocument,
  options: ExportOptions
): SerializedSubtitle {
  let rawContent: string;

  switch (options.format) {
    case "srt":
      rawContent = serializeSrt(doc, options);
      break;
    case "vtt":
      rawContent = serializeVtt(doc, options);
      break;
    case "ass":
    case "ssa":
      rawContent = serializeAss(doc, options);
      break;
    case "sbv":
      rawContent = serializeSbv(doc, options);
      break;
    case "sub":
      rawContent = serializeSub(doc, options);
      break;
    case "ttml":
      rawContent = serializeTtml(doc, options);
      break;
    case "smi":
      rawContent = serializeSmi(doc, options);
      break;
    case "lrc":
      rawContent = serializeLrc(doc, options);
      break;
    case "txt":
      rawContent = serializeTxt(doc, options);
      break;
    case "csv":
      rawContent = serializeCsv(doc, options);
      break;
    case "json":
      rawContent = serializeJson(doc, options);
      break;
    default: {
      const exhaustive: never = options.format;
      throw new Error(`Unsupported subtitle export format: ${String(exhaustive)}`);
    }
  }

  const meta = FORMAT_META[options.format];
  return {
    content: finalizeSerializedText(rawContent, options),
    mimeType: meta.mimeType,
    extension: meta.extension,
  };
}
