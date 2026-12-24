import type { GlossaryTerm } from "@/lib/glossary/types";
import { stripSubtitleFormatting } from "@/lib/subtitles/utils";

/**
 * Unicode word character class (`[\p{L}\p{N}_]`) used for whole-word boundary checks
 * across Latin, accented Latin, Cyrillic, Greek, Arabic, Hebrew, and digits.
 */
const UNICODE_WORD_CHAR_RE = /[\p{L}\p{N}_]/u;

/**
 * Scripts that do not separate words with ASCII spaces. For terms beginning or ending
 * in these scripts, applying `(?<![\p{L}\p{N}_])` / `(?![\p{L}\p{N}_])` would prevent
 * valid matches inside continuous phrases (e.g. matching "東京" in "東京タワー"),
 * so boundary lookarounds are skipped on non-spaced edges even when `wholeWord` is on.
 */
const NON_SPACED_SCRIPT_RE =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;

/**
 * Escapes all RegExp metacharacters so literal terms like `C++`, `(test)`, `$100`,
 * or `[HQ]` never throw syntax errors or trigger catastrophic backtracking (ReDoS).
 */
export function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Strips ASS `{...}` override tags, MicroDVD tags, and HTML/VTT inline tags
 * (`<i>`, `<b>`, `<c.*?>`, `<v ...>`, timestamps) before glossary matching.
 */
export function stripTagsForGlossaryMatch(text: string): string {
  if (!text) return "";
  return stripSubtitleFormatting(text);
}

function getFirstCodePoint(str: string): string {
  for (const ch of str) {
    return ch;
  }
  return "";
}

function getLastCodePoint(str: string): string {
  let last = "";
  for (const ch of str) {
    last = ch;
  }
  return last;
}

function needsUnicodeWordBoundary(edgeChar: string): boolean {
  if (!edgeChar) return false;
  return (
    UNICODE_WORD_CHAR_RE.test(edgeChar) && !NON_SPACED_SCRIPT_RE.test(edgeChar)
  );
}

/**
 * Compiles a safe Unicode RegExp for matching a literal glossary term.
 *
 * Whole-word boundary rule:
 * - When `wholeWord` is `true`, we check the first and last Unicode code points of `termText`.
 * - If an edge is a spaced-script word character (`[\p{L}\p{N}_]` excluding non-spaced scripts
 *   like Han/Hiragana/Katakana/Thai/Lao/Khmer/Myanmar), we apply a Unicode lookbehind
 *   `(?<![\p{L}\p{N}_])` or lookahead `(?![\p{L}\p{N}_])` on that edge.
 * - Punctuation/symbol edges (such as the trailing `+` in `C++` or parentheses in `(test)`)
 *   and CJK/Thai/Lao/Khmer/Myanmar edges omit the lookaround on that edge so they match
 *   reliably without failing on ASCII `\b` quirks.
 */
export function buildTermMatchRegex(
  termText: string,
  options: { caseSensitive: boolean; wholeWord: boolean }
): RegExp {
  const trimmed = termText.trim();
  const escaped = escapeRegExp(trimmed);
  const flags = options.caseSensitive ? "u" : "iu";

  if (!options.wholeWord || !trimmed) {
    return new RegExp(escaped, flags);
  }

  const firstChar = getFirstCodePoint(trimmed);
  const lastChar = getLastCodePoint(trimmed);

  const prefix = needsUnicodeWordBoundary(firstChar)
    ? "(?<![\\p{L}\\p{N}_])"
    : "";
  const suffix = needsUnicodeWordBoundary(lastChar)
    ? "(?![\\p{L}\\p{N}_])"
    : "";

  return new RegExp(`${prefix}${escaped}${suffix}`, flags);
}

/**
 * Returns true if `termText` matches `text` (after stripping ASS/HTML/VTT inline tags).
 */
export function doesTermMatchText(
  text: string,
  termText: string,
  options: { caseSensitive: boolean; wholeWord: boolean; preStripped?: boolean }
): boolean {
  const cleanTerm = termText.trim();
  if (!cleanTerm || !text) return false;
  const hay = options.preStripped ? text : stripTagsForGlossaryMatch(text);
  if (!hay) return false;
  const regex = buildTermMatchRegex(cleanTerm, options);
  return regex.test(hay);
}

/**
 * Codepoint length helper for deterministic longest-source-first ordering.
 */
export function codePointLength(str: string): number {
  return Array.from(str).length;
}

/**
 * Deduplicates and prioritizes overlapping terms longest-source-first.
 */
export function sortTermsLongestFirst(terms: GlossaryTerm[]): GlossaryTerm[] {
  return [...terms].sort((a, b) => {
    const lenDiff = codePointLength(b.source) - codePointLength(a.source);
    if (lenDiff !== 0) return lenDiff;
    return a.source.localeCompare(b.source);
  });
}

/**
 * Finds every enabled glossary term that matches `sourceText` (tags stripped),
 * sorted longest-source-first and deduplicated by normalized source key.
 */
export function findMatchingGlossaryTerms(
  sourceText: string,
  terms: GlossaryTerm[],
  options?: { preStripped?: boolean }
): GlossaryTerm[] {
  if (!sourceText || terms.length === 0) return [];
  const cleanSource = options?.preStripped
    ? sourceText
    : stripTagsForGlossaryMatch(sourceText);
  if (!cleanSource) return [];

  const matched: GlossaryTerm[] = [];
  const seenKeys = new Set<string>();

  for (const term of sortTermsLongestFirst(terms)) {
    if (!term.enabled) continue;
    const src = term.source.trim();
    const tgt = term.target.trim();
    if (!src || !tgt) continue;

    const dedupeKey = term.caseSensitive ? src : src.toLowerCase();
    if (seenKeys.has(dedupeKey)) continue;

    if (
      doesTermMatchText(cleanSource, src, {
        caseSensitive: term.caseSensitive,
        wholeWord: term.wholeWord,
        preStripped: true,
      })
    ) {
      seenKeys.add(dedupeKey);
      matched.push(term);
    }
  }

  return matched;
}

/**
 * Checks a single cue's source & target text against enabled glossary terms.
 * Returns every matched term whose locked `target` is missing from `targetText`.
 * Skips untranslated cues (empty source or empty target after tag stripping).
 */
export function findGlossaryViolations(
  sourceText: string,
  targetText: string,
  terms: GlossaryTerm[]
): GlossaryTerm[] {
  if (!sourceText || !targetText || terms.length === 0) return [];

  const cleanSource = stripTagsForGlossaryMatch(sourceText);
  const cleanTarget = stripTagsForGlossaryMatch(targetText);
  if (!cleanSource || !cleanTarget) return [];

  const matchedSourceTerms = findMatchingGlossaryTerms(cleanSource, terms, {
    preStripped: true,
  });
  if (matchedSourceTerms.length === 0) return [];

  const violations: GlossaryTerm[] = [];
  for (const term of matchedSourceTerms) {
    const targetPresent = doesTermMatchText(cleanTarget, term.target, {
      caseSensitive: term.caseSensitive,
      wholeWord: term.wholeWord,
      preStripped: true,
    });
    if (!targetPresent) {
      violations.push(term);
    }
  }

  return violations;
}
