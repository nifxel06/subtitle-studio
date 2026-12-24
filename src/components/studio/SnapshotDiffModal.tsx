"use client";

import { useMemo, useState } from "react";
import {
  Camera,
  CheckCircle2,
  GitCompare,
  History,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";
import { cn } from "@/lib/cn";
import type { SubtitleCue, SubtitleDocument } from "@/lib/subtitles/types";
import { formatSrtTimestamp } from "@/lib/subtitles/utils";
import { useStudioStore, type DocumentSnapshot } from "@/store";

interface CueDiffRow {
  cueId: string;
  index: number;
  kind: "modified" | "added" | "removed";
  before?: SubtitleCue;
  after?: SubtitleCue;
  timingChanged: boolean;
  sourceChanged: boolean;
  targetChanged: boolean;
}

function computeDocumentCueDiff(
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

export interface SnapshotDiffModalProps {
  open: boolean;
  activeDoc: SubtitleDocument | null;
  onClose: () => void;
  onNotice?: (message: string) => void;
}

export function SnapshotDiffModal({
  open,
  activeDoc,
  onClose,
  onNotice,
}: SnapshotDiffModalProps) {
  const snapshotsByDocId = useStudioStore((s) => s.snapshotsByDocId);
  const saveSnapshot = useStudioStore((s) => s.saveSnapshot);
  const restoreSnapshot = useStudioStore((s) => s.restoreSnapshot);
  const deleteSnapshot = useStudioStore((s) => s.deleteSnapshot);

  const [snapshotName, setSnapshotName] = useState("");
  const [selectedSnapshotId, setSelectedSnapshotId] = useState<string | null>(
    null
  );

  const snapshots: DocumentSnapshot[] = useMemo(
    () => (activeDoc ? (snapshotsByDocId[activeDoc.id] ?? []) : []),
    [activeDoc, snapshotsByDocId]
  );

  const effectiveSelected: DocumentSnapshot | null = useMemo(() => {
    if (snapshots.length === 0) return null;
    if (selectedSnapshotId) {
      const found = snapshots.find((s) => s.id === selectedSnapshotId);
      if (found) return found;
    }
    return snapshots[0];
  }, [snapshots, selectedSnapshotId]);

  const diffRows = useMemo(() => {
    if (!activeDoc || !effectiveSelected) return [];
    return computeDocumentCueDiff(effectiveSelected.doc, activeDoc);
  }, [activeDoc, effectiveSelected]);

  if (!open || !activeDoc) return null;

  const handleSaveSnapshot = () => {
    const label =
      snapshotName.trim() ||
      `Checkpoint (${new Date().toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })})`;
    const created = saveSnapshot(activeDoc.id, label);
    if (created) {
      setSelectedSnapshotId(created.id);
      setSnapshotName("");
      onNotice?.(`Saved snapshot "${created.name}".`);
    }
  };

  const handleRestore = (snap: DocumentSnapshot) => {
    const ok = restoreSnapshot(activeDoc.id, snap.id);
    if (ok) {
      onNotice?.(
        `Restored snapshot "${snap.name}" (previous state saved to Undo stack).`
      );
      onClose();
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="snapshot-diff-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 dark:bg-black/75 p-4 backdrop-blur-sm"
    >
      <div className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-zinc-800 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <History className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            <div>
              <h2
                id="snapshot-diff-modal-title"
                className="text-sm font-semibold text-slate-900 dark:text-zinc-100"
              >
                Named Snapshots & Visual Diff Viewer
              </h2>
              <p className="text-xs text-slate-600 dark:text-zinc-400">
                {activeDoc.fileName} · Save checkpoints before bulk edits, compare
                changes, and restore with 1-click Undo safety.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-slate-600 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-900 hover:text-slate-950 dark:hover:text-zinc-100"
            aria-label="Close snapshots modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Save new snapshot bar */}
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/40 px-5 py-3">
          <input
            type="text"
            value={snapshotName}
            onChange={(e) => setSnapshotName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                handleSaveSnapshot();
              }
            }}
            placeholder='Snapshot label (e.g., "Before AI Polish", "Pre-SDH Clean")'
            className="min-w-[240px] flex-1 rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-1.5 text-xs text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:border-emerald-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={handleSaveSnapshot}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 dark:bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-white dark:text-zinc-950 hover:bg-emerald-500 dark:hover:bg-emerald-400"
          >
            <Camera className="h-3.5 w-3.5" />
            <span>Save Snapshot</span>
          </button>
          <span className="font-mono text-[11px] text-slate-500 dark:text-zinc-500">
            {snapshots.length}/15 stored
          </span>
        </div>

        {/* Main Split: Snapshot List + Visual Diff */}
        <div className="grid min-h-0 flex-1 overflow-hidden md:grid-cols-[260px_1fr]">
          {/* Left: Snapshots List */}
          <div className="flex min-h-0 flex-col overflow-y-auto border-b border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900/20 p-3 md:border-r md:border-b-0">
            {snapshots.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center p-6 text-center text-xs text-slate-500 dark:text-zinc-500">
                <Camera className="mb-2 h-6 w-6 text-slate-500 dark:text-zinc-600" />
                <p>No snapshots saved yet for this document.</p>
                <p className="mt-1 text-[11px] text-slate-500 dark:text-zinc-600">
                  Save a snapshot above before running bulk repairs or AI runs.
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                {snapshots.map((snap) => {
                  const isSelected = effectiveSelected?.id === snap.id;
                  return (
                    <div
                      key={snap.id}
                      className={cn(
                        "rounded-xl border p-2.5 transition-colors",
                        isSelected
                          ? "border-emerald-300 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-500/10"
                          : "border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 hover:border-slate-300 dark:hover:border-zinc-700"
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedSnapshotId(snap.id)}
                        className="w-full text-left"
                      >
                        <p className="truncate text-xs font-semibold text-slate-900 dark:text-zinc-100">
                          {snap.name}
                        </p>
                        <p className="mt-0.5 font-mono text-[10px] text-slate-600 dark:text-zinc-400">
                          {new Date(snap.createdAt).toLocaleString()} ·{" "}
                          {snap.doc.cues.length} cues
                        </p>
                      </button>

                      <div className="mt-2 flex items-center justify-between gap-2 border-t border-slate-200/80 dark:border-zinc-800/80 pt-2">
                        <button
                          type="button"
                          onClick={() => handleRestore(snap)}
                          className="inline-flex items-center gap-1 rounded-md border border-emerald-300 dark:border-emerald-500/40 bg-emerald-100/75 dark:bg-emerald-500/15 px-2 py-1 text-[11px] font-semibold text-emerald-800 dark:text-emerald-200 hover:bg-emerald-200/80 dark:hover:bg-emerald-500/25"
                        >
                          <RotateCcw className="h-3 w-3" />
                          <span>Restore</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteSnapshot(activeDoc.id, snap.id)}
                          className="rounded p-1 text-slate-500 dark:text-zinc-500 hover:bg-rose-100 dark:hover:bg-rose-500/15 hover:text-rose-700 dark:hover:text-rose-300"
                          aria-label={`Delete snapshot ${snap.name}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right: Side-by-Side Diff Viewer */}
          <div className="flex min-h-0 flex-col overflow-hidden">
            {effectiveSelected ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900/50 px-4 py-2.5 text-xs">
                  <div className="flex items-center gap-2 text-slate-700 dark:text-zinc-300">
                    <GitCompare className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                    <span>
                      Comparing{" "}
                      <strong className="text-slate-900 dark:text-zinc-100">
                        {effectiveSelected.name}
                      </strong>{" "}
                      → <strong className="text-slate-900 dark:text-zinc-100">Current Working Copy</strong>
                    </span>
                  </div>
                  <span className="font-mono text-[11px] text-slate-600 dark:text-zinc-400">
                    {diffRows.length} changed cue
                    {diffRows.length === 1 ? "" : "s"}
                  </span>
                </div>

                <div className="min-h-0 flex-1 overflow-y-auto p-4">
                  {diffRows.length === 0 ? (
                    <div className="flex flex-col items-center justify-center rounded-xl border border-emerald-500/25 bg-emerald-50/70 dark:bg-emerald-500/5 py-12 text-center">
                      <CheckCircle2 className="mb-2 h-6 w-6 text-emerald-600 dark:text-emerald-400" />
                      <p className="text-xs font-medium text-emerald-800 dark:text-emerald-200">
                        No differences — current document matches this snapshot.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {diffRows.map((row) => (
                        <div
                          key={`${row.kind}-${row.cueId}`}
                          className="overflow-hidden rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                        >
                          <div className="flex items-center justify-between border-b border-slate-200/80 dark:border-zinc-800/80 bg-white dark:bg-zinc-900/60 px-3 py-1.5 text-[11px]">
                            <span className="font-mono font-semibold text-slate-700 dark:text-zinc-300">
                              Cue #{row.index}
                            </span>
                            <span
                              className={cn(
                                "rounded px-1.5 py-0.5 font-mono text-[10px] uppercase",
                                row.kind === "added"
                                  ? "bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300"
                                  : row.kind === "removed"
                                    ? "bg-rose-100 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300"
                                    : "bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300"
                              )}
                            >
                              {row.kind}
                            </span>
                          </div>

                          <div className="grid gap-px bg-slate-200 dark:bg-zinc-800/80 sm:grid-cols-2">
                            {/* Snapshot (Before) */}
                            <div className="bg-rose-50/80 dark:bg-rose-950/20 p-3">
                              <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-rose-700 dark:text-rose-300/80">
                                Snapshot (Before)
                              </p>
                              {row.before ? (
                                <div className="space-y-1.5 text-xs">
                                  {row.timingChanged && (
                                    <p className="font-mono text-[11px] text-rose-700 dark:text-rose-300">
                                      {formatSrtTimestamp(row.before.startMs)}{" "}
                                      → {formatSrtTimestamp(row.before.endMs)}
                                    </p>
                                  )}
                                  {row.sourceChanged && (
                                    <div>
                                      <span className="text-[10px] text-slate-500 dark:text-zinc-500">
                                        Source:
                                      </span>
                                      <p
                                        dir="auto"
                                        className="whitespace-pre-wrap text-rose-800 dark:text-rose-200 [unicode-bidi:isolate]"
                                      >
                                        {row.before.rawText || "(empty)"}
                                      </p>
                                    </div>
                                  )}
                                  {row.targetChanged && (
                                    <div>
                                      <span className="text-[10px] text-slate-500 dark:text-zinc-500">
                                        Target:
                                      </span>
                                      <p
                                        dir="auto"
                                        className="whitespace-pre-wrap text-rose-800 dark:text-rose-200 [unicode-bidi:isolate]"
                                      >
                                        {row.before.translatedText || "(empty)"}
                                      </p>
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <p className="text-xs italic text-slate-500 dark:text-zinc-500">
                                  (Cue did not exist)
                                </p>
                              )}
                            </div>

                            {/* Current (After) */}
                            <div className="bg-emerald-50/80 dark:bg-emerald-950/20 p-3">
                              <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-emerald-700/90 dark:text-emerald-300/80">
                                Current (After)
                              </p>
                              {row.after ? (
                                <div className="space-y-1.5 text-xs">
                                  {row.timingChanged && (
                                    <p className="font-mono text-[11px] text-emerald-700 dark:text-emerald-300">
                                      {formatSrtTimestamp(row.after.startMs)} →{" "}
                                      {formatSrtTimestamp(row.after.endMs)}
                                    </p>
                                  )}
                                  {row.sourceChanged && (
                                    <div>
                                      <span className="text-[10px] text-slate-500 dark:text-zinc-500">
                                        Source:
                                      </span>
                                      <p
                                        dir="auto"
                                        className="whitespace-pre-wrap text-emerald-800 dark:text-emerald-200 [unicode-bidi:isolate]"
                                      >
                                        {row.after.rawText || "(empty)"}
                                      </p>
                                    </div>
                                  )}
                                  {row.targetChanged && (
                                    <div>
                                      <span className="text-[10px] text-slate-500 dark:text-zinc-500">
                                        Target:
                                      </span>
                                      <p
                                        dir="auto"
                                        className="whitespace-pre-wrap text-emerald-800 dark:text-emerald-200 [unicode-bidi:isolate]"
                                      >
                                        {row.after.translatedText || "(empty)"}
                                      </p>
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <p className="text-xs italic text-slate-500 dark:text-zinc-500">
                                  (Cue removed)
                                </p>
                              )}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="flex flex-1 items-center justify-center p-8 text-xs text-slate-500 dark:text-zinc-500">
                Save or select a snapshot to inspect cue-by-cue diffs.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
