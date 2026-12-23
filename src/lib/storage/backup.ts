import type { Glossary } from "@/lib/ai/pipeline/glossary";
import type { QcProfileId } from "@/lib/subtitles/tools/qc";
import type {
  ParseWarning,
  SubtitleCue,
  SubtitleDocument,
  SubtitleFormat,
} from "@/lib/subtitles/types";

export const WORKSPACE_BACKUP_SCHEMA_VERSION = 1 as const;

export interface WorkspaceBackupPayload {
  schemaVersion: typeof WORKSPACE_BACKUP_SCHEMA_VERSION;
  exportedAt: string;
  qcProfile?: QcProfileId;
  documents: SubtitleDocument[];
  glossaries: Record<string, Glossary>;
}

export interface ParsedWorkspaceBackup {
  documents: SubtitleDocument[];
  glossaries: Record<string, Glossary>;
  qcProfile?: QcProfileId;
}

const VALID_FORMATS = new Set<SubtitleFormat>([
  "srt",
  "vtt",
  "ass",
  "ssa",
  "sbv",
  "sub",
  "ttml",
  "smi",
  "lrc",
  "txt",
  "csv",
  "json",
]);

const VALID_QC_PROFILES = new Set<QcProfileId>([
  "youtube",
  "netflix-adult",
  "netflix-kids",
  "custom",
]);

function sanitizeCueForBackup(cue: SubtitleCue): SubtitleCue {
  return {
    id: cue.id,
    index: cue.index,
    startMs: cue.startMs,
    endMs: cue.endMs,
    rawText: cue.rawText,
    plainText: cue.plainText,
    ...(cue.translatedText !== undefined
      ? { translatedText: cue.translatedText }
      : {}),
    ...(cue.styleRef !== undefined ? { styleRef: cue.styleRef } : {}),
    ...(cue.speaker !== undefined ? { speaker: cue.speaker } : {}),
    ...(cue.userEdited ? { userEdited: true } : {}),
    ...(cue.warnings && cue.warnings.length > 0
      ? { warnings: cue.warnings.map((w) => ({ ...w })) }
      : {}),
    ...(cue.meta ? { meta: { ...cue.meta } } : {}),
  };
}

function sanitizeDocForBackup(doc: SubtitleDocument): SubtitleDocument {
  return {
    id: doc.id,
    fileName: doc.fileName,
    sourceFormat: doc.sourceFormat,
    detectedEncoding: doc.detectedEncoding,
    encodingConfidence: doc.encodingConfidence,
    encodingNeedsReview: doc.encodingNeedsReview,
    ...(doc.fps !== undefined ? { fps: doc.fps } : {}),
    cues: doc.cues.map(sanitizeCueForBackup),
    warnings: doc.warnings.map((w) => ({ ...w })),
    rawMetadata: { ...doc.rawMetadata },
  };
}

function sanitizeGlossaryForBackup(glossary: Glossary): Glossary {
  return {
    summary: glossary.summary,
    tone: glossary.tone,
    characters: glossary.characters.map((c) => ({
      name: c.name,
      translation: c.translation,
      ...(c.gender !== undefined ? { gender: c.gender } : {}),
      ...(c.notes !== undefined ? { notes: c.notes } : {}),
    })),
    terms: glossary.terms.map((t) => ({
      source: t.source,
      target: t.target,
      ...(t.notes !== undefined ? { notes: t.notes } : {}),
    })),
  };
}

/**
 * Serialize open workspace documents and Show Bible glossaries into a portable `.subproj.json` backup.
 * Strictly excludes API keys, provider configurations, and any credentials.
 */
export function exportWorkspaceBackup(
  docs: SubtitleDocument[],
  glossariesByDocId: Record<string, Glossary>,
  qcProfile?: QcProfileId
): string {
  const includedIds = new Set(docs.map((d) => d.id));
  const cleanGlossaries: Record<string, Glossary> = {};

  for (const [docId, glossary] of Object.entries(glossariesByDocId)) {
    if (includedIds.has(docId) && glossary) {
      cleanGlossaries[docId] = sanitizeGlossaryForBackup(glossary);
    }
  }

  const payload: WorkspaceBackupPayload = {
    schemaVersion: WORKSPACE_BACKUP_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    ...(qcProfile && VALID_QC_PROFILES.has(qcProfile) ? { qcProfile } : {}),
    documents: docs.map(sanitizeDocForBackup),
    glossaries: cleanGlossaries,
  };

  return JSON.stringify(payload, null, 2);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseWarning(raw: unknown): ParseWarning | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.code !== "string" || typeof raw.message !== "string") return null;
  const severity =
    raw.severity === "info" || raw.severity === "warn" || raw.severity === "error"
      ? raw.severity
      : "warn";
  return {
    code: raw.code,
    message: raw.message,
    severity,
    ...(typeof raw.line === "number" ? { line: raw.line } : {}),
    ...(typeof raw.cueIndex === "number" ? { cueIndex: raw.cueIndex } : {}),
  };
}

function parseCue(raw: unknown, idx: number): SubtitleCue {
  if (!isRecord(raw)) {
    throw new Error(`Invalid cue entry at index ${idx}: expected an object.`);
  }
  if (typeof raw.id !== "string" || !raw.id.trim()) {
    throw new Error(`Invalid cue at index ${idx}: missing string "id".`);
  }
  if (typeof raw.startMs !== "number" || !Number.isFinite(raw.startMs)) {
    throw new Error(`Invalid cue "${raw.id}": missing numeric "startMs".`);
  }
  if (typeof raw.endMs !== "number" || !Number.isFinite(raw.endMs)) {
    throw new Error(`Invalid cue "${raw.id}": missing numeric "endMs".`);
  }
  if (typeof raw.rawText !== "string" || typeof raw.plainText !== "string") {
    throw new Error(`Invalid cue "${raw.id}": missing "rawText" or "plainText".`);
  }

  const warnings = Array.isArray(raw.warnings)
    ? raw.warnings.map(parseWarning).filter((w): w is ParseWarning => w !== null)
    : undefined;

  return {
    id: raw.id,
    index: typeof raw.index === "number" && Number.isFinite(raw.index) ? raw.index : idx + 1,
    startMs: raw.startMs,
    endMs: raw.endMs,
    rawText: raw.rawText,
    plainText: raw.plainText,
    ...(typeof raw.translatedText === "string"
      ? { translatedText: raw.translatedText }
      : {}),
    ...(typeof raw.styleRef === "string" ? { styleRef: raw.styleRef } : {}),
    ...(typeof raw.speaker === "string" ? { speaker: raw.speaker } : {}),
    ...(raw.userEdited === true ? { userEdited: true } : {}),
    ...(warnings && warnings.length > 0 ? { warnings } : {}),
    ...(isRecord(raw.meta) ? { meta: raw.meta } : {}),
  };
}

function parseDocument(raw: unknown, idx: number): SubtitleDocument {
  if (!isRecord(raw)) {
    throw new Error(`Invalid document at index ${idx}: expected an object.`);
  }
  if (typeof raw.id !== "string" || !raw.id.trim()) {
    throw new Error(`Invalid document at index ${idx}: missing string "id".`);
  }
  if (typeof raw.fileName !== "string" || !raw.fileName.trim()) {
    throw new Error(`Invalid document "${raw.id}": missing string "fileName".`);
  }
  if (!Array.isArray(raw.cues)) {
    throw new Error(`Invalid document "${raw.fileName}": missing "cues" array.`);
  }

  const sourceFormat =
    typeof raw.sourceFormat === "string" &&
    VALID_FORMATS.has(raw.sourceFormat as SubtitleFormat)
      ? (raw.sourceFormat as SubtitleFormat)
      : "srt";

  const warnings = Array.isArray(raw.warnings)
    ? raw.warnings.map(parseWarning).filter((w): w is ParseWarning => w !== null)
    : [];

  return {
    id: raw.id,
    fileName: raw.fileName,
    sourceFormat,
    detectedEncoding:
      typeof raw.detectedEncoding === "string" ? raw.detectedEncoding : "utf-8",
    encodingConfidence:
      typeof raw.encodingConfidence === "number" ? raw.encodingConfidence : 1,
    encodingNeedsReview: raw.encodingNeedsReview === true,
    ...(typeof raw.fps === "number" && Number.isFinite(raw.fps)
      ? { fps: raw.fps }
      : {}),
    cues: raw.cues.map((c, cueIdx) => parseCue(c, cueIdx)),
    warnings,
    rawMetadata: isRecord(raw.rawMetadata) ? raw.rawMetadata : {},
  };
}

function parseGlossary(raw: unknown): Glossary {
  if (!isRecord(raw)) {
    throw new Error("Invalid glossary entry: expected an object.");
  }
  const characters = Array.isArray(raw.characters)
    ? raw.characters
        .filter(isRecord)
        .filter(
          (c) => typeof c.name === "string" && typeof c.translation === "string"
        )
        .map((c) => ({
          name: c.name as string,
          translation: c.translation as string,
          ...(typeof c.gender === "string" ? { gender: c.gender } : {}),
          ...(typeof c.notes === "string" ? { notes: c.notes } : {}),
        }))
    : [];

  const terms = Array.isArray(raw.terms)
    ? raw.terms
        .filter(isRecord)
        .filter(
          (t) => typeof t.source === "string" && typeof t.target === "string"
        )
        .map((t) => ({
          source: t.source as string,
          target: t.target as string,
          ...(typeof t.notes === "string" ? { notes: t.notes } : {}),
        }))
    : [];

  return {
    summary: typeof raw.summary === "string" ? raw.summary : "",
    tone: typeof raw.tone === "string" ? raw.tone : "",
    characters,
    terms,
  };
}

/**
 * Validate and parse a `.subproj.json` workspace backup file.
 * Throws a descriptive Error if the JSON is malformed or violates the backup schema.
 */
export function parseWorkspaceBackup(rawJson: string): ParsedWorkspaceBackup {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch (err) {
    throw new Error(
      `Corrupted backup file: invalid JSON (${err instanceof Error ? err.message : String(err)}).`
    );
  }

  if (!isRecord(parsed)) {
    throw new Error("Invalid backup file: root JSON value must be an object.");
  }

  if (parsed.schemaVersion !== WORKSPACE_BACKUP_SCHEMA_VERSION) {
    throw new Error(
      `Unsupported backup schemaVersion "${String(parsed.schemaVersion)}". Expected schemaVersion ${WORKSPACE_BACKUP_SCHEMA_VERSION}.`
    );
  }

  if (!Array.isArray(parsed.documents)) {
    throw new Error('Invalid backup file: missing "documents" array.');
  }

  const documents = parsed.documents.map((d, idx) => parseDocument(d, idx));

  const glossaries: Record<string, Glossary> = {};
  if (parsed.glossaries !== undefined) {
    if (!isRecord(parsed.glossaries)) {
      throw new Error('Invalid backup file: "glossaries" must be an object map.');
    }
    for (const [docId, rawGlossary] of Object.entries(parsed.glossaries)) {
      glossaries[docId] = parseGlossary(rawGlossary);
    }
  }

  const qcProfile =
    typeof parsed.qcProfile === "string" &&
    VALID_QC_PROFILES.has(parsed.qcProfile as QcProfileId)
      ? (parsed.qcProfile as QcProfileId)
      : undefined;

  return {
    documents,
    glossaries,
    ...(qcProfile ? { qcProfile } : {}),
  };
}
