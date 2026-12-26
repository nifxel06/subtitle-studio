import { useMemo, useState } from "react";
import {
  QC_PROFILES,
  convertFps,
  formatSrtTimestamp,
  mergeDocuments,
  mergeDualSubtitles,
  parseSubtitleBytes,
  serializeSubtitle,
  shiftTimings,
  splitDocument,
  twoPointSync,
  type BilingualMode,
  type QcProfileId,
  type SubtitleDocument,
  type SubtitleFormat,
} from "@subtitle-studio/core/subtitles";
import {
  AlertTriangle,
  Archive,
  ArrowRight,
  CheckCircle2,
  Clock,
  Download,
  Eraser,
  FolderOpen,
  Layers,
  Scissors,
  Wand2,
} from "lucide-react";
import {
  buildZipArchiveBytes,
  openSubtitleFiles,
  parseTimeOrMsInput,
  replaceSubtitleExtension,
  runRepairAndWrapPipeline,
  runSdhCleanerPipeline,
  saveBinaryFile,
  saveSubtitleFile,
  type NativeStudioTab,
} from "../../lib/native";

export interface NativeToolsViewProps {
  studioTabs: readonly NativeStudioTab[];
  activeStudioTabId: string;
  qcProfile: QcProfileId;
  onSelectStudioTab: (tabId: string) => void;
  onOpenSubtitleFiles: () => Promise<void>;
  onApplyDocToTab: (
    tabId: string,
    nextDoc: SubtitleDocument,
    snapshotLabel: string
  ) => void;
  onOpenDocsInStudio: (docs: SubtitleDocument[]) => void;
  onSwitchToStudio: () => void;
  onShowToast: (message: string) => void;
}

type ToolTab = "sync" | "repair" | "clean" | "dual";
type SplitMode = "timestamp" | "cue-index";
type DualOutputFormat = "ass" | "srt";
type DualLineOrder = "source-top" | "target-top";

const FPS_OPTIONS = [23.976, 24, 25, 29.97, 30, 50, 59.94, 60] as const;

const QC_PROFILE_LIST = Object.values(QC_PROFILES);

export function NativeToolsView({
  studioTabs,
  activeStudioTabId,
  qcProfile: initialQcProfile,
  onSelectStudioTab,
  onOpenSubtitleFiles,
  onApplyDocToTab,
  onOpenDocsInStudio,
  onSwitchToStudio,
  onShowToast,
}: NativeToolsViewProps) {
  const [activeTab, setActiveTab] = useState<ToolTab>("sync");
  const [banner, setBanner] = useState<{
    tone: "ok" | "error";
    text: string;
    canJumpToStudio?: boolean;
  } | null>(null);

  const nonEmptyTabs = useMemo(
    () => studioTabs.filter((t) => !t.isEmptyPlaceholder && t.doc.cues.length > 0),
    [studioTabs]
  );

  const selectedTab = useMemo(() => {
    const exact = nonEmptyTabs.find((t) => t.id === activeStudioTabId);
    return exact ?? nonEmptyTabs[0] ?? null;
  }, [nonEmptyTabs, activeStudioTabId]);

  const activeDoc = selectedTab?.doc ?? null;

  // --- Tab 1: Timing & Sync State ---
  const [shiftMs, setShiftMs] = useState<number>(500);
  const [fromFps, setFromFps] = useState<number>(23.976);
  const [toFps, setToFps] = useState<number>(25);

  const [p1Current, setP1Current] = useState<string>("00:00:01,000");
  const [p1Target, setP1Target] = useState<string>("00:00:01,500");
  const [p2Current, setP2Current] = useState<string>("00:45:00,000");
  const [p2Target, setP2Target] = useState<string>("00:45:03,000");

  const [splitMode, setSplitMode] = useState<SplitMode>("timestamp");
  const [splitTimeStr, setSplitTimeStr] = useState<string>("00:30:00,000");
  const [splitCueIndex, setSplitCueIndex] = useState<number>(2);
  const [resetPart2ToZero, setResetPart2ToZero] = useState<boolean>(true);

  const [mergePart2SourceTabId, setMergePart2SourceTabId] =
    useState<string>("");
  const [mergePart2CustomDoc, setMergePart2CustomDoc] =
    useState<SubtitleDocument | null>(null);
  const [mergeOffsetMs, setMergeOffsetMs] = useState<number>(0);

  // --- Tab 2: Auto-Repair & Wrap State ---
  const [selectedQcProfile, setSelectedQcProfile] =
    useState<QcProfileId>(initialQcProfile);
  const initialProfileCfg = QC_PROFILES[initialQcProfile];
  const [minGapMs, setMinGapMs] = useState<number>(initialProfileCfg.minGapMs);
  const [minDurationMs, setMinDurationMs] = useState<number>(
    initialProfileCfg.minDurationMs
  );
  const [removeEmpty, setRemoveEmpty] = useState<boolean>(true);
  const [dedupeExact, setDedupeExact] = useState<boolean>(true);
  const [includeWrapInRepair, setIncludeWrapInRepair] =
    useState<boolean>(false);
  const [includeEllipsisInRepair, setIncludeEllipsisInRepair] =
    useState<boolean>(false);
  const [maxCharsPerLine, setMaxCharsPerLine] = useState<number>(
    initialProfileCfg.maxCharsPerLine
  );
  const [normalizeEllipsisInWrap, setNormalizeEllipsisInWrap] =
    useState<boolean>(true);

  // --- Tab 3: SDH & Tag Cleaner State ---
  const [removeBrackets, setRemoveBrackets] = useState<boolean>(true);
  const [removeParens, setRemoveParens] = useState<boolean>(true);
  const [removeMusic, setRemoveMusic] = useState<boolean>(true);
  const [removeSpeakerLabels, setRemoveSpeakerLabels] = useState<boolean>(true);
  const [dropEmptyCues, setDropEmptyCues] = useState<boolean>(true);
  const [stripTags, setStripTags] = useState<boolean>(false);

  // --- Tab 4: Dual-Subtitle Merger State ---
  const [dualPrimaryTabId, setDualPrimaryTabId] = useState<string>("");
  const [dualPrimaryCustomDoc, setDualPrimaryCustomDoc] =
    useState<SubtitleDocument | null>(null);
  const [dualSecondaryTabId, setDualSecondaryTabId] = useState<string>("");
  const [dualSecondaryCustomDoc, setDualSecondaryCustomDoc] =
    useState<SubtitleDocument | null>(null);
  const [dualToleranceMs, setDualToleranceMs] = useState<number>(500);
  const [dualOutputFormat, setDualOutputFormat] =
    useState<DualOutputFormat>("ass");
  const [dualLineOrder, setDualLineOrder] =
    useState<DualLineOrder>("target-top");

  const flashBanner = (
    tone: "ok" | "error",
    text: string,
    canJumpToStudio = false
  ) => {
    setBanner({ tone, text, canJumpToStudio });
    onShowToast(text);
  };

  const handleSelectQcProfilePreset = (profileId: QcProfileId) => {
    setSelectedQcProfile(profileId);
    const cfg = QC_PROFILES[profileId];
    setMinGapMs(cfg.minGapMs);
    setMinDurationMs(cfg.minDurationMs);
    setMaxCharsPerLine(cfg.maxCharsPerLine);
  };

  // --- Resolved Merge Part 2 & Dual Docs ---
  const mergePart2Doc = useMemo(() => {
    if (mergePart2SourceTabId) {
      const fromTab = nonEmptyTabs.find((t) => t.id === mergePart2SourceTabId);
      if (fromTab) return fromTab.doc;
    }
    return mergePart2CustomDoc;
  }, [mergePart2SourceTabId, nonEmptyTabs, mergePart2CustomDoc]);

  const dualPrimaryDoc = useMemo(() => {
    if (dualPrimaryTabId) {
      const fromTab = nonEmptyTabs.find((t) => t.id === dualPrimaryTabId);
      if (fromTab) return fromTab.doc;
    }
    return dualPrimaryCustomDoc ?? activeDoc;
  }, [dualPrimaryTabId, nonEmptyTabs, dualPrimaryCustomDoc, activeDoc]);

  const dualSecondaryDoc = useMemo(() => {
    if (dualSecondaryTabId) {
      const fromTab = nonEmptyTabs.find((t) => t.id === dualSecondaryTabId);
      if (fromTab) return fromTab.doc;
    }
    return dualSecondaryCustomDoc;
  }, [dualSecondaryTabId, nonEmptyTabs, dualSecondaryCustomDoc]);

  // --- Live Previews (100% pure, immutable) ---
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
    const c1 = parseTimeOrMsInput(p1Current);
    const t1 = parseTimeOrMsInput(p1Target);
    const c2 = parseTimeOrMsInput(p2Current);
    const t2 = parseTimeOrMsInput(p2Target);
    if (c1 === null || t1 === null || c2 === null || t2 === null) {
      return {
        doc: null,
        error: "Enter valid HH:MM:SS,mmm timestamps or millisecond values.",
      };
    }
    if (c1 === c2) {
      return {
        doc: null,
        error: "Anchor 1 and Anchor 2 current times must differ.",
      };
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

  const splitPreview = useMemo(() => {
    if (!activeDoc || activeDoc.cues.length === 0) return null;
    let splitAtMs: number | null = null;
    if (splitMode === "timestamp") {
      splitAtMs = parseTimeOrMsInput(splitTimeStr);
    } else {
      const idx = Math.max(
        1,
        Math.min(activeDoc.cues.length, Math.round(splitCueIndex))
      );
      splitAtMs = activeDoc.cues[idx - 1]?.startMs ?? null;
    }
    if (splitAtMs === null) return null;
    return {
      splitAtMs,
      ...splitDocument(activeDoc, splitAtMs, { resetPart2ToZero }),
    };
  }, [activeDoc, splitMode, splitTimeStr, splitCueIndex, resetPart2ToZero]);

  const mergePreview = useMemo(() => {
    if (!activeDoc || !mergePart2Doc) return null;
    return mergeDocuments(activeDoc, mergePart2Doc, mergeOffsetMs);
  }, [activeDoc, mergePart2Doc, mergeOffsetMs]);

  const repairPipelinePreview = useMemo(() => {
    if (!activeDoc) return null;
    return runRepairAndWrapPipeline(activeDoc, {
      enableAutoRepair: true,
      minGapMs,
      minDurationMs,
      removeEmpty,
      dedupeExact,
      enableLineWrap: includeWrapInRepair,
      enableEllipsisNormalize: includeEllipsisInRepair,
      maxCharsPerLine,
    });
  }, [
    activeDoc,
    minGapMs,
    minDurationMs,
    removeEmpty,
    dedupeExact,
    includeWrapInRepair,
    includeEllipsisInRepair,
    maxCharsPerLine,
  ]);

  const wrapPipelinePreview = useMemo(() => {
    if (!activeDoc) return null;
    return runRepairAndWrapPipeline(activeDoc, {
      enableAutoRepair: false,
      enableLineWrap: true,
      enableEllipsisNormalize: normalizeEllipsisInWrap,
      maxCharsPerLine,
    });
  }, [activeDoc, maxCharsPerLine, normalizeEllipsisInWrap]);

  const sdhPreview = useMemo(() => {
    if (!activeDoc) return null;
    return runSdhCleanerPipeline(
      activeDoc,
      {
        removeBrackets,
        removeParens,
        removeMusic,
        removeSpeakerLabels,
        dropEmptyCues,
        stripTags,
        target: "source",
      },
      5
    );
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

  // --- Save & Apply Helpers ---
  const saveDocumentDirect = async (
    docToSave: SubtitleDocument,
    options: {
      formatOverride?: SubtitleFormat;
      bilingualMode?: BilingualMode;
      suffix?: string;
      label: string;
    }
  ) => {
    const format =
      options.formatOverride ??
      (docToSave.sourceFormat === "ssa" ? "ass" : docToSave.sourceFormat);
    const serialized = serializeSubtitle(docToSave, {
      format,
      fps: docToSave.fps,
      bilingualMode: options.bilingualMode,
      useTranslated:
        options.bilingualMode && options.bilingualMode !== "none"
          ? false
          : docToSave.cues.some((c) => Boolean(c.translatedText?.trim())),
      lineEnding: "\n",
      includeBom: false,
    });
    const outputName = replaceSubtitleExtension(
      docToSave.fileName,
      serialized.extension,
      options.suffix ?? ""
    );
    const res = await saveSubtitleFile({
      defaultName: outputName,
      content: serialized.content,
      forceSaveAs: true,
    });
    if (res.saved) {
      flashBanner("ok", `${options.label} saved as ${res.fileName ?? outputName}.`);
    } else if (!res.cancelled && res.error) {
      flashBanner("error", res.error);
    }
  };

  const handleApplyToWorkspace = (
    nextDoc: SubtitleDocument,
    operationLabel: string
  ) => {
    if (!selectedTab) return;
    onApplyDocToTab(selectedTab.id, nextDoc, `Before ${operationLabel}`);
    flashBanner(
      "ok",
      `Applied ${operationLabel} to ${selectedTab.doc.fileName} — Undo or view in Studio`,
      true
    );
  };

  const handlePickCustomSubtitle = async (
    target: "merge-part2" | "dual-primary" | "dual-secondary"
  ) => {
    const res = await openSubtitleFiles();
    if (res.cancelled || res.files.length === 0) return;
    const first = res.files[0];
    const parsed = parseSubtitleBytes(first.bytes, first.fileName);

    if (target === "merge-part2") {
      setMergePart2SourceTabId("");
      setMergePart2CustomDoc(parsed);
      if (activeDoc && activeDoc.cues.length > 0) {
        const lastEnd = activeDoc.cues[activeDoc.cues.length - 1].endMs;
        setMergeOffsetMs(lastEnd + 500);
      }
      flashBanner("ok", `Loaded Part 2: ${parsed.fileName} (${parsed.cues.length} cues).`);
    } else if (target === "dual-primary") {
      setDualPrimaryTabId("");
      setDualPrimaryCustomDoc(parsed);
    } else {
      setDualSecondaryTabId("");
      setDualSecondaryCustomDoc(parsed);
    }
  };

  const handleSaveSplitZip = async () => {
    if (!activeDoc || !splitPreview) return;
    const s1 = serializeSubtitle(splitPreview.part1, {
      format: splitPreview.part1.sourceFormat,
    });
    const s2 = serializeSubtitle(splitPreview.part2, {
      format: splitPreview.part2.sourceFormat,
    });
    const zipBytes = await buildZipArchiveBytes([
      {
        fileName: replaceSubtitleExtension(splitPreview.part1.fileName, s1.extension),
        content: s1.content,
      },
      {
        fileName: replaceSubtitleExtension(splitPreview.part2.fileName, s2.extension),
        content: s2.content,
      },
    ]);
    const zipName = replaceSubtitleExtension(activeDoc.fileName, "zip", ".split");
    const res = await saveBinaryFile(zipBytes, zipName, "ZIP Archive", ["zip"]);
    if (res.saved) {
      flashBanner(
        "ok",
        `Saved ${res.fileName ?? zipName} (Part 1: ${splitPreview.part1.cues.length} cues, Part 2: ${splitPreview.part2.cues.length} cues).`
      );
    } else if (!res.cancelled && res.error) {
      flashBanner("error", res.error);
    }
  };

  const handleApplyAnchorFromCue = (anchor: 1 | 2, cueIndex1Based: number) => {
    if (!activeDoc) return;
    const cue = activeDoc.cues[cueIndex1Based - 1];
    if (!cue) return;
    const formatted = formatSrtTimestamp(cue.startMs);
    if (anchor === 1) {
      setP1Current(formatted);
      setP1Target(formatted);
    } else {
      setP2Current(formatted);
      setP2Target(formatted);
    }
  };

  const dualBilingualMode: BilingualMode =
    dualOutputFormat === "ass"
      ? "ass-dual"
      : dualLineOrder === "source-top"
        ? "stacked-source-top"
        : "stacked-target-top";

  return (
    <div className="safe-area-scroll-end mx-auto flex w-full max-w-[1400px] flex-1 flex-col gap-5 px-3 py-4 sm:px-5 sm:py-6">
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold tracking-tight text-slate-900 sm:text-xl dark:text-white">
            Subtitle Utility &amp; Repair Toolkit
          </h2>
          <p className="mt-0.5 text-xs text-slate-600 sm:text-sm dark:text-slate-400">
            Pure, immutable AST transformations with live before/after previews
            and instant save.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {nonEmptyTabs.length > 0 && (
            <select
              aria-label="Select active Studio subtitle document"
              value={selectedTab?.id ?? ""}
              onChange={(e) => onSelectStudioTab(e.target.value)}
              className="h-9 max-w-[230px] rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-900 outline-none focus:border-sky-500 dark:border-white/10 dark:bg-[#111827] dark:text-white"
            >
              {nonEmptyTabs.map((tab) => (
                <option key={tab.id} value={tab.id}>
                  {tab.doc.fileName} ({tab.doc.cues.length} cues)
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            onClick={() => void onOpenSubtitleFiles()}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800 shadow-2xs transition hover:border-sky-400 hover:text-sky-700 dark:border-white/10 dark:bg-[#111827] dark:text-slate-200 dark:hover:border-sky-500/50 dark:hover:text-sky-300"
          >
            <FolderOpen className="h-3.5 w-3.5 text-sky-500" />
            <span>Open Subtitle File</span>
          </button>

          <button
            type="button"
            onClick={onSwitchToStudio}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-sky-500/30 bg-sky-500/10 px-3.5 text-xs font-semibold text-sky-700 transition hover:bg-sky-500/20 dark:border-sky-400/30 dark:text-sky-300"
          >
            <span>Open in Studio</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Confirmation / Error Banner */}
      {banner && (
        <div
          role="status"
          className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
            banner.tone === "ok"
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200"
              : "border-rose-500/30 bg-rose-500/10 text-rose-800 dark:text-rose-200"
          }`}
        >
          <div className="flex min-w-0 items-center gap-2">
            {banner.tone === "ok" ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0 text-rose-500" />
            )}
            <span>{banner.text}</span>
          </div>
          {banner.canJumpToStudio && (
            <button
              type="button"
              onClick={onSwitchToStudio}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-emerald-500"
            >
              <span>View in Studio</span>
              <ArrowRight className="h-3 w-3" />
            </button>
          )}
        </div>
      )}

      {/* 4 Horizontally Scrollable Tool Tabs */}
      <div
        role="tablist"
        aria-label="Subtitle utility tools"
        className="flex flex-nowrap items-center gap-1.5 overflow-x-auto rounded-2xl border border-slate-200 bg-white p-1.5 no-scrollbar dark:border-white/8 dark:bg-[#111827]"
      >
        {(
          [
            { id: "sync", label: "Timing & Sync", icon: Clock },
            { id: "repair", label: "Auto-Repair & Wrap", icon: Wand2 },
            { id: "clean", label: "SDH & Tag Cleaner", icon: Eraser },
            { id: "dual", label: "Dual-Subtitle Merger", icon: Layers },
          ] as const
        ).map(({ id, label, icon: Icon }) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              role="tab"
              type="button"
              aria-selected={isActive}
              onClick={() => setActiveTab(id)}
              className={`inline-flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-medium transition ${
                isActive
                  ? "bg-sky-600 text-white shadow-xs"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/8 dark:hover:text-white"
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      {/* Empty State Prompt (for single-doc tabs) */}
      {!activeDoc && activeTab !== "dual" && (
        <div className="rounded-2xl border-2 border-dashed border-slate-300 bg-white/80 p-8 text-center dark:border-white/12 dark:bg-[#111827]/60">
          <FolderOpen className="mx-auto h-7 w-7 text-sky-500" />
          <p className="mt-2 text-sm font-semibold text-slate-900 dark:text-white">
            Open a subtitle file to begin repairing or syncing
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Files opened here are added to your Studio workspace and protected
            by automatic safety Snapshots + Undo.
          </p>
          <button
            type="button"
            onClick={() => void onOpenSubtitleFiles()}
            className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-sky-500"
          >
            <FolderOpen className="h-3.5 w-3.5" />
            <span>Open Subtitle File</span>
          </button>
        </div>
      )}

      {/* TAB 1: TIMING & SYNC */}
      {activeTab === "sync" && activeDoc && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* Global Time Shift */}
          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs sm:p-5 dark:border-white/8 dark:bg-[#111827]">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Global Time Shift (± ms)
            </h3>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Shift all timestamps forward or backward (clamps cleanly at
              00:00:00,000).
            </p>

            <div className="mt-3.5 flex flex-wrap items-center gap-2">
              <input
                type="number"
                aria-label="Global shift milliseconds"
                value={shiftMs}
                onChange={(e) => setShiftMs(Number(e.target.value) || 0)}
                className="h-9 w-32 rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-white/10 dark:bg-[#0B101B] dark:text-white"
              />
              {[-1000, -500, -100, 100, 500, 1000].map((delta) => (
                <button
                  key={delta}
                  type="button"
                  onClick={() => setShiftMs((prev) => prev + delta)}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 font-mono text-[11px] font-medium text-slate-700 transition hover:border-sky-400 hover:text-sky-700 dark:border-white/10 dark:bg-[#0B101B] dark:text-slate-300 dark:hover:border-sky-500/50 dark:hover:text-sky-300"
                >
                  {delta > 0 ? `+${delta}` : delta}
                </button>
              ))}
            </div>

            {shiftPreviewDoc && activeDoc.cues.length > 0 && (
              <div className="mt-3.5 rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] dark:border-white/8 dark:bg-[#0B101B]">
                <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Preview (first 3 cues)
                </div>
                {activeDoc.cues.slice(0, 3).map((cue, i) => (
                  <div
                    key={cue.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-1 text-slate-600 dark:text-slate-400"
                  >
                    <span>
                      #{cue.index} {formatSrtTimestamp(cue.startMs)} →{" "}
                      <span className="font-semibold text-sky-700 dark:text-sky-300">
                        {formatSrtTimestamp(shiftPreviewDoc.cues[i].startMs)}
                      </span>
                    </span>
                    <span className="max-w-[180px] truncate text-slate-500 dark:text-slate-500">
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
                  void saveDocumentDirect(shiftPreviewDoc, {
                    suffix: ".shifted",
                    label: `Global Time Shift (${shiftMs}ms)`,
                  })
                }
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 text-xs font-semibold text-white transition hover:bg-sky-500"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Apply &amp; Save</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  shiftPreviewDoc &&
                  handleApplyToWorkspace(
                    shiftPreviewDoc,
                    `Global Time Shift (${shiftMs}ms)`
                  )
                }
                className="inline-flex h-9 items-center rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-xs font-medium text-slate-800 transition hover:bg-slate-100 dark:border-white/10 dark:bg-[#182235] dark:text-slate-200 dark:hover:bg-white/10"
              >
                Apply to Workspace
              </button>
            </div>
          </section>

          {/* Frame-Rate (FPS) Conversion */}
          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs sm:p-5 dark:border-white/8 dark:bg-[#111827]">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Frame-Rate (FPS) Conversion
            </h3>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Fix PAL/NTSC speed mismatch by scaling timestamps by{" "}
              <code className="font-mono text-slate-700 dark:text-slate-300">
                fromFps / toFps
              </code>
              .
            </p>

            <div className="mt-3.5 grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  From FPS
                </span>
                <select
                  aria-label="From FPS"
                  value={String(fromFps)}
                  onChange={(e) => setFromFps(Number(e.target.value))}
                  className="h-9 rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-white/10 dark:bg-[#0B101B] dark:text-white"
                >
                  {FPS_OPTIONS.map((v) => (
                    <option key={v} value={String(v)}>
                      {v} fps
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  To FPS
                </span>
                <select
                  aria-label="To FPS"
                  value={String(toFps)}
                  onChange={(e) => setToFps(Number(e.target.value))}
                  className="h-9 rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-white/10 dark:bg-[#0B101B] dark:text-white"
                >
                  {FPS_OPTIONS.map((v) => (
                    <option key={v} value={String(v)}>
                      {v} fps
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {fpsPreviewDoc && activeDoc.cues.length > 0 && (
              <div className="mt-3.5 rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] text-slate-600 dark:border-white/8 dark:bg-[#0B101B] dark:text-slate-400">
                <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Last Cue Timing Preview (#{activeDoc.cues.length})
                </div>
                <div>
                  {formatSrtTimestamp(
                    activeDoc.cues[activeDoc.cues.length - 1].startMs
                  )}{" "}
                  →{" "}
                  <span className="font-semibold text-sky-700 dark:text-sky-300">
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
                  void saveDocumentDirect(fpsPreviewDoc, {
                    suffix: `.${toFps}fps`,
                    label: `FPS ${fromFps} → ${toFps}`,
                  })
                }
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 text-xs font-semibold text-white transition hover:bg-sky-500"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Apply &amp; Save</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  fpsPreviewDoc &&
                  handleApplyToWorkspace(
                    fpsPreviewDoc,
                    `FPS Conversion (${fromFps} → ${toFps})`
                  )
                }
                className="inline-flex h-9 items-center rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-xs font-medium text-slate-800 transition hover:bg-slate-100 dark:border-white/10 dark:bg-[#182235] dark:text-slate-200 dark:hover:bg-white/10"
              >
                Apply to Workspace
              </button>
            </div>
          </section>

          {/* Two-Point Drift Sync */}
          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs sm:p-5 dark:border-white/8 dark:bg-[#111827]">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Two-Point Drift Sync
                </h3>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Set an early and late anchor point to linearly correct both
                  offset and playback drift.
                </p>
              </div>
              {activeDoc.cues.length >= 2 && (
                <button
                  type="button"
                  onClick={() => {
                    handleApplyAnchorFromCue(1, 1);
                    handleApplyAnchorFromCue(2, activeDoc.cues.length);
                  }}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-600 transition hover:border-sky-400 hover:text-sky-700 dark:border-white/10 dark:bg-[#0B101B] dark:text-slate-300"
                >
                  Use First &amp; Last Cues
                </button>
              )}
            </div>

            <div className="mt-3.5 grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Anchor 1 Current
                </span>
                <input
                  value={p1Current}
                  onChange={(e) => setP1Current(e.target.value)}
                  className="h-9 rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-white/10 dark:bg-[#0B101B] dark:text-white"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Anchor 1 Target
                </span>
                <input
                  value={p1Target}
                  onChange={(e) => setP1Target(e.target.value)}
                  className="h-9 rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-white/10 dark:bg-[#0B101B] dark:text-white"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Anchor 2 Current
                </span>
                <input
                  value={p2Current}
                  onChange={(e) => setP2Current(e.target.value)}
                  className="h-9 rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-white/10 dark:bg-[#0B101B] dark:text-white"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Anchor 2 Target
                </span>
                <input
                  value={p2Target}
                  onChange={(e) => setP2Target(e.target.value)}
                  className="h-9 rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-white/10 dark:bg-[#0B101B] dark:text-white"
                />
              </label>
            </div>

            {twoPointResult.error ? (
              <p className="mt-2.5 text-xs text-rose-600 dark:text-rose-400">
                {twoPointResult.error}
              </p>
            ) : (
              twoPointResult.doc &&
              activeDoc.cues.length > 0 && (
                <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] text-slate-600 dark:border-white/8 dark:bg-[#0B101B] dark:text-slate-400">
                  <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Drift Preview (first &amp; last cue)
                  </div>
                  <div className="space-y-1">
                    <div>
                      #1 {formatSrtTimestamp(activeDoc.cues[0].startMs)} →{" "}
                      <span className="font-semibold text-sky-700 dark:text-sky-300">
                        {formatSrtTimestamp(twoPointResult.doc.cues[0].startMs)}
                      </span>
                    </div>
                    {activeDoc.cues.length > 1 && (
                      <div>
                        #{activeDoc.cues.length}{" "}
                        {formatSrtTimestamp(
                          activeDoc.cues[activeDoc.cues.length - 1].startMs
                        )}{" "}
                        →{" "}
                        <span className="font-semibold text-sky-700 dark:text-sky-300">
                          {formatSrtTimestamp(
                            twoPointResult.doc.cues[
                              twoPointResult.doc.cues.length - 1
                            ].startMs
                          )}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              )
            )}

            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={!twoPointResult.doc}
                onClick={() =>
                  twoPointResult.doc &&
                  void saveDocumentDirect(twoPointResult.doc, {
                    suffix: ".synced",
                    label: "Two-Point Drift Sync",
                  })
                }
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 text-xs font-semibold text-white transition hover:bg-sky-500 disabled:opacity-45"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Apply &amp; Save</span>
              </button>
              <button
                type="button"
                disabled={!twoPointResult.doc}
                onClick={() =>
                  twoPointResult.doc &&
                  handleApplyToWorkspace(
                    twoPointResult.doc,
                    "Two-Point Drift Sync"
                  )
                }
                className="inline-flex h-9 items-center rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-xs font-medium text-slate-800 transition hover:bg-slate-100 disabled:opacity-45 dark:border-white/10 dark:bg-[#182235] dark:text-slate-200 dark:hover:bg-white/10"
              >
                Apply to Workspace
              </button>
            </div>
          </section>

          {/* Split or Merge Files */}
          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs sm:p-5 dark:border-white/8 dark:bg-[#111827]">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
              <Scissors className="h-4 w-4 text-sky-500" />
              <span>Split or Merge Files</span>
            </h3>

            {/* Split */}
            <div className="mt-3 border-b border-slate-200 pb-4 dark:border-white/8">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Split Active File
                </span>
                <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[11px] dark:border-white/10 dark:bg-[#0B101B]">
                  <button
                    type="button"
                    onClick={() => setSplitMode("timestamp")}
                    className={`rounded-md px-2 py-0.5 font-medium transition ${
                      splitMode === "timestamp"
                        ? "bg-white text-sky-700 shadow-2xs dark:bg-[#182235] dark:text-sky-300"
                        : "text-slate-500 dark:text-slate-400"
                    }`}
                  >
                    Timestamp
                  </button>
                  <button
                    type="button"
                    onClick={() => setSplitMode("cue-index")}
                    className={`rounded-md px-2 py-0.5 font-medium transition ${
                      splitMode === "cue-index"
                        ? "bg-white text-sky-700 shadow-2xs dark:bg-[#182235] dark:text-sky-300"
                        : "text-slate-500 dark:text-slate-400"
                    }`}
                  >
                    Cue Index
                  </button>
                </div>
              </div>

              <div className="mt-2.5 flex flex-wrap items-center gap-2.5">
                {splitMode === "timestamp" ? (
                  <input
                    aria-label="Split timestamp"
                    value={splitTimeStr}
                    onChange={(e) => setSplitTimeStr(e.target.value)}
                    className="h-9 w-36 rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-white/10 dark:bg-[#0B101B] dark:text-white"
                  />
                ) : (
                  <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
                    <span>Start Part 2 at cue #</span>
                    <input
                      type="number"
                      min={1}
                      max={Math.max(1, activeDoc.cues.length)}
                      value={splitCueIndex}
                      onChange={(e) =>
                        setSplitCueIndex(Math.max(1, Number(e.target.value) || 1))
                      }
                      className="h-9 w-20 rounded-xl border border-slate-200 bg-slate-50 px-2.5 font-mono text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-white/10 dark:bg-[#0B101B] dark:text-white"
                    />
                  </label>
                )}

                <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={resetPart2ToZero}
                    onChange={(e) => setResetPart2ToZero(e.target.checked)}
                    className="h-3.5 w-3.5 accent-sky-600"
                  />
                  <span>Reset Part 2 to 00:00:00</span>
                </label>
              </div>

              {splitPreview && (
                <div className="mt-2.5 flex flex-wrap items-center gap-2 font-mono text-[11px] text-slate-600 dark:text-slate-400">
                  <span className="rounded-md bg-slate-100 px-2 py-0.5 dark:bg-white/8">
                    Part 1: {splitPreview.part1.cues.length} cues
                  </span>
                  <span className="rounded-md bg-slate-100 px-2 py-0.5 dark:bg-white/8">
                    Part 2: {splitPreview.part2.cues.length} cues
                  </span>
                </div>
              )}

              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={!splitPreview}
                  onClick={() =>
                    splitPreview &&
                    void saveDocumentDirect(splitPreview.part1, {
                      label: "Split Part 1",
                    })
                  }
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-medium text-slate-800 transition hover:bg-slate-100 disabled:opacity-45 dark:border-white/10 dark:bg-[#182235] dark:text-slate-200"
                >
                  <Download className="h-3 w-3" />
                  <span>Save Part 1</span>
                </button>
                <button
                  type="button"
                  disabled={!splitPreview}
                  onClick={() =>
                    splitPreview &&
                    void saveDocumentDirect(splitPreview.part2, {
                      label: "Split Part 2",
                    })
                  }
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-medium text-slate-800 transition hover:bg-slate-100 disabled:opacity-45 dark:border-white/10 dark:bg-[#182235] dark:text-slate-200"
                >
                  <Download className="h-3 w-3" />
                  <span>Save Part 2</span>
                </button>
                <button
                  type="button"
                  disabled={!splitPreview}
                  onClick={() => void handleSaveSplitZip()}
                  className="inline-flex h-8 items-center gap-1 rounded-lg bg-sky-600 px-2.5 text-xs font-semibold text-white transition hover:bg-sky-500 disabled:opacity-45"
                >
                  <Archive className="h-3 w-3" />
                  <span>Save ZIP</span>
                </button>
                <button
                  type="button"
                  disabled={!splitPreview}
                  onClick={() =>
                    splitPreview &&
                    onOpenDocsInStudio([splitPreview.part1, splitPreview.part2])
                  }
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-sky-500/30 bg-sky-500/10 px-2.5 text-xs font-medium text-sky-700 transition hover:bg-sky-500/20 disabled:opacity-45 dark:text-sky-300"
                >
                  <span>Open Both in Studio</span>
                </button>
              </div>
            </div>

            {/* Merge */}
            <div className="mt-4">
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Merge Two Files (Append Part 2)
              </div>
              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                {nonEmptyTabs.length > 1 && (
                  <select
                    aria-label="Pick open Studio tab as Part 2"
                    value={mergePart2SourceTabId}
                    onChange={(e) => {
                      const id = e.target.value;
                      setMergePart2SourceTabId(id);
                      if (id && activeDoc.cues.length > 0 && mergeOffsetMs === 0) {
                        setMergeOffsetMs(
                          activeDoc.cues[activeDoc.cues.length - 1].endMs + 500
                        );
                      }
                    }}
                    className="h-9 max-w-[200px] rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-xs text-slate-800 outline-none focus:border-sky-500 dark:border-white/10 dark:bg-[#0B101B] dark:text-slate-200"
                  >
                    <option value="">Choose open Studio tab…</option>
                    {nonEmptyTabs.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.doc.fileName} ({t.doc.cues.length})
                      </option>
                    ))}
                  </select>
                )}

                <button
                  type="button"
                  onClick={() => void handlePickCustomSubtitle("merge-part2")}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-700 transition hover:border-sky-400 hover:text-sky-700 dark:border-white/10 dark:bg-[#0B101B] dark:text-slate-200"
                >
                  <FolderOpen className="h-3.5 w-3.5 text-sky-500" />
                  <span>
                    {mergePart2Doc
                      ? `Part 2: ${mergePart2Doc.fileName}`
                      : "Pick Part 2 File…"}
                  </span>
                </button>
              </div>

              <div className="mt-2.5 flex flex-wrap items-center gap-3">
                <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                  <span>Part 2 Offset (ms):</span>
                  <input
                    type="number"
                    value={mergeOffsetMs}
                    onChange={(e) =>
                      setMergeOffsetMs(Number(e.target.value) || 0)
                    }
                    className="h-8 w-28 rounded-lg border border-slate-200 bg-slate-50 px-2.5 font-mono text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-white/10 dark:bg-[#0B101B] dark:text-white"
                  />
                </label>

                {mergePreview && (
                  <span className="rounded-md bg-emerald-500/12 px-2 py-0.5 font-mono text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                    Merged: {mergePreview.cues.length} cues
                  </span>
                )}
              </div>

              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={!mergePreview}
                  onClick={() =>
                    mergePreview &&
                    void saveDocumentDirect(mergePreview, {
                      suffix: ".merged",
                      label: "Merged Subtitle",
                    })
                  }
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 text-xs font-semibold text-white transition hover:bg-sky-500 disabled:opacity-45"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Apply &amp; Save</span>
                </button>
                <button
                  type="button"
                  disabled={!mergePreview}
                  onClick={() =>
                    mergePreview && onOpenDocsInStudio([mergePreview])
                  }
                  className="inline-flex h-9 items-center rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-xs font-medium text-slate-800 transition hover:bg-slate-100 disabled:opacity-45 dark:border-white/10 dark:bg-[#182235] dark:text-slate-200 dark:hover:bg-white/10"
                >
                  Open in Studio
                </button>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* TAB 2: AUTO-REPAIR & WRAP */}
      {activeTab === "repair" &&
        activeDoc &&
        repairPipelinePreview &&
        wrapPipelinePreview && (
          <div className="space-y-4">
            {/* QC Profile Preset Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-2xs dark:border-white/8 dark:bg-[#111827]">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-semibold text-slate-700 dark:text-slate-200">
                  QC Profile Preset:
                </span>
                <select
                  aria-label="QC profile preset"
                  value={selectedQcProfile}
                  onChange={(e) =>
                    handleSelectQcProfilePreset(e.target.value as QcProfileId)
                  }
                  className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-medium text-slate-900 outline-none focus:border-sky-500 dark:border-white/10 dark:bg-[#0B101B] dark:text-white"
                >
                  {QC_PROFILE_LIST.map((profile) => (
                    <option key={profile.id} value={profile.id}>
                      {profile.label} ({profile.maxCharsPerLine} CPL ·{" "}
                      {profile.maxCps} CPS)
                    </option>
                  ))}
                </select>
              </div>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Adjusts default gap, duration, and max line length — fine-tune
                individually below.
              </span>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {/* Auto-Repair Card */}
              <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs sm:p-5 dark:border-white/8 dark:bg-[#111827]">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  1-Click Auto-Repair
                </h3>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Sort out-of-order cues, drop empty/duplicate entries, fix
                  reversed timings, and clamp overlaps.
                </p>

                <div className="mt-3.5 grid grid-cols-2 gap-3">
                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      Min Overlap Gap (ms)
                    </span>
                    <input
                      type="number"
                      min={0}
                      value={minGapMs}
                      onChange={(e) =>
                        setMinGapMs(Math.max(0, Number(e.target.value) || 0))
                      }
                      className="h-9 rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-white/10 dark:bg-[#0B101B] dark:text-white"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      Min Reversed Duration (ms)
                    </span>
                    <input
                      type="number"
                      min={100}
                      value={minDurationMs}
                      onChange={(e) =>
                        setMinDurationMs(
                          Math.max(100, Number(e.target.value) || 1000)
                        )
                      }
                      className="h-9 rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-white/10 dark:bg-[#0B101B] dark:text-white"
                    />
                  </label>
                </div>

                <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2">
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={removeEmpty}
                      onChange={(e) => setRemoveEmpty(e.target.checked)}
                      className="h-4 w-4 accent-sky-600"
                    />
                    <span>Remove empty cues</span>
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={dedupeExact}
                      onChange={(e) => setDedupeExact(e.target.checked)}
                      className="h-4 w-4 accent-sky-600"
                    />
                    <span>Dedupe consecutive duplicates</span>
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={includeWrapInRepair}
                      onChange={(e) => setIncludeWrapInRepair(e.target.checked)}
                      className="h-4 w-4 accent-sky-600"
                    />
                    <span>Also Smart Wrap ({maxCharsPerLine} CPL)</span>
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={includeEllipsisInRepair}
                      onChange={(e) =>
                        setIncludeEllipsisInRepair(e.target.checked)
                      }
                      className="h-4 w-4 accent-sky-600"
                    />
                    <span>Normalize ellipsis (…)</span>
                  </label>
                </div>

                {/* Live Repair Stats */}
                <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {[
                    {
                      label: "Removed Empty",
                      value: repairPipelinePreview.stats.removedEmpty,
                    },
                    {
                      label: "Deduped",
                      value: repairPipelinePreview.stats.removedDuplicates,
                    },
                    {
                      label: "Fixed Reversed",
                      value: repairPipelinePreview.stats.fixedReversed,
                    },
                    {
                      label: "Clamped Overlaps",
                      value: repairPipelinePreview.stats.clampedOverlaps,
                    },
                    {
                      label: "Reordered",
                      value: repairPipelinePreview.stats.reordered ? "Yes" : "No",
                    },
                    {
                      label: "Output Cues",
                      value: repairPipelinePreview.doc.cues.length,
                    },
                  ].map((stat) => (
                    <div
                      key={stat.label}
                      className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 dark:border-white/8 dark:bg-[#0B101B]"
                    >
                      <div className="text-[10px] text-slate-500 dark:text-slate-400">
                        {stat.label}
                      </div>
                      <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-white">
                        {stat.value}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="mt-4 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      void saveDocumentDirect(repairPipelinePreview.doc, {
                        suffix: ".repaired",
                        label: "Auto-Repair",
                      })
                    }
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 text-xs font-semibold text-white transition hover:bg-sky-500"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Apply &amp; Save</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleApplyToWorkspace(
                        repairPipelinePreview.doc,
                        "Auto-Repair"
                      )
                    }
                    className="inline-flex h-9 items-center rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-xs font-medium text-slate-800 transition hover:bg-slate-100 dark:border-white/10 dark:bg-[#182235] dark:text-slate-200 dark:hover:bg-white/10"
                  >
                    Apply to Workspace
                  </button>
                </div>
              </section>

              {/* Smart Wrap & Ellipsis Card */}
              <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs sm:p-5 dark:border-white/8 dark:bg-[#111827]">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Smart Wrap &amp; Ellipsis
                </h3>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Wrap long single-line cues into balanced 2-line breaks at
                  word boundaries and clean triple-dot ellipsis.
                </p>

                <div className="mt-3.5 flex flex-wrap items-center gap-3">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                    <span>Max chars/line:</span>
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
                      className="h-9 w-20 rounded-xl border border-slate-200 bg-slate-50 px-2.5 font-mono text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-white/10 dark:bg-[#0B101B] dark:text-white"
                    />
                  </label>

                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={normalizeEllipsisInWrap}
                      onChange={(e) =>
                        setNormalizeEllipsisInWrap(e.target.checked)
                      }
                      className="h-4 w-4 accent-sky-600"
                    />
                    <span>Normalize ellipsis (…)</span>
                  </label>

                  <span className="rounded-md bg-sky-500/12 px-2 py-1 font-mono text-[11px] font-medium text-sky-700 dark:text-sky-300">
                    {wrapPipelinePreview.changedPairs.length} cue(s) changed
                  </span>
                </div>

                <div className="mt-3.5 space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-white/8 dark:bg-[#0B101B]">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Preview (first 3 changed cues)
                  </div>
                  {wrapPipelinePreview.changedPairs.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      All cues already fit within {maxCharsPerLine} characters
                      per line.
                    </p>
                  ) : (
                    wrapPipelinePreview.changedPairs
                      .slice(0, 3)
                      .map(({ before, after }) => (
                        <div
                          key={before.id}
                          className="grid gap-2 border-t border-slate-200/80 pt-2 text-[11px] first:border-t-0 first:pt-0 sm:grid-cols-2 dark:border-white/8"
                        >
                          <pre className="whitespace-pre-wrap font-mono text-slate-500 dark:text-slate-400">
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
                      void saveDocumentDirect(wrapPipelinePreview.doc, {
                        suffix: ".wrapped",
                        label: "Smart Wrap & Ellipsis",
                      })
                    }
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 text-xs font-semibold text-white transition hover:bg-sky-500"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Apply &amp; Save</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleApplyToWorkspace(
                        wrapPipelinePreview.doc,
                        "Smart Wrap & Ellipsis"
                      )
                    }
                    className="inline-flex h-9 items-center rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-xs font-medium text-slate-800 transition hover:bg-slate-100 dark:border-white/10 dark:bg-[#182235] dark:text-slate-200 dark:hover:bg-white/10"
                  >
                    Apply to Workspace
                  </button>
                </div>
              </section>
            </div>
          </div>
        )}

      {/* TAB 3: SDH & TAG CLEANER */}
      {activeTab === "clean" && activeDoc && sdhPreview && (
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs sm:p-5 dark:border-white/8 dark:bg-[#111827]">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                SDH &amp; Formatting Tag Cleaner
              </h3>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Remove hearing-impaired sound cues, speaker prefixes, music
                notes, and inline HTML/ASS tags with live before/after preview.
              </p>
            </div>
            <div className="flex items-center gap-2 font-mono text-xs">
              <span className="rounded-lg bg-emerald-500/12 px-2.5 py-1 font-medium text-emerald-700 dark:text-emerald-300">
                {sdhPreview.affectedCues} affected
              </span>
              <span className="rounded-lg bg-amber-500/12 px-2.5 py-1 font-medium text-amber-800 dark:text-amber-300">
                {sdhPreview.removedCues} removed
              </span>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {[
              {
                label: "Remove [brackets] sound effects",
                checked: removeBrackets,
                onChange: setRemoveBrackets,
              },
              {
                label: "Remove (parentheses) SDH cues",
                checked: removeParens,
                onChange: setRemoveParens,
              },
              {
                label: "Remove ♪ music notes & lyrics",
                checked: removeMusic,
                onChange: setRemoveMusic,
              },
              {
                label: "Remove SPEAKER: uppercase labels",
                checked: removeSpeakerLabels,
                onChange: setRemoveSpeakerLabels,
              },
              {
                label: "Strip HTML & ASS {...} override tags",
                checked: stripTags,
                onChange: setStripTags,
              },
              {
                label: "Normalize whitespace & drop empty cues",
                checked: dropEmptyCues,
                onChange: setDropEmptyCues,
              },
            ].map((opt) => (
              <label
                key={opt.label}
                className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-800 transition hover:border-sky-400/60 dark:border-white/8 dark:bg-[#0B101B] dark:text-slate-200"
              >
                <input
                  type="checkbox"
                  checked={opt.checked}
                  onChange={(e) => opt.onChange(e.target.checked)}
                  className="h-4 w-4 shrink-0 accent-sky-600"
                />
                <span>{opt.label}</span>
              </label>
            ))}
          </div>

          {/* Live Before / After Preview */}
          <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-white/8 dark:bg-[#0B101B]">
            <div className="mb-2.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Live Before / After Preview (first 5 modified cues)
            </div>
            {sdhPreview.previewPairs.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                No cues match the currently selected cleaning rules.
              </p>
            ) : (
              <div className="divide-y divide-slate-200/80 dark:divide-white/8">
                {sdhPreview.previewPairs.map(({ before, after }) => (
                  <div
                    key={before.id}
                    className="grid gap-3 py-2.5 text-xs first:pt-0 last:pb-0 sm:grid-cols-2"
                  >
                    <div>
                      <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                        #{before.index} Before
                      </span>
                      <pre className="mt-1 whitespace-pre-wrap font-mono text-[11px] text-rose-700 dark:text-rose-300">
                        {before.rawText}
                      </pre>
                    </div>
                    <div>
                      <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                        After
                      </span>
                      {after ? (
                        <pre className="mt-1 whitespace-pre-wrap font-mono text-[11px] text-emerald-700 dark:text-emerald-300">
                          {after.rawText}
                        </pre>
                      ) : (
                        <p className="mt-1 font-mono text-[11px] italic text-amber-600 dark:text-amber-400">
                          (cue dropped)
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() =>
                void saveDocumentDirect(sdhPreview.doc, {
                  suffix: ".clean",
                  label: "SDH & Tag Cleaner",
                })
              }
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 text-xs font-semibold text-white transition hover:bg-sky-500"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Apply &amp; Save</span>
            </button>
            <button
              type="button"
              onClick={() =>
                handleApplyToWorkspace(sdhPreview.doc, "SDH Clean")
              }
              className="inline-flex h-9 items-center rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-xs font-medium text-slate-800 transition hover:bg-slate-100 dark:border-white/10 dark:bg-[#182235] dark:text-slate-200 dark:hover:bg-white/10"
            >
              Apply to Workspace
            </button>
          </div>
        </section>
      )}

      {/* TAB 4: DUAL-SUBTITLE MERGER */}
      {activeTab === "dual" && (
        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs sm:p-5 dark:border-white/8 dark:bg-[#111827]">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Dual-Subtitle Merger
            </h3>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Align a secondary language track onto a primary subtitle file by
              timestamp overlap and save Dual-Style ASS or Stacked SRT.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {/* Primary Track Picker */}
            <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-white/8 dark:bg-[#0B101B]">
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                1. Primary Track (Source / Base Timing)
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {nonEmptyTabs.length > 0 && (
                  <select
                    aria-label="Select Primary Studio tab"
                    value={dualPrimaryTabId}
                    onChange={(e) => {
                      setDualPrimaryTabId(e.target.value);
                      if (e.target.value) setDualPrimaryCustomDoc(null);
                    }}
                    className="h-9 min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-white/10 dark:bg-[#111827] dark:text-white"
                  >
                    <option value="">
                      {activeDoc
                        ? `Active Tab (${activeDoc.fileName})`
                        : "Select Studio tab…"}
                    </option>
                    {nonEmptyTabs.map((tab) => (
                      <option key={tab.id} value={tab.id}>
                        {tab.doc.fileName} ({tab.doc.cues.length} cues)
                      </option>
                    ))}
                  </select>
                )}
                <button
                  type="button"
                  onClick={() => void handlePickCustomSubtitle("dual-primary")}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition hover:border-sky-400 hover:text-sky-700 dark:border-white/10 dark:bg-[#111827] dark:text-slate-200"
                >
                  <FolderOpen className="h-3.5 w-3.5 text-sky-500" />
                  <span>Load File…</span>
                </button>
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {dualPrimaryDoc
                  ? `Selected: ${dualPrimaryDoc.fileName} (${dualPrimaryDoc.cues.length} cues)`
                  : "No primary track selected yet."}
              </div>
            </div>

            {/* Secondary Track Picker */}
            <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-white/8 dark:bg-[#0B101B]">
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                2. Secondary Track (Translation)
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {nonEmptyTabs.length > 0 && (
                  <select
                    aria-label="Select Secondary Studio tab"
                    value={dualSecondaryTabId}
                    onChange={(e) => {
                      setDualSecondaryTabId(e.target.value);
                      if (e.target.value) setDualSecondaryCustomDoc(null);
                    }}
                    className="h-9 min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-white/10 dark:bg-[#111827] dark:text-white"
                  >
                    <option value="">Choose open Studio tab…</option>
                    {nonEmptyTabs.map((tab) => (
                      <option key={tab.id} value={tab.id}>
                        {tab.doc.fileName} ({tab.doc.cues.length} cues)
                      </option>
                    ))}
                  </select>
                )}
                <button
                  type="button"
                  onClick={() => void handlePickCustomSubtitle("dual-secondary")}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition hover:border-sky-400 hover:text-sky-700 dark:border-white/10 dark:bg-[#111827] dark:text-slate-200"
                >
                  <FolderOpen className="h-3.5 w-3.5 text-sky-500" />
                  <span>Load File…</span>
                </button>
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {dualSecondaryDoc
                  ? `Selected: ${dualSecondaryDoc.fileName} (${dualSecondaryDoc.cues.length} cues)`
                  : "Pick an open tab or load a secondary subtitle file."}
              </div>
            </div>
          </div>

          {/* Dual Merger Options */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4 dark:border-white/8">
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                <span>Tolerance (ms):</span>
                <input
                  type="number"
                  min={0}
                  max={5000}
                  step={50}
                  value={dualToleranceMs}
                  onChange={(e) =>
                    setDualToleranceMs(Math.max(0, Number(e.target.value) || 0))
                  }
                  className="h-8 w-20 rounded-lg border border-slate-200 bg-slate-50 px-2 font-mono text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-white/10 dark:bg-[#0B101B] dark:text-white"
                />
              </label>

              <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                <span>Format:</span>
                <select
                  aria-label="Dual output format"
                  value={dualOutputFormat}
                  onChange={(e) =>
                    setDualOutputFormat(e.target.value as DualOutputFormat)
                  }
                  className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-white/10 dark:bg-[#0B101B] dark:text-white"
                >
                  <option value="ass">ASS Dual-Style (.ass)</option>
                  <option value="srt">SRT Stacked Lines (.srt)</option>
                </select>
              </label>

              {dualOutputFormat === "srt" && (
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                  <span>Order:</span>
                  <select
                    aria-label="Dual subtitle line order"
                    value={dualLineOrder}
                    onChange={(e) =>
                      setDualLineOrder(e.target.value as DualLineOrder)
                    }
                    className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-white/10 dark:bg-[#0B101B] dark:text-white"
                  >
                    <option value="target-top">Secondary Top / Primary Bottom</option>
                    <option value="source-top">Primary Top / Secondary Bottom</option>
                  </select>
                </label>
              )}
            </div>

            {dualPreview && (
              <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
                <span className="rounded-lg bg-emerald-500/12 px-2.5 py-1 font-medium text-emerald-700 dark:text-emerald-300">
                  {dualPreview.matchedCount} matched
                </span>
                <span className="rounded-lg bg-amber-500/12 px-2.5 py-1 font-medium text-amber-800 dark:text-amber-300">
                  {dualPreview.unmatchedSecondaryCount} unmatched
                </span>
              </div>
            )}
          </div>

          {dualPreview && (
            <>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-white/8 dark:bg-[#0B101B]">
                <div className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Merged Bilingual Preview (first 5 cues)
                </div>
                <div className="divide-y divide-slate-200/80 text-xs dark:divide-white/8">
                  {dualPreview.doc.cues.slice(0, 5).map((cue) => (
                    <div
                      key={cue.id}
                      className="grid gap-2 py-2 first:pt-0 last:pb-0 sm:grid-cols-[112px_1fr_1fr]"
                    >
                      <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {formatSrtTimestamp(cue.startMs)}
                      </span>
                      <span className="whitespace-pre-wrap text-slate-800 dark:text-slate-200">
                        {dualLineOrder === "target-top"
                          ? cue.translatedText || "—"
                          : cue.plainText}
                      </span>
                      <span className="whitespace-pre-wrap text-sky-700 dark:text-sky-300">
                        {dualLineOrder === "target-top"
                          ? cue.plainText
                          : cue.translatedText || "—"}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() =>
                    void saveDocumentDirect(dualPreview.doc, {
                      formatOverride: dualOutputFormat,
                      bilingualMode: dualBilingualMode,
                      suffix: ".bilingual",
                      label:
                        dualOutputFormat === "ass"
                          ? "Dual-Style ASS"
                          : "Stacked SRT",
                    })
                  }
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 text-xs font-semibold text-white transition hover:bg-sky-500"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>
                    Apply &amp; Save (
                    {dualOutputFormat === "ass" ? ".ass" : ".srt"})
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenDocsInStudio([dualPreview.doc])}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-xs font-medium text-slate-800 transition hover:bg-slate-100 dark:border-white/10 dark:bg-[#182235] dark:text-slate-200 dark:hover:bg-white/10"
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
