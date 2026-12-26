import { useEffect, useMemo, useState } from "react";
import {
  DEFAULT_MAX_SNAPSHOTS,
  formatSrtTimestamp,
  summarizeSnapshotDiff,
  type DocumentSnapshotRecord,
  type SubtitleDocument,
} from "@subtitle-studio/core/subtitles";
import {
  Camera,
  CheckCircle2,
  GitCompare,
  History,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";

export interface NativeSnapshotsModalProps {
  open: boolean;
  doc: SubtitleDocument;
  snapshots: DocumentSnapshotRecord[];
  isTranslating: boolean;
  onClose: () => void;
  onCreateSnapshot: (label?: string) => void;
  onRestoreSnapshot: (snapshot: DocumentSnapshotRecord) => void;
  onDeleteSnapshot: (snapshotId: string) => void;
  onClearAutoSnapshots: () => void;
}

function formatRelativeTime(timestamp: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return new Date(timestamp).toLocaleDateString();
}

export function NativeSnapshotsModal({
  open,
  doc,
  snapshots,
  isTranslating,
  onClose,
  onCreateSnapshot,
  onRestoreSnapshot,
  onDeleteSnapshot,
  onClearAutoSnapshots,
}: NativeSnapshotsModalProps) {
  const [labelInput, setLabelInput] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  const effectiveSelected = useMemo(() => {
    if (snapshots.length === 0) return null;
    if (selectedId) {
      const found = snapshots.find((s) => s.id === selectedId);
      if (found) return found;
    }
    return snapshots[0];
  }, [snapshots, selectedId]);

  const diffCountById = useMemo(() => {
    const map = new Map<string, number>();
    for (const snap of snapshots) {
      map.set(snap.id, summarizeSnapshotDiff(snap.doc, doc).totalChanged);
    }
    return map;
  }, [snapshots, doc]);

  const selectedDiff = useMemo(() => {
    if (!effectiveSelected) return null;
    return summarizeSnapshotDiff(effectiveSelected.doc, doc);
  }, [effectiveSelected, doc]);

  const autoCount = useMemo(
    () => snapshots.filter((s) => s.kind === "auto").length,
    [snapshots]
  );

  if (!open) return null;

  const handleCreate = () => {
    onCreateSnapshot(labelInput.trim() || undefined);
    setLabelInput("");
    setSelectedId(null);
  };

  return (
    <div
      data-air-video-controls=""
      data-gesture-ignore="true"
      role="dialog"
      aria-modal="true"
      aria-labelledby="native-snapshots-title"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 backdrop-blur-xs md:items-center md:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white shadow-2xl md:max-h-[88dvh] md:max-w-5xl md:rounded-2xl dark:border-white/10 dark:bg-[#111827]"
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-4 py-3.5 md:px-5 dark:border-white/8">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-sky-500/12 text-sky-600 dark:text-sky-400">
              <History className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="native-snapshots-title"
                className="truncate text-sm font-semibold text-slate-900 dark:text-white"
              >
                Snapshots &amp; Visual Diff
              </h2>
              <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                {doc.fileName} · Saved on-device with Undo-safe 1-click restore
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close snapshots modal"
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-white/8 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Create Snapshot Bar */}
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-slate-200 bg-slate-50/80 px-4 py-3 md:px-5 dark:border-white/8 dark:bg-[#0B101B]/80">
          <input
            type="text"
            value={labelInput}
            onChange={(e) => setLabelInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                handleCreate();
              }
            }}
            placeholder='Optional label (e.g. "Before final pass")'
            className="min-h-[40px] min-w-[200px] flex-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 outline-none focus:border-sky-500 sm:min-h-0 dark:border-white/10 dark:bg-[#111827] dark:text-white"
          />
          <button
            type="button"
            disabled={isTranslating}
            onClick={handleCreate}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-sky-500 disabled:opacity-45 sm:min-h-0"
          >
            <Camera className="h-3.5 w-3.5" />
            <span>Create Snapshot</span>
          </button>
          <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
            {snapshots.length}/{DEFAULT_MAX_SNAPSHOTS}
          </span>
          {autoCount > 0 && (
            <button
              type="button"
              onClick={onClearAutoSnapshots}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600 transition hover:border-rose-400 hover:text-rose-600 dark:border-white/10 dark:bg-[#111827] dark:text-slate-300 dark:hover:text-rose-300"
            >
              Clear Auto ({autoCount})
            </button>
          )}
        </div>

        {/* Split Content: Snapshot List + Cue Diff Preview */}
        <div className="grid min-h-0 flex-1 overflow-hidden md:grid-cols-[280px_1fr]">
          {/* Snapshot List */}
          <div className="max-h-56 overflow-y-auto overscroll-contain border-b border-slate-200 bg-slate-50/60 p-3 md:max-h-none md:border-b-0 md:border-r dark:border-white/8 dark:bg-[#0B101B]/60">
            {snapshots.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                <Camera className="mb-2 h-6 w-6 opacity-50" />
                <p className="font-medium text-slate-700 dark:text-slate-300">
                  No snapshots yet
                </p>
                <p className="mt-1 max-w-[210px] text-[11px]">
                  Automatic safety snapshots are saved before Translate,
                  Auto-Repair, Smart Wrap, and Replace All.
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                {snapshots.map((snap) => {
                  const isSelected = effectiveSelected?.id === snap.id;
                  const diffCount = diffCountById.get(snap.id) ?? 0;
                  return (
                    <div
                      key={snap.id}
                      className={`rounded-xl border p-2.5 transition ${
                        isSelected
                          ? "border-sky-500/60 bg-sky-500/10 ring-1 ring-sky-500/25"
                          : "border-slate-200 bg-white hover:border-slate-300 dark:border-white/8 dark:bg-[#111827] dark:hover:border-white/15"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedId(snap.id)}
                        className="w-full text-left"
                      >
                        <div className="flex items-start justify-between gap-1.5">
                          <p className="truncate text-xs font-semibold text-slate-900 dark:text-white">
                            {snap.label}
                          </p>
                          <span
                            className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-semibold uppercase ${
                              snap.kind === "auto"
                                ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                                : "bg-sky-500/15 text-sky-700 dark:text-sky-300"
                            }`}
                          >
                            {snap.kind}
                          </span>
                        </div>
                        <p className="mt-1 font-mono text-[10px] tabular-nums text-slate-500 dark:text-slate-400">
                          {formatRelativeTime(snap.createdAt)} ·{" "}
                          {new Date(snap.createdAt).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </p>
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px]">
                          <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-slate-600 dark:bg-white/8 dark:text-slate-300">
                            {snap.cueCount} cues ({snap.translatedCount} tr.)
                          </span>
                          <span
                            className={`rounded-md px-1.5 py-0.5 font-mono ${
                              diffCount === 0
                                ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                                : "bg-indigo-500/12 text-indigo-700 dark:text-indigo-300"
                            }`}
                          >
                            {diffCount === 0
                              ? "Identical"
                              : `${diffCount} changed`}
                          </span>
                        </div>
                      </button>

                      <div className="mt-2 flex items-center justify-between gap-2 border-t border-slate-200/80 pt-2 dark:border-white/8">
                        <button
                          type="button"
                          disabled={isTranslating}
                          onClick={() => onRestoreSnapshot(snap)}
                          className="inline-flex items-center gap-1 rounded-lg bg-sky-600/12 px-2.5 py-1 text-[11px] font-semibold text-sky-700 transition hover:bg-sky-600/20 disabled:opacity-45 dark:text-sky-300"
                        >
                          <RotateCcw className="h-3 w-3" />
                          <span>Restore</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteSnapshot(snap.id)}
                          aria-label={`Delete snapshot ${snap.label}`}
                          className="rounded-lg p-1 text-slate-400 transition hover:bg-rose-500/12 hover:text-rose-600 dark:hover:text-rose-300"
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

          {/* Diff Preview Pane */}
          <div className="flex min-h-0 flex-col overflow-hidden">
            {effectiveSelected && selectedDiff ? (
              <>
                <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/70 px-4 py-2 text-xs dark:border-white/8 dark:bg-[#0D1424]">
                  <div className="flex min-w-0 items-center gap-1.5 text-slate-600 dark:text-slate-300">
                    <GitCompare className="h-3.5 w-3.5 shrink-0 text-sky-500" />
                    <span className="truncate">
                      <strong className="text-slate-900 dark:text-white">
                        {effectiveSelected.label}
                      </strong>{" "}
                      → Current
                    </span>
                  </div>
                  <span className="shrink-0 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                    {selectedDiff.totalChanged} changed cue
                    {selectedDiff.totalChanged === 1 ? "" : "s"}
                  </span>
                </div>

                <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3.5">
                  {selectedDiff.rows.length === 0 ? (
                    <div className="flex flex-col items-center justify-center rounded-xl border border-emerald-500/25 bg-emerald-500/8 py-10 text-center">
                      <CheckCircle2 className="mb-2 h-6 w-6 text-emerald-500" />
                      <p className="text-xs font-medium text-emerald-800 dark:text-emerald-200">
                        Current cues match this snapshot identically.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {selectedDiff.rows.slice(0, 120).map((row) => (
                        <div
                          key={`${row.kind}-${row.cueId}`}
                          className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-white/8 dark:bg-[#0B101B]"
                        >
                          <div className="flex items-center justify-between border-b border-slate-200/80 bg-slate-50 px-3 py-1.5 text-[11px] dark:border-white/8 dark:bg-[#111827]">
                            <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">
                              Cue #{row.index}
                            </span>
                            <span
                              className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] uppercase ${
                                row.kind === "added"
                                  ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                  : row.kind === "removed"
                                    ? "bg-rose-500/15 text-rose-700 dark:text-rose-300"
                                    : "bg-amber-500/15 text-amber-800 dark:text-amber-300"
                              }`}
                            >
                              {row.kind}
                            </span>
                          </div>

                          <div className="grid gap-px bg-slate-200 sm:grid-cols-2 dark:bg-white/8">
                            <div className="bg-rose-50/70 p-2.5 text-xs dark:bg-rose-950/20">
                              <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-rose-700 dark:text-rose-300/80">
                                Snapshot
                              </p>
                              {row.before ? (
                                <div className="space-y-1">
                                  {row.timingChanged && (
                                    <p className="font-mono text-[10px] text-rose-700 dark:text-rose-300">
                                      {formatSrtTimestamp(row.before.startMs)} →{" "}
                                      {formatSrtTimestamp(row.before.endMs)}
                                    </p>
                                  )}
                                  {row.sourceChanged && (
                                    <p
                                      dir="auto"
                                      className="whitespace-pre-wrap text-rose-900 dark:text-rose-200"
                                    >
                                      {row.before.rawText || "(empty)"}
                                    </p>
                                  )}
                                  {row.targetChanged && (
                                    <p
                                      dir="auto"
                                      className="whitespace-pre-wrap text-rose-800 dark:text-rose-200/90"
                                    >
                                      {row.before.translatedText || "(empty)"}
                                    </p>
                                  )}
                                </div>
                              ) : (
                                <p className="italic text-slate-400">
                                  (Cue did not exist)
                                </p>
                              )}
                            </div>

                            <div className="bg-emerald-50/70 p-2.5 text-xs dark:bg-emerald-950/20">
                              <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-300/80">
                                Current
                              </p>
                              {row.after ? (
                                <div className="space-y-1">
                                  {row.timingChanged && (
                                    <p className="font-mono text-[10px] text-emerald-700 dark:text-emerald-300">
                                      {formatSrtTimestamp(row.after.startMs)} →{" "}
                                      {formatSrtTimestamp(row.after.endMs)}
                                    </p>
                                  )}
                                  {row.sourceChanged && (
                                    <p
                                      dir="auto"
                                      className="whitespace-pre-wrap text-emerald-900 dark:text-emerald-200"
                                    >
                                      {row.after.rawText || "(empty)"}
                                    </p>
                                  )}
                                  {row.targetChanged && (
                                    <p
                                      dir="auto"
                                      className="whitespace-pre-wrap text-emerald-800 dark:text-emerald-200/90"
                                    >
                                      {row.after.translatedText || "(empty)"}
                                    </p>
                                  )}
                                </div>
                              ) : (
                                <p className="italic text-slate-400">
                                  (Cue removed)
                                </p>
                              )}
                            </div>
                          </div>
                        </div>
                      ))}
                      {selectedDiff.rows.length > 120 && (
                        <p className="text-center text-[11px] text-slate-400">
                          Showing first 120 of {selectedDiff.rows.length} changed
                          cues.
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="flex flex-1 items-center justify-center p-8 text-xs text-slate-400">
                Create or select a snapshot to inspect cue differences.
              </div>
            )}
          </div>
        </div>

        {/* Sticky Safe-Area Footer */}
        <div className="safe-area-modal-footer flex shrink-0 justify-end border-t border-slate-200 bg-slate-50/90 px-4 py-3 dark:border-white/8 dark:bg-[#0B101B]/90">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[38px] rounded-xl border border-slate-200 bg-white px-4 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 sm:min-h-0 dark:border-white/10 dark:bg-[#182235] dark:text-slate-200 dark:hover:bg-white/10"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
