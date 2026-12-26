import { useMemo, useState } from "react";
import {
  isBilingualFormatSupported,
  serializeSubtitle,
  stripSubtitleFormatting,
  type AssStylePreset,
  type BilingualLineOrder,
  type SubtitleCue,
  type SubtitleDocument,
  type SubtitleFormat,
} from "@subtitle-studio/core/subtitles";
import { Check, Copy, Download, FileCode2, X } from "lucide-react";
import { saveSubtitleFile } from "../lib/native";

export interface NativeExportModalProps {
  open: boolean;
  doc: SubtitleDocument;
  activeCue?: SubtitleCue;
  onClose: () => void;
  onExportSaved?: (filePath?: string, fileName?: string) => void;
}

const EXPORT_FORMATS: readonly SubtitleFormat[] = [
  "srt",
  "vtt",
  "ass",
  "sbv",
  "ttml",
  "lrc",
  "txt",
  "json",
];

export function NativeExportModal({
  open,
  doc,
  activeCue,
  onClose,
  onExportSaved,
}: NativeExportModalProps) {
  const [format, setFormat] = useState<SubtitleFormat>("ass");
  const [useTranslated, setUseTranslated] = useState(true);
  const [bilingualEnabled, setBilingualEnabled] = useState(true);
  const [bilingualOrder, setBilingualOrder] =
    useState<BilingualLineOrder>("target-top");
  const [assPreset, setAssPreset] = useState<AssStylePreset>("clean-netflix");
  const [secondaryColorHex, setSecondaryColorHex] = useState("#E2E8F0");
  const [secondarySizeScale, setSecondarySizeScale] = useState(0.78);
  const [previewAspect, setPreviewAspect] = useState<"16:9" | "9:16">("16:9");
  const [copied, setCopied] = useState(false);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);

  const supportsBilingual = isBilingualFormatSupported(format);
  const effectiveBilingual = bilingualEnabled && supportsBilingual;

  const serialized = useMemo(
    () =>
      serializeSubtitle(doc, {
        format,
        useTranslated,
        bilingual: effectiveBilingual
          ? {
              enabled: true,
              lineOrder: bilingualOrder,
              ass: {
                secondaryColorHex,
                secondarySizeScale,
              },
            }
          : undefined,
        assStylePreset: assPreset,
        includeBom: false,
        lineEnding: "\n",
      }),
    [
      doc,
      format,
      useTranslated,
      effectiveBilingual,
      bilingualOrder,
      secondaryColorHex,
      secondarySizeScale,
      assPreset,
    ]
  );

  if (!open) return null;

  const baseName = doc.fileName.replace(/\.[^.]+$/, "");
  const suggestedName = `${baseName}${effectiveBilingual ? ".bilingual" : useTranslated ? ".translated" : ""}.${serialized.extension}`;

  const previewCue = activeCue ?? doc.cues[0];
  const srcLine = previewCue ? stripSubtitleFormatting(previewCue.rawText) : "";
  const trgLine = previewCue
    ? stripSubtitleFormatting(previewCue.translatedText || previewCue.rawText)
    : "";

  const handleExportFile = async () => {
    setSaveNotice(null);
    const result = await saveSubtitleFile({
      defaultName: suggestedName,
      content: serialized.content,
      forceSaveAs: true,
    });
    if (result.saved) {
      setSaveNotice(`Saved ${result.fileName ?? suggestedName}`);
      onExportSaved?.(result.filePath, result.fileName);
    } else if (result.error) {
      setSaveNotice(result.error);
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(serialized.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setSaveNotice("Clipboard copy failed in this environment.");
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Export Subtitles"
      data-air-video-controls=""
      data-gesture-ignore="true"
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/70 p-0 backdrop-blur-xs sm:items-center sm:p-4"
    >
      <div className="flex max-h-[92dvh] w-full max-w-4xl flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white shadow-2xl sm:max-h-[90dvh] sm:rounded-2xl dark:border-slate-700 dark:bg-[#131C31]">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <div className="flex min-w-0 items-center gap-2">
            <FileCode2 className="h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400" />
            <h2 className="truncate text-sm font-semibold text-slate-900 dark:text-white">
              Export Subtitles ({suggestedName})
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close export modal"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="safe-area-modal-body grid flex-1 grid-cols-1 gap-4 overflow-y-auto overscroll-contain p-5 lg:grid-cols-12">
          {/* Controls */}
          <div className="space-y-4 lg:col-span-5">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Output Format
              </label>
              <div className="grid grid-cols-4 gap-1.5">
                {EXPORT_FORMATS.map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => setFormat(fmt)}
                    className={`rounded-lg border px-2 py-1.5 text-xs font-semibold uppercase transition ${
                      format === fmt
                        ? "border-sky-500 bg-sky-500/15 text-sky-700 dark:text-sky-300"
                        : "border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-[#090D16] dark:text-slate-300"
                    }`}
                  >
                    {fmt}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-[#090D16]">
              <label className="flex items-center justify-between text-xs font-medium text-slate-800 dark:text-slate-200">
                <span>Bilingual / Dual-Language</span>
                <input
                  type="checkbox"
                  disabled={!supportsBilingual}
                  checked={effectiveBilingual}
                  onChange={(e) => setBilingualEnabled(e.target.checked)}
                  className="h-4 w-4 accent-sky-600"
                />
              </label>
              {!supportsBilingual && (
                <p className="text-[11px] text-slate-500">
                  Bilingual export is supported for SRT, VTT, and ASS.
                </p>
              )}

              {!effectiveBilingual && (
                <label className="flex items-center justify-between text-xs text-slate-700 dark:text-slate-300">
                  <span>Use translated track</span>
                  <input
                    type="checkbox"
                    checked={useTranslated}
                    onChange={(e) => setUseTranslated(e.target.checked)}
                  />
                </label>
              )}

              {effectiveBilingual && (
                <div className="space-y-2 pt-1">
                  <div className="flex gap-1.5">
                    {(["target-top", "source-top"] as const).map((order) => (
                      <button
                        key={order}
                        type="button"
                        onClick={() => setBilingualOrder(order)}
                        className={`flex-1 rounded-lg border px-2 py-1 text-[11px] font-medium ${
                          bilingualOrder === order
                            ? "border-sky-500 bg-sky-500/15 text-sky-700 dark:text-sky-300"
                            : "border-slate-300 text-slate-600 dark:border-slate-700 dark:text-slate-400"
                        }`}
                      >
                        {order === "target-top"
                          ? "Translation Top"
                          : "Source Top"}
                      </button>
                    ))}
                  </div>

                  {format === "ass" && (
                    <div className="space-y-2 pt-1">
                      <label className="block text-[11px] text-slate-600 dark:text-slate-400">
                        ASS Style Preset
                        <select
                          value={assPreset}
                          onChange={(e) =>
                            setAssPreset(e.target.value as AssStylePreset)
                          }
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 dark:border-slate-700 dark:bg-[#131C31] dark:text-white"
                        >
                          <option value="clean-netflix">Clean Netflix</option>
                          <option value="anime-fansub">Anime Fansub</option>
                          <option value="high-contrast-dual">
                            High Contrast Dual
                          </option>
                          <option value="default">Default</option>
                        </select>
                      </label>

                      <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-400">
                        <span>Secondary Color</span>
                        <input
                          type="color"
                          value={secondaryColorHex}
                          onChange={(e) => setSecondaryColorHex(e.target.value)}
                          className="h-6 w-10 cursor-pointer rounded border border-slate-300 bg-transparent"
                        />
                      </div>

                      <label className="block text-[11px] text-slate-600 dark:text-slate-400">
                        Secondary Scale ({Math.round(secondarySizeScale * 100)}%)
                        <input
                          type="range"
                          min={0.6}
                          max={1}
                          step={0.02}
                          value={secondarySizeScale}
                          onChange={(e) =>
                            setSecondarySizeScale(Number(e.target.value))
                          }
                          className="mt-1 w-full accent-sky-600"
                        />
                      </label>
                    </div>
                  )}
                </div>
              )}
            </div>

            {saveNotice && (
              <p className="rounded-xl border border-sky-500/30 bg-sky-500/10 p-2.5 text-xs text-sky-800 dark:text-sky-200">
                {saveNotice}
              </p>
            )}

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => void handleExportFile()}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-500"
              >
                <Download className="h-4 w-4" />
                Save / Export File
              </button>
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-[#090D16] dark:text-slate-200"
              >
                {copied ? (
                  <Check className="h-4 w-4 text-emerald-500" />
                ) : (
                  <Copy className="h-4 w-4" />
                )}
                {copied ? "Copied" : "Copy"}
              </button>
            </div>
          </div>

          {/* Live Frame Preview + Output Text */}
          <div className="space-y-3 lg:col-span-7">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Live Frame Preview
              </span>
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-[#090D16]">
                {(["16:9", "9:16"] as const).map((ratio) => (
                  <button
                    key={ratio}
                    type="button"
                    onClick={() => setPreviewAspect(ratio)}
                    className={`rounded-md px-2 py-0.5 text-[11px] font-medium ${
                      previewAspect === ratio
                        ? "bg-white text-sky-700 dark:bg-[#131C31] dark:text-sky-300"
                        : "text-slate-500"
                    }`}
                  >
                    {ratio}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex justify-center rounded-xl bg-slate-950 p-3">
              <div
                className={`relative flex flex-col justify-end rounded-lg bg-gradient-to-br from-slate-900 via-[#0E172A] to-[#090D16] p-3 text-center ${
                  previewAspect === "16:9"
                    ? "aspect-video w-full"
                    : "aspect-[9/16] w-44"
                }`}
              >
                <div className="mx-auto inline-flex max-w-full flex-col gap-0.5 rounded-lg bg-black/75 px-3 py-1.5">
                  {effectiveBilingual ? (
                    <>
                      <p className="text-xs font-semibold text-white">
                        {bilingualOrder === "target-top" ? trgLine : srcLine}
                      </p>
                      <p
                        className="text-[11px]"
                        style={{
                          color: format === "ass" ? secondaryColorHex : "#BAE6FD",
                          fontSize: `${Math.round(12 * secondarySizeScale)}px`,
                        }}
                      >
                        {bilingualOrder === "target-top" ? srcLine : trgLine}
                      </p>
                    </>
                  ) : (
                    <p className="text-xs font-semibold text-white">
                      {useTranslated ? trgLine : srcLine}
                    </p>
                  )}
                </div>
              </div>
            </div>

            <pre className="max-h-56 overflow-auto rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] leading-relaxed text-slate-800 dark:border-slate-800 dark:bg-[#090D16] dark:text-slate-100">
              <code>{serialized.content}</code>
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
