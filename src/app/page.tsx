"use client";

import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  FileText,
  Layers,
  Sparkles,
  Trash2,
  Wrench,
} from "lucide-react";
import { Dropzone } from "@/components/Dropzone";
import { SiteFooter } from "@/components/SiteFooter";
import { DEFAULT_ENCODING_CANDIDATES } from "@/lib/subtitles/encoding";
import { useStudioStore } from "@/store";

const QUICK_ACTIONS = [
  {
    href: "/studio",
    title: "AI Translate & Edit in Studio",
    description:
      "Virtualized cue grid, glossary extraction, BYOK multi-provider translation, and live QC.",
    icon: Sparkles,
    accent: "text-emerald-600 dark:text-emerald-400 border-emerald-300/80 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10",
  },
  {
    href: "/convert",
    title: "Universal Batch Converter",
    description:
      "Convert SRT, VTT, ASS/SSA, SBV, MicroDVD SUB, TTML, SAMI, and LRC across 12 formats with ZIP export.",
    icon: ArrowLeftRight,
    accent: "text-sky-600 dark:text-sky-400 border-sky-300/80 dark:border-sky-500/30 bg-sky-50 dark:bg-sky-500/10",
  },
  {
    href: "/tools",
    title: "Sync, Repair & SDH Cleaner",
    description:
      "Shift timings, convert FPS, two-point drift sync, auto-repair overlaps, and strip SDH tags.",
    icon: Wrench,
    accent: "text-amber-600 dark:text-amber-400 border-amber-300 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10",
  },
  {
    href: "/tools?tab=dual",
    title: "Dual-Subtitle Merger",
    description:
      "Align two subtitle languages by timestamp overlap and export stacked SRT or dual-style ASS.",
    icon: Layers,
    accent: "text-indigo-600 dark:text-violet-400 border-indigo-300 dark:border-violet-500/30 bg-indigo-50 dark:bg-violet-500/10",
  },
] as const;

export default function HomePage() {
  const documentsMap = useStudioStore((s) => s.documents);
  const rawBytesByDocId = useStudioStore((s) => s.rawBytesByDocId);
  const addDocumentsAsync = useStudioStore((s) => s.addDocumentsAsync);
  const setActiveDoc = useStudioStore((s) => s.setActiveDoc);
  const removeDoc = useStudioStore((s) => s.removeDoc);
  const redecodeDoc = useStudioStore((s) => s.redecodeDoc);

  const documents = Object.values(documentsMap);

  return (
    <div className="flex flex-1 flex-col">
      <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-10 px-4 py-10 sm:px-6 lg:py-14">
        {/* Hero */}
        <section className="flex flex-col items-center text-center">
          <span className="inline-flex items-center gap-2 rounded-full border border-slate-200 dark:border-zinc-800 bg-white/95 dark:bg-zinc-900/90 px-3 py-1 text-xs font-medium text-slate-700 dark:text-zinc-300">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            Subtitle Files Only · 100% Browser-Local Processing
          </span>

          <h1 className="mt-5 max-w-3xl text-3xl font-semibold tracking-tight text-slate-900 dark:text-zinc-50 sm:text-5xl">
            Convert, sync, repair, and translate subtitles without uploading a single byte.
          </h1>

          <p className="mt-4 max-w-2xl text-sm leading-relaxed text-slate-600 dark:text-zinc-400 sm:text-base">
            Drop one or dozens of subtitle files below. Fix broken encodings, repair overlapping
            timestamps, merge bilingual tracks, or translate with your own API key directly from
            your browser.
          </p>

          <div className="mt-8 w-full max-w-3xl">
            <Dropzone onFilesLoaded={(files) => void addDocumentsAsync(files)} />
          </div>
        </section>

        {/* Loaded Files Strip */}
        {documents.length > 0 && (
          <section className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 dark:border-zinc-800/80 pb-3.5">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                  Loaded Workspace Files ({documents.length})
                </h2>
                <p className="text-xs text-slate-600 dark:text-zinc-400">
                  Ready across Studio, Converter, and Tools without re-uploading.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Link
                  href="/studio"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 dark:bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-white dark:text-zinc-950 transition-colors hover:bg-emerald-500 dark:hover:bg-emerald-400"
                >
                  <span>Open in Studio</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
                <Link
                  href="/convert"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-800/80 px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-zinc-200 transition-colors hover:border-slate-400 dark:hover:border-zinc-600 hover:bg-slate-200/80 dark:hover:bg-zinc-800"
                >
                  <span>Batch Convert</span>
                </Link>
                <Link
                  href="/tools"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-800/80 px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-zinc-200 transition-colors hover:border-slate-400 dark:hover:border-zinc-600 hover:bg-slate-200/80 dark:hover:bg-zinc-800"
                >
                  <span>Repair & Sync</span>
                </Link>
              </div>
            </div>

            <ul className="mt-3 divide-y divide-slate-200/70 dark:divide-zinc-800/60">
              {documents.map((doc) => {
                const hasRawBytes = Boolean(rawBytesByDocId[doc.id]);
                return (
                  <li
                    key={doc.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-1 last:pb-0"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <FileText className="h-4 w-4 shrink-0 text-slate-500 dark:text-zinc-500" />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setActiveDoc(doc.id)}
                            className="truncate text-left text-sm font-medium text-slate-900 dark:text-zinc-100 hover:text-emerald-700 dark:hover:text-emerald-300"
                          >
                            {doc.fileName}
                          </button>
                          <span className="rounded border border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-800 px-1.5 py-0.5 font-mono text-[11px] uppercase text-slate-700 dark:text-zinc-300">
                            {doc.sourceFormat}
                          </span>
                          <span className="font-mono text-xs text-slate-600 dark:text-zinc-400">
                            {doc.cues.length} cues
                          </span>
                          <span className="rounded border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-1.5 py-0.5 font-mono text-[11px] text-slate-600 dark:text-zinc-400">
                            {doc.detectedEncoding}
                          </span>
                          {doc.warnings.length > 0 && (
                            <span className="rounded border border-amber-300 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-1.5 py-0.5 font-mono text-[11px] text-amber-800 dark:text-amber-300">
                              {doc.warnings.length} warn
                            </span>
                          )}
                        </div>

                        {doc.encodingNeedsReview && (
                          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-amber-800 dark:text-amber-300">
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                            <span>
                              Encoding confidence low ({Math.round(doc.encodingConfidence * 100)}
                              %) — review text or switch encoding:
                            </span>
                            {hasRawBytes && (
                              <select
                                aria-label={`Change encoding for ${doc.fileName}`}
                                value={doc.detectedEncoding}
                                onChange={(e) => redecodeDoc(doc.id, e.target.value)}
                                className="rounded border border-amber-300 dark:border-amber-500/40 bg-white dark:bg-zinc-950 px-2 py-0.5 font-mono text-xs text-amber-900 dark:text-amber-200 focus:border-amber-400 focus:outline-none"
                              >
                                {Array.from(
                                  new Set([
                                    doc.detectedEncoding,
                                    ...DEFAULT_ENCODING_CANDIDATES,
                                  ])
                                ).map((enc) => (
                                  <option key={enc} value={enc}>
                                    {enc}
                                  </option>
                                ))}
                              </select>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => removeDoc(doc.id)}
                      className="rounded-md p-1.5 text-slate-500 dark:text-zinc-500 transition-colors hover:bg-slate-200/80 dark:hover:bg-zinc-800 hover:text-rose-600 dark:hover:text-rose-400"
                      title={`Remove ${doc.fileName}`}
                      aria-label={`Remove ${doc.fileName}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {/* Quick Action Cards */}
        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {QUICK_ACTIONS.map(({ href, title, description, icon: Icon, accent }) => (
            <Link
              key={href}
              href={href}
              className="group flex flex-col justify-between rounded-xl border border-slate-200/90 dark:border-zinc-800/90 bg-white dark:bg-zinc-900/40 p-5 transition-all hover:border-slate-300 dark:hover:border-zinc-700 hover:bg-slate-100 dark:hover:bg-zinc-900/80"
            >
              <div>
                <div
                  className={`mb-4 inline-flex h-9 w-9 items-center justify-center rounded-lg border ${accent}`}
                >
                  <Icon className="h-4 w-4" />
                </div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100 group-hover:text-slate-950 dark:group-hover:text-white">
                  {title}
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-zinc-400">
                  {description}
                </p>
              </div>
              <div className="mt-4 inline-flex items-center gap-1 text-xs font-medium text-slate-700 dark:text-zinc-300 group-hover:text-emerald-600 dark:group-hover:text-emerald-400">
                <span>Launch</span>
                <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
              </div>
            </Link>
          ))}
        </section>
      </div>

      <SiteFooter variant="full" />
    </div>
  );
}
