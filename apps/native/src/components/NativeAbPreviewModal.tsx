import { useEffect } from "react";
import type { CompareEnginesResult } from "@subtitle-studio/core/ai";
import {
  AlertCircle,
  Check,
  Clock,
  DollarSign,
  Loader2,
  Sparkles,
  X,
} from "lucide-react";

export interface NativeAbPreviewModalProps {
  open: boolean;
  isLoading: boolean;
  result: CompareEnginesResult | null;
  error: string | null;
  maxCps: number;
  onCancel?: () => void;
  onApplyUpdates: (
    updates: Record<string, string>,
    engineLabel: string
  ) => void;
  onClose: () => void;
}

export function NativeAbPreviewModal({
  open,
  isLoading,
  result,
  error,
  maxCps,
  onCancel,
  onApplyUpdates,
  onClose,
}: NativeAbPreviewModalProps) {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        if (isLoading) onCancel?.();
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, isLoading, onCancel, onClose]);

  if (!open) return null;

  const handleClose = () => {
    if (isLoading) onCancel?.();
    onClose();
  };

  const countA =
    result?.rows.filter((r) => Boolean(r.outputA.trim())).length ?? 0;
  const countB =
    result?.rows.filter((r) => Boolean(r.outputB.trim())).length ?? 0;

  const applyEngine = (which: "A" | "B") => {
    if (!result) return;
    const updates: Record<string, string> = {};
    for (const row of result.rows) {
      const value = which === "A" ? row.outputA : row.outputB;
      if (value.trim()) {
        updates[row.cueId] = value;
      }
    }
    if (Object.keys(updates).length === 0) return;
    const label = which === "A" ? result.summaryA.label : result.summaryB.label;
    onApplyUpdates(updates, label);
    onClose();
  };

  return (
    <div
      data-air-video-controls=""
      data-gesture-ignore="true"
      role="dialog"
      aria-modal="true"
      aria-labelledby="native-ab-preview-title"
      onClick={handleClose}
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
              <Sparkles className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="native-ab-preview-title"
                className="truncate text-sm font-semibold text-slate-900 dark:text-white"
              >
                A/B 15-Cue Preview
              </h2>
              <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                Dry-run up to 15 cues side-by-side without overwriting your file
                until you click Apply Preview.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close A/B preview"
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-white/8 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 md:p-5">
          {isLoading && (
            <div className="flex flex-col items-center justify-center gap-3 py-14 text-xs text-slate-500 dark:text-slate-400">
              <Loader2 className="h-6 w-6 animate-spin text-sky-500" />
              <span>Comparing MT vs AI on up to 15 sample cues…</span>
              {onCancel && (
                <button
                  type="button"
                  onClick={handleClose}
                  className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:border-rose-400 hover:text-rose-600 dark:border-white/10 dark:bg-[#0B101B] dark:text-slate-200"
                >
                  Cancel Preview
                </button>
              )}
            </div>
          )}

          {!isLoading && error && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3.5 text-xs text-rose-800 dark:text-rose-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {!isLoading && result && (
            <div className="space-y-4">
              {/* Engine Summaries */}
              <div className="grid gap-2.5 sm:grid-cols-2">
                {[
                  {
                    key: "A" as const,
                    tag: "Engine A",
                    summary: result.summaryA,
                    count: countA,
                    accent:
                      "border-sky-500/30 bg-sky-500/8 text-sky-900 dark:text-sky-200",
                  },
                  {
                    key: "B" as const,
                    tag: "Engine B",
                    summary: result.summaryB,
                    count: countB,
                    accent:
                      "border-emerald-500/30 bg-emerald-500/8 text-emerald-900 dark:text-emerald-200",
                  },
                ].map(({ key, tag, summary, count, accent }) => (
                  <div
                    key={key}
                    className={`rounded-xl border p-3 text-xs ${accent}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-semibold">
                        {summary.label}
                      </span>
                      <span className="shrink-0 font-mono text-[10px] uppercase opacity-75">
                        {tag}
                      </span>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-3 font-mono text-[11px] tabular-nums opacity-90">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3 w-3" />
                          {summary.ms}ms
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <DollarSign className="h-3 w-3" />
                          {summary.costUsd.toFixed(5)}
                        </span>
                      </div>
                      {count > 0 && (
                        <button
                          type="button"
                          onClick={() => applyEngine(key)}
                          className="inline-flex items-center gap-1 rounded-lg bg-white/90 px-2.5 py-1 text-[11px] font-semibold text-slate-900 shadow-2xs transition hover:bg-white dark:bg-[#111827] dark:text-white dark:hover:bg-[#182235]"
                        >
                          <Check className="h-3 w-3 text-emerald-500" />
                          <span>Apply Preview ({count})</span>
                        </button>
                      )}
                    </div>
                    {summary.error && (
                      <p className="mt-2 rounded-lg bg-rose-500/15 px-2 py-1 text-[11px] text-rose-800 dark:text-rose-200">
                        {summary.error}
                      </p>
                    )}
                  </div>
                ))}
              </div>

              {/* Comparison Rows */}
              <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-white/8">
                <div className="hidden grid-cols-[44px_1fr_1fr_1fr] gap-3 border-b border-slate-200 bg-slate-50 px-3 py-2 text-[10px] font-semibold uppercase tracking-wider text-slate-500 md:grid dark:border-white/8 dark:bg-[#0B101B] dark:text-slate-400">
                  <div>#</div>
                  <div>Source</div>
                  <div>Engine A (MT)</div>
                  <div>Engine B (AI)</div>
                </div>
                <div className="divide-y divide-slate-200 dark:divide-white/8">
                  {result.rows.map((row) => (
                    <div
                      key={row.cueId}
                      className="grid gap-2.5 bg-white px-3 py-2.5 text-xs md:grid-cols-[44px_1fr_1fr_1fr] dark:bg-[#111827]"
                    >
                      <div className="font-mono text-[11px] text-slate-400">
                        #{row.index}
                      </div>

                      <div
                        dir="auto"
                        className="whitespace-pre-wrap text-slate-700 dark:text-slate-300"
                      >
                        {row.source}
                      </div>

                      <div className="space-y-1">
                        <div
                          dir="auto"
                          className="whitespace-pre-wrap text-sky-900 dark:text-sky-200"
                        >
                          {row.outputA || "—"}
                        </div>
                        <span
                          className={`inline-block rounded border px-1.5 py-0.5 font-mono text-[10px] ${
                            row.cpsA > maxCps
                              ? "border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                              : "border-slate-200 bg-slate-50 text-slate-500 dark:border-white/10 dark:bg-[#0B101B] dark:text-slate-400"
                          }`}
                        >
                          {row.cpsA.toFixed(1)} cps
                        </span>
                      </div>

                      <div className="space-y-1">
                        <div
                          dir="auto"
                          className="whitespace-pre-wrap text-emerald-900 dark:text-emerald-200"
                        >
                          {row.outputB || "—"}
                        </div>
                        <span
                          className={`inline-block rounded border px-1.5 py-0.5 font-mono text-[10px] ${
                            row.cpsB > maxCps
                              ? "border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                              : "border-slate-200 bg-slate-50 text-slate-500 dark:border-white/10 dark:bg-[#0B101B] dark:text-slate-400"
                          }`}
                        >
                          {row.cpsB.toFixed(1)} cps
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Sticky Safe-Area Footer */}
        <div className="safe-area-modal-footer flex shrink-0 justify-end border-t border-slate-200 bg-slate-50/90 px-4 py-3 dark:border-white/8 dark:bg-[#0B101B]/90">
          <button
            type="button"
            onClick={handleClose}
            className="min-h-[38px] rounded-xl border border-slate-200 bg-white px-4 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 sm:min-h-0 dark:border-white/10 dark:bg-[#182235] dark:text-slate-200 dark:hover:bg-white/10"
          >
            {isLoading ? "Cancel" : "Close"}
          </button>
        </div>
      </div>
    </div>
  );
}
