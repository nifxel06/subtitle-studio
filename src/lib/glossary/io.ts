import {
  DEFAULT_GLOSSARY_NAME,
  sanitizeGlossaryTerm,
  type GlossaryImportMode,
  type GlossaryJsonExportV1,
  type GlossaryMergeResult,
  type GlossaryProfile,
  type GlossaryTerm,
} from "@/lib/glossary/types";

/**
 * Leading characters that spreadsheet apps (Excel, LibreOffice Calc, Google Sheets)
 * can interpret as executable formulas (OWASP CSV Injection / Formula Injection).
 */
const FORMULA_TRIGGER_RE = /^[=+\-@]/;

/**
 * Serializes a single RFC 4180 CSV cell.
 * When `neutralizeFormulas` is enabled (default `true`), leading `=`, `+`, `-`, `@`
 * triggers are prefixed with a single quote `'` to prevent spreadsheet formula execution
 * while quoting any cell containing commas, double quotes, CR/LF, or edge spaces.
 */
export function escapeCsvCell(
  value: string,
  options?: { neutralizeFormulas?: boolean }
): string {
  const neutralize = options?.neutralizeFormulas ?? true;
  let safe = value;
  if (neutralize && FORMULA_TRIGGER_RE.test(safe)) {
    safe = `'${safe}`;
  }
  const needsQuotes =
    /[,"\r\n]/.test(safe) ||
    safe.startsWith(" ") ||
    safe.endsWith(" ");
  if (!needsQuotes) return safe;
  return `"${safe.replace(/"/g, '""')}"`;
}

/**
 * Exports glossary terms as RFC 4180-compliant UTF-8 CSV with header:
 * `source,target,caseSensitive,wholeWord,enabled,note`
 */
export function exportGlossaryCsv(
  terms: GlossaryTerm[],
  options?: { neutralizeFormulas?: boolean }
): string {
  const header = "source,target,caseSensitive,wholeWord,enabled,note";
  const rows = terms.map((t) =>
    [
      escapeCsvCell(t.source, options),
      escapeCsvCell(t.target, options),
      t.caseSensitive ? "true" : "false",
      t.wholeWord ? "true" : "false",
      t.enabled ? "true" : "false",
      escapeCsvCell(t.note ?? "", options),
    ].join(",")
  );
  return [header, ...rows].join("\r\n");
}

function parseBooleanCell(raw: string | undefined, defaultValue: boolean): boolean {
  if (raw === undefined) return defaultValue;
  const norm = raw.trim().toLowerCase();
  if (!norm) return defaultValue;
  if (norm === "true" || norm === "1" || norm === "yes" || norm === "y") {
    return true;
  }
  if (norm === "false" || norm === "0" || norm === "no" || norm === "n") {
    return false;
  }
  return defaultValue;
}

/**
 * RFC 4180 CSV state-machine parser handling UTF-8 BOM, CRLF/CR/LF line endings,
 * quoted fields with embedded commas/newlines, and escaped `""` double quotes.
 */
function parseCsvRows(input: string): string[][] {
  const text = input.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < text.length && text[i + 1] === '"') {
          currentField += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
      continue;
    }

    if (ch === '"') {
      if (currentField.length === 0) {
        inQuotes = true;
      } else {
        currentField += ch;
      }
    } else if (ch === ",") {
      currentRow.push(currentField);
      currentField = "";
    } else if (ch === "\r") {
      if (i + 1 < text.length && text[i + 1] === "\n") {
        i += 1;
      }
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = "";
    } else if (ch === "\n") {
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = "";
    } else {
      currentField += ch;
    }
  }

  if (inQuotes) {
    throw new Error("Malformed CSV: unterminated quoted field.");
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    rows.push(currentRow);
  }

  return rows;
}

/**
 * Parses a glossary CSV string (6-column full schema or 2-column `source,target`,
 * with or without a header row) into sanitized `GlossaryTerm[]`.
 */
export function parseGlossaryCsv(raw: string): GlossaryTerm[] {
  const trimmed = raw.replace(/^\uFEFF/, "").trim();
  if (!trimmed) {
    throw new Error("CSV file is empty.");
  }

  const rows = parseCsvRows(raw).filter((row) =>
    row.some((cell) => cell.trim().length > 0)
  );
  if (rows.length === 0) {
    throw new Error("CSV file contains no rows.");
  }

  // Detect optional header row (case-insensitive)
  const firstRow = rows[0].map((c) => c.trim().toLowerCase());
  const hasHeader =
    firstRow.length >= 2 &&
    (firstRow[0] === "source" || firstRow[0] === "term" || firstRow[0] === "original") &&
    (firstRow[1] === "target" || firstRow[1] === "translation" || firstRow[1] === "locked target");

  const dataRows = hasHeader ? rows.slice(1) : rows;
  const colIndex = {
    source: 0,
    target: 1,
    caseSensitive: 2,
    wholeWord: 3,
    enabled: 4,
    note: 5,
  };

  if (hasHeader) {
    const csIdx = firstRow.findIndex(
      (h) => h === "casesensitive" || h === "case_sensitive" || h === "case sensitive"
    );
    const wwIdx = firstRow.findIndex(
      (h) => h === "wholeword" || h === "whole_word" || h === "whole word"
    );
    const enIdx = firstRow.findIndex((h) => h === "enabled" || h === "active");
    const noteIdx = firstRow.findIndex(
      (h) => h === "note" || h === "notes" || h === "context"
    );

    colIndex.caseSensitive = csIdx >= 0 ? csIdx : 2;
    colIndex.wholeWord = wwIdx >= 0 ? wwIdx : 3;
    colIndex.enabled = enIdx >= 0 ? enIdx : 4;
    colIndex.note = noteIdx >= 0 ? noteIdx : 5;
  }

  const terms: GlossaryTerm[] = [];
  for (const row of dataRows) {
    const source = (row[colIndex.source] ?? "").trim();
    const target = (row[colIndex.target] ?? "").trim();
    if (!source || !target) continue;

    const term = sanitizeGlossaryTerm({
      source,
      target,
      caseSensitive: parseBooleanCell(row[colIndex.caseSensitive], false),
      wholeWord: parseBooleanCell(row[colIndex.wholeWord], true),
      enabled: parseBooleanCell(row[colIndex.enabled], true),
      note: (row[colIndex.note] ?? "").trim(),
    });
    if (term) terms.push(term);
  }

  if (terms.length === 0) {
    throw new Error(
      "No valid glossary entries found. Each row must have non-empty source and target columns."
    );
  }

  return terms;
}

/**
 * Exports a GlossaryProfile as versioned JSON (`version: 1`).
 */
export function exportGlossaryJson(profile: GlossaryProfile): string {
  const payload: GlossaryJsonExportV1 = {
    version: 1,
    name: profile.name || DEFAULT_GLOSSARY_NAME,
    exportedAt: new Date().toISOString(),
    terms: profile.terms.map((t) => ({
      id: t.id,
      source: t.source,
      target: t.target,
      caseSensitive: t.caseSensitive,
      wholeWord: t.wholeWord,
      enabled: t.enabled,
      ...(t.note ? { note: t.note } : {}),
    })),
  };
  return JSON.stringify(payload, null, 2);
}

/**
 * Parses a glossary JSON payload supporting both `{ version: 1, name?, terms: [...] }`
 * and bare arrays `[{ source, target, ... }]`.
 */
export function parseGlossaryJson(raw: string): {
  name?: string;
  terms: GlossaryTerm[];
} {
  const cleaned = raw.replace(/^\uFEFF/, "").trim();
  if (!cleaned) {
    throw new Error("JSON file is empty.");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch (err) {
    throw new Error(
      `Invalid JSON syntax: ${err instanceof Error ? err.message : "could not parse file"}`
    );
  }

  let rawList: unknown;
  let name: string | undefined;

  if (Array.isArray(parsed)) {
    rawList = parsed;
  } else if (parsed && typeof parsed === "object") {
    const obj = parsed as Record<string, unknown>;
    if (!Array.isArray(obj.terms)) {
      throw new Error(
        'Invalid glossary JSON: expected an object with a "terms" array or a JSON array of terms.'
      );
    }
    rawList = obj.terms;
    if (typeof obj.name === "string" && obj.name.trim()) {
      name = obj.name.trim();
    }
  } else {
    throw new Error("Invalid glossary JSON: root value must be an object or array.");
  }

  const terms: GlossaryTerm[] = [];
  for (const item of rawList as unknown[]) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const sanitized = sanitizeGlossaryTerm({
      id: typeof rec.id === "string" ? rec.id : undefined,
      source: typeof rec.source === "string" ? rec.source : undefined,
      target: typeof rec.target === "string" ? rec.target : undefined,
      caseSensitive:
        typeof rec.caseSensitive === "boolean"
          ? rec.caseSensitive
          : parseBooleanCell(
              typeof rec.caseSensitive === "string" ? rec.caseSensitive : undefined,
              false
            ),
      wholeWord:
        typeof rec.wholeWord === "boolean"
          ? rec.wholeWord
          : parseBooleanCell(
              typeof rec.wholeWord === "string" ? rec.wholeWord : undefined,
              true
            ),
      enabled:
        typeof rec.enabled === "boolean"
          ? rec.enabled
          : parseBooleanCell(
              typeof rec.enabled === "string" ? rec.enabled : undefined,
              true
            ),
      note:
        typeof rec.note === "string"
          ? rec.note
          : typeof rec.notes === "string"
            ? rec.notes
            : undefined,
    });
    if (sanitized) terms.push(sanitized);
  }

  if (terms.length === 0) {
    throw new Error(
      "No valid glossary terms found in JSON. Each entry requires non-empty source and target strings."
    );
  }

  return { ...(name ? { name } : {}), terms };
}

/**
 * Normalized lookup key for deduplicating / upserting glossary terms.
 */
function normalizedSourceKey(term: GlossaryTerm): string {
  return term.source.trim().toLowerCase();
}

/**
 * Combines incoming glossary terms into an existing list using either:
 * - `"merge"`: upserts by normalized source term (preserving existing IDs on update)
 * - `"replace"`: deduplicates incoming terms and replaces the existing list
 */
export function mergeGlossaryTerms(
  existing: GlossaryTerm[],
  incoming: GlossaryTerm[],
  mode: GlossaryImportMode
): GlossaryMergeResult {
  if (mode === "replace") {
    const byKey = new Map<string, GlossaryTerm>();
    for (const term of incoming) {
      const clean = sanitizeGlossaryTerm(term);
      if (!clean) continue;
      byKey.set(normalizedSourceKey(clean), clean);
    }
    const next = Array.from(byKey.values());
    return {
      terms: next,
      added: next.length,
      updated: 0,
      total: next.length,
    };
  }

  const next = existing.map((t) => ({ ...t }));
  const indexByKey = new Map<string, number>();
  for (let i = 0; i < next.length; i += 1) {
    indexByKey.set(normalizedSourceKey(next[i]), i);
  }

  let added = 0;
  let updated = 0;

  for (const term of incoming) {
    const clean = sanitizeGlossaryTerm(term);
    if (!clean) continue;
    const key = normalizedSourceKey(clean);
    const existingIdx = indexByKey.get(key);
    if (existingIdx !== undefined) {
      next[existingIdx] = {
        ...clean,
        id: next[existingIdx].id,
      };
      updated += 1;
    } else {
      indexByKey.set(key, next.length);
      next.push(clean);
      added += 1;
    }
  }

  return {
    terms: next,
    added,
    updated,
    total: next.length,
  };
}
