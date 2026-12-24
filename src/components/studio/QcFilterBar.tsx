"use client";

import { useMemo, useState } from "react";
import { Replace, Search, Sparkles, X } from "lucide-react";
import { cn } from "@/lib/cn";
import {
  QC_PROFILES,
  balanceDocumentLines,
  normalizeDocumentEllipsis,
  type DocumentQcSummary,
  type QcProfileId,
} from "@/lib/subtitles/tools";
import type { SubtitleDocument } from "@/lib/subtitles/types";
import { stripSubtitleFormatting } from "@/lib/subtitles/utils";
import { useStudioStore } from "@/store";

export type StudioQcFilter =
  | "all"
  | "high-cps"
  | "too-long"
  | "overlap"
  | "invalid-timing"
  | "duration-gap"
  | "glossary-drift"
  | "glossary-mismatch"
  | "tag-mismatch"
  | "empty-translation"
  | "locked"
  | "warnings"
  | "failed";

type SearchScope = "source" | "target" | "both";

function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildSearchRegex(
  query: string,
  useRegex: boolean,
  caseSensitive: boolean,
  global: boolean
): { regex: RegExp | null; error: string | null } {
  if (!query) return { regex: null, error: null };
  try {
    const pattern = useRegex ? query : escapeRegExp(query);
    const flags = `${global ? "g" : ""}${caseSensitive ? "" : "i"}`;
    return { regex: new RegExp(pattern, flags), error: null };
  } catch (err) {
    return {
      regex: null,
      error: err instanceof Error ? err.message : "Invalid regular expression",
    };
  }
}

export interface QcFilterBarProps {
  doc: SubtitleDocument;
  qc: DocumentQcSummary;
  qcProfile: QcProfileId;
  onQcProfileChange: (profile: QcProfileId) => void;
  activeFilter: StudioQcFilter;
  onFilterChange: (filter: StudioQcFilter) => void;
  failedCueIds: string[];
  showFindReplace: boolean;
  onToggleFindReplace: () => void;
  onJumpToCue?: (cueId: string) => void;
  onActionNotice?: (message: string) => void;
}

export function QcFilterBar({
  doc,
  qc,
  qcProfile,
  onQcProfileChange,
  activeFilter,
  onFilterChange,
  failedCueIds,
  showFindReplace,
  onToggleFindReplace,
  onJumpToCue,
  onActionNotice,
}: QcFilterBarProps) {
  const updateDoc = useStudioStore((s) => s.updateDoc);

  const [findQuery, setFindQuery] = useState("");
  const [replaceValue, setReplaceValue] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [useRegex, setUseRegex] = useState(false);
  const [scope, setScope] = useState<SearchScope>("both");
  const [matchCursor, setMatchCursor] = useState(0);

  const lockedCount = useMemo(
    () => doc.cues.filter((c) => c.userEdited).length,
    [doc.cues]
  );

  const warningCueCount = useMemo(
    () => doc.cues.filter((c) => c.warnings && c.warnings.length > 0).length,
    [doc.cues]
  );

  const missingTargetCount = useMemo(
    () =>
      doc.cues.filter(
        (c) => !c.translatedText || c.translatedText.trim().length === 0
      ).length,
    [doc.cues]
  );

  const durationGapCount = useMemo(
    () =>
      doc.cues.filter((c) => {
        const issues = qc.byCueId[c.id]?.issues ?? [];
        return (
          issues.includes("duration-too-short") ||
          issues.includes("duration-too-long") ||
          issues.includes("gap-too-small")
        );
      }).length,
    [doc.cues, qc.byCueId]
  );

  const searchAnalysis = useMemo(() => {
    const { regex, error } = buildSearchRegex(
      findQuery,
      useRegex,
      caseSensitive,
      true
    );
    if (!regex) {
      return { totalMatches: 0, matchedCueIds: [] as string[], error };
    }

    let totalMatches = 0;
    const matchedCueIds: string[] = [];

    for (const cue of doc.cues) {
      let cueHits = 0;
      if (scope === "source" || scope === "both") {
        const m = cue.rawText.match(regex);
        if (m) cueHits += m.length;
      }
      if ((scope === "target" || scope === "both") && cue.translatedText) {
        const m = cue.translatedText.match(regex);
        if (m) cueHits += m.length;
      }
      if (cueHits > 0) {
        totalMatches += cueHits;
        matchedCueIds.push(cue.id);
      }
    }

    return { totalMatches, matchedCueIds, error: null };
  }, [doc.cues, findQuery, useRegex, caseSensitive, scope]);

  const handleSmartWrapAndEllipsis = () => {
    const maxChars = QC_PROFILES[qcProfile].maxCharsPerLine;
    updateDoc(
      doc.id,
      (current) => {
        const wrapped = balanceDocumentLines(current, maxChars, "both");
        return normalizeDocumentEllipsis(wrapped, "both");
      },
      { recordUndo: true }
    );
    onActionNotice?.(
      `Applied linguistic line wrap (${maxChars}ch) & ellipsis normalization.`
    );
  };

  const handleReplaceNext = () => {
    if (!findQuery || searchAnalysis.matchedCueIds.length === 0) return;
    const { regex } = buildSearchRegex(findQuery, useRegex, caseSensitive, false);
    if (!regex) return;

    const idx = matchCursor % searchAnalysis.matchedCueIds.length;
    const targetCueId = searchAnalysis.matchedCueIds[idx];

    updateDoc(
      doc.id,
      (draft) => {
        const cue = draft.cues.find((c) => c.id === targetCueId);
        if (!cue) return;
        let replaced = false;
        if (
          (scope === "source" || scope === "both") &&
          regex.test(cue.rawText)
        ) {
          cue.rawText = cue.rawText.replace(regex, replaceValue);
          cue.plainText = stripSubtitleFormatting(cue.rawText);
          replaced = true;
        }
        if (
          !replaced &&
          (scope === "target" || scope === "both") &&
          cue.translatedText &&
          regex.test(cue.translatedText)
        ) {
          cue.translatedText = cue.translatedText.replace(regex, replaceValue);
          cue.userEdited = true;
        }
      },
      { recordUndo: true }
    );

    onJumpToCue?.(targetCueId);
    setMatchCursor((c) => c + 1);
  };

  const handleReplaceAll = () => {
    if (!findQuery || searchAnalysis.totalMatches === 0) return;
    const { regex } = buildSearchRegex(findQuery, useRegex, caseSensitive, true);
    if (!regex) return;

    updateDoc(
      doc.id,
      (draft) => {
        for (const cue of draft.cues) {
          if (scope === "source" || scope === "both") {
            const nextRaw = cue.rawText.replace(regex, replaceValue);
            if (nextRaw !== cue.rawText) {
              cue.rawText = nextRaw;
              cue.plainText = stripSubtitleFormatting(nextRaw);
            }
          }
          if ((scope === "target" || scope === "both") && cue.translatedText) {
            const nextTarget = cue.translatedText.replace(regex, replaceValue);
            if (nextTarget !== cue.translatedText) {
              cue.translatedText = nextTarget;
              cue.userEdited = true;
            }
          }
        }
      },
      { recordUndo: true }
    );

    setMatchCursor(0);
  };

  const pills: Array<{
    id: StudioQcFilter;
    label: string;
    count: number;
    tone: "neutral" | "amber" | "rose" | "emerald";
  }> = [
    { id: "all", label: "All", count: qc.totalCues, tone: "neutral" },
    { id: "high-cps", label: "High CPS", count: qc.highCpsCount, tone: "amber" },
    { id: "too-long", label: "Too Long", count: qc.tooLongCount, tone: "amber" },
    { id: "overlap", label: "Overlaps", count: qc.overlapCount, tone: "rose" },
    {
      id: "invalid-timing",
      label: "Invalid Timing",
      count: qc.invalidTimingCount,
      tone: "rose",
    },
    {
      id: "duration-gap",
      label: "Duration/Gap",
      count: durationGapCount,
      tone: "amber",
    },
    {
      id: "glossary-drift",
      label: "Glossary Drift",
      count: qc.glossaryDriftCount,
      tone: "rose",
    },
    {
      id: "glossary-mismatch",
      label: "Term Lock",
      count: qc.glossaryMismatchCount,
      tone: "rose",
    },
    {
      id: "tag-mismatch",
      label: "Tag Mismatch",
      count: qc.tagMismatchCount,
      tone: "rose",
    },
    {
      id: "empty-translation",
      label: "Missing Target",
      count: missingTargetCount,
      tone: "neutral",
    },
    { id: "locked", label: "Locked", count: lockedCount, tone: "emerald" },
    {
      id: "warnings",
      label: "Parse Warnings",
      count: warningCueCount,
      tone: "amber",
    },
  ];

  if (failedCueIds.length > 0) {
    pills.push({
      id: "failed",
      label: "Failed AI",
      count: failedCueIds.length,
      tone: "rose",
    });
  }

  return (
    <div className="border-b border-slate-200/90 dark:border-zinc-800/90 bg-white dark:bg-zinc-900/40 px-4 py-2.5">
      {/* QC Profile Selector + Filter Pills + Smart Wrap */}
      <div className="flex flex-wrap items-center gap-1.5">
        <select
          aria-label="QC Style Profile"
          value={qcProfile}
          onChange={(e) => onQcProfileChange(e.target.value as QcProfileId)}
          className="mr-1 rounded-md border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2 py-1 text-[11px] font-medium text-slate-800 dark:text-zinc-200 focus:border-emerald-500 focus:outline-none"
        >
          {(Object.keys(QC_PROFILES) as QcProfileId[]).map((pid) => (
            <option key={pid} value={pid}>
              QC: {QC_PROFILES[pid].label}
            </option>
          ))}
        </select>

        {pills.map((pill) => {
          const isActive = activeFilter === pill.id;
          const hasAlert = pill.count > 0 && pill.id !== "all";
          return (
            <button
              key={pill.id}
              type="button"
              onClick={() => onFilterChange(pill.id)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors",
                isActive
                  ? "border-emerald-500/60 bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-200"
                  : hasAlert && pill.tone === "rose"
                    ? "border-rose-300 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-300 hover:border-rose-400 dark:hover:border-rose-500/50"
                    : hasAlert && pill.tone === "amber"
                      ? "border-amber-300 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 text-amber-800 dark:text-amber-300 hover:border-amber-500/50"
                      : hasAlert && pill.tone === "emerald"
                        ? "border-emerald-500/25 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:border-emerald-400 dark:hover:border-emerald-500/40"
                        : "border-slate-200 dark:border-zinc-800 bg-slate-50/90 dark:bg-zinc-950/70 text-slate-600 dark:text-zinc-400 hover:border-slate-300 dark:hover:border-zinc-700 hover:text-slate-900 dark:hover:text-zinc-200"
              )}
            >
              <span>{pill.label}</span>
              <span className="font-mono text-[10px] opacity-85">
                {pill.count}
              </span>
            </button>
          );
        })}

        <button
          type="button"
          onClick={handleSmartWrapAndEllipsis}
          title="Linguistic 2-line pyramid wrap + convert ... to … (Undoable)"
          className="ml-auto inline-flex items-center gap-1 rounded-md border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2.5 py-1 text-[11px] font-medium text-slate-800 dark:text-zinc-200 hover:border-emerald-500 dark:hover:border-emerald-500/50 hover:text-emerald-800 dark:hover:text-emerald-200"
        >
          <Sparkles className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
          <span>Smart Wrap &amp; Ellipsis</span>
        </button>
      </div>

      {/* Expandable Find & Replace Bar */}
      {showFindReplace && (
        <div className="mt-2.5 flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-2.5">
          <div className="relative flex min-w-[180px] flex-1 items-center">
            <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-500 dark:text-zinc-500" />
            <input
              type="text"
              value={findQuery}
              onChange={(e) => {
                setFindQuery(e.target.value);
                setMatchCursor(0);
              }}
              placeholder="Find text or regex..."
              aria-label="Find query"
              className="w-full rounded-md border border-slate-200 dark:border-zinc-800 bg-slate-100 dark:bg-zinc-900 py-1.5 pl-8 pr-2.5 text-xs text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div className="relative flex min-w-[180px] flex-1 items-center">
            <Replace className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-500 dark:text-zinc-500" />
            <input
              type="text"
              value={replaceValue}
              onChange={(e) => setReplaceValue(e.target.value)}
              placeholder="Replace with..."
              aria-label="Replace value"
              className="w-full rounded-md border border-slate-200 dark:border-zinc-800 bg-slate-100 dark:bg-zinc-900 py-1.5 pl-8 pr-2.5 text-xs text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={() => setCaseSensitive((v) => !v)}
            title="Match case"
            className={cn(
              "rounded-md border px-2 py-1.5 font-mono text-xs font-semibold",
              caseSensitive
                ? "border-emerald-400 dark:border-emerald-500/50 bg-emerald-100/75 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                : "border-slate-200 dark:border-zinc-800 bg-slate-100 dark:bg-zinc-900 text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200"
            )}
          >
            Aa
          </button>

          <button
            type="button"
            onClick={() => setUseRegex((v) => !v)}
            title="Use regular expression"
            className={cn(
              "rounded-md border px-2 py-1.5 font-mono text-xs font-semibold",
              useRegex
                ? "border-emerald-400 dark:border-emerald-500/50 bg-emerald-100/75 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                : "border-slate-200 dark:border-zinc-800 bg-slate-100 dark:bg-zinc-900 text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200"
            )}
          >
            .*
          </button>

          <select
            aria-label="Find and replace scope"
            value={scope}
            onChange={(e) => setScope(e.target.value as SearchScope)}
            className="rounded-md border border-slate-200 dark:border-zinc-800 bg-slate-100 dark:bg-zinc-900 px-2 py-1.5 text-xs text-slate-800 dark:text-zinc-200"
          >
            <option value="both">Both</option>
            <option value="source">Source</option>
            <option value="target">Target</option>
          </select>

          <span className="min-w-[84px] text-center font-mono text-[11px] text-slate-600 dark:text-zinc-400">
            {searchAnalysis.error
              ? "Bad regex"
              : `${searchAnalysis.totalMatches} match${searchAnalysis.totalMatches === 1 ? "" : "es"}`}
          </span>

          <button
            type="button"
            disabled={!findQuery || searchAnalysis.matchedCueIds.length === 0}
            onClick={handleReplaceNext}
            className="rounded-md border border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-800 px-2.5 py-1.5 text-xs font-medium text-slate-800 dark:text-zinc-200 hover:bg-slate-200 dark:hover:bg-zinc-700 disabled:opacity-40"
          >
            Replace Next
          </button>

          <button
            type="button"
            disabled={!findQuery || searchAnalysis.totalMatches === 0}
            onClick={handleReplaceAll}
            className="rounded-md bg-emerald-600 dark:bg-emerald-500 px-2.5 py-1.5 text-xs font-semibold text-white dark:text-zinc-950 hover:bg-emerald-500 dark:hover:bg-emerald-400 disabled:opacity-40"
          >
            Replace All
          </button>

          <button
            type="button"
            onClick={onToggleFindReplace}
            className="rounded-md p-1 text-slate-500 dark:text-zinc-500 hover:text-slate-900 dark:hover:text-zinc-200"
            aria-label="Close find and replace"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
