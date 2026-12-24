import { useRef } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  canSplitCue,
  formatSrtTimestamp,
  type CueQcResult,
  type SubtitleCue,
} from "@subtitle-studio/core/subtitles";
import {
  AlertTriangle,
  CheckCircle2,
  GitMerge,
  Lock,
  Scissors,
  Unlock,
} from "lucide-react";
import { AutoResizeTextarea } from "./AutoResizeTextarea";

export interface NativeCueGridProps {
  cues: SubtitleCue[];
  allCueIndexById: Map<string, number>;
  totalCueCount: number;
  qcByCueId: Record<string, CueQcResult>;
  activeCueId: string | null;
  isTranslating: boolean;
  onSelectCue: (cueId: string) => void;
  onChangeSource: (cueId: string, nextText: string) => void;
  onChangeTarget: (cueId: string, nextText: string) => void;
  onToggleLock: (cueId: string) => void;
  onSplitCue: (cueId: string) => void;
  onMergeWithNext: (cueId: string) => void;
}

export function NativeCueGrid({
  cues,
  allCueIndexById,
  totalCueCount,
  qcByCueId,
  activeCueId,
  isTranslating,
  onSelectCue,
  onChangeSource,
  onChangeTarget,
  onToggleLock,
  onSplitCue,
  onMergeWithNext,
}: NativeCueGridProps) {
  const scrollParentRef = useRef<HTMLDivElement | null>(null);

  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: cues.length,
    getScrollElement: () => scrollParentRef.current,
    getItemKey: (index) => cues[index]?.id ?? index,
    estimateSize: () => 148,
    overscan: 6,
  });

  if (cues.length === 0) {
    return (
      <div className="flex h-56 flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-6 text-center dark:border-slate-700 dark:bg-[#090D16]/60">
        <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
          No cues match the current filter.
        </p>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Clear the QC filter or open a subtitle file to start editing.
        </p>
      </div>
    );
  }

  return (
    <div
      ref={scrollParentRef}
      className="h-[540px] overflow-y-auto rounded-xl border border-slate-200 bg-slate-50/50 p-2 dark:border-slate-800 dark:bg-[#090D16]/60"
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
          const splittable = !isTranslating && canSplitCue(cue);
          const mergeable = !isTranslating && docIndex < totalCueCount - 1;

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
              className="pb-2"
            >
              <div
                onClick={() => onSelectCue(cue.id)}
                className={`rounded-xl border p-3 transition ${
                  isSelected
                    ? "border-sky-500/70 bg-white shadow-xs dark:border-sky-400/70 dark:bg-[#131C31]"
                    : "border-slate-200 bg-white/95 hover:border-slate-300 dark:border-slate-800 dark:bg-[#131C31]/85 dark:hover:border-slate-700"
                }`}
              >
                {/* Row Header */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-slate-700 dark:bg-[#090D16] dark:text-sky-300">
                      #{docIndex + 1}
                    </span>
                    <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      {formatSrtTimestamp(cue.startMs)} →{" "}
                      {formatSrtTimestamp(cue.endMs)}
                    </span>
                    {qc && (
                      <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        {qc.cps.toFixed(1)} CPS · {qc.maxLineLength} ch
                      </span>
                    )}
                  </div>

                  {/* Row Actions */}
                  <div
                    className="flex flex-wrap items-center gap-1"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      disabled={isTranslating}
                      onClick={() => onToggleLock(cue.id)}
                      title={
                        cue.userEdited
                          ? "Locked (protected from AI overwrites)"
                          : "Unlocked (AI translation may overwrite)"
                      }
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition disabled:opacity-50 ${
                        cue.userEdited
                          ? "bg-indigo-500/15 text-indigo-700 dark:text-indigo-300"
                          : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-[#090D16] dark:text-slate-400 dark:hover:bg-slate-800"
                      }`}
                    >
                      {cue.userEdited ? (
                        <Lock className="h-3 w-3" aria-hidden="true" />
                      ) : (
                        <Unlock className="h-3 w-3" aria-hidden="true" />
                      )}
                      {cue.userEdited ? "Locked" : "Lock"}
                    </button>

                    <button
                      type="button"
                      disabled={!splittable}
                      onClick={() => onSplitCue(cue.id)}
                      title="Split cue into two balanced cues"
                      className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-1 text-[11px] font-medium text-slate-700 transition hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-40 dark:bg-[#090D16] dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      <Scissors className="h-3 w-3" aria-hidden="true" />
                      Split
                    </button>

                    <button
                      type="button"
                      disabled={!mergeable}
                      onClick={() => onMergeWithNext(cue.id)}
                      title="Merge cue with the next cue"
                      className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-1 text-[11px] font-medium text-slate-700 transition hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-40 dark:bg-[#090D16] dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      <GitMerge className="h-3 w-3" aria-hidden="true" />
                      Merge
                    </button>
                  </div>
                </div>

                {/* Editable Source & Target Columns */}
                <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor={`src-${cue.id}`}
                      className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-slate-400"
                    >
                      Source
                    </label>
                    <AutoResizeTextarea
                      id={`src-${cue.id}`}
                      value={cue.rawText}
                      disabled={isTranslating}
                      onChange={(e) => onChangeSource(cue.id, e.target.value)}
                      onHeightChange={() => virtualizer.measure()}
                      minHeight={46}
                      className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs leading-relaxed text-slate-800 outline-none focus:border-sky-500 disabled:opacity-60 dark:border-slate-700/80 dark:bg-[#090D16] dark:text-slate-200"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor={`trg-${cue.id}`}
                      className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-sky-600 dark:text-sky-400"
                    >
                      Translation
                    </label>
                    <AutoResizeTextarea
                      id={`trg-${cue.id}`}
                      value={cue.translatedText ?? ""}
                      disabled={isTranslating}
                      placeholder="Enter translation or run Translate…"
                      onChange={(e) => onChangeTarget(cue.id, e.target.value)}
                      onHeightChange={() => virtualizer.measure()}
                      minHeight={46}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs leading-relaxed text-slate-900 outline-none focus:border-sky-500 disabled:opacity-60 dark:border-slate-700/80 dark:bg-[#0B1220] dark:text-white"
                    />
                  </div>
                </div>

                {/* QC Badges & Glossary Mismatch Hints */}
                {qc && (
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    {qc.issues.length === 0 ? (
                      <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
                        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                        QC Clean
                      </span>
                    ) : (
                      qc.issues.map((issue) => (
                        <span
                          key={issue}
                          className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-medium ${
                            issue === "glossary-mismatch"
                              ? "bg-rose-500/15 text-rose-700 dark:text-rose-300"
                              : "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                          }`}
                        >
                          <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                          {issue}
                        </span>
                      ))
                    )}
                    {qc.glossaryMismatches?.map((item) => (
                      <span
                        key={`${item.termId}-${item.source}`}
                        className="rounded-md border border-rose-500/30 bg-rose-500/10 px-2 py-0.5 text-[10px] text-rose-700 dark:text-rose-300"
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
  );
}
