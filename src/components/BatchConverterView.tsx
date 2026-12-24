"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Archive,
  ArrowRight,
  Download,
  FileCode2,
  Trash2,
} from "lucide-react";
import { Dropzone } from "@/components/Dropzone";
import {
  downloadFilesAsZip,
  replaceFileExtension,
  triggerTextDownload,
} from "@/lib/download";
import {
  OUTPUT_FORMATS,
  POPULAR_CONVERT_PAIRS,
} from "@/lib/subtitles/convertPairs";
import { DEFAULT_ENCODING_CANDIDATES } from "@/lib/subtitles/encoding";
import { serializeSubtitle } from "@/lib/subtitles/serializers";
import type { ExportOptions, SubtitleFormat } from "@/lib/subtitles/types";
import { useStudioStore } from "@/store";

export interface BatchConverterViewProps {
  initialTargetFormat?: SubtitleFormat;
  heading?: string;
  subheading?: string;
}

export function BatchConverterView({
  initialTargetFormat = "srt",
  heading = "Universal Batch Subtitle Converter",
  subheading = "Convert single or multiple subtitle files across 12 formats locally with encoding preview and ZIP export.",
}: BatchConverterViewProps) {
  const documentsMap = useStudioStore((s) => s.documents);
  const rawBytesByDocId = useStudioStore((s) => s.rawBytesByDocId);
  const addDocuments = useStudioStore((s) => s.addDocumentsAsync);
  const removeDoc = useStudioStore((s) => s.removeDoc);
  const redecodeDoc = useStudioStore((s) => s.redecodeDoc);

  const [targetFormat, setTargetFormat] =
    useState<SubtitleFormat>(initialTargetFormat);
  const [fps, setFps] = useState<number>(23.976);
  const [stripFormatting, setStripFormatting] = useState<boolean>(false);
  const [lineEnding, setLineEnding] = useState<"\n" | "\r\n">("\n");
  const [includeBom, setIncludeBom] = useState<boolean>(false);
  const [isZipping, setIsZipping] = useState<boolean>(false);

  const documents = useMemo(
    () => Object.values(documentsMap),
    [documentsMap]
  );

  const involvesSub =
    targetFormat === "sub" ||
    documents.some((doc) => doc.sourceFormat === "sub");

  const exportOptions: ExportOptions = useMemo(
    () => ({
      format: targetFormat,
      fps,
      stripFormatting,
      lineEnding,
      includeBom,
    }),
    [targetFormat, fps, stripFormatting, lineEnding, includeBom]
  );

  const convertedItems = useMemo(
    () =>
      documents.map((doc) => {
        const serialized = serializeSubtitle(doc, exportOptions);
        const outputName = replaceFileExtension(
          doc.fileName,
          serialized.extension
        );
        const previewLines = serialized.content
          .replace(/^\uFEFF/, "")
          .split(/\r?\n/)
          .slice(0, 5)
          .join("\n");
        return {
          doc,
          serialized,
          outputName,
          previewLines,
        };
      }),
    [documents, exportOptions]
  );

  const handleDownloadAllZip = async () => {
    if (convertedItems.length === 0) return;
    setIsZipping(true);
    try {
      await downloadFilesAsZip(
        convertedItems.map((item) => ({
          fileName: item.outputName,
          content: item.serialized.content,
        })),
        `subtitles-${targetFormat}.zip`
      );
    } finally {
      setIsZipping(false);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-8 sm:px-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-zinc-50">
            {heading}
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-zinc-400">{subheading}</p>
        </div>

        <Link
          href="/studio"
          className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 dark:border-emerald-500/40 bg-emerald-100/75 dark:bg-emerald-500/15 px-3.5 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300 transition-colors hover:bg-emerald-200/80 dark:hover:bg-emerald-500/25"
        >
          <span>Open in Studio</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      {/* Dropzone */}
      <Dropzone
        compact={documents.length > 0}
        onFilesLoaded={(files) => addDocuments(files)}
        title={
          documents.length > 0
            ? "Drop more subtitle files to add to this batch"
            : "Drop subtitle files here to convert"
        }
      />

      {/* Conversion Controls */}
      <section className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 p-4 sm:p-5">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {/* Target Format */}
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-slate-600 dark:text-zinc-400">
              Target Format
            </span>
            <select
              value={targetFormat}
              onChange={(e) =>
                setTargetFormat(e.target.value as SubtitleFormat)
              }
              className="rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm font-medium text-slate-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
            >
              {OUTPUT_FORMATS.map((fmt) => (
                <option key={fmt.value} value={fmt.value}>
                  {fmt.label} — {fmt.desc}
                </option>
              ))}
            </select>
          </label>

          {/* Line Endings */}
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-slate-600 dark:text-zinc-400">
              Line Endings
            </span>
            <select
              value={lineEnding === "\r\n" ? "crlf" : "lf"}
              onChange={(e) =>
                setLineEnding(e.target.value === "crlf" ? "\r\n" : "\n")
              }
              className="rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-slate-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
            >
              <option value="lf">LF (\n · Unix / Web)</option>
              <option value="crlf">CRLF (\r\n · Windows)</option>
            </select>
          </label>

          {/* FPS (when .sub involved) */}
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-slate-600 dark:text-zinc-400">
              FPS {involvesSub ? "(MicroDVD active)" : "(for .sub)"}
            </span>
            <select
              value={String(fps)}
              onChange={(e) => setFps(Number(e.target.value))}
              className="rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 font-mono text-sm text-slate-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
            >
              <option value="23.976">23.976 fps</option>
              <option value="24">24.000 fps</option>
              <option value="25">25.000 fps</option>
              <option value="29.97">29.970 fps</option>
              <option value="30">30.000 fps</option>
            </select>
          </label>

          {/* Toggles */}
          <div className="flex flex-col justify-center gap-2.5 pt-1">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-800 dark:text-zinc-200">
              <input
                type="checkbox"
                checked={stripFormatting}
                onChange={(e) => setStripFormatting(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 accent-emerald-500"
              />
              <span>Strip HTML / ASS formatting</span>
            </label>
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-800 dark:text-zinc-200">
              <input
                type="checkbox"
                checked={includeBom}
                onChange={(e) => setIncludeBom(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 accent-emerald-500"
              />
              <span>Include UTF-8 BOM</span>
            </label>
          </div>

          {/* Batch ZIP Button */}
          <div className="flex items-end justify-end">
            <button
              type="button"
              disabled={convertedItems.length === 0 || isZipping}
              onClick={() => void handleDownloadAllZip()}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 dark:bg-emerald-500 px-4 py-2 text-sm font-semibold text-white dark:text-zinc-950 transition-colors hover:bg-emerald-500 dark:hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Archive className="h-4 w-4" />
              <span>
                {isZipping
                  ? "Packing ZIP..."
                  : `Download All (.zip)${convertedItems.length > 0 ? ` (${convertedItems.length})` : ""}`}
              </span>
            </button>
          </div>
        </div>
      </section>

      {/* File Conversion Cards + 5-Line Live Previews */}
      {convertedItems.length === 0 ? (
        <div className="rounded-xl border border-slate-200/80 dark:border-zinc-800/80 bg-slate-50 dark:bg-zinc-900/30 p-8 text-center text-sm text-slate-500 dark:text-zinc-500">
          No subtitle files loaded yet. Drop one or more files above to inspect live
          previews and download converted tracks.
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {convertedItems.map(({ doc, serialized, outputName, previewLines }) => {
            const hasRawBytes = Boolean(rawBytesByDocId[doc.id]);
            return (
              <article
                key={doc.id}
                className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900/50 p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex min-w-0 flex-wrap items-center gap-2.5">
                    <FileCode2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    <span className="truncate text-sm font-medium text-slate-900 dark:text-zinc-100">
                      {doc.fileName}
                    </span>
                    <span className="font-mono text-xs text-slate-500 dark:text-zinc-500">→</span>
                    <span className="truncate font-mono text-xs text-emerald-700 dark:text-emerald-300">
                      {outputName}
                    </span>
                    <span className="rounded border border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-800 px-1.5 py-0.5 font-mono text-[11px] text-slate-700 dark:text-zinc-300">
                      {doc.cues.length} cues
                    </span>
                    {doc.encodingNeedsReview && (
                      <span className="inline-flex items-center gap-1 rounded border border-amber-300 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-1.5 py-0.5 text-[11px] text-amber-800 dark:text-amber-300">
                        <AlertTriangle className="h-3 w-3" />
                        Review encoding
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {hasRawBytes && (
                      <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-zinc-400">
                        <span>Encoding:</span>
                        <select
                          aria-label={`Encoding override for ${doc.fileName}`}
                          value={doc.detectedEncoding}
                          onChange={(e) => redecodeDoc(doc.id, e.target.value)}
                          className="rounded-md border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2 py-1 font-mono text-xs text-slate-800 dark:text-zinc-200 focus:border-emerald-500 focus:outline-none"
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
                      </label>
                    )}

                    <button
                      type="button"
                      onClick={() =>
                        triggerTextDownload(
                          serialized.content,
                          outputName,
                          serialized.mimeType
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-800 px-3 py-1.5 text-xs font-medium text-slate-900 dark:text-zinc-100 transition-colors hover:border-emerald-500 dark:hover:border-emerald-500/50 hover:bg-slate-200 dark:hover:bg-zinc-700"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Download .{serialized.extension}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => removeDoc(doc.id)}
                      className="rounded-md p-1.5 text-slate-500 dark:text-zinc-500 hover:bg-slate-200/80 dark:hover:bg-zinc-800 hover:text-rose-600 dark:hover:text-rose-400"
                      aria-label={`Remove ${doc.fileName}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {/* Live 5-Line Escaped Preview */}
                <pre className="mt-3 overflow-x-auto rounded-lg border border-slate-200/90 dark:border-zinc-800/90 bg-white dark:bg-zinc-950 p-3 font-mono text-xs leading-relaxed text-slate-700 dark:text-zinc-300">
                  {previewLines || "(empty output)"}
                </pre>
              </article>
            );
          })}
        </div>
      )}

      {/* Popular Conversion Pairs */}
      <section className="border-t border-slate-200/80 dark:border-zinc-800/80 pt-5">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-zinc-500">
          Popular Conversion Pairs
        </h2>
        <div className="mt-2.5 flex flex-wrap gap-2">
          {POPULAR_CONVERT_PAIRS.map((pair) => (
            <Link
              key={pair.slug}
              href={`/convert/${pair.slug}`}
              className="rounded-md border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 px-3 py-1.5 font-mono text-xs text-slate-700 dark:text-zinc-300 transition-colors hover:border-slate-300 dark:hover:border-zinc-700 hover:bg-slate-200/80 dark:hover:bg-zinc-800 hover:text-slate-950 dark:hover:text-white"
            >
              {pair.label}
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
