import type { SubtitleCue, SubtitleDocument } from "../types";
import { cloneCue, cloneDocument } from "./sync";

export type DocumentSnapshotKind = "manual" | "auto";

export interface DocumentSnapshotRecord {
  id: string;
  docId: string;
  label: string;
  kind: DocumentSnapshotKind;
  createdAt: number;
  cueCount: number;
  translatedCount: number;
  doc: SubtitleDocument;
}

export interface CueDiffRow {
  cueId: string;
  index: number;
  kind: "modified" | "added" | "removed";
  before?: SubtitleCue;
  after?: SubtitleCue;
  timingChanged: boolean;
  sourceChanged: boolean;
  targetChanged: boolean;
}

export interface SnapshotDiffSummary {
  totalChanged: number;
  modifiedCount: number;
  addedCount: number;
  removedCount: number;
  rows: CueDiffRow[];
}

export const DEFAULT_MAX_SNAPSHOTS = 20;

function generateSnapshotId(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return `snap_${crypto.randomUUID()}`;
  }
  return `snap_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Create a deep-cloned, serializable document snapshot for manual or automatic safety checkpoints.
 */
export function createDocumentSnapshot(
  doc: SubtitleDocument,
  options: {
    label?: string;
    kind?: DocumentSnapshotKind;
    createdAt?: number;
  } = {}
): DocumentSnapshotRecord {
  const createdAt = options.createdAt ?? Date.now();
  const kind = options.kind ?? "manual";
  const clonedCues = doc.cues.map((c) => cloneCue(c));
  const clonedDoc = cloneDocument(doc, clonedCues);
  const translatedCount = clonedCues.filter((c) =>
    Boolean(c.translatedText?.trim())
  ).length;
  const fallbackLabel = `Snapshot (${new Date(createdAt).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  })} · ${clonedCues.length} cues)`;

  return {
    id: generateSnapshotId(),
    docId: doc.id,
    label: options.label?.trim() || fallbackLabel,
    kind,
    createdAt,
    cueCount: clonedCues.length,
    translatedCount,
    doc: clonedDoc,
  };
}

/**
 * Keep the newest `maxSnapshots` entries sorted newest-first so storage never grows unbounded.
 */
export function pruneSnapshots(
  snapshots: DocumentSnapshotRecord[],
  maxSnapshots = DEFAULT_MAX_SNAPSHOTS
): DocumentSnapshotRecord[] {
  const limit = Math.max(1, Math.floor(maxSnapshots));
  return [...snapshots]
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, limit);
}

/**
 * Compute cue-by-cue structural and text differences between a saved snapshot and the current working copy.
 */
export function computeDocumentCueDiff(
  snapshotDoc: SubtitleDocument,
  currentDoc: SubtitleDocument
): CueDiffRow[] {
  const beforeById = new Map(snapshotDoc.cues.map((c) => [c.id, c]));
  const afterById = new Map(currentDoc.cues.map((c) => [c.id, c]));
  const rows: CueDiffRow[] = [];

  for (const after of currentDoc.cues) {
    const before = beforeById.get(after.id);
    if (!before) {
      rows.push({
        cueId: after.id,
        index: after.index,
        kind: "added",
        after,
        timingChanged: true,
        sourceChanged: true,
        targetChanged: Boolean(after.translatedText),
      });
      continue;
    }

    const timingChanged =
      before.startMs !== after.startMs || before.endMs !== after.endMs;
    const sourceChanged = before.rawText !== after.rawText;
    const targetChanged =
      (before.translatedText ?? "") !== (after.translatedText ?? "");

    if (timingChanged || sourceChanged || targetChanged) {
      rows.push({
        cueId: after.id,
        index: after.index,
        kind: "modified",
        before,
        after,
        timingChanged,
        sourceChanged,
        targetChanged,
      });
    }
  }

  for (const before of snapshotDoc.cues) {
    if (!afterById.has(before.id)) {
      rows.push({
        cueId: before.id,
        index: before.index,
        kind: "removed",
        before,
        timingChanged: true,
        sourceChanged: true,
        targetChanged: Boolean(before.translatedText),
      });
    }
  }

  rows.sort((a, b) => a.index - b.index);
  return rows;
}

/**
 * Summarize snapshot-vs-current diff counts alongside detailed rows.
 */
export function summarizeSnapshotDiff(
  snapshotDoc: SubtitleDocument,
  currentDoc: SubtitleDocument
): SnapshotDiffSummary {
  const rows = computeDocumentCueDiff(snapshotDoc, currentDoc);
  let modifiedCount = 0;
  let addedCount = 0;
  let removedCount = 0;

  for (const row of rows) {
    if (row.kind === "modified") modifiedCount += 1;
    else if (row.kind === "added") addedCount += 1;
    else removedCount += 1;
  }

  return {
    totalChanged: rows.length,
    modifiedCount,
    addedCount,
    removedCount,
    rows,
  };
}
