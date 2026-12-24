"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Languages,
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
  DEFAULT_ASS_SECONDARY_COLOR_HEX,
  DEFAULT_ASS_SECONDARY_SIZE_SCALE,
  cssHexToAssColor,
  isBilingualFormatSupported,
  serializeSubtitle,
} from "@/lib/subtitles/serializers";
import { analyzeDocumentQc } from "@/lib/subtitles/tools";
import type {
  AssBilingualLayout,
  AssStylePreset,
  BilingualLineOrder,
  ExportOptions,
  SubtitleDocument,
  SubtitleFormat,
} from "@/lib/subtitles/types";
import { stripSubtitleFormatting } from "@/lib/subtitles/utils";

type TrackMode = "translated" | "source" | "bilingual";

const ASS_PRESET_ORDER: AssStylePreset[] = [
  "default",
  "clean-netflix",
  "anime-fansub",
  "high-contrast-dual",
];

const SECONDARY_SCALE_OPTIONS = [0.7, 0.75, 0.8, 0.85, 0.9] as const;

const SECONDARY_COLOR_SWATCHES = [
  { hex: "#FFE082", label: "Warm Yellow" },
  { hex: "#BAE6FD", label: "Soft Sky" },
  { hex: "#F1F5F9", label: "Soft White" },
] as const;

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
  const [trackMode, setTrackMode] = useState<TrackMode>(() =>
    hasAnyTranslation ? "translated" : "source"
  );
  const [lineOrder, setLineOrder] = useState<BilingualLineOrder>("target-top");
  const [assBilingualLayout, setAssBilingualLayout] =
    useState<AssBilingualLayout>("stacked-bottom");
  const [secondarySizeScale, setSecondarySizeScale] = useState<number>(
    DEFAULT_ASS_SECONDARY_SIZE_SCALE
  );
  const [secondaryColorHex, setSecondaryColorHex] = useState<string>(
    DEFAULT_ASS_SECONDARY_COLOR_HEX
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

  const bilingualEligible = isBilingualFormatSupported(format);
  const isBilingualActive = trackMode === "bilingual" && bilingualEligible;

  const qc = useMemo(
    () =>
      activeDoc
        ? analyzeDocumentQc(activeDoc, {
            checkTarget: trackMode !== "source" && hasAnyTranslation,
          })
        : null,
    [activeDoc, trackMode, hasAnyTranslation]
  );

  const previewableCues = useMemo(() => {
    if (!activeDoc) return [];
    const nonEmpty = activeDoc.cues.filter(
      (c) =>
        c.plainText.trim().length > 0 ||
        (c.translatedText ?? "").trim().length > 0
    );
    return nonEmpty.length > 0 ? nonEmpty : activeDoc.cues;
  }, [activeDoc]);

  if (!open || !activeDoc || !qc) return null;

  const isAssFamily = format === "ass" || format === "ssa";
  const isAssBilingual = format === "ass" && isBilingualActive;
  const presetDef =
    ASS_STYLE_PRESETS[assStylePreset] ?? ASS_STYLE_PRESETS.default;
  const derivedSecondaryPx = Math.max(
    12,
    Math.round(presetDef.primaryFontSize * secondarySizeScale)
  );
  const secondaryAssBgr = cssHexToAssColor(secondaryColorHex);

  const handleFormatChange = (nextFormat: SubtitleFormat) => {
    setFormat(nextFormat);
    if (trackMode === "bilingual" && !isBilingualFormatSupported(nextFormat)) {
      setTrackMode(hasAnyTranslation ? "translated" : "source");
    }
  };

  const safePreviewIndex =
    previewableCues.length > 0
      ? ((previewCueOffset % previewableCues.length) + previewableCues.length) %
        previewableCues.length
      : 0;
  const previewCue = previewableCues[safePreviewIndex];

  const previewSource = previewCue
    ? stripSubtitleFormatting(previewCue.rawText).trim() || previewCue.plainText
    : "Sample subtitle line for preview.";
  const previewTargetRaw = previewCue?.translatedText
    ? stripSubtitleFormatting(previewCue.translatedText).trim()
    : "";
  const isUsingSampleTargetPreview = isBilingualActive && !previewTargetRaw;
  const previewTarget = previewTargetRaw || "[Sample translation preview]";
  const tracksAreIdentical =
    Boolean(previewTargetRaw) && previewTargetRaw === previewSource;

  const basePreviewPx = previewAspect === "9:16" ? 12 : 14;
  const secondaryPreviewPx = Math.max(
    9,
    Math.round(basePreviewPx * secondarySizeScale)
  );

  interface PreviewTrackItem {
    text: string;
    color: string;
    fontSizePx: number;
    role: "primary" | "secondary";
  }

  const primaryTrack: PreviewTrackItem = {
    text: previewTarget,
    color: presetDef.preview.primaryColor,
    fontSizePx: basePreviewPx,
    role: "primary",
  };
  const secondaryTrack: PreviewTrackItem = {
    text: previewSource,
    color: secondaryColorHex,
    fontSizePx: secondaryPreviewPx,
    role: "secondary",
  };

  let previewTopItems: PreviewTrackItem[] = [];
  let previewBottomItems: PreviewTrackItem[] = [];

  if (!isBilingualActive) {
    const singleText =
      trackMode === "source"
        ? previewSource
        : previewTargetRaw || previewSource;
    previewBottomItems = [
      {
        text: singleText,
        color: presetDef.preview.primaryColor,
        fontSizePx: basePreviewPx,
        role: "primary",
      },
    ];
  } else if (tracksAreIdentical) {
    previewBottomItems = [
      {
        text: previewSource,
        color: presetDef.preview.primaryColor,
        fontSizePx: basePreviewPx,
        role: "primary",
      },
    ];
  } else if (isAssBilingual) {
    const topItem = lineOrder === "target-top" ? primaryTrack : secondaryTrack;
    const bottomItem =
      lineOrder === "target-top" ? secondaryTrack : primaryTrack;

    if (assBilingualLayout === "split-top-bottom") {
      previewTopItems = [topItem];
      previewBottomItems = [bottomItem];
    } else {
      previewBottomItems = [topItem, bottomItem];
    }
  } else {
    // SRT / VTT stacked bilingual at bottom
    const stackedText =
      lineOrder === "target-top"
        ? `${previewTarget}\n${previewSource}`
        : `${previewSource}\n${previewTarget}`;
    previewBottomItems = [
      {
        text: stackedText,
        color: "#FFFFFF",
        fontSizePx: basePreviewPx,
        role: "primary",
      },
    ];
  }

  const buildExportOptions = (doc: SubtitleDocument): ExportOptions => {
    if (isBilingualActive) {
      return {
        format,
        fps: doc.fps ?? fps,
        useTranslated: true,
        bilingualMode:
          format === "ass"
            ? "ass-dual"
            : lineOrder === "source-top"
              ? "stacked-source-top"
              : "stacked-target-top",
        bilingual: {
          enabled: true,
          lineOrder,
          ...(format === "ass"
            ? {
                ass: {
                  layout: assBilingualLayout,
                  secondarySizeScale,
                  secondaryColorHex,
                },
              }
            : {}),
        },
        stripFormatting,
        lineEnding,
        includeBom,
        bidiMode: autoRtlMarks ? "auto-rtl-marks" : "none",
        ...(isAssFamily ? { assStylePreset } : {}),
      };
    }

    return {
      format,
      fps: doc.fps ?? fps,
      useTranslated: trackMode === "translated",
      bilingualMode: "none",
      stripFormatting,
      lineEnding,
      includeBom,
      bidiMode: autoRtlMarks ? "auto-rtl-marks" : "none",
      ...(isAssFamily ? { assStylePreset } : {}),
    };
  };

  const fileSuffix = isBilingualActive
    ? ".bilingual"
    : trackMode === "translated"
      ? ".translated"
      : "";

  const handleDownloadActive = () => {
    const opts = buildExportOptions(activeDoc);
    const serialized = serializeSubtitle(activeDoc, opts);
    const fileName = replaceFileExtension(
      activeDoc.fileName,
      serialized.extension,
      fileSuffix
    );
    triggerTextDownload(serialized.content, fileName, serialized.mimeType);
    onClose();
  };

  const handleDownloadAllZip = async () => {
    setIsZipping(true);
    try {
      const packed = allDocs.map((doc) => {
        const serialized = serializeSubtitle(doc, buildExportOptions(doc));
        return {
          fileName: replaceFileExtension(
            doc.fileName,
            serialized.extension,
            fileSuffix
          ),
          content: serialized.content,
        };
      });
      await downloadFilesAsZip(packed, `subtitle-studio-${format}.zip`);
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

  const previewFileName = replaceFileExtension(
    activeDoc.fileName,
    format,
    fileSuffix
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-3 backdrop-blur-sm sm:p-4 dark:bg-black/75"
    >
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-zinc-950">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-zinc-800">
          <div className="min-w-0">
            <h2
              id="export-modal-title"
              className="text-sm font-semibold text-slate-900 dark:text-zinc-100"
            >
              Preflight Export & Style Preview
            </h2>
            <p className="mt-0.5 truncate font-mono text-[11px] text-slate-600 dark:text-zinc-400">
              {previewFileName}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-950 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-zinc-100"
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
                ? "rounded-xl border border-amber-300 bg-amber-50 p-3.5 dark:border-amber-500/30 dark:bg-amber-500/10"
                : "rounded-xl border border-emerald-300/80 bg-emerald-50 p-3.5 dark:border-emerald-500/30 dark:bg-emerald-500/10"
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

          {/* Primary Controls */}
          <div className="grid gap-3.5 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                Output Format
              </span>
              <select
                value={format}
                onChange={(e) =>
                  handleFormatChange(e.target.value as SubtitleFormat)
                }
                className="rounded-lg border border-slate-300 bg-slate-100 px-3 py-2 text-xs font-medium text-slate-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
              >
                {OUTPUT_FORMATS.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label} — {f.desc}
                  </option>
                ))}
              </select>
            </label>

            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                Track Mode
              </span>
              <div
                role="radiogroup"
                aria-label="Track Mode"
                className="grid grid-cols-3 gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1 dark:border-zinc-800 dark:bg-zinc-900"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={trackMode === "translated"}
                  onClick={() => setTrackMode("translated")}
                  className={cn(
                    "rounded-md px-2 py-1.5 text-[11px] font-medium transition-colors",
                    trackMode === "translated"
                      ? "bg-white text-slate-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100"
                      : "text-slate-600 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-200"
                  )}
                >
                  Target
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={trackMode === "source"}
                  onClick={() => setTrackMode("source")}
                  className={cn(
                    "rounded-md px-2 py-1.5 text-[11px] font-medium transition-colors",
                    trackMode === "source"
                      ? "bg-white text-slate-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100"
                      : "text-slate-600 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-200"
                  )}
                >
                  Source
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={isBilingualActive}
                  disabled={!bilingualEligible}
                  title={
                    bilingualEligible
                      ? "Export both translated and original tracks together"
                      : "Available for SRT, VTT, and ASS"
                  }
                  onClick={() => {
                    if (bilingualEligible) setTrackMode("bilingual");
                  }}
                  className={cn(
                    "inline-flex items-center justify-center gap-1 rounded-md px-2 py-1.5 text-[11px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45",
                    isBilingualActive
                      ? "bg-sky-600 text-white shadow-xs dark:bg-sky-500 dark:text-zinc-950"
                      : "text-slate-600 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-200"
                  )}
                >
                  <Languages className="h-3 w-3 shrink-0" />
                  <span>Bilingual</span>
                </button>
              </div>
              {!bilingualEligible && (
                <p
                  data-bilingual-hint="true"
                  className="text-[11px] text-slate-500 dark:text-zinc-400"
                >
                  Bilingual export is available for SRT, VTT, and ASS.
                </p>
              )}
            </div>

            {/* Bilingual Settings Panel */}
            {isBilingualActive && (
              <div
                data-bilingual-panel="true"
                className="space-y-3 rounded-xl border border-sky-200 bg-sky-50/60 p-3.5 sm:col-span-2 dark:border-sky-500/25 dark:bg-sky-500/5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-sky-900 dark:text-sky-200">
                    <Languages className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                    <span>
                      Bilingual / Dual-Language ({format.toUpperCase()})
                    </span>
                  </div>
                  <span className="font-mono text-[10px] text-sky-700 dark:text-sky-300/80">
                    {format === "ass"
                      ? "Dual [V4+ Styles]"
                      : "Stacked inside each cue"}
                  </span>
                </div>

                {/* Line Order */}
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="flex flex-col gap-1.5">
                    <span className="text-[11px] font-medium text-slate-700 dark:text-zinc-300">
                      Line Order
                    </span>
                    <div
                      role="radiogroup"
                      aria-label="Bilingual Line Order"
                      className="grid grid-cols-2 gap-1 rounded-lg border border-slate-200 bg-white p-1 dark:border-zinc-800 dark:bg-zinc-900"
                    >
                      <button
                        type="button"
                        role="radio"
                        aria-checked={lineOrder === "target-top"}
                        onClick={() => setLineOrder("target-top")}
                        className={cn(
                          "rounded-md px-2 py-1.5 text-[11px] font-medium transition-colors",
                          lineOrder === "target-top"
                            ? "bg-sky-600 text-white dark:bg-sky-500 dark:text-zinc-950"
                            : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                        )}
                      >
                        Translation on top
                      </button>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={lineOrder === "source-top"}
                        onClick={() => setLineOrder("source-top")}
                        className={cn(
                          "rounded-md px-2 py-1.5 text-[11px] font-medium transition-colors",
                          lineOrder === "source-top"
                            ? "bg-sky-600 text-white dark:bg-sky-500 dark:text-zinc-950"
                            : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                        )}
                      >
                        Original on top
                      </button>
                    </div>
                  </div>

                  {/* ASS Bilingual Layout */}
                  {isAssBilingual && (
                    <div className="flex flex-col gap-1.5">
                      <span className="text-[11px] font-medium text-slate-700 dark:text-zinc-300">
                        ASS Placement
                      </span>
                      <div
                        role="radiogroup"
                        aria-label="ASS Bilingual Layout"
                        className="grid grid-cols-2 gap-1 rounded-lg border border-slate-200 bg-white p-1 dark:border-zinc-800 dark:bg-zinc-900"
                      >
                        <button
                          type="button"
                          role="radio"
                          aria-checked={assBilingualLayout === "stacked-bottom"}
                          onClick={() => setAssBilingualLayout("stacked-bottom")}
                          className={cn(
                            "rounded-md px-2 py-1.5 text-[11px] font-medium transition-colors",
                            assBilingualLayout === "stacked-bottom"
                              ? "bg-sky-600 text-white dark:bg-sky-500 dark:text-zinc-950"
                              : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                          )}
                        >
                          Stacked Bottom
                        </button>
                        <button
                          type="button"
                          role="radio"
                          aria-checked={
                            assBilingualLayout === "split-top-bottom"
                          }
                          onClick={() =>
                            setAssBilingualLayout("split-top-bottom")
                          }
                          className={cn(
                            "rounded-md px-2 py-1.5 text-[11px] font-medium transition-colors",
                            assBilingualLayout === "split-top-bottom"
                              ? "bg-sky-600 text-white dark:bg-sky-500 dark:text-zinc-950"
                              : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                          )}
                        >
                          Split Top &amp; Bottom
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* ASS Secondary Style Controls */}
                {isAssBilingual && (
                  <div className="grid gap-3 border-t border-sky-200/80 pt-3 sm:grid-cols-2 dark:border-sky-500/20">
                    <div className="flex flex-col gap-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="ass-secondary-color"
                          className="text-[11px] font-medium text-slate-700 dark:text-zinc-300"
                        >
                          Secondary Color
                        </label>
                        <span className="font-mono text-[10px] text-slate-500 dark:text-zinc-400">
                          {secondaryColorHex.toUpperCase()} · {secondaryAssBgr}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          id="ass-secondary-color"
                          type="color"
                          aria-label="Secondary track color"
                          value={secondaryColorHex}
                          onChange={(e) => setSecondaryColorHex(e.target.value)}
                          className="h-8 w-10 cursor-pointer rounded border border-slate-300 bg-white p-0.5 dark:border-zinc-700 dark:bg-zinc-900"
                        />
                        <div className="flex items-center gap-1.5">
                          {SECONDARY_COLOR_SWATCHES.map((swatch) => (
                            <button
                              key={swatch.hex}
                              type="button"
                              onClick={() => setSecondaryColorHex(swatch.hex)}
                              title={`${swatch.label} (${swatch.hex})`}
                              aria-label={`Set secondary color to ${swatch.label}`}
                              className={cn(
                                "inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[10px] font-medium transition-colors",
                                secondaryColorHex.toUpperCase() ===
                                  swatch.hex.toUpperCase()
                                  ? "border-sky-500 bg-white text-slate-900 dark:border-sky-400 dark:bg-zinc-900 dark:text-zinc-100"
                                  : "border-slate-200 bg-white/80 text-slate-600 hover:border-slate-300 dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-400 dark:hover:border-zinc-700"
                              )}
                            >
                              <span
                                className="h-2.5 w-2.5 rounded-full border border-slate-400/60"
                                style={{ backgroundColor: swatch.hex }}
                              />
                              <span>{swatch.label.split(" ")[1]}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    <label className="flex flex-col gap-1.5">
                      <span className="text-[11px] font-medium text-slate-700 dark:text-zinc-300">
                        Secondary Size Scale
                      </span>
                      <select
                        aria-label="Secondary font size scale"
                        value={String(secondarySizeScale)}
                        onChange={(e) =>
                          setSecondarySizeScale(Number(e.target.value))
                        }
                        className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                      >
                        {SECONDARY_SCALE_OPTIONS.map((scale) => {
                          const pct = Math.round(scale * 100);
                          const px = Math.max(
                            12,
                            Math.round(presetDef.primaryFontSize * scale)
                          );
                          return (
                            <option key={scale} value={scale}>
                              {pct}% ({px}px)
                              {scale === DEFAULT_ASS_SECONDARY_SIZE_SCALE
                                ? " — Default"
                                : ""}
                            </option>
                          );
                        })}
                      </select>
                    </label>
                  </div>
                )}
              </div>
            )}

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
                  className="rounded-lg border border-slate-300 bg-slate-100 px-3 py-2 text-xs font-medium text-slate-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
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
                className="rounded-lg border border-slate-300 bg-slate-100 px-3 py-2 text-xs text-slate-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
              >
                <option value="lf">LF (\n)</option>
                <option value="crlf">CRLF (\r\n)</option>
              </select>
            </label>

            {format === "sub" && (
              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                  MicroDVD FPS
                </span>
                <select
                  value={String(fps)}
                  onChange={(e) => setFps(Number(e.target.value))}
                  className="rounded-lg border border-slate-300 bg-slate-100 px-3 py-2 font-mono text-xs text-slate-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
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
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-zinc-800 dark:bg-zinc-900/50">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-slate-800 dark:text-zinc-200">
                  Live Frame Preview
                </span>
                <span className="rounded bg-slate-200/80 px-1.5 py-0.5 font-mono text-[10px] text-slate-700 dark:bg-zinc-800 dark:text-zinc-400">
                  {isAssFamily ? presetDef.label : format.toUpperCase()}
                  {isAssBilingual
                    ? ` · ${assBilingualLayout === "stacked-bottom" ? "Stacked Bottom" : "Split Top/Bottom"} (${presetDef.primaryFontSize}/${derivedSecondaryPx}px)`
                    : isBilingualActive
                      ? ` · Bilingual`
                      : ""}
                </span>
                {isUsingSampleTargetPreview && (
                  <span className="rounded bg-amber-100 px-1.5 py-0.5 font-mono text-[10px] text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">
                    Sample target preview
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                {/* Cue switcher */}
                {previewableCues.length > 0 && (
                  <div className="flex items-center gap-1 rounded-md border border-slate-200 bg-white px-1 py-0.5 dark:border-zinc-800 dark:bg-zinc-950">
                    <button
                      type="button"
                      onClick={() => setPreviewCueOffset((n) => n - 1)}
                      className="rounded p-0.5 text-slate-600 hover:bg-slate-200/80 hover:text-slate-950 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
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
                      className="rounded p-0.5 text-slate-600 hover:bg-slate-200/80 hover:text-slate-950 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                      aria-label="Next preview cue"
                    >
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}

                {/* Aspect ratio toggle */}
                <div className="inline-flex rounded-md border border-slate-200 bg-white p-0.5 dark:border-zinc-800 dark:bg-zinc-950">
                  <button
                    type="button"
                    onClick={() => setPreviewAspect("16:9")}
                    className={cn(
                      "inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-medium transition-colors",
                      previewAspect === "16:9"
                        ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300"
                        : "text-slate-600 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-200"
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
                        ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300"
                        : "text-slate-600 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-200"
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
                data-live-preview-frame="true"
                className={cn(
                  "relative flex flex-col justify-between overflow-hidden rounded-lg border border-zinc-800 bg-gradient-to-b from-zinc-900 via-zinc-950 to-black p-4 shadow-inner transition-all",
                  previewAspect === "16:9"
                    ? "aspect-video w-full max-w-lg"
                    : "aspect-[9/16] w-52"
                )}
              >
                {/* Top safe-zone slot (Alignment=8 in Split Top & Bottom) */}
                <div
                  data-preview-slot="top"
                  className="flex flex-col items-center gap-1 text-center"
                >
                  {previewTopItems.map((item, idx) => (
                    <span
                      key={`top-${idx}`}
                      dir="auto"
                      data-preview-role={item.role}
                      className={cn(
                        "inline-block whitespace-pre-wrap rounded px-2 py-0.5 text-center leading-snug [unicode-bidi:isolate]",
                        presetDef.preview.bold && "font-bold",
                        presetDef.preview.opaqueBox && "bg-black/75"
                      )}
                      style={{
                        fontFamily: presetDef.preview.fontFamily,
                        color: item.color,
                        fontSize: `${item.fontSizePx}px`,
                        textShadow: presetDef.preview.outlineShadow,
                      }}
                    >
                      {item.text}
                    </span>
                  ))}
                </div>

                {/* Safe-area guide badge */}
                <div className="pointer-events-none select-none text-center font-mono text-[10px] text-zinc-700">
                  {previewAspect} safe-zone preview
                </div>

                {/* Bottom safe-zone slot (Alignment=2 single or stacked dual-language) */}
                <div
                  data-preview-slot="bottom"
                  className="flex flex-col items-center gap-1 text-center"
                >
                  {previewBottomItems.map((item, idx) => (
                    <span
                      key={`bottom-${idx}`}
                      dir="auto"
                      data-preview-role={item.role}
                      className={cn(
                        "inline-block whitespace-pre-wrap rounded px-2.5 py-0.5 text-center leading-snug [unicode-bidi:isolate]",
                        presetDef.preview.bold && "font-bold",
                        presetDef.preview.opaqueBox && "bg-black/75"
                      )}
                      style={{
                        fontFamily: presetDef.preview.fontFamily,
                        color: item.color,
                        fontSize: `${item.fontSizePx}px`,
                        textShadow: presetDef.preview.outlineShadow,
                      }}
                    >
                      {item.text}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3.5 dark:border-zinc-800 dark:bg-zinc-900/50">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-200"
          >
            Cancel
          </button>

          <div className="flex flex-wrap items-center gap-2">
            {allDocs.length > 1 && (
              <button
                type="button"
                disabled={isZipping}
                onClick={() => void handleDownloadAllZip()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-100 px-3.5 py-2 text-xs font-medium text-slate-900 hover:bg-slate-200 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100 dark:hover:bg-zinc-700"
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
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 dark:bg-emerald-500 dark:text-zinc-950 dark:hover:bg-emerald-400"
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
