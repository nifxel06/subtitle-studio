const INLINE_TAG_RE =
  /(\{[^}\n]*\}|<\d{1,2}:\d{2}(?::\d{2})?[.,]\d{1,3}>|<\/?[a-zA-Z][^>\n]*>)/g;

const PLACEHOLDER_RE = /<t(\d+)>/g;

export interface MaskedTagsResult {
  masked: string;
  tokens: string[];
}

export interface UnmaskedTagsResult {
  text: string;
  missingTokens: string[];
  extraTokens: string[];
}

/**
 * Mask inline HTML tags (`<i>`, `</i>`, `<font ...>`, `<c.color>`, etc.) and
 * ASS/MicroDVD override tags (`{\an8}`, `{\i1}`, etc.) with numbered placeholders `<t0>`, `<t1>`, ...
 */
export function maskInlineTags(text: string): MaskedTagsResult {
  const tokens: string[] = [];
  const masked = text.replace(INLINE_TAG_RE, (match) => {
    const idx = tokens.length;
    tokens.push(match);
    return `<t${idx}>`;
  });

  return { masked, tokens };
}

/**
 * Restore numbered placeholders `<t0>`, `<t1>`, ... back into their original inline tags
 * and report any missing or extra/duplicated placeholders for validation.
 */
export function unmaskInlineTags(
  masked: string,
  tokens: string[]
): UnmaskedTagsResult {
  const seenCounts = new Map<number, number>();
  const extraTokens: string[] = [];

  const text = masked.replace(PLACEHOLDER_RE, (match, rawIdx: string) => {
    const idx = Number.parseInt(rawIdx, 10);
    if (!Number.isFinite(idx) || idx < 0 || idx >= tokens.length) {
      extraTokens.push(match);
      return match;
    }

    const prevCount = seenCounts.get(idx) ?? 0;
    seenCounts.set(idx, prevCount + 1);
    if (prevCount >= 1) {
      extraTokens.push(match);
    }

    return tokens[idx];
  });

  const missingTokens: string[] = [];
  for (let i = 0; i < tokens.length; i += 1) {
    if (!seenCounts.has(i)) {
      missingTokens.push(`<t${i}>`);
    }
  }

  return { text, missingTokens, extraTokens };
}
