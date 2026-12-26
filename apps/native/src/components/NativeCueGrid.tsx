import { useEffect, useRef } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  canSplitCue,
  formatSrtTimestamp,
  type CueQcResult,
  type SubtitleCue,
} from "@subtitle-studio/core/subtitles";
import {
  AlertTriangle,
  GitMerge,
  Lock,
  Play,
  Repeat,
  Scissors,
  Trash2,
  Unlock,
  X,
} from "lucide-react";
import { AutoResizeTextarea } from "./AutoResizeTextarea";

export interface ScrollToCueRequest {
  cueId: string;
  focusTarget?: boolean;
  nonce: number;
}

export interface NativeCueGridProps {
  cues: SubtitleCue[];
  allCueIndexById: Map<string, number>;
  totalCueCount: number;
  qcByCueId: Record<string, CueQcResult>;
  activeCueId: string | null;
  highlightedCueId?: string | null;
  selectedCueIds: ReadonlySet<string>;
  canMergeSelected: boolean;
  playingCueIds?: Set<string>;
  loopingCueId?: string | null;
  followPlayback?: boolean;
  scrollToCueRequest?: ScrollToCueRequest | null;
  isTranslating: boolean;
  onSelectCue: (cueId: string) => void;
  onToggleCueSelection: (cueId: string, shiftKey?: boolean) => void;
  onSelectAllVisible: () => void;
  onClearSelection: () => void;
  onMergeSelected: () => void;
  onBulkLockSelected: (locked: boolean) => void;
  onBulkDeleteSelected: () => void;
  onSeekToCue?: (cue: SubtitleCue) => void;
  onPlayLoopCue?: (cue: SubtitleCue) => void;
  onChangeSource: (cueId: string, nextText: string) => void;
  onChangeTarget: (cueId: string, nextText: string) => void;
  onToggleLock: (cueId: string) => void;
  onSplitCue: (cueId: string) => void;
  onMergeWithNext: (cueId: string) => void;
  onOpenVideoFile?: () => void;
  onOpenSubtitleFile?: () => void;
}

const QC_ISSUE_LABELS: Record<string, string> = {
  "invalid-timing": "Invalid Time",
  overlap: "Overlap",
  "high-cps": "High CPS",
  "too-long": "Too Long",
  "too-many-lines": "3+ Lines",
  "empty-translation": "Missing Target",
  "tag-mismatch": "Tag Mismatch",
  "duration-too-short": "Too Short",
  "duration-too-long": "Too Long Dur",
  "gap-too-small": "Small Gap",
  "glossary-drift": "Glossary Drift",
  "glossary-mismatch": "Term Lock",
};

export function NativeCueGrid({
  cues,
  allCueIndexById,
  totalCueCount,
  qcByCueId,
  activeCueId,
  highlightedCueId = null,
  selectedCueIds,
  canMergeSelected,
  playingCueIds,
  loopingCueId,
  followPlayback = false,
  scrollToCueRequest,
  isTranslating,
  onSelectCue,
  onToggleCueSelection,
  onSelectAllVisible,
  onClearSelection,
  onMergeSelected,
  onBulkLockSelected,
  onBulkDeleteSelected,
  onSeekToCue,
  onPlayLoopCue,
  onChangeSource,
  onChangeTarget,
  onToggleLock,
  onSplitCue,
  onMergeWithNext,
  onOpenVideoFile,
  onOpenSubtitleFile,
}: NativeCueGridProps) {
  const scrollParentRef = useRef<HTMLDivElement | null>(null);
  const manualScrollPauseUntilRef = useRef<number>(0);
  const hasFocusedInputRef = useRef<boolean>(false);
  const lastFollowedCueIdRef = useRef<string | null>(null);

  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: cues.length,
    getScrollElement: () => scrollParentRef.current,
    getItemKey: (index) => cues[index]?.id ?? index,
    estimateSize: () => 108,
    overscan: 6,
  });

  // Follow Playback auto-scroll (paused while editing a textarea or right after manual scroll)
  const primaryPlayingCueId =
    playingCueIds && playingCueIds.size > 0
      ? Array.from(playingCueIds)[0]
      : null;

  useEffect(() => {
    if (!followPlayback || !primaryPlayingCueId) return;
    if (primaryPlayingCueId === lastFollowedCueIdRef.current) return;
    if (hasFocusedInputRef.current) return;
    if (Date.now() < manualScrollPauseUntilRef.current) return;

    const idx = cues.findIndex((c) => c.id === primaryPlayingCueId);
    if (idx >= 0) {
      lastFollowedCueIdRef.current = primaryPlayingCueId;
      virtualizer.scrollToIndex(idx, { align: "center" });
    }
  }, [followPlayback, primaryPlayingCueId, cues, virtualizer]);

  // Explicit jump-and-focus request (e.g. Watch Mode "Edit Current Cue")
  useEffect(() => {
    if (!scrollToCueRequest) return;
    const idx = cues.findIndex((c) => c.id === scrollToCueRequest.cueId);
    if (idx < 0) return;

    virtualizer.scrollToIndex(idx, { align: "center" });
    if (scrollToCueRequest.focusTarget) {
      const targetId = `trg-${scrollToCueRequest.cueId}`;
      const timer = setTimeout(() => {
        const el = document.getElementById(
          targetId
        ) as HTMLTextAreaElement | null;
        if (el) {
          el.focus();
          el.setSelectionRange(el.value.length, el.value.length);
        }
      }, 60);
      return () => clearTimeout(timer);
    }
  }, [scrollToCueRequest, cues, virtualizer]);

  if (totalCueCount === 0) {
    return (
      <div className="flex h-64 flex-1 flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-slate-200 bg-white/60 p-6 text-center dark:border-white/10 dark:bg-[#111827]/60">
        <div className="space-y-1">
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
            No subtitles loaded yet
          </p>
          <p className="max-w-sm text-xs text-slate-500 dark:text-slate-400">
            Open a video with embedded subtitles or load a subtitle file
            (.srt, .vtt, .ass) to start editing and translating.
          </p>
        </div>
        {(onOpenVideoFile || onOpenSubtitleFile) && (
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            {onOpenVideoFile && (
              <button
                type="button"
                onClick={onOpenVideoFile}
                className="rounded-xl bg-sky-600 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-sky-500"
              >
                Open Video
              </button>
            )}
            {onOpenSubtitleFile && (
              <button
                type="button"
                onClick={onOpenSubtitleFile}
                className="rounded-xl border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:border-white/10 dark:bg-[#182235] dark:text-slate-200 dark:hover:bg-white/10"
              >
                Open Subtitle
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  if (cues.length === 0) {
    return (
      <div className="flex h-60 flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-white/60 p-6 text-center dark:border-white/10 dark:bg-[#111827]/60">
        <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
          No cues match the current filter.
        </p>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Clear the QC filter to see all {totalCueCount} cues.
        </p>
      </div>
    );
  }

  const allVisibleSelected =
    cues.length > 0 && cues.every((cue) => selectedCueIds.has(cue.id));
  const selectedCount = selectedCueIds.size;

  return (
    <div className="flex h-[540px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-slate-50/70 lg:h-full lg:min-h-0 lg:flex-1 dark:border-white/8 dark:bg-[#0B101B]/65">
      {/* On-demand Bulk Actions Strip (rendered ONLY when selectedCount > 0) */}
      {selectedCount > 0 && (
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-sky-500/30 bg-sky-500/10 px-2.5 py-1.5 text-xs transition dark:border-sky-400/25 dark:bg-sky-500/12">
          <div className="flex items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-2 select-none">
              <input
                type="checkbox"
                checked={allVisibleSelected}
                onChange={() => {
                  if (allVisibleSelected) {
                    onClearSelection();
                  } else {
                    onSelectAllVisible();
                  }
                }}
                aria-label="Select all visible subtitle cues"
                className="h-3.5 w-3.5 cursor-pointer rounded border-slate-300 accent-sky-600 dark:border-white/20"
              />
              <span className="font-semibold text-sky-900 dark:text-sky-200">
                {selectedCount} cue{selectedCount === 1 ? "" : "s"} selected
              </span>
            </label>
            <span className="hidden text-[10px] text-sky-800/70 [@media(pointer:fine)]:inline dark:text-sky-200/70">
              Shift+click for range
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {selectedCount >= 2 && (
              <button
                type="button"
                disabled={isTranslating || !canMergeSelected}
                onClick={onMergeSelected}
                title={
                  isTranslating
                    ? "Disabled while translating"
                    : canMergeSelected
                      ? `Merge ${selectedCount} adjacent cues`
                      : "Select adjacent cues to merge"
                }
                className="inline-flex items-center gap-1 rounded-lg border border-sky-500/35 bg-white px-2 py-1 text-[11px] font-medium text-sky-700 transition hover:bg-sky-50 disabled:cursor-not-allowed disabled:opacity-40 dark:bg-[#111827] dark:text-sky-300 dark:hover:bg-sky-500/15"
              >
                <GitMerge className="h-3 w-3" />
                <span>Merge</span>
              </button>
            )}
            <button
              type="button"
              disabled={isTranslating}
              onClick={() => onBulkLockSelected(true)}
              className="inline-flex items-center gap-1 rounded-lg border border-indigo-500/30 bg-white px-2 py-1 text-[11px] font-medium text-indigo-700 transition hover:bg-indigo-50 disabled:opacity-40 dark:bg-[#111827] dark:text-indigo-300 dark:hover:bg-indigo-500/15"
            >
              <Lock className="h-3 w-3" />
              <span>Lock</span>
            </button>
            <button
              type="button"
              disabled={isTranslating}
              onClick={() => onBulkLockSelected(false)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 transition hover:bg-slate-100 disabled:opacity-40 dark:border-white/10 dark:bg-[#111827] dark:text-slate-300 dark:hover:bg-white/8"
            >
              <Unlock className="h-3 w-3" />
              <span>Unlock</span>
            </button>
            <button
              type="button"
              disabled={isTranslating}
              onClick={onBulkDeleteSelected}
              className="inline-flex items-center gap-1 rounded-lg border border-rose-500/35 bg-rose-500/10 px-2 py-1 text-[11px] font-medium text-rose-700 transition hover:bg-rose-500/20 disabled:opacity-40 dark:text-rose-300"
            >
              <Trash2 className="h-3 w-3" />
              <span>Delete</span>
            </button>
            <button
              type="button"
              onClick={onClearSelection}
              aria-label="Clear cue selection"
              title="Clear selection"
              className="inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-500 transition hover:bg-slate-200/70 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Virtualized Cue List */}
      <div
        ref={scrollParentRef}
        onWheel={() => {
          manualScrollPauseUntilRef.current = Date.now() + 4000;
        }}
        onTouchMove={() => {
          manualScrollPauseUntilRef.current = Date.now() + 4000;
        }}
        onFocusCapture={(e) => {
          if (e.target instanceof HTMLTextAreaElement) {
            hasFocusedInputRef.current = true;
          }
        }}
        onBlurCapture={() => {
          hasFocusedInputRef.current = false;
        }}
        className="safe-area-scroll-end min-h-0 flex-1 overflow-y-auto p-1.5"
      >
        <div
          style={{
            height: `${virtualizer.getTotalSize()}px`,
            width: "100%",
            position: "relative",
          }}
        >
          {virtualizer.getVirtualItems().map((virtualRow) => {
            const cue = cues[virtualRow.index];
            if (!cue) return null;

            const docIndex = allCueIndexById.get(cue.id) ?? virtualRow.index;
            const qc = qcByCueId[cue.id];
            const isSelected = cue.id === activeCueId;
            const isChecked = selectedCueIds.has(cue.id);
            const isHighlighted = cue.id === highlightedCueId;
            const isPlayingCue = Boolean(playingCueIds?.has(cue.id));
            const isLoopingThisCue = loopingCueId === cue.id;
            const splittable = !isTranslating && canSplitCue(cue);
            const mergeable = !isTranslating && docIndex < totalCueCount - 1;
            const hasIssues = Boolean(qc && qc.issues.length > 0);
            const hasParseWarnings = Boolean(
              cue.warnings && cue.warnings.length > 0
            );
            const hasGlossaryHints = Boolean(
              qc?.glossaryMismatches && qc.glossaryMismatches.length > 0
            );

            return (
              <div
                key={virtualRow.key}
                data-index={virtualRow.index}
                ref={virtualizer.measureElement}
                style={{
                  position: "absolute",
                  top: 0,
                  left: 0,
                  width: "100%",
                  transform: `translateY(${virtualRow.start}px)`,
                }}
                className="pb-1.5"
              >
                <div
                  onClick={() => onSelectCue(cue.id)}
                  className={`rounded-xl border px-2.5 py-2 transition ${
                    isHighlighted
                      ? "border-amber-500/80 bg-amber-50/70 ring-2 ring-amber-500/35 dark:border-amber-400/75 dark:bg-amber-950/25 dark:ring-amber-400/30"
                      : isChecked
                        ? "border-sky-500/70 bg-sky-50/70 ring-1 ring-sky-500/25 dark:border-sky-400/70 dark:bg-sky-950/30 dark:ring-sky-400/25"
                        : isPlayingCue
                          ? "border-sky-500/70 bg-sky-50/60 ring-1 ring-sky-500/30 dark:border-sky-400/70 dark:bg-[#142038] dark:ring-sky-400/25"
                          : isSelected
                            ? "border-indigo-500/50 bg-white shadow-xs dark:border-indigo-400/50 dark:bg-[#151F33]"
                            : "border-slate-200/90 bg-white hover:border-slate-300 dark:border-white/8 dark:bg-[#111827] dark:hover:border-white/15"
                  }`}
                >
                  {/* Compact Single-Line Row Header: checkbox, index, timestamp, metrics, inline flagged QC chips + crisp icon actions */}
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleCueSelection(cue.id, e.shiftKey);
                        }}
                        onChange={() => {}}
                        aria-label={`Select cue ${docIndex + 1}`}
                        className="h-3.5 w-3.5 shrink-0 cursor-pointer rounded border-slate-300 accent-sky-600 dark:border-white/20"
                      />

                      <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold leading-none tabular-nums text-slate-700 dark:bg-white/6 dark:text-sky-300">
                        {isPlayingCue && (
                          <span
                            aria-label="Currently playing"
                            className="h-1.5 w-1.5 rounded-full bg-sky-500"
                          />
                        )}
                        #{docIndex + 1}
                      </span>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectCue(cue.id);
                          onSeekToCue?.(cue);
                        }}
                        title="Seek video to cue start"
                        className="inline-flex items-center gap-1 rounded px-1 py-0.5 font-mono text-[10.5px] leading-none tabular-nums text-slate-600 transition hover:bg-sky-500/12 hover:text-sky-700 dark:text-slate-300 dark:hover:text-sky-300"
                      >
                        <Play className="h-2.5 w-2.5 text-sky-500" />
                        {formatSrtTimestamp(cue.startMs)} →{" "}
                        {formatSrtTimestamp(cue.endMs)}
                      </button>

                      {qc && (
                        <span className="font-mono text-[10px] leading-none tabular-nums text-slate-400 dark:text-slate-400">
                          {qc.cps.toFixed(1)} CPS · {qc.maxLineLength}ch
                        </span>
                      )}

                      {/* Compact inline QC issue chips (ONLY on flagged cues — no noisy QC Clean footers) */}
                      {hasIssues &&
                        qc?.issues.map((issue) => (
                          <span
                            key={issue}
                            className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-medium leading-none ${
                              issue === "glossary-mismatch" ||
                              issue === "glossary-drift" ||
                              issue === "tag-mismatch" ||
                              issue === "invalid-timing" ||
                              issue === "overlap"
                                ? "bg-rose-500/15 text-rose-700 dark:text-rose-300"
                                : "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                            }`}
                          >
                            <AlertTriangle
                              className="h-2.5 w-2.5"
                              aria-hidden="true"
                            />
                            {QC_ISSUE_LABELS[issue] ?? issue}
                          </span>
                        ))}

                      {hasParseWarnings && (
                        <span
                          title={cue.warnings?.map((w) => w.message).join("; ")}
                          className="inline-flex items-center gap-0.5 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium leading-none text-amber-700 dark:text-amber-300"
                        >
                          <AlertTriangle
                            className="h-2.5 w-2.5"
                            aria-hidden="true"
                          />
                          Parse Warning
                        </span>
                      )}
                    </div>

                    {/* Crisp Icon Row Actions (comfortable touch sizing on phones, compact on tablets/desktop) */}
                    <div
                      className="flex shrink-0 items-center gap-0.5"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {onPlayLoopCue && (
                        <button
                          type="button"
                          onClick={() => onPlayLoopCue(cue)}
                          aria-label={
                            isLoopingThisCue
                              ? "Stop looping this cue"
                              : "Loop this cue"
                          }
                          aria-pressed={isLoopingThisCue}
                          title={
                            isLoopingThisCue
                              ? "Stop looping this cue"
                              : "Play & loop this cue"
                          }
                          className={`inline-flex h-8 w-8 items-center justify-center rounded-lg transition sm:h-7 sm:w-7 ${
                            isLoopingThisCue
                              ? "bg-amber-500/20 text-amber-600 ring-1 ring-amber-500/40 dark:text-amber-300"
                              : "text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-white/8 dark:hover:text-slate-200"
                          }`}
                        >
                          <Repeat className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={isTranslating}
                        onClick={() => onToggleLock(cue.id)}
                        aria-label={
                          cue.userEdited
                            ? "Unlock cue for AI translation"
                            : "Lock cue from AI overwrites"
                        }
                        aria-pressed={Boolean(cue.userEdited)}
                        title={
                          cue.userEdited
                            ? "Locked (protected from AI overwrites)"
                            : "Lock cue from AI overwrites"
                        }
                        className={`inline-flex h-8 w-8 items-center justify-center rounded-lg transition disabled:opacity-40 sm:h-7 sm:w-7 ${
                          cue.userEdited
                            ? "bg-indigo-500/15 text-indigo-600 ring-1 ring-indigo-500/35 dark:text-indigo-300"
                            : "text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-white/8 dark:hover:text-slate-200"
                        }`}
                      >
                        {cue.userEdited ? (
                          <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <Unlock className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                      </button>

                      <button
                        type="button"
                        disabled={!splittable}
                        onClick={() => onSplitCue(cue.id)}
                        aria-label="Split cue"
                        title="Split cue into two balanced cues"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 disabled:cursor-not-allowed disabled:opacity-30 sm:h-7 sm:w-7 dark:text-slate-400 dark:hover:bg-white/8 dark:hover:text-slate-200"
                      >
                        <Scissors className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>

                      <button
                        type="button"
                        disabled={!mergeable}
                        onClick={() => onMergeWithNext(cue.id)}
                        aria-label="Merge with next cue"
                        title="Merge cue with the next cue"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 disabled:cursor-not-allowed disabled:opacity-30 sm:h-7 sm:w-7 dark:text-slate-400 dark:hover:bg-white/8 dark:hover:text-slate-200"
                      >
                        <GitMerge className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  {/* Editable Source & Target Columns (stacked full-width on portrait phones, side-by-side on md+ tablets/desktop) */}
                  <div className="mt-1.5 grid grid-cols-1 gap-1.5 md:grid-cols-2">
                    <div>
                      <label
                        htmlFor={`src-${cue.id}`}
                        className="mb-0.5 block text-[10px] font-medium uppercase leading-none tracking-wider text-slate-400"
                      >
                        Source
                      </label>
                      <AutoResizeTextarea
                        id={`src-${cue.id}`}
                        value={cue.rawText}
                        disabled={isTranslating}
                        onChange={(e) => onChangeSource(cue.id, e.target.value)}
                        onHeightChange={() => virtualizer.measure()}
                        minHeight={38}
                        className="w-full rounded-lg border border-slate-200 bg-slate-50/80 px-2 py-1 text-xs leading-snug text-slate-800 outline-none transition focus:border-sky-500 disabled:opacity-60 dark:border-white/8 dark:bg-[#0B101B] dark:text-slate-200"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor={`trg-${cue.id}`}
                        className="mb-0.5 block text-[10px] font-medium uppercase leading-none tracking-wider text-sky-600/90 dark:text-sky-400/90"
                      >
                        Translation
                      </label>
                      <AutoResizeTextarea
                        id={`trg-${cue.id}`}
                        value={cue.translatedText ?? ""}
                        disabled={isTranslating}
                        placeholder="Enter translation…"
                        onChange={(e) => onChangeTarget(cue.id, e.target.value)}
                        onHeightChange={() => virtualizer.measure()}
                        minHeight={38}
                        className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs leading-snug text-slate-900 outline-none transition focus:border-sky-500 disabled:opacity-60 dark:border-white/8 dark:bg-[#0D1424] dark:text-white"
                      />
                    </div>
                  </div>

                  {/* Compact Term Lock Mismatch Hint (only when present) */}
                  {hasGlossaryHints && (
                    <div className="mt-1 flex flex-wrap items-center gap-1">
                      {qc?.glossaryMismatches?.map((item) => (
                        <span
                          key={`${item.termId}-${item.source}`}
                          className="rounded-md border border-rose-500/25 bg-rose-500/10 px-2 py-0.5 text-[10px] text-rose-700 dark:text-rose-300"
                        >
                          Term Lock: “{item.source}” → “{item.expected}”
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
