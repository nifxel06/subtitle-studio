import type { SubtitleCue, SubtitleDocument } from "@/lib/subtitles/types";
import { stripSubtitleFormatting } from "@/lib/subtitles/utils";
import { cloneCue, cloneDocument } from "@/lib/subtitles/tools/sync";

export interface CleanSdhOptions {
  removeBrackets?: boolean;
  removeParens?: boolean;
  removeMusic?: boolean;
  removeSpeakerLabels?: boolean;
  dropEmptyCues?: boolean;
  target?: "source" | "target" | "both";
}

export interface CleanSdhResult {
  doc: SubtitleDocument;
  affectedCues: number;
  removedCues: number;
}

const UPPERCASE_SPEAKER_LABEL_RE =
  /^([ \t]*(?:[-–—][ \t]*)?)(?:[A-Z][A-Z0-9.'’#-]*(?:[ \t]+[A-Z][A-Z0-9.'’#-]*){0,4})\s*:\s*/;

function cleanSdhText(text: string, options: CleanSdhOptions): string {
  let out = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");

  if (options.removeBrackets) {
    out = out.replace(/\[[^\]]*\]/g, "");
  }

  if (options.removeParens) {
    out = out.replace(/\([^)]*\)/g, "");
  }

  if (options.removeMusic) {
    // Strip paired music lyric/cue spans like ♪ music ♪ or ♫ singing ♫
    out = out.replace(/[♪♫♩♬][^♪♫♩♬\n]*[♪♫♩♬]/g, "");
    // Strip any leftover standalone music note symbols
    out = out.replace(/[♪♫♩♬]+/g, "");
  }

  const lines = out.split("\n").map((line) => {
    let cleaned = line;
    if (options.removeSpeakerLabels) {
      cleaned = cleaned.replace(UPPERCASE_SPEAKER_LABEL_RE, "$1");
    }
    cleaned = cleaned.replace(/[ \t]{2,}/g, " ").trim();

    // Remove empty inline HTML tag pairs left behind after stripping SDH content (e.g. <i></i>)
    cleaned = cleaned.replace(/<([a-zA-Z]+)[^>]*>\s*<\/\1>/g, "").trim();

    // If stripping SDH annotations left only a bare dialogue dash, clear the line
    if (/^[-–—]$/.test(cleaned)) {
      cleaned = "";
    }
    return cleaned;
  });

  return lines.filter((line) => line.length > 0).join("\n");
}

/**
 * Strip SDH annotations (brackets, parentheses, music cues, uppercase speaker labels)
 * and optionally drop cues that become empty, renumbering remaining cues cleanly.
 */
export function cleanSdh(
  doc: SubtitleDocument,
  options: CleanSdhOptions
): CleanSdhResult {
  const target = options.target ?? "source";
  const applySource = target === "source" || target === "both";
  const applyTarget = target === "target" || target === "both";
  const dropEmptyCues = options.dropEmptyCues ?? false;

  let affectedCues = 0;
  let removedCues = 0;
  const nextCues: SubtitleCue[] = [];

  for (const cue of doc.cues) {
    let changed = false;
    let nextRawText = cue.rawText;
    let nextPlainText = cue.plainText;
    let nextTranslatedText = cue.translatedText;

    if (applySource) {
      const cleanedRaw = cleanSdhText(cue.rawText, options);
      const cleanedPlain = stripSubtitleFormatting(cleanedRaw);
      if (cleanedRaw !== cue.rawText || cleanedPlain !== cue.plainText) {
        changed = true;
      }
      nextRawText = cleanedRaw;
      nextPlainText = cleanedPlain;
    }

    if (applyTarget && cue.translatedText !== undefined) {
      const cleanedTarget = cleanSdhText(cue.translatedText, options);
      if (cleanedTarget !== cue.translatedText) {
        changed = true;
      }
      nextTranslatedText = cleanedTarget;
    }

    if (changed) {
      affectedCues += 1;
    }

    const becameEmpty =
      dropEmptyCues &&
      ((applySource && nextPlainText.trim() === "") ||
        (!applySource &&
          applyTarget &&
          (nextTranslatedText === undefined ||
            stripSubtitleFormatting(nextTranslatedText).trim() === "")));

    if (becameEmpty) {
      removedCues += 1;
      continue;
    }

    nextCues.push(
      cloneCue(cue, {
        rawText: nextRawText,
        plainText: nextPlainText,
        ...(nextTranslatedText !== undefined
          ? { translatedText: nextTranslatedText }
          : {}),
      })
    );
  }

  const renumbered = nextCues.map((cue, idx) =>
    cloneCue(cue, { index: idx + 1 })
  );

  return {
    doc: cloneDocument(doc, renumbered),
    affectedCues,
    removedCues,
  };
}

/**
 * Strip HTML (`<i>`, `<b>`, `<font>`, etc.) and ASS (`{...}`) formatting tags cleanly
 * from source, target, or both tracks.
 */
export function stripDocumentFormatting(
  doc: SubtitleDocument,
  target: "source" | "target" | "both" = "source"
): SubtitleDocument {
  const applySource = target === "source" || target === "both";
  const applyTarget = target === "target" || target === "both";

  const cues = doc.cues.map((cue) => {
    const overrides: Partial<SubtitleCue> = {};

    if (applySource) {
      const stripped = stripSubtitleFormatting(cue.rawText);
      overrides.rawText = stripped;
      overrides.plainText = stripped;
    }

    if (applyTarget && cue.translatedText !== undefined) {
      overrides.translatedText = stripSubtitleFormatting(cue.translatedText);
    }

    return cloneCue(cue, overrides);
  });

  return cloneDocument(doc, cues);
}
