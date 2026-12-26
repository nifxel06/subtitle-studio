import { useEffect, useMemo, useRef, useState } from "react";
import {
  analyzeFindMatches,
  replaceAllInDocument,
  replaceInCue,
  type FindReplaceScope,
  type SubtitleDocument,
} from "@subtitle-studio/core/subtitles";
import {
  AlertCircle,
  ChevronDown,
  ChevronUp,
  Lock,
  Replace,
  Search,
  X,
} from "lucide-react";

export interface NativeFindReplaceModalProps {
  open: boolean;
  doc: SubtitleDocument;
  isTranslating: boolean;
  onClose: () => void;
  onJumpToCue: (cueId: string) => void;
  onHighlightCue: (cueId: string | null) => void;
  onApplyReplacement: (
    nextDoc: SubtitleDocument,
    meta: {
      isReplaceAll: boolean;
      replacedCount: number;
      affectedCues: number;
      skippedLockedCues: number;
    }
  ) => void;
}

export function NativeFindReplaceModal({
  open,
  doc,
  isTranslating,
  onClose,
  onJumpToCue,
  onHighlightCue,
  onApplyReplacement,
}: NativeFindReplaceModalProps) {
  const [query, setQuery] = useState("");
  const [replaceWith, setReplaceWith] = useState("");
  const [scope, setScope] = useState<FindReplaceScope>("both");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [useRegex, setUseRegex] = useState(false);
  const [respectLocked, setRespectLocked] = useState(true);
  const [cursorIndex, setCursorIndex] = useState(0);
  const [feedback, setFeedback] = useState<string | null>(null);
  const findInputRef = useRef<HTMLInputElement | null>(null);

  const analysis = useMemo(
    () =>
      analyzeFindMatches(doc, {
        query,
        scope,
        caseSensitive,
        useRegex,
      }),
    [doc, query, scope, caseSensitive, useRegex]
  );

  const clampedCursor =
    analysis.matchedCueIds.length > 0
      ? ((cursorIndex % analysis.matchedCueIds.length) +
          analysis.matchedCueIds.length) %
        analysis.matchedCueIds.length
      : 0;

  const currentMatch =
    analysis.matches.length > 0 ? analysis.matches[clampedCursor] : null;

  useEffect(() => {
    if (!open) {
      onHighlightCue(null);
      return;
    }
    const timer = setTimeout(() => {
      findInputRef.current?.focus();
      findInputRef.current?.select();
    }, 30);
    return () => clearTimeout(timer);
  }, [open, onHighlightCue]);

  useEffect(() => {
    if (!open) return;
    onHighlightCue(currentMatch?.cueId ?? null);
  }, [open, currentMatch?.cueId, onHighlightCue]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const jumpBy = (delta: number) => {
    if (analysis.matchedCueIds.length === 0) return;
    const total = analysis.matchedCueIds.length;
    const nextIdx = (((clampedCursor + delta) % total) + total) % total;
    setCursorIndex(nextIdx);
    const targetId = analysis.matchedCueIds[nextIdx];
    onHighlightCue(targetId);
    onJumpToCue(targetId);
  };

  const handleReplaceCurrent = () => {
    if (isTranslating || !currentMatch || !query) return;
    const res = replaceInCue(doc, currentMatch.cueId, {
      query,
      replaceWith,
      scope,
      caseSensitive,
      useRegex,
      respectLocked,
    });
    if (res.error) {
      setFeedback(res.error);
      return;
    }
    if (res.skippedLockedCues > 0) {
      setFeedback(
        `Cue #${currentMatch.cueIndex + 1} is locked — skipped. Uncheck "Protect locked cues" or jump to the next match.`
      );
      jumpBy(1);
      return;
    }
    if (res.replacedCount > 0) {
      onApplyReplacement(res.doc, {
        isReplaceAll: false,
        replacedCount: res.replacedCount,
        affectedCues: res.affectedCues,
        skippedLockedCues: res.skippedLockedCues,
      });
      setFeedback(`Replaced 1 match in Cue #${currentMatch.cueIndex + 1}.`);
      onJumpToCue(currentMatch.cueId);
    }
  };

  const handleReplaceAll = () => {
    if (isTranslating || analysis.totalMatches === 0 || !query) return;
    const res = replaceAllInDocument(doc, {
      query,
      replaceWith,
      scope,
      caseSensitive,
      useRegex,
      respectLocked,
    });
    if (res.error) {
      setFeedback(res.error);
      return;
    }
    if (res.replacedCount > 0) {
      onApplyReplacement(res.doc, {
        isReplaceAll: true,
        replacedCount: res.replacedCount,
        affectedCues: res.affectedCues,
        skippedLockedCues: res.skippedLockedCues,
      });
      const skippedNote =
        res.skippedLockedCues > 0
          ? ` (${res.skippedLockedCues} locked cue${res.skippedLockedCues === 1 ? "" : "s"} protected)`
          : "";
      setFeedback(
        `Replaced ${res.replacedCount} match${res.replacedCount === 1 ? "" : "es"} across ${res.affectedCues} cue${res.affectedCues === 1 ? "" : "s"}${skippedNote}.`
      );
      setCursorIndex(0);
    } else if (res.skippedLockedCues > 0) {
      setFeedback(
        `All ${res.skippedLockedCues} matching cue${res.skippedLockedCues === 1 ? " is" : "s are"} locked — no changes made.`
      );
    }
  };

  return (
    <div
      data-air-video-controls=""
      data-gesture-ignore="true"
      role="dialog"
      aria-modal="true"
      aria-labelledby="native-find-replace-title"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-0 backdrop-blur-xs md:items-center md:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white shadow-2xl md:max-w-lg md:rounded-2xl dark:border-white/10 dark:bg-[#111827]"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-white/8">
          <div className="flex items-center gap-2">
            <Search className="h-4 w-4 text-sky-500" />
            <div>
              <h2
                id="native-find-replace-title"
                className="text-sm font-semibold text-slate-900 dark:text-white"
              >
                Find &amp; Replace
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {doc.fileName} · Undo-safe
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Find & Replace"
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-white/8 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="space-y-3 overflow-y-auto p-4">
          {/* Find Input + Case / Regex Toggles */}
          <div className="space-y-2">
            <div className="flex items-center gap-1.5">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  ref={findInputRef}
                  type="text"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setCursorIndex(0);
                    setFeedback(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      jumpBy(e.shiftKey ? -1 : 1);
                    }
                  }}
                  placeholder="Find text or regex…"
                  aria-label="Find query"
                  className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs text-slate-900 outline-none focus:border-sky-500 sm:min-h-0 dark:border-white/10 dark:bg-[#0B101B] dark:text-white"
                />
              </div>

              <button
                type="button"
                onClick={() => {
                  setCaseSensitive((v) => !v);
                  setCursorIndex(0);
                }}
                aria-pressed={caseSensitive}
                title="Case-sensitive match"
                className={`min-h-[42px] rounded-xl border px-2.5 font-mono text-xs font-semibold transition sm:min-h-[34px] ${
                  caseSensitive
                    ? "border-sky-500 bg-sky-500/15 text-sky-700 dark:text-sky-300"
                    : "border-slate-200 bg-slate-50 text-slate-600 hover:text-slate-900 dark:border-white/10 dark:bg-[#0B101B] dark:text-slate-400 dark:hover:text-white"
                }`}
              >
                Aa
              </button>

              <button
                type="button"
                onClick={() => {
                  setUseRegex((v) => !v);
                  setCursorIndex(0);
                }}
                aria-pressed={useRegex}
                title="Regular expression mode"
                className={`min-h-[42px] rounded-xl border px-2.5 font-mono text-xs font-semibold transition sm:min-h-[34px] ${
                  useRegex
                    ? "border-sky-500 bg-sky-500/15 text-sky-700 dark:text-sky-300"
                    : "border-slate-200 bg-slate-50 text-slate-600 hover:text-slate-900 dark:border-white/10 dark:bg-[#0B101B] dark:text-slate-400 dark:hover:text-white"
                }`}
              >
                .*
              </button>
            </div>

            {/* Replace Input */}
            <div className="relative">
              <Replace className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={replaceWith}
                onChange={(e) => setReplaceWith(e.target.value)}
                placeholder="Replace with…"
                aria-label="Replace value"
                className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs text-slate-900 outline-none focus:border-sky-500 sm:min-h-0 dark:border-white/10 dark:bg-[#0B101B] dark:text-white"
              />
            </div>
          </div>

          {/* Scope Selector & Lock Protection */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              role="group"
              aria-label="Search scope"
              className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-0.5 dark:border-white/8 dark:bg-[#0B101B]"
            >
              {(
                [
                  { id: "both", label: "Both" },
                  { id: "source", label: "Source" },
                  { id: "target", label: "Translation" },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setScope(item.id);
                    setCursorIndex(0);
                  }}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                    scope === item.id
                      ? "bg-white text-sky-700 shadow-xs dark:bg-[#182235] dark:text-sky-300"
                      : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-300">
              <input
                type="checkbox"
                checked={respectLocked}
                onChange={(e) => setRespectLocked(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
              />
              <Lock className="h-3 w-3 text-indigo-500" />
              <span>Protect locked cues</span>
            </label>
          </div>

          {/* Invalid Regex Error */}
          {analysis.error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-800 dark:text-rose-200"
            >
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>Invalid regex: {analysis.error}</span>
            </div>
          )}

          {/* Match Counter + Prev / Next Jumper */}
          <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 dark:border-white/8 dark:bg-[#0B101B]">
            <div className="text-xs text-slate-600 dark:text-slate-300">
              {!query ? (
                <span className="text-slate-400">Type a term to search cues</span>
              ) : analysis.error ? (
                <span className="text-rose-600 dark:text-rose-300">
                  Fix regex syntax
                </span>
              ) : analysis.totalMatches === 0 ? (
                <span>No matches found</span>
              ) : (
                <span className="font-mono text-[11px] tabular-nums">
                  <strong className="text-slate-900 dark:text-white">
                    {analysis.totalMatches}
                  </strong>{" "}
                  match{analysis.totalMatches === 1 ? "" : "es"} in{" "}
                  <strong className="text-slate-900 dark:text-white">
                    {analysis.matchedCueCount}
                  </strong>{" "}
                  cue{analysis.matchedCueCount === 1 ? "" : "s"} · Cue{" "}
                  <strong className="text-sky-600 dark:text-sky-400">
                    #{(currentMatch?.cueIndex ?? 0) + 1}
                  </strong>{" "}
                  ({clampedCursor + 1}/{analysis.matchedCueCount})
                </span>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                disabled={analysis.matchedCueCount === 0}
                onClick={() => jumpBy(-1)}
                aria-label="Previous matching cue"
                title="Previous match (Shift+Enter)"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 transition hover:bg-slate-100 disabled:opacity-35 dark:border-white/10 dark:bg-[#182235] dark:text-slate-200 dark:hover:bg-white/10"
              >
                <ChevronUp className="h-4 w-4" />
              </button>
              <button
                type="button"
                disabled={analysis.matchedCueCount === 0}
                onClick={() => jumpBy(1)}
                aria-label="Next matching cue"
                title="Next match (Enter)"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 transition hover:bg-slate-100 disabled:opacity-35 dark:border-white/10 dark:bg-[#182235] dark:text-slate-200 dark:hover:bg-white/10"
              >
                <ChevronDown className="h-4 w-4" />
              </button>
            </div>
          </div>

          {feedback && (
            <p
              role="status"
              className="rounded-xl border border-sky-500/25 bg-sky-500/10 px-3 py-2 text-[11px] font-medium text-sky-900 dark:text-sky-200"
            >
              {feedback}
            </p>
          )}
        </div>

        {/* Sticky Safe-Area Footer */}
        <div className="safe-area-modal-footer flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 bg-slate-50/90 px-4 py-3 dark:border-white/8 dark:bg-[#0B101B]/90">
          <button
            type="button"
            disabled={isTranslating || !query || analysis.matchedCueCount === 0}
            onClick={handleReplaceCurrent}
            className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 transition hover:bg-slate-100 disabled:opacity-40 sm:min-h-0 dark:border-white/10 dark:bg-[#182235] dark:text-slate-200 dark:hover:bg-white/10"
          >
            Replace Current
          </button>
          <button
            type="button"
            disabled={isTranslating || !query || analysis.totalMatches === 0}
            onClick={handleReplaceAll}
            className="min-h-[40px] rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-sky-500 disabled:opacity-40 sm:min-h-0"
          >
            Replace All
          </button>
        </div>
      </div>
    </div>
  );
}
