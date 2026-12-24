"use client";

import Link from "next/link";
import { AlertTriangle, Home, RotateCcw } from "lucide-react";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="mx-auto flex w-full max-w-lg flex-1 flex-col items-center justify-center px-4 py-16 text-center">
      <div className="w-full rounded-2xl border border-slate-200 dark:border-zinc-800 bg-slate-100/85 dark:bg-zinc-900/70 p-6 shadow-xl">
        <div className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-full border border-rose-300 dark:border-rose-500/30 bg-rose-100/80 dark:bg-rose-500/15 text-rose-600 dark:text-rose-400">
          <AlertTriangle className="h-5 w-5" />
        </div>

        <h1 className="text-lg font-semibold text-slate-900 dark:text-zinc-100">
          Something went wrong
        </h1>
        <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-zinc-400">
          {error.message || "An unexpected error occurred while rendering this view."}
        </p>

        <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={reset}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 dark:bg-emerald-500 px-4 py-2 text-xs font-semibold text-white dark:text-zinc-950 hover:bg-emerald-500 dark:hover:bg-emerald-400"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Retry</span>
          </button>

          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-800 px-4 py-2 text-xs font-medium text-slate-800 dark:text-zinc-200 hover:bg-slate-200 dark:hover:bg-zinc-700"
          >
            <Home className="h-3.5 w-3.5" />
            <span>Return Home</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
