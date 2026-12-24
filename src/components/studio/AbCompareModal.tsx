"use client";

import { AlertCircle, Clock, DollarSign, Loader2, X } from "lucide-react";
import type { CompareEnginesResult } from "@/lib/ai/pipeline";
import { cn } from "@/lib/cn";

export interface AbCompareModalProps {
  open: boolean;
  isLoading: boolean;
  result: CompareEnginesResult | null;
  error: string | null;
  maxCps: number;
  onCancel?: () => void;
  onClose: () => void;
}

export function AbCompareModal({
  open,
  isLoading,
  result,
  error,
  maxCps,
  onCancel,
  onClose,
}: AbCompareModalProps) {
  if (!open) return null;

  const handleClose = () => {
    if (isLoading) {
      onCancel?.();
    }
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="ab-compare-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 dark:bg-black/75 p-4 backdrop-blur-sm"
    >
      <div className="flex max-h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-zinc-800 px-5 py-4">
          <div>
            <h2
              id="ab-compare-title"
              className="text-sm font-semibold text-slate-900 dark:text-zinc-100"
            >
              A/B Sample Comparison (Up to 15 Cues · Read-Only)
            </h2>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-zinc-400">
              Compare Machine Translation vs AI/LLM quality, CPS, latency, and cost
              before running the full script. Does not modify your active draft.
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="rounded-md p-1.5 text-slate-600 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-900 hover:text-slate-950 dark:hover:text-zinc-100"
            aria-label="Close comparison modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4">
          {isLoading && (
            <div className="flex flex-col items-center justify-center gap-3 py-16 text-xs text-slate-600 dark:text-zinc-400">
              <Loader2 className="h-6 w-6 animate-spin text-emerald-600 dark:text-emerald-400" />
              <span>Running MT and AI/LLM side-by-side on sample cues...</span>
              {onCancel && (
                <button
                  type="button"
                  onClick={handleClose}
                  className="mt-1 rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-900 px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-zinc-200 hover:border-rose-400 dark:hover:border-rose-500/50 hover:text-rose-800 dark:hover:text-rose-200"
                >
                  Cancel Comparison
                </button>
              )}
            </div>
          )}

          {!isLoading && error && (
            <div className="flex items-center gap-2 rounded-xl border border-rose-300 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 p-4 text-xs text-rose-800 dark:text-rose-200">
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
              <span>{error}</span>
            </div>
          )}

          {!isLoading && result && (
            <div className="space-y-4">
              {/* Engine Summaries */}
              <div className="grid gap-3 sm:grid-cols-2">
                {[
                  { tag: "Engine A", summary: result.summaryA, accent: "border-sky-300/80 dark:border-sky-500/30 bg-sky-50 dark:bg-sky-500/10 text-sky-800 dark:text-sky-200" },
                  { tag: "Engine B", summary: result.summaryB, accent: "border-emerald-300/80 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-800 dark:text-emerald-200" },
                ].map(({ tag, summary, accent }) => (
                  <div
                    key={tag}
                    className={cn("rounded-xl border p-3.5 text-xs", accent)}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold">{summary.label}</span>
                      <span className="font-mono text-[10px] uppercase opacity-75">
                        {tag}
                      </span>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-3 font-mono text-[11px] opacity-90">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        {summary.ms}ms
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <DollarSign className="h-3 w-3" />$
                        {summary.costUsd.toFixed(5)}
                      </span>
                    </div>
                    {summary.error && (
                      <p className="mt-2 rounded bg-rose-100 dark:bg-rose-500/20 px-2 py-1 text-[11px] text-rose-800 dark:text-rose-200">
                        {summary.error}
                      </p>
                    )}
                  </div>
                ))}
              </div>

              {/* Comparison Rows */}
              <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-zinc-800">
                <div className="hidden grid-cols-[44px_1fr_1fr_1fr] gap-3 border-b border-slate-200 dark:border-zinc-800 bg-slate-100/85 dark:bg-zinc-900/70 px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-zinc-500 md:grid">
                  <div>#</div>
                  <div>Source</div>
                  <div>Engine A (MT)</div>
                  <div>Engine B (AI / LLM)</div>
                </div>
                <div className="divide-y divide-slate-200/80 dark:divide-zinc-800/80">
                  {result.rows.map((row) => (
                    <div
                      key={row.cueId}
                      className="grid gap-3 bg-white dark:bg-zinc-950 px-3 py-2.5 text-xs md:grid-cols-[44px_1fr_1fr_1fr]"
                    >
                      <div className="font-mono text-slate-500 dark:text-zinc-500">#{row.index}</div>

                      <div
                        dir="auto"
                        className="whitespace-pre-wrap text-slate-700 dark:text-zinc-300 [unicode-bidi:isolate]"
                      >
                        {row.source}
                      </div>

                      <div className="space-y-1">
                        <div
                          dir="auto"
                          className="whitespace-pre-wrap text-sky-800 dark:text-sky-200 [unicode-bidi:isolate]"
                        >
                          {row.outputA || "—"}
                        </div>
                        <span
                          className={cn(
                            "inline-block rounded border px-1.5 py-0.5 font-mono text-[10px]",
                            row.cpsA > maxCps
                              ? "border-rose-300 dark:border-rose-500/40 bg-rose-100/80 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300"
                              : "border-slate-200 dark:border-zinc-800 bg-slate-100 dark:bg-zinc-900 text-slate-600 dark:text-zinc-400"
                          )}
                        >
                          {row.cpsA.toFixed(1)} cps
                        </span>
                      </div>

                      <div className="space-y-1">
                        <div
                          dir="auto"
                          className="whitespace-pre-wrap text-emerald-800 dark:text-emerald-200 [unicode-bidi:isolate]"
                        >
                          {row.outputB || "—"}
                        </div>
                        <span
                          className={cn(
                            "inline-block rounded border px-1.5 py-0.5 font-mono text-[10px]",
                            row.cpsB > maxCps
                              ? "border-rose-300 dark:border-rose-500/40 bg-rose-100/80 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300"
                              : "border-slate-200 dark:border-zinc-800 bg-slate-100 dark:bg-zinc-900 text-slate-600 dark:text-zinc-400"
                          )}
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

        {/* Footer */}
        <div className="flex justify-end border-t border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900/50 px-5 py-3">
          <button
            type="button"
            onClick={handleClose}
            className="rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-800 px-4 py-1.5 text-xs font-medium text-slate-800 dark:text-zinc-200 hover:bg-slate-200 dark:hover:bg-zinc-700"
          >
            {isLoading ? "Cancel" : "Close"}
          </button>
        </div>
      </div>
    </div>
  );
}
