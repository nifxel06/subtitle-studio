"use client";

import { useState } from "react";
import Link from "next/link";
import { AlertTriangle, Download, Home, RotateCcw, Trash2 } from "lucide-react";
import { downloadFilesAsZip, replaceFileExtension } from "@/lib/download";
import { getStudioDb } from "@/lib/storage";
import { serializeSubtitle } from "@/lib/subtitles/serializers";
import { useStudioStore } from "@/store";

export default function StudioError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const documentsMap = useStudioStore((s) => s.documents);
  const removeDoc = useStudioStore((s) => s.removeDoc);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const docs = Object.values(documentsMap);

  const handleEmergencyExport = async () => {
    if (docs.length === 0) {
      setStatusMessage("No open drafts in memory to export.");
      return;
    }
    const files = docs.map((doc) => {
      const serialized = serializeSubtitle(doc, {
        format: doc.sourceFormat,
        useTranslated: doc.cues.some((c) => Boolean(c.translatedText)),
      });
      return {
        fileName: replaceFileExtension(doc.fileName, serialized.extension, ".recovery"),
        content: serialized.content,
      };
    });
    await downloadFilesAsZip(files, "subtitle-studio-recovery.zip");
    setStatusMessage(`Exported ${files.length} recovery draft(s).`);
  };

  const handleResetDrafts = async () => {
    for (const doc of docs) {
      removeDoc(doc.id);
    }
    if (typeof indexedDB !== "undefined") {
      try {
        await getStudioDb().projects.clear();
      } catch {
        // Ignore IDB errors
      }
    }
    setStatusMessage("Cleared cached studio drafts. Click Retry to reload Studio.");
  };

  return (
    <div className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center px-4 py-16 text-center">
      <div className="w-full rounded-2xl border border-slate-200 dark:border-zinc-800 bg-slate-100/85 dark:bg-zinc-900/70 p-6 shadow-xl">
        <div className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-full border border-amber-300 dark:border-amber-500/30 bg-amber-100/80 dark:bg-amber-500/15 text-amber-600 dark:text-amber-400">
          <AlertTriangle className="h-5 w-5" />
        </div>

        <h1 className="text-lg font-semibold text-slate-900 dark:text-zinc-100">
          Studio Workspace Recovery
        </h1>
        <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-zinc-400">
          {error.message ||
            "The Studio editor encountered an unexpected error. Your drafts remain stored locally in your browser."}
        </p>

        {statusMessage && (
          <p className="mt-3 rounded-lg border border-emerald-300/80 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-200">
            {statusMessage}
          </p>
        )}

        <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={reset}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 dark:bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-white dark:text-zinc-950 hover:bg-emerald-500 dark:hover:bg-emerald-400"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Retry Studio</span>
          </button>

          {docs.length > 0 && (
            <button
              type="button"
              onClick={() => void handleEmergencyExport()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 dark:border-emerald-500/40 bg-emerald-100/75 dark:bg-emerald-500/15 px-3.5 py-2 text-xs font-medium text-emerald-800 dark:text-emerald-200 hover:bg-emerald-200/80 dark:hover:bg-emerald-500/25"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export Drafts ({docs.length})</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => void handleResetDrafts()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 px-3.5 py-2 text-xs font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-500/20"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Reset Drafts</span>
          </button>

          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-800 px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-zinc-200 hover:bg-slate-200 dark:hover:bg-zinc-700"
          >
            <Home className="h-3.5 w-3.5" />
            <span>Return Home</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
