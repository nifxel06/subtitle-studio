"use client";

import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  AlertTriangle,
  Code2,
  GitMerge,
  Loader2,
  Lock,
  Plus,
  Scissors,
  Sparkles,
  Trash2,
  Unlock,
  Wand2,
  X,
} from "lucide-react";
import { AutoResizeTextarea } from "@/components/studio/AutoResizeTextarea";
import { rephraseCue, shortenCueForCps } from "@/lib/ai/pipeline";
import type { ProviderConfig } from "@/lib/ai/providers";
import { cn } from "@/lib/cn";
import {
  MIN_SPLIT_DURATION_MS,
  areSelectedCueIdsContiguous,
  canSplitCue,
  generateUniqueCueId,
  type CueQcResult,
} from "@/lib/subtitles/tools";
import type { SubtitleCue, SubtitleDocument } from "@/lib/subtitles/types";
import {
  formatSrtTimestamp,
  parseClockTimestamp,
  stripSubtitleFormatting,
} from "@/lib/subtitles/utils";
import { useStudioStore } from "@/store";

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

interface CueRowProps {
  cue: SubtitleCue;
  isLast: boolean;
  isTranslating: boolean;
  qc?: CueQcResult;
  failedReason?: string;
  selected: boolean;
  focused: boolean;
  aiEnabled: boolean;
  targetLang: string;
  providerConfig: ProviderConfig | null;
  onToggleSelect: (cueId: string) => void;
  onFocusCue: (cueId: string) => void;
  onFocusNextTarget: (cueId: string) => void;
  onCommitTiming: (cueId: string, field: "startMs" | "endMs", ms: number) => void;
  onCommitSource: (cueId: string, rawText: string) => void;
  onCommitTarget: (cueId: string, translatedText: string) => void;
  onToggleLock: (cueId: string) => void;
  onAddBelow: (cueId: string) => void;
  onDeleteCue: (cueId: string) => void;
  onMergeNext: (cueId: string) => void;
  onSplitCue: (cueId: string) => void;
  onRowHeightChange: (cueId: string) => void;
}

const CueRow = memo(function CueRow({
  cue,
  isLast,
  isTranslating,
  qc,
  failedReason,
  selected,
  focused,
  aiEnabled,
  targetLang,
  providerConfig,
  onToggleSelect,
  onFocusCue,
  onFocusNextTarget,
  onCommitTiming,
  onCommitSource,
  onCommitTarget,
  onToggleLock,
  onAddBelow,
  onDeleteCue,
  onMergeNext,
  onSplitCue,
  onRowHeightChange,
}: CueRowProps) {
  const [focusedField, setFocusedField] = useState<
    "start" | "end" | "source" | "target" | null
  >(null);
  const [draftValue, setDraftValue] = useState("");
  const [draftDirty, setDraftDirty] = useState(false);

  // AI micro-action states
  const [isRephrasing, setIsRephrasing] = useState(false);
  const [rephraseOptions, setRephraseOptions] = useState<{
    literal: string;
    natural: string;
    short: string;
  } | null>(null);
  const [isShortening, setIsShortening] = useState(false);
  const [microError, setMicroError] = useState<string | null>(null);

  const durationSec = Math.max(0, (cue.endMs - cue.startMs) / 1000);
  const splitEligible = canSplitCue(cue, MIN_SPLIT_DURATION_MS);
  const cps = qc?.cps ?? 0;
  const issues = qc?.issues ?? [];
  const hasHighCps = issues.includes("high-cps");
  const hasTooLong = issues.includes("too-long");
  const hasOverlap = issues.includes("overlap");
  const hasInvalidTiming = issues.includes("invalid-timing");
  const hasTagMismatch = issues.includes("tag-mismatch");
  const hasShortDuration = issues.includes("duration-too-short");
  const hasLongDuration = issues.includes("duration-too-long");
  const hasSmallGap = issues.includes("gap-too-small");
  const hasGlossaryDrift = issues.includes("glossary-drift");
  const hasGlossaryMismatch = issues.includes("glossary-mismatch");

  const startDisplay =
    focusedField === "start" && draftDirty
      ? draftValue
      : formatSrtTimestamp(cue.startMs);
  const endDisplay =
    focusedField === "end" && draftDirty
      ? draftValue
      : formatSrtTimestamp(cue.endMs);
  const sourceDisplay =
    focusedField === "source" && draftDirty ? draftValue : cue.rawText;
  const targetDisplay =
    focusedField === "target" && draftDirty
      ? draftValue
      : (cue.translatedText ?? "");

  const commitTimeDraft = (field: "startMs" | "endMs") => {
    if (draftDirty) {
      const parsed = parseClockTimestamp(draftValue);
      if (parsed !== null && parsed !== cue[field]) {
        onCommitTiming(cue.id, field, parsed);
      }
    }
    setFocusedField(null);
    setDraftDirty(false);
  };

  const handleRephrase = async () => {
    if (!providerConfig || !aiEnabled) return;
    setIsRephrasing(true);
    setMicroError(null);
    try {
      const currentTarget = cue.translatedText?.trim() || cue.rawText;
      const result = await rephraseCue(
        cue.rawText,
        currentTarget,
        targetLang,
        providerConfig
      );
      setRephraseOptions(result);
    } catch (err) {
      setMicroError(
        err instanceof Error ? err.message : "Rephrase request failed."
      );
    } finally {
      setIsRephrasing(false);
    }
  };

  const handleShorten = async () => {
    if (!providerConfig || !aiEnabled) return;
    setIsShortening(true);
    setMicroError(null);
    try {
      const currentTarget = cue.translatedText?.trim() || cue.rawText;
      const safeMaxChars = Math.max(
        18,
        Math.min(42, Math.floor(Math.max(1, durationSec) * 18))
      );
      const shortened = await shortenCueForCps(
        cue.rawText,
        currentTarget,
        targetLang,
        safeMaxChars,
        providerConfig
      );
      onCommitTarget(cue.id, shortened);
    } catch (err) {
      setMicroError(
        err instanceof Error ? err.message : "Shorten request failed."
      );
    } finally {
      setIsShortening(false);
    }
  };

  const handleTextareaHeightChange = useCallback(() => {
    onRowHeightChange(cue.id);
  }, [cue.id, onRowHeightChange]);

  useIsomorphicLayoutEffect(() => {
    onRowHeightChange(cue.id);
  }, [cue.id, rephraseOptions, microError, failedReason, onRowHeightChange]);

  return (
    <div
      data-cue-id={cue.id}
      className={cn(
        "border-b border-slate-200/80 dark:border-zinc-800/80 px-3 py-2.5 transition-colors",
        selected
          ? "bg-emerald-50/70 dark:bg-emerald-500/5"
          : failedReason
            ? "bg-rose-50/70 dark:bg-rose-500/5"
            : focused
              ? "bg-slate-100/85 dark:bg-zinc-900/70 ring-1 ring-inset ring-emerald-500/35"
              : "bg-white dark:bg-zinc-950 hover:bg-slate-50/90 dark:hover:bg-zinc-900/40"
      )}
    >
      <div className="grid items-start gap-2.5 lg:grid-cols-[56px_144px_1fr_1fr_144px]">
        {/* Col 1: Select + Cue # */}
        <div className="flex items-center gap-2 pt-1">
          <input
            type="checkbox"
            checked={selected}
            onChange={() => onToggleSelect(cue.id)}
            aria-label={`Select cue ${cue.index}`}
            className="h-3.5 w-3.5 rounded border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-900 accent-emerald-500"
          />
          <span className="font-mono text-xs font-semibold text-slate-600 dark:text-zinc-400">
            {cue.index}
          </span>
        </div>

        {/* Col 2: Start / End Timestamps + Duration */}
        <div className="flex flex-col gap-1">
          <input
            type="text"
            aria-label={`Cue ${cue.index} start timestamp`}
            value={startDisplay}
            onFocus={() => {
              onFocusCue(cue.id);
              setFocusedField("start");
              setDraftValue(formatSrtTimestamp(cue.startMs));
              setDraftDirty(false);
            }}
            onChange={(e) => {
              setDraftValue(e.target.value);
              setDraftDirty(e.target.value !== formatSrtTimestamp(cue.startMs));
            }}
            onBlur={() => commitTimeDraft("startMs")}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.currentTarget.blur();
              } else if (e.key === "Escape") {
                setFocusedField(null);
                setDraftDirty(false);
              }
            }}
            className={cn(
              "w-full rounded border bg-white/95 dark:bg-zinc-900/90 px-2 py-0.5 font-mono text-[11px] text-slate-800 dark:text-zinc-200 focus:border-emerald-500 focus:outline-none",
              hasInvalidTiming ? "border-rose-500/60" : "border-slate-200 dark:border-zinc-800"
            )}
          />
          <input
            type="text"
            aria-label={`Cue ${cue.index} end timestamp`}
            value={endDisplay}
            onFocus={() => {
              onFocusCue(cue.id);
              setFocusedField("end");
              setDraftValue(formatSrtTimestamp(cue.endMs));
              setDraftDirty(false);
            }}
            onChange={(e) => {
              setDraftValue(e.target.value);
              setDraftDirty(e.target.value !== formatSrtTimestamp(cue.endMs));
            }}
            onBlur={() => commitTimeDraft("endMs")}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.currentTarget.blur();
              } else if (e.key === "Escape") {
                setFocusedField(null);
                setDraftDirty(false);
              }
            }}
            className={cn(
              "w-full rounded border bg-white/95 dark:bg-zinc-900/90 px-2 py-0.5 font-mono text-[11px] text-slate-800 dark:text-zinc-200 focus:border-emerald-500 focus:outline-none",
              hasInvalidTiming || hasOverlap
                ? "border-rose-500/60"
                : "border-slate-200 dark:border-zinc-800"
            )}
          />
          <div className="flex items-center justify-between px-0.5 font-mono text-[10px] text-slate-500 dark:text-zinc-500">
            <span>{durationSec.toFixed(2)}s</span>
            {cue.styleRef && (
              <span className="max-w-[76px] truncate text-slate-500 dark:text-zinc-500">
                {cue.styleRef}
              </span>
            )}
          </div>
        </div>

        {/* Col 3: Source Text (dir=auto + unicode-bidi:isolate, zero letter-spacing for Arabic cursive) */}
        <div className="flex flex-col gap-1">
          <AutoResizeTextarea
            minHeight={58}
            onHeightChange={handleTextareaHeightChange}
            dir="auto"
            data-cue-editor="true"
            data-dirty={focusedField === "source" && draftDirty ? "true" : "false"}
            aria-label={`Cue ${cue.index} source text`}
            value={sourceDisplay}
            onFocus={() => {
              onFocusCue(cue.id);
              setFocusedField("source");
              setDraftValue(cue.rawText);
              setDraftDirty(false);
            }}
            onChange={(e) => {
              setDraftValue(e.target.value);
              setDraftDirty(e.target.value !== cue.rawText);
            }}
            onBlur={() => {
              if (draftDirty && draftValue !== cue.rawText) {
                onCommitSource(cue.id, draftValue);
              }
              setFocusedField(null);
              setDraftDirty(false);
            }}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                e.preventDefault();
                if (draftDirty && draftValue !== cue.rawText) {
                  onCommitSource(cue.id, draftValue);
                }
                setFocusedField(null);
                setDraftDirty(false);
                onFocusNextTarget(cue.id);
              } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "l") {
                e.preventDefault();
                onToggleLock(cue.id);
              }
            }}
            className="w-full rounded-md border border-slate-200 dark:border-zinc-800 bg-slate-50/85 focus:bg-white dark:bg-zinc-900/70 dark:focus:bg-zinc-900/90 px-2.5 py-1.5 text-xs leading-relaxed text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-600 [unicode-bidi:isolate] focus:border-emerald-500/70 focus:outline-none"
          />
        </div>

        {/* Col 4: Target (Translated) Text (dir=auto + unicode-bidi:isolate, zero letter-spacing) */}
        <div className="relative flex flex-col gap-1">
          <AutoResizeTextarea
            minHeight={58}
            onHeightChange={handleTextareaHeightChange}
            dir="auto"
            data-cue-editor="true"
            data-dirty={focusedField === "target" && draftDirty ? "true" : "false"}
            data-cue-target={cue.id}
            aria-label={`Cue ${cue.index} target translation`}
            value={targetDisplay}
            placeholder="Target translation..."
            onFocus={() => {
              onFocusCue(cue.id);
              setFocusedField("target");
              setDraftValue(cue.translatedText ?? "");
              setDraftDirty(false);
            }}
            onChange={(e) => {
              setDraftValue(e.target.value);
              setDraftDirty(e.target.value !== (cue.translatedText ?? ""));
            }}
            onBlur={() => {
              if (draftDirty && draftValue !== (cue.translatedText ?? "")) {
                onCommitTarget(cue.id, draftValue);
              }
              setFocusedField(null);
              setDraftDirty(false);
            }}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                e.preventDefault();
                if (draftDirty && draftValue !== (cue.translatedText ?? "")) {
                  onCommitTarget(cue.id, draftValue);
                }
                setFocusedField(null);
                setDraftDirty(false);
                onFocusNextTarget(cue.id);
              } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "l") {
                e.preventDefault();
                onToggleLock(cue.id);
              }
            }}
            className={cn(
              "w-full rounded-md border bg-slate-50/85 focus:bg-white dark:bg-zinc-900/70 dark:focus:bg-zinc-900/90 px-2.5 py-1.5 text-xs leading-relaxed text-emerald-900 dark:text-emerald-100 placeholder:text-slate-400 dark:placeholder:text-zinc-600 [unicode-bidi:isolate] focus:border-emerald-500 focus:outline-none",
              hasTagMismatch || hasGlossaryDrift || hasGlossaryMismatch || failedReason
                ? "border-rose-400 dark:border-rose-500/50"
                : cue.userEdited
                  ? "border-emerald-500/35"
                  : "border-slate-200 dark:border-zinc-800"
            )}
          />

          {/* 3-Tone Rephrase Popover */}
          {rephraseOptions && (
            <div className="mt-1 rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-900 p-2.5 shadow-xl">
              <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold text-slate-700 dark:text-zinc-300">
                <span>Pick a Rephrase</span>
                <button
                  type="button"
                  onClick={() => setRephraseOptions(null)}
                  className="text-slate-500 dark:text-zinc-500 hover:text-slate-900 dark:hover:text-zinc-200"
                  aria-label="Close rephrase options"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="space-y-1.5">
                {(
                  [
                    { key: "literal", label: "Literal", val: rephraseOptions.literal },
                    { key: "natural", label: "Natural", val: rephraseOptions.natural },
                    { key: "short", label: "Short", val: rephraseOptions.short },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => {
                      onCommitTarget(cue.id, opt.val);
                      setRephraseOptions(null);
                    }}
                    className="flex w-full items-start gap-2 rounded border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-2 py-1.5 text-left text-xs hover:border-emerald-500 dark:hover:border-emerald-500/50 hover:bg-slate-100 dark:hover:bg-zinc-800/60"
                  >
                    <span className="shrink-0 rounded bg-slate-100 dark:bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] uppercase text-emerald-700 dark:text-emerald-300">
                      {opt.label}
                    </span>
                    <span dir="auto" className="whitespace-pre-wrap text-slate-800 dark:text-zinc-200 [unicode-bidi:isolate]">
                      {opt.val}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {microError && (
            <p className="text-[11px] text-rose-600 dark:text-rose-400">{microError}</p>
          )}
          {failedReason && (
            <p className="text-[11px] text-rose-700 dark:text-rose-300">AI failed: {failedReason}</p>
          )}
        </div>

        {/* Col 5: QC Badges + Lock + Inline Cue & AI Actions */}
        <div className="flex flex-col gap-1.5">
          {/* Health Badges */}
          <div className="flex flex-wrap items-center gap-1">
            <span
              title="Characters per second"
              className={cn(
                "rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold",
                hasHighCps
                  ? "border-rose-300 dark:border-rose-500/40 bg-rose-100/80 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300"
                  : cps > 17
                    ? "border-amber-300 dark:border-amber-500/40 bg-amber-100/80 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300"
                    : "border-emerald-300/80 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
              )}
            >
              {cps.toFixed(1)} cps
            </span>

            {hasTooLong && qc && (
              <span
                title="Exceeds max chars per line"
                className="rounded border border-amber-300 dark:border-amber-500/40 bg-amber-100/80 dark:bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] text-amber-800 dark:text-amber-300"
              >
                {qc.maxLineLength}ch
              </span>
            )}

            {(hasShortDuration || hasLongDuration) && (
              <span
                title={
                  hasShortDuration
                    ? "Duration shorter than profile minimum"
                    : "Duration longer than profile maximum"
                }
                className="rounded border border-amber-300 dark:border-amber-500/40 bg-amber-100/80 dark:bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] text-amber-800 dark:text-amber-300"
              >
                {hasShortDuration ? "Short" : "Long"}
              </span>
            )}

            {hasSmallGap && (
              <span
                title="Gap to next cue smaller than profile minimum"
                className="rounded border border-amber-300 dark:border-amber-500/40 bg-amber-100/80 dark:bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] text-amber-800 dark:text-amber-300"
              >
                Gap
              </span>
            )}

            {hasGlossaryDrift && (
              <span
                title={
                  qc?.glossaryDrifts
                    ?.map((d) => `${d.source} → ${d.expected}`)
                    .join(", ") || "Glossary term drift detected"
                }
                className="rounded border border-rose-300 dark:border-rose-500/40 bg-rose-100/80 dark:bg-rose-500/15 px-1.5 py-0.5 font-mono text-[10px] text-rose-700 dark:text-rose-300"
              >
                Glossary
              </span>
            )}

            {hasGlossaryMismatch && (
              <span
                data-qc-badge="glossary-mismatch"
                title={
                  qc?.glossaryMismatches
                    ?.map((m) => m.message)
                    .join(" · ") || "Term Lock mismatch detected"
                }
                className="rounded border border-rose-300 dark:border-rose-500/40 bg-rose-100/80 dark:bg-rose-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-rose-700 dark:text-rose-300"
              >
                Term Lock
              </span>
            )}

            {(hasOverlap || hasInvalidTiming) && (
              <span
                title={
                  hasInvalidTiming
                    ? "Invalid timing (end <= start)"
                    : "Overlaps next cue"
                }
                className="inline-flex items-center rounded border border-rose-300 dark:border-rose-500/40 bg-rose-100/80 dark:bg-rose-500/15 p-0.5 text-rose-700 dark:text-rose-300"
              >
                <AlertTriangle className="h-3 w-3" />
              </span>
            )}

            {hasTagMismatch && (
              <span
                title="Inline HTML/ASS tag mismatch between source and target"
                className="inline-flex items-center rounded border border-rose-300 dark:border-rose-500/40 bg-rose-100/80 dark:bg-rose-500/15 p-0.5 text-rose-700 dark:text-rose-300"
              >
                <Code2 className="h-3 w-3" />
              </span>
            )}

            <button
              type="button"
              onClick={() => onToggleLock(cue.id)}
              title={
                cue.userEdited
                  ? "Locked (protected from AI overwrites) — click to unlock"
                  : "Unlocked — click to protect from AI overwrites"
              }
              aria-label={cue.userEdited ? "Unlock cue" : "Lock cue"}
              className={cn(
                "ml-auto rounded border p-1 transition-colors",
                cue.userEdited
                  ? "border-emerald-300 dark:border-emerald-500/40 bg-emerald-100/75 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                  : "border-slate-200 dark:border-zinc-800 bg-slate-100 dark:bg-zinc-900 text-slate-500 dark:text-zinc-500 hover:text-slate-900 dark:hover:text-zinc-200"
              )}
            >
              {cue.userEdited ? (
                <Lock className="h-3 w-3" />
              ) : (
                <Unlock className="h-3 w-3" />
              )}
            </button>
          </div>

          {/* Inline Structural & AI Micro-Actions */}
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              disabled={isTranslating}
              onClick={() => onAddBelow(cue.id)}
              aria-label={`Add cue below cue ${cue.index}`}
              title={
                isTranslating
                  ? "Disabled while translation is running"
                  : "Add cue below"
              }
              className="rounded border border-slate-200 dark:border-zinc-800 bg-slate-100 dark:bg-zinc-900 p-1 text-slate-600 dark:text-zinc-400 hover:border-slate-300 dark:hover:border-zinc-700 hover:text-slate-950 dark:hover:text-zinc-100 disabled:cursor-not-allowed disabled:opacity-30"
            >
              <Plus className="h-3 w-3" />
            </button>
            <button
              type="button"
              disabled={isTranslating || !splitEligible}
              onClick={() => onSplitCue(cue.id)}
              aria-label={`Split cue ${cue.index}`}
              title={
                isTranslating
                  ? "Disabled while translation is running"
                  : splitEligible
                    ? "Split cue into two cues"
                    : `Cue must be at least ${MIN_SPLIT_DURATION_MS}ms to split`
              }
              className="rounded border border-slate-200 dark:border-zinc-800 bg-slate-100 dark:bg-zinc-900 p-1 text-slate-600 dark:text-zinc-400 hover:border-slate-300 dark:hover:border-zinc-700 hover:text-slate-950 dark:hover:text-zinc-100 disabled:cursor-not-allowed disabled:opacity-30"
            >
              <Scissors className="h-3 w-3" />
            </button>
            <button
              type="button"
              disabled={isTranslating || isLast}
              onClick={() => onMergeNext(cue.id)}
              aria-label={`Merge cue ${cue.index} with next`}
              title={
                isTranslating
                  ? "Disabled while translation is running"
                  : isLast
                    ? "Cannot merge the last cue"
                    : "Merge with next cue"
              }
              className="rounded border border-slate-200 dark:border-zinc-800 bg-slate-100 dark:bg-zinc-900 p-1 text-slate-600 dark:text-zinc-400 hover:border-slate-300 dark:hover:border-zinc-700 hover:text-slate-950 dark:hover:text-zinc-100 disabled:cursor-not-allowed disabled:opacity-30"
            >
              <GitMerge className="h-3 w-3" />
            </button>
            <button
              type="button"
              disabled={isTranslating}
              onClick={() => onDeleteCue(cue.id)}
              aria-label={`Delete cue ${cue.index}`}
              title={
                isTranslating
                  ? "Disabled while translation is running"
                  : "Delete cue"
              }
              className="rounded border border-slate-200 dark:border-zinc-800 bg-slate-100 dark:bg-zinc-900 p-1 text-slate-600 dark:text-zinc-400 hover:border-rose-400 dark:hover:border-rose-500/40 hover:text-rose-600 dark:hover:text-rose-400 disabled:cursor-not-allowed disabled:opacity-30"
            >
              <Trash2 className="h-3 w-3" />
            </button>

            {aiEnabled && (
              <>
                <button
                  type="button"
                  disabled={isRephrasing}
                  onClick={() => void handleRephrase()}
                  title="AI 3-Tone Rephrase (Literal / Natural / Short)"
                  className="rounded border border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-800 p-1 text-emerald-700 dark:text-emerald-300 hover:border-emerald-500 dark:hover:border-emerald-500/50 hover:bg-slate-200 dark:hover:bg-zinc-700 disabled:opacity-40"
                >
                  {isRephrasing ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Sparkles className="h-3 w-3" />
                  )}
                </button>
                <button
                  type="button"
                  disabled={isShortening}
                  onClick={() => void handleShorten()}
                  title="AI Shorten for CPS"
                  className={cn(
                    "inline-flex items-center gap-0.5 rounded border px-1.5 py-0.5 text-[10px] font-medium disabled:opacity-40",
                    hasHighCps || hasTooLong
                      ? "border-amber-400 dark:border-amber-500/50 bg-amber-100 dark:bg-amber-500/20 text-amber-900 dark:text-amber-200 hover:bg-amber-500/30"
                      : "border-slate-200 dark:border-zinc-800 bg-slate-100 dark:bg-zinc-900 text-slate-600 dark:text-zinc-400 hover:border-slate-300 dark:hover:border-zinc-700 hover:text-slate-900 dark:hover:text-zinc-200"
                  )}
                >
                  {isShortening ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Wand2 className="h-3 w-3" />
                  )}
                  {(hasHighCps || hasTooLong) && <span>Fit</span>}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
});

export interface CueScrollRequest {
  cueId: string;
  nonce: number;
  focusTarget?: boolean;
}

export interface CueGridProps {
  doc: SubtitleDocument;
  visibleCues: SubtitleCue[];
  qcByCueId: Record<string, CueQcResult>;
  failedReasons: Record<string, string>;
  providerConfig: ProviderConfig | null;
  targetLang: string;
  scrollTargetCueId?: string | null;
  scrollRequest?: CueScrollRequest | null;
  focusedCueId?: string | null;
  onFocusCue?: (cueId: string) => void;
}

export function CueGrid({
  doc,
  visibleCues,
  qcByCueId,
  failedReasons,
  providerConfig,
  targetLang,
  scrollTargetCueId,
  scrollRequest,
  focusedCueId,
  onFocusCue,
}: CueGridProps) {
  const updateDoc = useStudioStore((s) => s.updateDoc);
  const splitCueInStore = useStudioStore((s) => s.splitCue);
  const mergeCueWithNextInStore = useStudioStore((s) => s.mergeCueWithNext);
  const mergeSelectedCuesInStore = useStudioStore((s) => s.mergeSelectedCues);
  const toggleSelectCue = useStudioStore((s) => s.toggleSelectCue);
  const setSelectedCueIds = useStudioStore((s) => s.setSelectedCueIds);
  const clearSelectedCues = useStudioStore((s) => s.clearSelectedCues);
  const isTranslating = useStudioStore((s) => s.isTranslating);
  const selectedIdsArray = useStudioStore(
    (s) => s.selectedCueIdsByDocId[doc.id]
  );

  const selectedIds = useMemo(
    () => new Set(selectedIdsArray ?? []),
    [selectedIdsArray]
  );

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  const aiEnabled = Boolean(
    providerConfig &&
      (providerConfig.apiKey.trim().length > 0 ||
        providerConfig.provider === "custom")
  );

  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: visibleCues.length,
    getScrollElement: () => scrollContainerRef.current,
    getItemKey: (index) => visibleCues[index]?.id ?? index,
    estimateSize: () => 116,
    overscan: 10,
  });

  const syncRowElementHeight = useCallback(
    (row: HTMLDivElement) => {
      const idxAttr = row.getAttribute("data-index");
      if (idxAttr === null) return;
      const index = Number.parseInt(idxAttr, 10);
      if (Number.isNaN(index)) return;
      const measured = Math.round(row.getBoundingClientRect().height);
      if (measured > 0) {
        virtualizer.resizeItem(index, measured);
      }
    },
    [virtualizer]
  );

  const handleRowHeightChange = useCallback(
    (cueId: string) => {
      const container = scrollContainerRef.current;
      if (!container) return;
      const rows = container.querySelectorAll<HTMLDivElement>("[data-cue-row]");
      for (const row of rows) {
        if (row.dataset.cueRow === cueId) {
          syncRowElementHeight(row);
          break;
        }
      }
    },
    [syncRowElementHeight]
  );

  const remeasureMountedRows = useCallback(() => {
    const container = scrollContainerRef.current;
    if (!container) return;
    const rows = container.querySelectorAll<HTMLDivElement>("[data-cue-row]");
    for (const row of rows) {
      syncRowElementHeight(row);
    }
  }, [syncRowElementHeight]);

  // Re-measure all virtual rows whenever the scroll viewport width changes
  // (e.g., toggling TranslatePanel, resizing browser window, rotating tablet).
  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container || typeof ResizeObserver === "undefined") return;

    let lastWidth = container.clientWidth;
    let rafId: number | null = null;

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const nextWidth = entry.contentRect.width;
      if (nextWidth > 0 && Math.abs(nextWidth - lastWidth) > 0.5) {
        lastWidth = nextWidth;
        if (rafId !== null) {
          cancelAnimationFrame(rafId);
        }
        rafId = requestAnimationFrame(() => {
          rafId = null;
          virtualizer.measure();
          remeasureMountedRows();
        });
      }
    });

    observer.observe(container);
    return () => {
      observer.disconnect();
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
      }
    };
  }, [virtualizer, remeasureMountedRows, visibleCues.length]);

  // Clear cached measurements when switching between documents, then measure mounted rows.
  useEffect(() => {
    virtualizer.measure();
    const rafId = requestAnimationFrame(() => {
      remeasureMountedRows();
    });
    return () => cancelAnimationFrame(rafId);
  }, [doc.id, virtualizer, remeasureMountedRows]);

  // After Split, Merge, Undo, or Redo changes the cue list, refresh mounted row heights
  // without resetting scroll position so no stale height or overlap remains.
  useIsomorphicLayoutEffect(() => {
    const rafId = requestAnimationFrame(() => {
      remeasureMountedRows();
    });
    return () => cancelAnimationFrame(rafId);
  }, [visibleCues, remeasureMountedRows]);

  const focusCueTargetTextarea = useCallback((cueId: string) => {
    const attemptFocus = () => {
      const container = scrollContainerRef.current;
      if (!container) return false;
      const nodes = container.querySelectorAll<HTMLTextAreaElement>(
        "textarea[data-cue-target]"
      );
      for (const node of nodes) {
        if (node.dataset.cueTarget === cueId) {
          node.focus();
          return true;
        }
      }
      return false;
    };

    if (!attemptFocus()) {
      requestAnimationFrame(() => {
        if (!attemptFocus()) {
          setTimeout(() => {
            attemptFocus();
          }, 50);
        }
      });
    }
  }, []);

  // Scroll to target cue when requested (e.g. Alt+Up/Down QC jump or Replace Next)
  useEffect(() => {
    const targetCueId = scrollRequest?.cueId ?? scrollTargetCueId;
    if (!targetCueId) return;
    const targetIdx = visibleCues.findIndex((c) => c.id === targetCueId);
    if (targetIdx === -1) return;
    virtualizer.scrollToIndex(targetIdx, { align: "center" });
    if (scrollRequest?.focusTarget) {
      focusCueTargetTextarea(targetCueId);
    }
  }, [scrollRequest, scrollTargetCueId, visibleCues, virtualizer, focusCueTargetTextarea]);

  const handleFocusCue = useCallback(
    (cueId: string) => {
      onFocusCue?.(cueId);
    },
    [onFocusCue]
  );

  const handleFocusNextTarget = useCallback(
    (cueId: string) => {
      const idx = visibleCues.findIndex((c) => c.id === cueId);
      if (idx === -1 || idx >= visibleCues.length - 1) return;
      const nextCue = visibleCues[idx + 1];
      onFocusCue?.(nextCue.id);
      virtualizer.scrollToIndex(idx + 1, { align: "center" });
      focusCueTargetTextarea(nextCue.id);
    },
    [visibleCues, onFocusCue, virtualizer, focusCueTargetTextarea]
  );

  const allSelected = useMemo(
    () =>
      visibleCues.length > 0 &&
      visibleCues.every((c) => selectedIds.has(c.id)),
    [visibleCues, selectedIds]
  );

  const canMergeSelected = useMemo(
    () => !isTranslating && areSelectedCueIdsContiguous(doc.cues, selectedIds),
    [isTranslating, doc.cues, selectedIds]
  );

  const toggleSelect = useCallback(
    (cueId: string) => {
      toggleSelectCue(doc.id, cueId);
    },
    [doc.id, toggleSelectCue]
  );

  const toggleSelectAll = () => {
    if (allSelected) {
      clearSelectedCues(doc.id);
    } else {
      setSelectedCueIds(
        doc.id,
        visibleCues.map((c) => c.id)
      );
    }
  };

  const handleBulkLock = (locked: boolean) => {
    if (selectedIds.size === 0 || isTranslating) return;
    updateDoc(
      doc.id,
      (draft) => {
        for (const cue of draft.cues) {
          if (selectedIds.has(cue.id)) {
            cue.userEdited = locked;
          }
        }
      },
      { recordUndo: true, immediatePersist: true }
    );
  };

  const handleBulkDelete = () => {
    if (selectedIds.size === 0 || isTranslating) return;
    updateDoc(
      doc.id,
      (draft) => {
        draft.cues = draft.cues
          .filter((cue) => !selectedIds.has(cue.id))
          .map((cue, idx) => ({ ...cue, index: idx + 1 }));
      },
      { recordUndo: true, immediatePersist: true }
    );
    clearSelectedCues(doc.id);
  };

  const handleMergeSelected = () => {
    if (!canMergeSelected) return;
    mergeSelectedCuesInStore(doc.id);
  };

  const handleCommitTiming = useCallback(
    (cueId: string, field: "startMs" | "endMs", ms: number) => {
      updateDoc(
        doc.id,
        (draft) => {
          const cue = draft.cues.find((c) => c.id === cueId);
          if (!cue) return;
          cue[field] = Math.max(0, ms);
        },
        { recordUndo: true, coalesceKey: `cue:${cueId}:${field}` }
      );
    },
    [doc.id, updateDoc]
  );

  const handleCommitSource = useCallback(
    (cueId: string, rawText: string) => {
      updateDoc(
        doc.id,
        (draft) => {
          const cue = draft.cues.find((c) => c.id === cueId);
          if (!cue) return;
          cue.rawText = rawText;
          cue.plainText = stripSubtitleFormatting(rawText);
        },
        { recordUndo: true, coalesceKey: `cue:${cueId}:source` }
      );
    },
    [doc.id, updateDoc]
  );

  const handleCommitTarget = useCallback(
    (cueId: string, translatedText: string) => {
      updateDoc(
        doc.id,
        (draft) => {
          const cue = draft.cues.find((c) => c.id === cueId);
          if (!cue) return;
          cue.translatedText = translatedText;
          cue.userEdited = true;
        },
        { recordUndo: true, coalesceKey: `cue:${cueId}:target` }
      );
    },
    [doc.id, updateDoc]
  );

  const handleToggleLock = useCallback(
    (cueId: string) => {
      updateDoc(
        doc.id,
        (draft) => {
          const cue = draft.cues.find((c) => c.id === cueId);
          if (!cue) return;
          cue.userEdited = !cue.userEdited;
        },
        { recordUndo: true, immediatePersist: true }
      );
    },
    [doc.id, updateDoc]
  );

  const handleAddBelow = useCallback(
    (cueId: string) => {
      updateDoc(
        doc.id,
        (draft) => {
          const idx = draft.cues.findIndex((c) => c.id === cueId);
          if (idx === -1) return;
          const curr = draft.cues[idx];
          const next = draft.cues[idx + 1];
          const startMs = curr.endMs + 40;
          const endMs = next
            ? Math.max(startMs + 250, Math.min(startMs + 2000, next.startMs - 40))
            : startMs + 2000;
          const existingIds = new Set(draft.cues.map((c) => c.id));
          const inserted: SubtitleCue = {
            id: generateUniqueCueId(existingIds),
            index: idx + 2,
            startMs,
            endMs,
            rawText: "",
            plainText: "",
          };
          draft.cues.splice(idx + 1, 0, inserted);
          draft.cues.forEach((c, i) => {
            c.index = i + 1;
          });
        },
        { recordUndo: true, immediatePersist: true }
      );
    },
    [doc.id, updateDoc]
  );

  const handleDeleteCue = useCallback(
    (cueId: string) => {
      updateDoc(
        doc.id,
        (draft) => {
          draft.cues = draft.cues
            .filter((c) => c.id !== cueId)
            .map((c, i) => ({ ...c, index: i + 1 }));
        },
        { recordUndo: true, immediatePersist: true }
      );
    },
    [doc.id, updateDoc]
  );

  const handleMergeNext = useCallback(
    (cueId: string) => {
      mergeCueWithNextInStore(doc.id, cueId);
    },
    [doc.id, mergeCueWithNextInStore]
  );

  const handleSplitCue = useCallback(
    (cueId: string) => {
      splitCueInStore(doc.id, cueId);
    },
    [doc.id, splitCueInStore]
  );

  const lastDocCueId = doc.cues[doc.cues.length - 1]?.id;

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-white dark:bg-zinc-950">
      {/* Multi-row Selection Bar */}
      {selectedIds.size > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-300/80 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 px-4 py-1.5 text-xs">
          <span className="font-mono font-semibold text-emerald-800 dark:text-emerald-200">
            {selectedIds.size} cue{selectedIds.size === 1 ? "" : "s"} selected
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {selectedIds.size >= 2 && (
              <button
                type="button"
                disabled={!canMergeSelected}
                onClick={handleMergeSelected}
                title={
                  isTranslating
                    ? "Disabled while translation is running"
                    : canMergeSelected
                      ? `Merge ${selectedIds.size} adjacent cues into one`
                      : "Selected cues must be adjacent (contiguous) to merge"
                }
                className="inline-flex items-center gap-1 rounded border border-sky-300 dark:border-sky-500/40 bg-white dark:bg-zinc-950 px-2.5 py-1 text-[11px] font-medium text-sky-700 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-zinc-900 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <GitMerge className="h-3 w-3" />
                <span>Merge Selected</span>
              </button>
            )}
            <button
              type="button"
              disabled={isTranslating}
              onClick={() => handleBulkLock(true)}
              className="rounded border border-emerald-300 dark:border-emerald-500/40 bg-white dark:bg-zinc-950 px-2.5 py-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300 hover:bg-slate-100 dark:hover:bg-zinc-900 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Lock Selected
            </button>
            <button
              type="button"
              disabled={isTranslating}
              onClick={() => handleBulkLock(false)}
              className="rounded border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-900 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Unlock Selected
            </button>
            <button
              type="button"
              disabled={isTranslating}
              onClick={handleBulkDelete}
              className="rounded border border-rose-300 dark:border-rose-500/40 bg-rose-100/80 dark:bg-rose-500/15 px-2.5 py-1 text-[11px] font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-500/25 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Delete Selected
            </button>
            <button
              type="button"
              onClick={() => clearSelectedCues(doc.id)}
              className="text-[11px] text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {/* Sticky Column Header */}
      <div className="hidden border-b border-slate-200 dark:border-zinc-800 bg-slate-100/85 dark:bg-zinc-900/70 px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-zinc-500 lg:grid lg:grid-cols-[56px_144px_1fr_1fr_144px] lg:gap-2.5">
        <div className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={allSelected}
            onChange={toggleSelectAll}
            aria-label="Select all visible cues"
            className="h-3.5 w-3.5 accent-emerald-500"
          />
          <span>#</span>
        </div>
        <div>Timing</div>
        <div>Source Text</div>
        <div>Target (Translated)</div>
        <div>QC & Actions</div>
      </div>

      {/* Virtualized Scroll Viewport */}
      {visibleCues.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center p-12 text-center text-sm text-slate-500 dark:text-zinc-500">
          No cues match the active filter.
        </div>
      ) : (
        <div
          ref={scrollContainerRef}
          className="min-h-0 flex-1 overflow-y-auto"
        >
          <div
            style={{
              height: `${virtualizer.getTotalSize()}px`,
              width: "100%",
              position: "relative",
            }}
          >
            {virtualizer.getVirtualItems().map((virtualRow) => {
              const cue = visibleCues[virtualRow.index];
              if (!cue) return null;
              return (
                <div
                  key={cue.id}
                  data-index={virtualRow.index}
                  data-cue-row={cue.id}
                  ref={virtualizer.measureElement}
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    width: "100%",
                    transform: `translateY(${virtualRow.start}px)`,
                  }}
                >
                  <CueRow
                    cue={cue}
                    isLast={cue.id === lastDocCueId}
                    isTranslating={isTranslating}
                    qc={qcByCueId[cue.id]}
                    failedReason={failedReasons[cue.id]}
                    selected={selectedIds.has(cue.id)}
                    focused={focusedCueId === cue.id}
                    aiEnabled={aiEnabled}
                    targetLang={targetLang}
                    providerConfig={providerConfig}
                    onToggleSelect={toggleSelect}
                    onFocusCue={handleFocusCue}
                    onFocusNextTarget={handleFocusNextTarget}
                    onCommitTiming={handleCommitTiming}
                    onCommitSource={handleCommitSource}
                    onCommitTarget={handleCommitTarget}
                    onToggleLock={handleToggleLock}
                    onAddBelow={handleAddBelow}
                    onDeleteCue={handleDeleteCue}
                    onMergeNext={handleMergeNext}
                    onSplitCue={handleSplitCue}
                    onRowHeightChange={handleRowHeightChange}
                  />
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
