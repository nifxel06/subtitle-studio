"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Monitor,
  Smartphone,
  X,
} from "lucide-react";
import { cn } from "@/lib/cn";
import {
  downloadFilesAsZip,
  replaceFileExtension,
  triggerTextDownload,
} from "@/lib/download";
import { OUTPUT_FORMATS } from "@/lib/subtitles/convertPairs";
import {
  ASS_STYLE_PRESETS,
  serializeSubtitle,
} from "@/lib/subtitles/serializers";
import { analyzeDocumentQc } from "@/lib/subtitles/tools";
import type {
  AssStylePreset,
  BilingualMode,
  ExportOptions,
  SubtitleDocument,
  SubtitleFormat,
} from "@/lib/subtitles/types";
import { stripSubtitleFormatting } from "@/lib/subtitles/utils";

type ContentMode =
  | "translated"
  | "source"
  | "stacked-source-top"
  | "stacked-target-top"
  | "ass-dual";

const ASS_PRESET_ORDER: AssStylePreset[] = [
  "default",
  "clean-netflix",
  "anime-fansub",
  "high-contrast-dual",
];

export interface ExportModalProps {
  open: boolean;
  activeDoc: SubtitleDocument | null;
  allDocs: SubtitleDocument[];
  onClose: () => void;
}

export function ExportModal({
  open,
  activeDoc,
  allDocs,
  onClose,
}: ExportModalProps) {
  const hasAnyTranslation = useMemo(
    () =>
      Boolean(
        activeDoc?.cues.some(
          (cue) => cue.translatedText && cue.translatedText.trim().length > 0
        )
      ),
    [activeDoc]
  );

  const [format, setFormat] = useState<SubtitleFormat>(
    () => activeDoc?.sourceFormat ?? "srt"
  );
  const [contentMode, setContentMode] = useState<ContentMode>(() =>
    hasAnyTranslation ? "translated" : "source"
  );
  const [assStylePreset, setAssStylePreset] =
    useState<AssStylePreset>("default");
  const [previewAspect, setPreviewAspect] = useState<"16:9" | "9:16">("16:9");
  const [previewCueOffset, setPreviewCueOffset] = useState(0);
  const [stripFormatting, setStripFormatting] = useState(false);
  const [lineEnding, setLineEnding] = useState<"\n" | "\r\n">("\n");
  const [includeBom, setIncludeBom] = useState(false);
  const [autoRtlMarks, setAutoRtlMarks] = useState(false);
  const [fps, setFps] = useState<number>(() => activeDoc?.fps ?? 23.976);
  const [isZipping, setIsZipping] = useState(false);

  const qc = useMemo(
    () =>
      activeDoc
        ? analyzeDocumentQc(activeDoc, {
            checkTarget: contentMode !== "source" && hasAnyTranslation,
          })
        : null,
    [activeDoc, contentMode, hasAnyTranslation]
  );

  const previewableCues = useMemo(() => {
    if (!activeDoc) return [];
    const nonEmpty = activeDoc.cues.filter(
      (c) => c.plainText.trim().length > 0 || (c.translatedText ?? "").trim().length > 0
    );
    return nonEmpty.length > 0 ? nonEmpty : activeDoc.cues;
  }, [activeDoc]);

  if (!open || !activeDoc || !qc) return null;

  const effectiveFormat: SubtitleFormat =
    contentMode === "ass-dual" ? "ass" : format;
  const isAssFamily = effectiveFormat === "ass" || effectiveFormat === "ssa";
  const presetDef = ASS_STYLE_PRESETS[assStylePreset] ?? ASS_STYLE_PRESETS.default;

  const safePreviewIndex =
    previewableCues.length > 0
      ? ((previewCueOffset % previewableCues.length) + previewableCues.length) %
        previewableCues.length
      : 0;
  const previewCue = previewableCues[safePreviewIndex];

  const previewSource = previewCue
    ? stripSubtitleFormatting(previewCue.rawText).trim() || previewCue.plainText
    : "Sample subtitle line for preview.";
  const previewTarget = previewCue?.translatedText
    ? stripSubtitleFormatting(previewCue.translatedText).trim()
    : "";

  let previewBottomText = previewSource;
  let previewTopText = "";

  if (contentMode === "translated") {
    previewBottomText = previewTarget || previewSource;
  } else if (contentMode === "source") {
    previewBottomText = previewSource;
  } else if (contentMode === "stacked-source-top") {
    previewBottomText = previewTarget
      ? `${previewSource}\n${previewTarget}`
      : previewSource;
  } else if (contentMode === "stacked-target-top") {
    previewBottomText = previewTarget
      ? `${previewTarget}\n${previewSource}`
      : previewSource;
  } else if (contentMode === "ass-dual") {
    previewBottomText = previewTarget || previewSource;
    previewTopText = previewTarget ? previewSource : "";
  }

  const buildExportOptions = (doc: SubtitleDocument): ExportOptions => {
    let bilingualMode: BilingualMode = "none";
    let useTranslated = false;

    if (contentMode === "translated") {
      useTranslated = true;
    } else if (
      contentMode === "stacked-source-top" ||
      contentMode === "stacked-target-top" ||
      contentMode === "ass-dual"
    ) {
      bilingualMode = contentMode;
      useTranslated = true;
    }

    return {
      format: effectiveFormat,
      fps: doc.fps ?? fps,
      useTranslated,
      bilingualMode,
      stripFormatting,
      lineEnding,
      includeBom,
      bidiMode: autoRtlMarks ? "auto-rtl-marks" : "none",
      ...(isAssFamily ? { assStylePreset } : {}),
    };
  };

  const handleDownloadActive = () => {
    const opts = buildExportOptions(activeDoc);
    const serialized = serializeSubtitle(activeDoc, opts);
    const suffix =
      contentMode === "source"
        ? ""
        : contentMode === "translated"
          ? ".translated"
          : ".bilingual";
    const fileName = replaceFileExtension(
      activeDoc.fileName,
      serialized.extension,
      suffix
    );
    triggerTextDownload(serialized.content, fileName, serialized.mimeType);
    onClose();
  };

  const handleDownloadAllZip = async () => {
    setIsZipping(true);
    try {
      const suffix =
        contentMode === "source"
          ? ""
          : contentMode === "translated"
            ? ".translated"
            : ".bilingual";
      const packed = allDocs.map((doc) => {
        const serialized = serializeSubtitle(doc, buildExportOptions(doc));
        return {
          fileName: replaceFileExtension(
            doc.fileName,
            serialized.extension,
            suffix
          ),
          content: serialized.content,
        };
      });
      await downloadFilesAsZip(packed, `subtitle-studio-${effectiveFormat}.zip`);
      onClose();
    } finally {
      setIsZipping(false);
    }
  };

  const hasIssues =
    qc.invalidTimingCount > 0 ||
    qc.missingTranslationCount > 0 ||
    qc.tagMismatchCount > 0 ||
    qc.highCpsCount > 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 dark:bg-black/75 p-4 backdrop-blur-sm"
    >
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-zinc-800 px-5 py-4">
          <div>
            <h2
              id="export-modal-title"
              className="text-sm font-semibold text-slate-900 dark:text-zinc-100"
            >
              Preflight Export & Style Preview
            </h2>
            <p className="mt-0.5 truncate text-xs text-slate-600 dark:text-zinc-400">
              {activeDoc.fileName}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-slate-600 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-900 hover:text-slate-950 dark:hover:text-zinc-100"
            aria-label="Close export modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {/* Preflight QC Verification Card */}
          <div
            className={
              hasIssues
                ? "rounded-xl border border-amber-300 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 p-3.5"
                : "rounded-xl border border-emerald-300/80 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 p-3.5"
            }
          >
            <div className="flex items-center gap-2 text-xs font-semibold">
              {hasIssues ? (
                <>
                  <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                  <span className="text-amber-900 dark:text-amber-200">
                    Preflight QC Review Recommended
                  </span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                  <span className="text-emerald-800 dark:text-emerald-200">
                    Preflight QC Clean — Ready to Export
                  </span>
                </>
              )}
            </div>
            <p className="mt-1.5 font-mono text-xs text-slate-700 dark:text-zinc-300">
              {qc.totalCues} cues · {qc.invalidTimingCount} invalid timings ·{" "}
              {qc.missingTranslationCount} missing translations ·{" "}
              {qc.tagMismatchCount} tag warnings · {qc.highCpsCount} high-CPS cues
            </p>
          </div>

          {/* Controls */}
          <div className="grid gap-3.5 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                Output Format
              </span>
              <select
                value={effectiveFormat}
                disabled={contentMode === "ass-dual"}
                onChange={(e) => setFormat(e.target.value as SubtitleFormat)}
                className="rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-900 px-3 py-2 text-xs font-medium text-slate-900 dark:text-zinc-100 disabled:opacity-60"
              >
                {OUTPUT_FORMATS.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label} — {f.desc}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                Content Mode
              </span>
              <select
                value={contentMode}
                onChange={(e) => setContentMode(e.target.value as ContentMode)}
                className="rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-900 px-3 py-2 text-xs font-medium text-slate-900 dark:text-zinc-100"
              >
                <option value="translated">Translated (Target)</option>
                <option value="source">Source Only</option>
                <option value="stacked-source-top">
                  Bilingual: Stacked Source Top
                </option>
                <option value="stacked-target-top">
                  Bilingual: Stacked Target Top
                </option>
                <option value="ass-dual">
                  Bilingual: Dual-Style ASS (.ass)
                </option>
              </select>
            </label>

            {isAssFamily && (
              <label className="flex flex-col gap-1.5 sm:col-span-2">
                <span className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                  ASS Style Preset ([V4+ Styles])
                </span>
                <select
                  value={assStylePreset}
                  onChange={(e) =>
                    setAssStylePreset(e.target.value as AssStylePreset)
                  }
                  className="rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-900 px-3 py-2 text-xs font-medium text-slate-900 dark:text-zinc-100"
                >
                  {ASS_PRESET_ORDER.map((presetId) => {
                    const p = ASS_STYLE_PRESETS[presetId];
                    return (
                      <option key={presetId} value={presetId}>
                        {p.label} — {p.description}
                      </option>
                    );
                  })}
                </select>
              </label>
            )}

            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                Line Endings
              </span>
              <select
                value={lineEnding === "\r\n" ? "crlf" : "lf"}
                onChange={(e) =>
                  setLineEnding(e.target.value === "crlf" ? "\r\n" : "\n")
                }
                className="rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-900 px-3 py-2 text-xs text-slate-900 dark:text-zinc-100"
              >
                <option value="lf">LF (\n)</option>
                <option value="crlf">CRLF (\r\n)</option>
              </select>
            </label>

            {effectiveFormat === "sub" && (
              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                  MicroDVD FPS
                </span>
                <select
                  value={String(fps)}
                  onChange={(e) => setFps(Number(e.target.value))}
                  className="rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-900 px-3 py-2 font-mono text-xs text-slate-900 dark:text-zinc-100"
                >
                  {[23.976, 24, 25, 29.97, 30].map((v) => (
                    <option key={v} value={v}>
                      {v} fps
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>

          <div className="flex flex-wrap gap-5 pt-1">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-800 dark:text-zinc-200">
              <input
                type="checkbox"
                checked={stripFormatting}
                onChange={(e) => setStripFormatting(e.target.checked)}
                className="h-4 w-4 accent-emerald-500"
              />
              <span>Strip HTML / ASS formatting</span>
            </label>
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-800 dark:text-zinc-200">
              <input
                type="checkbox"
                checked={includeBom}
                onChange={(e) => setIncludeBom(e.target.checked)}
                className="h-4 w-4 accent-emerald-500"
              />
              <span>Include UTF-8 BOM</span>
            </label>
            <label
              className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-800 dark:text-zinc-200"
              title="Prefixes mixed Arabic/Hebrew + Latin/digit lines with Unicode RLM (U+200F) so video players keep punctuation and numbers ordered cleanly"
            >
              <input
                type="checkbox"
                checked={autoRtlMarks}
                onChange={(e) => setAutoRtlMarks(e.target.checked)}
                className="h-4 w-4 accent-emerald-500"
              />
              <span>Auto RTL BiDi Marks (RLM)</span>
            </label>
          </div>

          {/* Live Text-Only Style Preview Box (zero video needed) */}
          <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900/50 p-3.5">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-slate-800 dark:text-zinc-200">
                  Live Frame Preview
                </span>
                <span className="rounded bg-slate-100 dark:bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-600 dark:text-zinc-400">
                  {isAssFamily ? presetDef.label : effectiveFormat.toUpperCase()}
                </span>
              </div>

              <div className="flex items-center gap-2">
                {/* Cue switcher */}
                {previewableCues.length > 0 && (
                  <div className="flex items-center gap-1 rounded-md border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-1 py-0.5">
                    <button
                      type="button"
                      onClick={() => setPreviewCueOffset((n) => n - 1)}
                      className="rounded p-0.5 text-slate-600 dark:text-zinc-400 hover:bg-slate-200/80 dark:hover:bg-zinc-800 hover:text-slate-950 dark:hover:text-zinc-100"
                      aria-label="Previous preview cue"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                    </button>
                    <span className="px-1 font-mono text-[10px] text-slate-700 dark:text-zinc-300">
                      Cue #{previewCue?.index ?? 1} ({safePreviewIndex + 1}/
                      {previewableCues.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => setPreviewCueOffset((n) => n + 1)}
                      className="rounded p-0.5 text-slate-600 dark:text-zinc-400 hover:bg-slate-200/80 dark:hover:bg-zinc-800 hover:text-slate-950 dark:hover:text-zinc-100"
                      aria-label="Next preview cue"
                    >
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}

                {/* Aspect ratio toggle */}
                <div className="inline-flex rounded-md border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-0.5">
                  <button
                    type="button"
                    onClick={() => setPreviewAspect("16:9")}
                    className={cn(
                      "inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-medium transition-colors",
                      previewAspect === "16:9"
                        ? "bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300"
                        : "text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200"
                    )}
                  >
                    <Monitor className="h-3 w-3" />
                    <span>16:9</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewAspect("9:16")}
                    className={cn(
                      "inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-medium transition-colors",
                      previewAspect === "9:16"
                        ? "bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300"
                        : "text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200"
                    )}
                  >
                    <Smartphone className="h-3 w-3" />
                    <span>9:16</span>
                  </button>
                </div>
              </div>
            </div>

            <div className="flex justify-center">
              <div
                className={cn(
                  "relative flex flex-col justify-between overflow-hidden rounded-lg border border-zinc-800 bg-gradient-to-b from-zinc-900 via-zinc-950 to-black p-4 shadow-inner transition-all",
                  previewAspect === "16:9"
                    ? "aspect-video w-full max-w-lg"
                    : "aspect-[9/16] w-52"
                )}
              >
                {/* Top secondary track (ass-dual mode) */}
                <div className="flex justify-center text-center">
                  {previewTopText && (
                    <span
                      dir="auto"
                      className={cn(
                        "inline-block whitespace-pre-wrap rounded px-2 py-0.5 text-center leading-snug [unicode-bidi:isolate]",
                        previewAspect === "9:16" ? "text-[11px]" : "text-xs",
                        presetDef.preview.bold && "font-bold",
                        presetDef.preview.opaqueBox && "bg-black/75"
                      )}
                      style={{
                        fontFamily: presetDef.preview.fontFamily,
                        color: presetDef.preview.secondaryColor,
                        textShadow: presetDef.preview.outlineShadow,
                      }}
                    >
                      {previewTopText}
                    </span>
                  )}
                </div>

                {/* Safe-area guide badge */}
                <div className="pointer-events-none select-none text-center font-mono text-[10px] text-zinc-700">
                  {previewAspect} safe-zone preview
                </div>

                {/* Bottom primary track */}
                <div className="flex justify-center text-center">
                  <span
                    dir="auto"
                    className={cn(
                      "inline-block whitespace-pre-wrap rounded px-2.5 py-1 text-center leading-snug [unicode-bidi:isolate]",
                      previewAspect === "9:16" ? "text-xs" : "text-sm",
                      presetDef.preview.bold && "font-bold",
                      presetDef.preview.opaqueBox && "bg-black/75"
                    )}
                    style={{
                      fontFamily: presetDef.preview.fontFamily,
                      color: presetDef.preview.primaryColor,
                      textShadow: presetDef.preview.outlineShadow,
                    }}
                  >
                    {previewBottomText}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900/50 px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200"
          >
            Cancel
          </button>

          <div className="flex flex-wrap items-center gap-2">
            {allDocs.length > 1 && (
              <button
                type="button"
                disabled={isZipping}
                onClick={() => void handleDownloadAllZip()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-800 px-3.5 py-2 text-xs font-medium text-slate-900 dark:text-zinc-100 hover:bg-slate-200 dark:hover:bg-zinc-700 disabled:opacity-50"
              >
                <Archive className="h-3.5 w-3.5" />
                <span>
                  {isZipping
                    ? "Packing..."
                    : `Download All Open Tabs (.zip) (${allDocs.length})`}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={handleDownloadActive}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 dark:bg-emerald-500 px-4 py-2 text-xs font-semibold text-white dark:text-zinc-950 hover:bg-emerald-500 dark:hover:bg-emerald-400"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Download Active File</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
