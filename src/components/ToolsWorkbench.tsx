"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  Download,
  Eraser,
  Layers,
  Scissors,
  Wand2,
} from "lucide-react";
import { Dropzone } from "@/components/Dropzone";
import { cn } from "@/lib/cn";
import {
  downloadFilesAsZip,
  replaceFileExtension,
  triggerTextDownload,
} from "@/lib/download";
import { parseSubtitleBytes } from "@/lib/subtitles/parsers";
import { serializeSubtitle } from "@/lib/subtitles/serializers";
import {
  autoRepair,
  balanceDocumentLines,
  cleanSdh,
  convertFps,
  mergeDocuments,
  mergeDualSubtitles,
  shiftTimings,
  splitDocument,
  stripDocumentFormatting,
  twoPointSync,
} from "@/lib/subtitles/tools";
import type { SubtitleDocument, SubtitleFormat } from "@/lib/subtitles/types";
import {
  formatSrtTimestamp,
  parseClockTimestamp,
} from "@/lib/subtitles/utils";
import { useStudioStore, type RawSubtitleFileInput } from "@/store";

type ToolTab = "sync" | "repair" | "clean" | "dual";

const FPS_OPTIONS = [23.976, 24, 25, 29.97, 30] as const;

function parseTimeInput(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^-?\d+$/.test(trimmed)) {
    return Number.parseInt(trimmed, 10);
  }
  return parseClockTimestamp(trimmed);
}

function downloadDoc(
  doc: SubtitleDocument,
  formatOverride?: SubtitleFormat,
  bilingualMode?: "none" | "stacked-source-top" | "stacked-target-top" | "ass-dual",
  suffix = ""
) {
  const format = formatOverride ?? doc.sourceFormat;
  const serialized = serializeSubtitle(doc, {
    format,
    fps: doc.fps,
    bilingualMode,
  });
  const fileName = replaceFileExtension(
    doc.fileName,
    serialized.extension,
    suffix
  );
  triggerTextDownload(serialized.content, fileName, serialized.mimeType);
}

export function ToolsWorkbench() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const tabParam = searchParams.get("tab");
  const initialTab: ToolTab =
    tabParam === "repair" || tabParam === "clean" || tabParam === "dual"
      ? tabParam
      : "sync";

  const [activeTab, setActiveTab] = useState<ToolTab>(initialTab);
  const [notice, setNotice] = useState<string | null>(null);

  const documentsMap = useStudioStore((s) => s.documents);
  const activeDocId = useStudioStore((s) => s.activeDocId);
  const addDocuments = useStudioStore((s) => s.addDocuments);
  const addParsedDocument = useStudioStore((s) => s.addParsedDocument);
  const setActiveDoc = useStudioStore((s) => s.setActiveDoc);
  const updateDoc = useStudioStore((s) => s.updateDoc);

  const documents = useMemo(
    () => Object.values(documentsMap),
    [documentsMap]
  );
  const activeDoc =
    (activeDocId ? documentsMap[activeDocId] : undefined) ?? documents[0] ?? null;

  // --- Tab 1: Sync State ---
  const [shiftMs, setShiftMs] = useState<number>(500);
  const [fromFps, setFromFps] = useState<number>(23.976);
  const [toFps, setToFps] = useState<number>(25);
  const [p1Current, setP1Current] = useState<string>("00:00:01,000");
  const [p1Target, setP1Target] = useState<string>("00:00:01,500");
  const [p2Current, setP2Current] = useState<string>("00:45:00,000");
  const [p2Target, setP2Target] = useState<string>("00:45:03,000");
  const [splitTimeStr, setSplitTimeStr] = useState<string>("00:30:00,000");
  const [resetPart2ToZero, setResetPart2ToZero] = useState<boolean>(true);
  const [mergePart2Doc, setMergePart2Doc] = useState<SubtitleDocument | null>(null);
  const [mergeOffsetMs, setMergeOffsetMs] = useState<number>(0);

  // --- Tab 2: Repair & Balance State ---
  const [minGapMs, setMinGapMs] = useState<number>(40);
  const [minDurationMs, setMinDurationMs] = useState<number>(1000);
  const [removeEmpty, setRemoveEmpty] = useState<boolean>(true);
  const [dedupeExact, setDedupeExact] = useState<boolean>(true);
  const [maxCharsPerLine, setMaxCharsPerLine] = useState<number>(42);

  // --- Tab 3: SDH & Tag Cleaner State ---
  const [removeBrackets, setRemoveBrackets] = useState<boolean>(true);
  const [removeParens, setRemoveParens] = useState<boolean>(true);
  const [removeMusic, setRemoveMusic] = useState<boolean>(true);
  const [removeSpeakerLabels, setRemoveSpeakerLabels] = useState<boolean>(true);
  const [dropEmptyCues, setDropEmptyCues] = useState<boolean>(true);
  const [stripTags, setStripTags] = useState<boolean>(false);

  // --- Tab 4: Dual Merger State ---
  const [dualPrimaryOverride, setDualPrimaryOverride] =
    useState<SubtitleDocument | null>(null);
  const [dualSecondaryDoc, setDualSecondaryDoc] =
    useState<SubtitleDocument | null>(null);
  const [dualToleranceMs, setDualToleranceMs] = useState<number>(500);

  const dualPrimaryDoc = dualPrimaryOverride ?? activeDoc;

  const flashNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => {
      setNotice((curr) => (curr === msg ? null : curr));
    }, 3500);
  };

  // Live previews
  const shiftPreviewDoc = useMemo(
    () => (activeDoc ? shiftTimings(activeDoc, shiftMs) : null),
    [activeDoc, shiftMs]
  );

  const fpsPreviewDoc = useMemo(
    () => (activeDoc ? convertFps(activeDoc, fromFps, toFps) : null),
    [activeDoc, fromFps, toFps]
  );

  const twoPointResult = useMemo(() => {
    if (!activeDoc) return { doc: null, error: null };
    const c1 = parseTimeInput(p1Current);
    const t1 = parseTimeInput(p1Target);
    const c2 = parseTimeInput(p2Current);
    const t2 = parseTimeInput(p2Target);
    if (c1 === null || t1 === null || c2 === null || t2 === null) {
      return { doc: null, error: "Enter valid HH:MM:SS,mmm timestamps or ms values." };
    }
    if (c1 === c2) {
      return { doc: null, error: "Anchor 1 and Anchor 2 current times must differ." };
    }
    return {
      doc: twoPointSync(
        activeDoc,
        { currentMs: c1, targetMs: t1 },
        { currentMs: c2, targetMs: t2 }
      ),
      error: null,
    };
  }, [activeDoc, p1Current, p1Target, p2Current, p2Target]);

  const repairPreview = useMemo(
    () =>
      activeDoc
        ? autoRepair(activeDoc, {
            minGapMs,
            minDurationMs,
            removeEmpty,
            dedupeExact,
          })
        : null,
    [activeDoc, minGapMs, minDurationMs, removeEmpty, dedupeExact]
  );

  const balancePreview = useMemo(() => {
    if (!activeDoc) return null;
    const balanced = balanceDocumentLines(activeDoc, maxCharsPerLine, "source");
    const changed = activeDoc.cues
      .map((before, i) => ({ before, after: balanced.cues[i] }))
      .filter(({ before, after }) => after && before.rawText !== after.rawText);
    return { doc: balanced, changed };
  }, [activeDoc, maxCharsPerLine]);

  const sdhPreview = useMemo(() => {
    if (!activeDoc) return null;
    const cleaned = cleanSdh(activeDoc, {
      removeBrackets,
      removeParens,
      removeMusic,
      removeSpeakerLabels,
      dropEmptyCues,
      target: "source",
    });
    const finalDoc = stripTags
      ? stripDocumentFormatting(cleaned.doc, "source")
      : cleaned.doc;

    const afterById = new Map(finalDoc.cues.map((c) => [c.id, c]));
    const modifiedPairs = activeDoc.cues
      .map((before) => ({
        before,
        after: afterById.get(before.id) ?? null,
      }))
      .filter(
        ({ before, after }) =>
          after === null || before.rawText !== after.rawText
      );

    return {
      doc: finalDoc,
      affectedCues: modifiedPairs.length,
      removedCues: cleaned.removedCues,
      previewPairs: modifiedPairs.slice(0, 5),
    };
  }, [
    activeDoc,
    removeBrackets,
    removeParens,
    removeMusic,
    removeSpeakerLabels,
    dropEmptyCues,
    stripTags,
  ]);

  const dualPreview = useMemo(() => {
    if (!dualPrimaryDoc || !dualSecondaryDoc) return null;
    return mergeDualSubtitles(dualPrimaryDoc, dualSecondaryDoc, {
      toleranceMs: dualToleranceMs,
    });
  }, [dualPrimaryDoc, dualSecondaryDoc, dualToleranceMs]);

  const applyToActive = (
    nextDoc: SubtitleDocument,
    label: string,
    shouldDownload: boolean
  ) => {
    if (!activeDoc) return;
    updateDoc(activeDoc.id, () => nextDoc, { recordUndo: true });
    if (shouldDownload) {
      downloadDoc(nextDoc);
      flashNotice(`${label} applied and downloaded.`);
    } else {
      flashNotice(`${label} applied to workspace.`);
    }
  };

  const handleLoadPart2File = (files: RawSubtitleFileInput[]) => {
    if (files.length === 0) return;
    const parsed = parseSubtitleBytes(files[0].bytes, files[0].fileName);
    setMergePart2Doc(parsed);
    if (activeDoc && activeDoc.cues.length > 0) {
      const lastEnd = activeDoc.cues[activeDoc.cues.length - 1].endMs;
      setMergeOffsetMs(lastEnd + 500);
    }
  };

  const handleSplitAndDownload = async () => {
    if (!activeDoc) return;
    const splitAt = parseTimeInput(splitTimeStr);
    if (splitAt === null) {
      flashNotice("Enter a valid split timestamp (HH:MM:SS,mmm).");
      return;
    }
    const { part1, part2 } = splitDocument(activeDoc, splitAt, {
      resetPart2ToZero,
    });
    const s1 = serializeSubtitle(part1, { format: part1.sourceFormat });
    const s2 = serializeSubtitle(part2, { format: part2.sourceFormat });
    await downloadFilesAsZip(
      [
        {
          fileName: replaceFileExtension(part1.fileName, s1.extension),
          content: s1.content,
        },
        {
          fileName: replaceFileExtension(part2.fileName, s2.extension),
          content: s2.content,
        },
      ],
      replaceFileExtension(activeDoc.fileName, "zip", ".split")
    );
    flashNotice(
      `Split into Part 1 (${part1.cues.length} cues) & Part 2 (${part2.cues.length} cues) ZIP.`
    );
  };

  const handleMergeAndDownload = () => {
    if (!activeDoc || !mergePart2Doc) return;
    const merged = mergeDocuments(activeDoc, mergePart2Doc, mergeOffsetMs);
    addParsedDocument(merged);
    downloadDoc(merged, undefined, "none", ".merged");
    flashNotice(`Merged ${merged.cues.length} cues and downloaded.`);
  };

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-8 sm:px-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-zinc-50">
            Subtitle Utility & Repair Toolkit
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-zinc-400">
            Pure, immutable AST transformations with live before/after previews and instant
            download.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {documents.length > 0 && (
            <select
              aria-label="Select active subtitle document"
              value={activeDoc?.id ?? ""}
              onChange={(e) => setActiveDoc(e.target.value)}
              className="max-w-xs rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-900 px-3 py-2 text-xs font-medium text-slate-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
            >
              {documents.map((doc) => (
                <option key={doc.id} value={doc.id}>
                  {doc.fileName} ({doc.cues.length} cues)
                </option>
              ))}
            </select>
          )}
          <Link
            href="/studio"
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 dark:border-emerald-500/40 bg-emerald-100/75 dark:bg-emerald-500/15 px-3.5 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300 transition-colors hover:bg-emerald-200/80 dark:hover:bg-emerald-500/25"
          >
            <span>Open in Studio</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>

      {/* Status toast */}
      {notice && (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-300/80 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 px-4 py-2.5 text-xs font-medium text-emerald-800 dark:text-emerald-200">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <span>{notice}</span>
        </div>
      )}

      {/* Tabs */}
      <div
        role="tablist"
        aria-label="Subtitle tools"
        className="flex flex-wrap gap-1.5 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 p-1.5"
      >
        {(
          [
            { id: "sync", label: "Timing & Sync", icon: Clock },
            { id: "repair", label: "Auto-Repair & Wrap", icon: Wand2 },
            { id: "clean", label: "SDH & Tag Cleaner", icon: Eraser },
            { id: "dual", label: "Dual-Subtitle Merger", icon: Layers },
          ] as const
        ).map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            role="tab"
            type="button"
            aria-selected={activeTab === id}
            onClick={() => setActiveTab(id)}
            className={cn(
              "inline-flex flex-1 items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-medium transition-colors sm:flex-none sm:px-4",
              activeTab === id
                ? "bg-slate-100 dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-sm"
                : "text-slate-600 dark:text-zinc-400 hover:bg-slate-200/70 dark:hover:bg-zinc-800/40 hover:text-slate-900 dark:hover:text-zinc-200"
            )}
          >
            <Icon className="h-3.5 w-3.5" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {/* Empty-file Dropzone for non-dual tabs */}
      {!activeDoc && activeTab !== "dual" && (
        <Dropzone
          onFilesLoaded={(files) => addDocuments(files)}
          title="Drop a subtitle file to begin repairing or syncing"
        />
      )}

      {/* TAB 1: TIMING & SYNC */}
      {activeTab === "sync" && activeDoc && (
        <div className="grid gap-6 lg:grid-cols-2">
          {/* Global Time Shift */}
          <section className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900/50 p-5">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
              Global Time Shift (± ms)
            </h2>
            <p className="mt-1 text-xs text-slate-600 dark:text-zinc-400">
              Shift all timestamps forward or backward (clamps cleanly at 00:00:00,000).
            </p>

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <input
                type="number"
                value={shiftMs}
                onChange={(e) => setShiftMs(Number(e.target.value) || 0)}
                className="w-32 rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-1.5 font-mono text-sm text-slate-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
              />
              {[-1000, -500, -100, 100, 500, 1000].map((delta) => (
                <button
                  key={delta}
                  type="button"
                  onClick={() => setShiftMs((prev) => prev + delta)}
                  className="rounded-md border border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-800/80 px-2 py-1 font-mono text-xs text-slate-700 dark:text-zinc-300 hover:bg-slate-200 dark:hover:bg-zinc-700"
                >
                  {delta > 0 ? `+${delta}` : delta}
                </button>
              ))}
            </div>

            {shiftPreviewDoc && activeDoc.cues.length > 0 && (
              <div className="mt-4 rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-3 font-mono text-xs">
                <div className="mb-1.5 text-[11px] uppercase tracking-wider text-slate-500 dark:text-zinc-500">
                  Preview (first 3 cues)
                </div>
                {activeDoc.cues.slice(0, 3).map((cue, i) => (
                  <div
                    key={cue.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-1 text-slate-600 dark:text-zinc-400"
                  >
                    <span>
                      #{cue.index} {formatSrtTimestamp(cue.startMs)} →{" "}
                      <span className="text-emerald-700 dark:text-emerald-300">
                        {formatSrtTimestamp(shiftPreviewDoc.cues[i].startMs)}
                      </span>
                    </span>
                    <span className="truncate text-slate-500 dark:text-zinc-500">
                      {cue.plainText.split("\n")[0]}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() =>
                  shiftPreviewDoc &&
                  applyToActive(shiftPreviewDoc, `Shift (${shiftMs}ms)`, true)
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 dark:bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-white dark:text-zinc-950 hover:bg-emerald-500 dark:hover:bg-emerald-400"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Apply & Download</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  shiftPreviewDoc &&
                  applyToActive(shiftPreviewDoc, `Shift (${shiftMs}ms)`, false)
                }
                className="rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-800 px-3 py-2 text-xs font-medium text-slate-800 dark:text-zinc-200 hover:bg-slate-200 dark:hover:bg-zinc-700"
              >
                Apply to Workspace
              </button>
            </div>
          </section>

          {/* FPS Conversion */}
          <section className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900/50 p-5">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
              Frame-Rate (FPS) Conversion
            </h2>
            <p className="mt-1 text-xs text-slate-600 dark:text-zinc-400">
              Fix PAL/NTSC speed mismatch by scaling timestamps by{" "}
              <code className="font-mono text-slate-700 dark:text-zinc-300">fromFps / toFps</code>.
            </p>

            <div className="mt-4 grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="text-xs text-slate-600 dark:text-zinc-400">From FPS</span>
                <select
                  value={String(fromFps)}
                  onChange={(e) => setFromFps(Number(e.target.value))}
                  className="rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-1.5 font-mono text-sm text-slate-900 dark:text-zinc-100"
                >
                  {FPS_OPTIONS.map((v) => (
                    <option key={v} value={v}>
                      {v} fps
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-xs text-slate-600 dark:text-zinc-400">To FPS</span>
                <select
                  value={String(toFps)}
                  onChange={(e) => setToFps(Number(e.target.value))}
                  className="rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-1.5 font-mono text-sm text-slate-900 dark:text-zinc-100"
                >
                  {FPS_OPTIONS.map((v) => (
                    <option key={v} value={v}>
                      {v} fps
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {fpsPreviewDoc && activeDoc.cues.length > 0 && (
              <div className="mt-4 rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-3 font-mono text-xs text-slate-600 dark:text-zinc-400">
                <div className="mb-1 text-[11px] uppercase tracking-wider text-slate-500 dark:text-zinc-500">
                  Last Cue Timing Preview
                </div>
                <div>
                  {formatSrtTimestamp(
                    activeDoc.cues[activeDoc.cues.length - 1].startMs
                  )}{" "}
                  →{" "}
                  <span className="text-emerald-700 dark:text-emerald-300">
                    {formatSrtTimestamp(
                      fpsPreviewDoc.cues[fpsPreviewDoc.cues.length - 1].startMs
                    )}
                  </span>
                </div>
              </div>
            )}

            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() =>
                  fpsPreviewDoc &&
                  applyToActive(
                    fpsPreviewDoc,
                    `FPS ${fromFps} → ${toFps}`,
                    true
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 dark:bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-white dark:text-zinc-950 hover:bg-emerald-500 dark:hover:bg-emerald-400"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Apply & Download</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  fpsPreviewDoc &&
                  applyToActive(
                    fpsPreviewDoc,
                    `FPS ${fromFps} → ${toFps}`,
                    false
                  )
                }
                className="rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-800 px-3 py-2 text-xs font-medium text-slate-800 dark:text-zinc-200 hover:bg-slate-200 dark:hover:bg-zinc-700"
              >
                Apply to Workspace
              </button>
            </div>
          </section>

          {/* Two-Point Drift Sync */}
          <section className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900/50 p-5">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
              Two-Point Drift Sync
            </h2>
            <p className="mt-1 text-xs text-slate-600 dark:text-zinc-400">
              Provide two anchor points (early & late cue) to linearly correct both
              offset and drift.
            </p>

            <div className="mt-4 grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="text-xs text-slate-600 dark:text-zinc-400">Anchor 1 Current</span>
                <input
                  value={p1Current}
                  onChange={(e) => setP1Current(e.target.value)}
                  className="rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-1.5 font-mono text-xs text-slate-900 dark:text-zinc-100"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-xs text-slate-600 dark:text-zinc-400">Anchor 1 Target</span>
                <input
                  value={p1Target}
                  onChange={(e) => setP1Target(e.target.value)}
                  className="rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-1.5 font-mono text-xs text-slate-900 dark:text-zinc-100"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-xs text-slate-600 dark:text-zinc-400">Anchor 2 Current</span>
                <input
                  value={p2Current}
                  onChange={(e) => setP2Current(e.target.value)}
                  className="rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-1.5 font-mono text-xs text-slate-900 dark:text-zinc-100"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-xs text-slate-600 dark:text-zinc-400">Anchor 2 Target</span>
                <input
                  value={p2Target}
                  onChange={(e) => setP2Target(e.target.value)}
                  className="rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-1.5 font-mono text-xs text-slate-900 dark:text-zinc-100"
                />
              </label>
            </div>

            {twoPointResult.error && (
              <p className="mt-3 text-xs text-rose-600 dark:text-rose-400">{twoPointResult.error}</p>
            )}

            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={!twoPointResult.doc}
                onClick={() =>
                  twoPointResult.doc &&
                  applyToActive(twoPointResult.doc, "Two-Point Sync", true)
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 dark:bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-white dark:text-zinc-950 hover:bg-emerald-500 dark:hover:bg-emerald-400 disabled:opacity-40"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Apply & Download</span>
              </button>
              <button
                type="button"
                disabled={!twoPointResult.doc}
                onClick={() =>
                  twoPointResult.doc &&
                  applyToActive(twoPointResult.doc, "Two-Point Sync", false)
                }
                className="rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-800 px-3 py-2 text-xs font-medium text-slate-800 dark:text-zinc-200 hover:bg-slate-200 dark:hover:bg-zinc-700 disabled:opacity-40"
              >
                Apply to Workspace
              </button>
            </div>
          </section>

          {/* Merge & Split */}
          <section className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900/50 p-5">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-zinc-100">
              <Scissors className="h-4 w-4 text-slate-600 dark:text-zinc-400" />
              <span>Split or Merge Files</span>
            </h2>

            {/* Split */}
            <div className="mt-3 border-b border-slate-200 dark:border-zinc-800 pb-4">
              <div className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                Split Active File at Timestamp
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-3">
                <input
                  value={splitTimeStr}
                  onChange={(e) => setSplitTimeStr(e.target.value)}
                  className="w-36 rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-1.5 font-mono text-xs text-slate-900 dark:text-zinc-100"
                />
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-zinc-300">
                  <input
                    type="checkbox"
                    checked={resetPart2ToZero}
                    onChange={(e) => setResetPart2ToZero(e.target.checked)}
                    className="h-3.5 w-3.5 accent-emerald-500"
                  />
                  <span>Reset Part 2 to 00:00:00</span>
                </label>
                <button
                  type="button"
                  onClick={() => void handleSplitAndDownload()}
                  className="rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-800 px-3 py-1.5 text-xs font-medium text-slate-900 dark:text-zinc-100 hover:bg-slate-200 dark:hover:bg-zinc-700"
                >
                  Split & Download (.zip)
                </button>
              </div>
            </div>

            {/* Merge */}
            <div className="mt-4">
              <div className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                Append Part 2 File
              </div>
              <div className="mt-2 flex flex-col gap-3">
                <Dropzone
                  compact
                  multiple={false}
                  onFilesLoaded={handleLoadPart2File}
                  title={
                    mergePart2Doc
                      ? `Part 2: ${mergePart2Doc.fileName} (${mergePart2Doc.cues.length} cues)`
                      : "Drop Part 2 subtitle file to append"
                  }
                  subtitle="Appends Part 2 shifted by the offset below"
                />
                <div className="flex flex-wrap items-center gap-3">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-zinc-400">
                    <span>Part 2 Offset (ms):</span>
                    <input
                      type="number"
                      value={mergeOffsetMs}
                      onChange={(e) =>
                        setMergeOffsetMs(Number(e.target.value) || 0)
                      }
                      className="w-32 rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2.5 py-1 font-mono text-xs text-slate-900 dark:text-zinc-100"
                    />
                  </label>
                  <button
                    type="button"
                    disabled={!mergePart2Doc}
                    onClick={handleMergeAndDownload}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 dark:bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-white dark:text-zinc-950 hover:bg-emerald-500 dark:hover:bg-emerald-400 disabled:opacity-40"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Merge & Download</span>
                  </button>
                </div>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* TAB 2: AUTO-REPAIR & LINE WRAP */}
      {activeTab === "repair" && activeDoc && repairPreview && balancePreview && (
        <div className="grid gap-6 lg:grid-cols-2">
          {/* Auto-Repair */}
          <section className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900/50 p-5">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
              1-Click Auto-Repair
            </h2>
            <p className="mt-1 text-xs text-slate-600 dark:text-zinc-400">
              Sort out-of-order cues, drop empty/duplicate entries, fix reversed timings,
              and clamp overlaps.
            </p>

            <div className="mt-4 grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="text-xs text-slate-600 dark:text-zinc-400">Min Overlap Gap (ms)</span>
                <input
                  type="number"
                  min={0}
                  value={minGapMs}
                  onChange={(e) => setMinGapMs(Math.max(0, Number(e.target.value) || 0))}
                  className="rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-1.5 font-mono text-sm text-slate-900 dark:text-zinc-100"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-xs text-slate-600 dark:text-zinc-400">Min Reversed Duration (ms)</span>
                <input
                  type="number"
                  min={100}
                  value={minDurationMs}
                  onChange={(e) =>
                    setMinDurationMs(Math.max(100, Number(e.target.value) || 1000))
                  }
                  className="rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-1.5 font-mono text-sm text-slate-900 dark:text-zinc-100"
                />
              </label>
            </div>

            <div className="mt-3 flex flex-wrap gap-4">
              <label className="inline-flex items-center gap-2 text-xs text-slate-800 dark:text-zinc-200">
                <input
                  type="checkbox"
                  checked={removeEmpty}
                  onChange={(e) => setRemoveEmpty(e.target.checked)}
                  className="h-4 w-4 accent-emerald-500"
                />
                <span>Remove empty cues</span>
              </label>
              <label className="inline-flex items-center gap-2 text-xs text-slate-800 dark:text-zinc-200">
                <input
                  type="checkbox"
                  checked={dedupeExact}
                  onChange={(e) => setDedupeExact(e.target.checked)}
                  className="h-4 w-4 accent-emerald-500"
                />
                <span>Dedupe exact consecutive duplicates</span>
              </label>
            </div>

            {/* Live Stats */}
            <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
              {[
                { label: "Removed Empty", value: repairPreview.stats.removedEmpty },
                { label: "Deduped", value: repairPreview.stats.removedDuplicates },
                { label: "Fixed Reversed", value: repairPreview.stats.fixedReversed },
                { label: "Clamped Overlaps", value: repairPreview.stats.clampedOverlaps },
                {
                  label: "Reordered",
                  value: repairPreview.stats.reordered ? "Yes" : "No",
                },
                { label: "Output Cues", value: repairPreview.doc.cues.length },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-3 py-2"
                >
                  <div className="text-[11px] text-slate-500 dark:text-zinc-500">{stat.label}</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold text-slate-900 dark:text-zinc-100">
                    {stat.value}
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() =>
                  applyToActive(repairPreview.doc, "Auto-Repair", true)
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 dark:bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-white dark:text-zinc-950 hover:bg-emerald-500 dark:hover:bg-emerald-400"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Apply & Download</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  applyToActive(repairPreview.doc, "Auto-Repair", false)
                }
                className="rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-800 px-3 py-2 text-xs font-medium text-slate-800 dark:text-zinc-200 hover:bg-slate-200 dark:hover:bg-zinc-700"
              >
                Apply to Workspace
              </button>
            </div>
          </section>

          {/* Line Balancing */}
          <section className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900/50 p-5">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
              Smart Line Balancing
            </h2>
            <p className="mt-1 text-xs text-slate-600 dark:text-zinc-400">
              Wrap long single-line cues into balanced 2-line breaks at word boundaries.
            </p>

            <div className="mt-4 flex items-center gap-4">
              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-zinc-300">
                <span>Max chars per line:</span>
                <input
                  type="number"
                  min={20}
                  max={80}
                  value={maxCharsPerLine}
                  onChange={(e) =>
                    setMaxCharsPerLine(
                      Math.min(80, Math.max(20, Number(e.target.value) || 42))
                    )
                  }
                  className="w-20 rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2.5 py-1.5 font-mono text-sm text-slate-900 dark:text-zinc-100"
                />
              </label>
              <span className="rounded-md border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-2.5 py-1 font-mono text-xs text-emerald-700 dark:text-emerald-300">
                {balancePreview.changed.length} cue(s) wrapped
              </span>
            </div>

            <div className="mt-4 space-y-2 rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-3">
              <div className="text-[11px] uppercase tracking-wider text-slate-500 dark:text-zinc-500">
                Preview (first 3 wrapped cues)
              </div>
              {balancePreview.changed.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-zinc-500">
                  All cues already fit within {maxCharsPerLine} characters per line.
                </p>
              ) : (
                balancePreview.changed.slice(0, 3).map(({ before, after }) => (
                  <div
                    key={before.id}
                    className="grid gap-2 border-t border-slate-200/80 dark:border-zinc-800/80 pt-2 text-xs first:border-t-0 first:pt-0 sm:grid-cols-2"
                  >
                    <pre className="whitespace-pre-wrap font-mono text-slate-500 dark:text-zinc-500">
                      {before.rawText}
                    </pre>
                    <pre className="whitespace-pre-wrap font-mono text-emerald-700 dark:text-emerald-300">
                      {after.rawText}
                    </pre>
                  </div>
                ))
              )}
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() =>
                  applyToActive(balancePreview.doc, "Line Balancing", true)
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 dark:bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-white dark:text-zinc-950 hover:bg-emerald-500 dark:hover:bg-emerald-400"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Apply & Download</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  applyToActive(balancePreview.doc, "Line Balancing", false)
                }
                className="rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-800 px-3 py-2 text-xs font-medium text-slate-800 dark:text-zinc-200 hover:bg-slate-200 dark:hover:bg-zinc-700"
              >
                Apply to Workspace
              </button>
            </div>
          </section>
        </div>
      )}

      {/* TAB 3: SDH & TAG CLEANER */}
      {activeTab === "clean" && activeDoc && sdhPreview && (
        <section className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900/50 p-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                SDH & Formatting Tag Cleaner
              </h2>
              <p className="mt-1 text-xs text-slate-600 dark:text-zinc-400">
                Remove hearing-impaired sound cues, speaker prefixes, and formatting tags
                with live side-by-side preview.
              </p>
            </div>
            <div className="flex items-center gap-2 font-mono text-xs">
              <span className="rounded-md border border-emerald-300/80 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 px-2.5 py-1 text-emerald-700 dark:text-emerald-300">
                {sdhPreview.affectedCues} affected
              </span>
              <span className="rounded-md border border-amber-300 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-2.5 py-1 text-amber-800 dark:text-amber-300">
                {sdhPreview.removedCues} removed
              </span>
            </div>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {[
              {
                label: "Remove [brackets] sound effects",
                checked: removeBrackets,
                onChange: setRemoveBrackets,
              },
              {
                label: "Remove (parentheses) cues",
                checked: removeParens,
                onChange: setRemoveParens,
              },
              {
                label: "Remove ♪ music ♪ notes & lyrics",
                checked: removeMusic,
                onChange: setRemoveMusic,
              },
              {
                label: "Remove SPEAKER: uppercase labels",
                checked: removeSpeakerLabels,
                onChange: setRemoveSpeakerLabels,
              },
              {
                label: "Drop cues that become empty",
                checked: dropEmptyCues,
                onChange: setDropEmptyCues,
              },
              {
                label: "Strip HTML & ASS {...} formatting tags",
                checked: stripTags,
                onChange: setStripTags,
              },
            ].map((opt) => (
              <label
                key={opt.label}
                className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-50/90 dark:bg-zinc-950/70 px-3 py-2.5 text-xs text-slate-800 dark:text-zinc-200 hover:border-slate-300 dark:hover:border-zinc-700"
              >
                <input
                  type="checkbox"
                  checked={opt.checked}
                  onChange={(e) => opt.onChange(e.target.checked)}
                  className="h-4 w-4 accent-emerald-500"
                />
                <span>{opt.label}</span>
              </label>
            ))}
          </div>

          {/* Side-by-side preview of first 5 modified cues */}
          <div className="mt-5 rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-4">
            <div className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-zinc-500">
              Live Before / After Preview (first 5 modified cues)
            </div>
            {sdhPreview.previewPairs.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-zinc-500">
                No cues match the currently selected cleaning rules.
              </p>
            ) : (
              <div className="divide-y divide-slate-200/80 dark:divide-zinc-800/80">
                {sdhPreview.previewPairs.map(({ before, after }) => (
                  <div
                    key={before.id}
                    className="grid gap-3 py-2.5 text-xs first:pt-0 last:pb-0 sm:grid-cols-2"
                  >
                    <div>
                      <span className="font-mono text-[11px] text-slate-500 dark:text-zinc-500">
                        #{before.index} Before
                      </span>
                      <pre className="mt-1 whitespace-pre-wrap font-mono text-rose-700 dark:text-rose-300/90">
                        {before.rawText}
                      </pre>
                    </div>
                    <div>
                      <span className="font-mono text-[11px] text-slate-500 dark:text-zinc-500">
                        After
                      </span>
                      {after ? (
                        <pre className="mt-1 whitespace-pre-wrap font-mono text-emerald-700 dark:text-emerald-300">
                          {after.rawText}
                        </pre>
                      ) : (
                        <p className="mt-1 font-mono italic text-amber-600 dark:text-amber-400">
                          (cue dropped)
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="mt-5 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() =>
                applyToActive(sdhPreview.doc, "SDH & Tag Cleaner", true)
              }
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 dark:bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-white dark:text-zinc-950 hover:bg-emerald-500 dark:hover:bg-emerald-400"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Apply & Download</span>
            </button>
            <button
              type="button"
              onClick={() =>
                applyToActive(sdhPreview.doc, "SDH & Tag Cleaner", false)
              }
              className="rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-800 px-3 py-2 text-xs font-medium text-slate-800 dark:text-zinc-200 hover:bg-slate-200 dark:hover:bg-zinc-700"
            >
              Apply to Workspace
            </button>
          </div>
        </section>
      )}

      {/* TAB 4: DUAL-SUBTITLE MERGER */}
      {activeTab === "dual" && (
        <section className="flex flex-col gap-5 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900/50 p-5">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
              Dual-Subtitle Merger
            </h2>
            <p className="mt-1 text-xs text-slate-600 dark:text-zinc-400">
              Align a secondary language track onto a primary subtitle file by timestamp
              overlap and export stacked SRT or dual-style ASS (bottom + top styles).
            </p>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="flex flex-col gap-2">
              <div className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                1. Primary Track (Source)
              </div>
              <Dropzone
                compact
                multiple={false}
                onFilesLoaded={(files) => {
                  if (files[0]) {
                    setDualPrimaryOverride(
                      parseSubtitleBytes(files[0].bytes, files[0].fileName)
                    );
                  }
                }}
                title={
                  dualPrimaryDoc
                    ? `${dualPrimaryDoc.fileName} (${dualPrimaryDoc.cues.length} cues)`
                    : "Drop Primary subtitle file"
                }
                subtitle={
                  dualPrimaryDoc
                    ? "Click or drop to replace primary track"
                    : "Base timing track"
                }
              />
            </div>

            <div className="flex flex-col gap-2">
              <div className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                2. Secondary Track (Translation)
              </div>
              <Dropzone
                compact
                multiple={false}
                onFilesLoaded={(files) => {
                  if (files[0]) {
                    setDualSecondaryDoc(
                      parseSubtitleBytes(files[0].bytes, files[0].fileName)
                    );
                  }
                }}
                title={
                  dualSecondaryDoc
                    ? `${dualSecondaryDoc.fileName} (${dualSecondaryDoc.cues.length} cues)`
                    : "Drop Secondary subtitle file"
                }
                subtitle={
                  dualSecondaryDoc
                    ? "Click or drop to replace secondary track"
                    : "Aligned onto primary cues"
                }
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-200 dark:border-zinc-800 pt-4">
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-zinc-300">
              <span>Midpoint Tolerance (ms):</span>
              <input
                type="number"
                min={0}
                max={5000}
                step={50}
                value={dualToleranceMs}
                onChange={(e) =>
                  setDualToleranceMs(Math.max(0, Number(e.target.value) || 0))
                }
                className="w-24 rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2.5 py-1.5 font-mono text-xs text-slate-900 dark:text-zinc-100"
              />
            </label>

            {dualPreview && (
              <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
                <span className="rounded-md border border-emerald-300/80 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 px-2.5 py-1 text-emerald-700 dark:text-emerald-300">
                  {dualPreview.matchedCount} matched
                </span>
                <span className="rounded-md border border-amber-300 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-2.5 py-1 text-amber-800 dark:text-amber-300">
                  {dualPreview.unmatchedSecondaryCount} unmatched secondary
                </span>
              </div>
            )}
          </div>

          {dualPreview && (
            <>
              <div className="rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-4">
                <div className="mb-2.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-zinc-500">
                  Merged Bilingual Preview (first 5 cues)
                </div>
                <div className="divide-y divide-slate-200/80 dark:divide-zinc-800/80 text-xs">
                  {dualPreview.doc.cues.slice(0, 5).map((cue) => (
                    <div
                      key={cue.id}
                      className="grid gap-2 py-2 first:pt-0 last:pb-0 sm:grid-cols-[120px_1fr_1fr]"
                    >
                      <span className="font-mono text-slate-500 dark:text-zinc-500">
                        {formatSrtTimestamp(cue.startMs)}
                      </span>
                      <span className="whitespace-pre-wrap text-slate-800 dark:text-zinc-200">
                        {cue.plainText}
                      </span>
                      <span className="whitespace-pre-wrap text-emerald-700 dark:text-emerald-300">
                        {cue.translatedText || "—"}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() =>
                    downloadDoc(
                      dualPreview.doc,
                      "srt",
                      "stacked-source-top",
                      ".bilingual"
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 dark:bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-white dark:text-zinc-950 hover:bg-emerald-500 dark:hover:bg-emerald-400"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Export Stacked SRT</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadDoc(
                      dualPreview.doc,
                      "ass",
                      "ass-dual",
                      ".bilingual"
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 dark:border-emerald-500/40 bg-emerald-100/75 dark:bg-emerald-500/15 px-3.5 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-200/80 dark:hover:bg-emerald-500/25"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Export Dual-Style ASS</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    addParsedDocument(dualPreview.doc);
                    router.push("/studio");
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-800 px-3.5 py-2 text-xs font-medium text-slate-900 dark:text-zinc-100 hover:bg-slate-200 dark:hover:bg-zinc-700"
                >
                  <span>Open in Studio</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </>
          )}
        </section>
      )}
    </div>
  );
}
