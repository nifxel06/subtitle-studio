import type { Glossary } from "@/lib/ai/pipeline/glossary";
import {
  findGlossaryViolations,
  type GlossaryTerm as TermLockEntry,
} from "@/lib/glossary";
import type { SubtitleDocument } from "@/lib/subtitles/types";
import { stripSubtitleFormatting } from "@/lib/subtitles/utils";

export type QcProfileId = "youtube" | "netflix-adult" | "netflix-kids" | "custom";

export interface QcProfileSettings {
  id: QcProfileId;
  label: string;
  maxCps: number;
  maxCharsPerLine: number;
  maxLines: number;
  minDurationMs: number;
  maxDurationMs: number;
  minGapMs: number;
}

export const QC_PROFILES: Record<QcProfileId, QcProfileSettings> = {
  youtube: {
    id: "youtube",
    label: "YouTube / Web",
    maxCps: 20,
    maxCharsPerLine: 42,
    maxLines: 2,
    minDurationMs: 500,
    maxDurationMs: 8000,
    minGapMs: 40,
  },
  "netflix-adult": {
    id: "netflix-adult",
    label: "Netflix Adult (17 CPS)",
    maxCps: 17,
    maxCharsPerLine: 42,
    maxLines: 2,
    minDurationMs: 833,
    maxDurationMs: 7000,
    minGapMs: 83,
  },
  "netflix-kids": {
    id: "netflix-kids",
    label: "Netflix Kids (13 CPS)",
    maxCps: 13,
    maxCharsPerLine: 42,
    maxLines: 2,
    minDurationMs: 833,
    maxDurationMs: 7000,
    minGapMs: 83,
  },
  custom: {
    id: "custom",
    label: "Custom",
    maxCps: 20,
    maxCharsPerLine: 42,
    maxLines: 2,
    minDurationMs: 500,
    maxDurationMs: 8000,
    minGapMs: 40,
  },
};

export type CueQcIssue =
  | "invalid-timing"
  | "overlap"
  | "high-cps"
  | "too-long"
  | "too-many-lines"
  | "empty-translation"
  | "tag-mismatch"
  | "duration-too-short"
  | "duration-too-long"
  | "gap-too-small"
  | "glossary-drift"
  | "glossary-mismatch";

export interface GlossaryDriftItem {
  source: string;
  expected: string;
}

export interface GlossaryMismatchItem {
  termId: string;
  source: string;
  expected: string;
  message: string;
}

export interface CueQcResult {
  cueId: string;
  cps: number;
  maxLineLength: number;
  lineCount: number;
  issues: CueQcIssue[];
  glossaryDrifts?: GlossaryDriftItem[];
  glossaryMismatches?: GlossaryMismatchItem[];
}

export interface DocumentQcSummary {
  totalCues: number;
  invalidTimingCount: number;
  overlapCount: number;
  highCpsCount: number;
  tooLongCount: number;
  tooManyLinesCount: number;
  missingTranslationCount: number;
  tagMismatchCount: number;
  durationTooShortCount: number;
  durationTooLongCount: number;
  gapTooSmallCount: number;
  glossaryDriftCount: number;
  glossaryMismatchCount: number;
  byCueId: Record<string, CueQcResult>;
}

export interface AnalyzeQcOptions {
  profile?: QcProfileId;
  maxCps?: number;
  maxCharsPerLine?: number;
  maxLines?: number;
  minDurationMs?: number;
  maxDurationMs?: number;
  minGapMs?: number;
  checkTarget?: boolean;
  glossary?: Glossary;
  termLockTerms?: TermLockEntry[];
  termLockEnabled?: boolean;
}

const HTML_TAG_RE = /<\/?[a-zA-Z][^>\n]*>/g;
const ASS_TAG_RE = /\{[^}\n]*\}/g;

function countInlineTags(text: string): { htmlCount: number; assCount: number } {
  const htmlMatches = text.match(HTML_TAG_RE);
  const assMatches = text.match(ASS_TAG_RE);
  return {
    htmlCount: htmlMatches ? htmlMatches.length : 0,
    assCount: assMatches ? assMatches.length : 0,
  };
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

interface CompiledGlossaryRule {
  source: string;
  expected: string;
  sourceRegex: RegExp;
  expectedLower: string;
}

function compileGlossaryRules(glossary?: Glossary): CompiledGlossaryRule[] {
  if (!glossary) return [];
  const rawPairs: Array<{ source: string; expected: string }> = [];

  for (const ch of glossary.characters) {
    if (ch.name.trim() && ch.translation.trim()) {
      rawPairs.push({ source: ch.name.trim(), expected: ch.translation.trim() });
    }
  }
  for (const term of glossary.terms) {
    if (term.source.trim() && term.target.trim()) {
      rawPairs.push({ source: term.source.trim(), expected: term.target.trim() });
    }
  }

  return rawPairs.map(({ source, expected }) => ({
    source,
    expected,
    sourceRegex: new RegExp(
      `(?<![\\p{L}\\p{N}])${escapeRegExp(source)}(?![\\p{L}\\p{N}])`,
      "iu"
    ),
    expectedLower: expected.toLowerCase(),
  }));
}

/**
 * Analyze subtitle document quality against a QC Style Profile (YouTube, Netflix Adult,
 * Netflix Kids, or Custom) including timing bounds, gaps, CPS, line limits, tags, and glossary drift.
 */
export function analyzeDocumentQc(
  doc: SubtitleDocument,
  options?: AnalyzeQcOptions
): DocumentQcSummary {
  const profileDefaults = QC_PROFILES[options?.profile ?? "youtube"];
  const maxCps = options?.maxCps ?? profileDefaults.maxCps;
  const maxCharsPerLine =
    options?.maxCharsPerLine ?? profileDefaults.maxCharsPerLine;
  const maxLines = options?.maxLines ?? profileDefaults.maxLines;
  const minDurationMs = options?.minDurationMs ?? profileDefaults.minDurationMs;
  const maxDurationMs = options?.maxDurationMs ?? profileDefaults.maxDurationMs;
  const minGapMs = options?.minGapMs ?? profileDefaults.minGapMs;
  const checkTarget = options?.checkTarget ?? false;
  const glossaryRules = checkTarget
    ? compileGlossaryRules(options?.glossary)
    : [];
  const activeTermLockTerms =
    options?.termLockEnabled !== false &&
    options?.termLockTerms &&
    options.termLockTerms.length > 0
      ? options.termLockTerms.filter(
          (t) => t.enabled && t.source.trim().length > 0 && t.target.trim().length > 0
        )
      : [];

  let invalidTimingCount = 0;
  let overlapCount = 0;
  let highCpsCount = 0;
  let tooLongCount = 0;
  let tooManyLinesCount = 0;
  let missingTranslationCount = 0;
  let tagMismatchCount = 0;
  let durationTooShortCount = 0;
  let durationTooLongCount = 0;
  let gapTooSmallCount = 0;
  let glossaryDriftCount = 0;
  let glossaryMismatchCount = 0;

  const byCueId: Record<string, CueQcResult> = {};

  for (let i = 0; i < doc.cues.length; i += 1) {
    const cue = doc.cues[i];
    const nextCue = i + 1 < doc.cues.length ? doc.cues[i + 1] : undefined;
    const issues: CueQcIssue[] = [];

    const hasTarget =
      cue.translatedText !== undefined &&
      stripSubtitleFormatting(cue.translatedText).trim().length > 0;

    let visibleText: string;
    if (checkTarget) {
      if (!hasTarget) {
        issues.push("empty-translation");
        missingTranslationCount += 1;
        visibleText = "";
      } else {
        visibleText = stripSubtitleFormatting(cue.translatedText ?? "");
      }
    } else {
      visibleText =
        cue.plainText.length > 0
          ? cue.plainText
          : stripSubtitleFormatting(cue.rawText);
    }

    const lines =
      visibleText.trim().length === 0 ? [] : visibleText.split("\n");
    const lineCount = lines.length;
    const maxLineLength = lines.reduce(
      (max, line) => Math.max(max, line.length),
      0
    );
    const visibleChars = visibleText.replace(/\n/g, "").length;

    const durationMs = cue.endMs - cue.startMs;
    const hasInvalidTiming =
      cue.startMs < 0 || cue.endMs < 0 || durationMs <= 0;

    let cps = 0;
    if (hasInvalidTiming) {
      issues.push("invalid-timing");
      invalidTimingCount += 1;
    } else {
      const durationSec = durationMs / 1000;
      cps = Math.round((visibleChars / durationSec) * 10) / 10;
      if (cps > maxCps) {
        issues.push("high-cps");
        highCpsCount += 1;
      }
      if (durationMs < minDurationMs) {
        issues.push("duration-too-short");
        durationTooShortCount += 1;
      }
      if (durationMs > maxDurationMs) {
        issues.push("duration-too-long");
        durationTooLongCount += 1;
      }
    }

    if (nextCue) {
      if (cue.endMs > nextCue.startMs) {
        issues.push("overlap");
        overlapCount += 1;
      } else if (nextCue.startMs - cue.endMs < minGapMs) {
        issues.push("gap-too-small");
        gapTooSmallCount += 1;
      }
    }

    if (maxLineLength > maxCharsPerLine) {
      issues.push("too-long");
      tooLongCount += 1;
    }

    if (lineCount > maxLines) {
      issues.push("too-many-lines");
      tooManyLinesCount += 1;
    }

    // Inline HTML/ASS tag count parity
    if (hasTarget && cue.translatedText !== undefined) {
      const sourceTags = countInlineTags(cue.rawText);
      const targetTags = countInlineTags(cue.translatedText);
      if (
        sourceTags.htmlCount !== targetTags.htmlCount ||
        sourceTags.assCount !== targetTags.assCount
      ) {
        issues.push("tag-mismatch");
        tagMismatchCount += 1;
      }
    }

    // Show Bible glossary drift check
    let glossaryDrifts: GlossaryDriftItem[] | undefined;
    if (glossaryRules.length > 0 && hasTarget) {
      const sourcePlain =
        cue.plainText.length > 0
          ? cue.plainText
          : stripSubtitleFormatting(cue.rawText);
      const targetLower = visibleText.toLowerCase();
      const drifts: GlossaryDriftItem[] = [];

      for (const rule of glossaryRules) {
        if (
          rule.sourceRegex.test(sourcePlain) &&
          !targetLower.includes(rule.expectedLower)
        ) {
          drifts.push({ source: rule.source, expected: rule.expected });
        }
      }

      if (drifts.length > 0) {
        issues.push("glossary-drift");
        glossaryDriftCount += 1;
        glossaryDrifts = drifts;
      }
    }

    // Term Lock glossary verification check (runs whenever enabled terms exist and cue has both source & target)
    let glossaryMismatches: GlossaryMismatchItem[] | undefined;
    if (activeTermLockTerms.length > 0 && hasTarget) {
      const sourceForMatch = cue.rawText || cue.plainText;
      const violations = findGlossaryViolations(
        sourceForMatch,
        cue.translatedText ?? "",
        activeTermLockTerms
      );
      if (violations.length > 0) {
        issues.push("glossary-mismatch");
        glossaryMismatchCount += 1;
        glossaryMismatches = violations.map((v) => ({
          termId: v.id,
          source: v.source,
          expected: v.target,
          message: `Term Lock: expected "${v.target}" for "${v.source}"`,
        }));
      }
    }

    byCueId[cue.id] = {
      cueId: cue.id,
      cps,
      maxLineLength,
      lineCount,
      issues,
      ...(glossaryDrifts ? { glossaryDrifts } : {}),
      ...(glossaryMismatches ? { glossaryMismatches } : {}),
    };
  }

  return {
    totalCues: doc.cues.length,
    invalidTimingCount,
    overlapCount,
    highCpsCount,
    tooLongCount,
    tooManyLinesCount,
    missingTranslationCount,
    tagMismatchCount,
    durationTooShortCount,
    durationTooLongCount,
    gapTooSmallCount,
    glossaryDriftCount,
    glossaryMismatchCount,
    byCueId,
  };
}
