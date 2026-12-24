"use client";

import { useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Download,
  FileText,
  Gauge,
  History,
  KeyRound,
  Layers,
  Lock,
  ShieldCheck,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import { cn } from "@/lib/cn";

export interface TutorialModalProps {
  open: boolean;
  onClose: () => void;
  onLoadSampleAndClose?: () => void;
}

const TUTORIAL_STEPS = [
  {
    id: 1,
    badge: "Step 1 · Load",
    title: "Load Any Subtitle File",
    icon: Upload,
    accent: "text-emerald-600 dark:text-emerald-400",
    summary:
      "Drop single files or entire TV seasons — Subtitle Studio parses 9 formats off the main thread in a Web Worker.",
    bullets: [
      "Supports .srt, .vtt, .ass / .ssa, .sbv, .sub (MicroDVD), .ttml / .dfxp, .smi (SAMI), and .lrc.",
      "Automatic encoding detection (UTF-8, UTF-16, Windows-1252, Shift-JIS, GB18030, Big5, Arabic) with 1-click re-decode.",
      "Malformed lines are safely quarantined with warnings instead of crashing on messy real-world subtitles.",
    ],
    previewTitle: "Supported Formats & Encoding",
    previewTags: ["SRT", "VTT", "ASS/SSA", "SBV", "SUB", "TTML", "SMI", "LRC"],
  },
  {
    id: 2,
    badge: "Step 2 · Profiles",
    title: "Set Up & Switch Profiles in One Click",
    icon: Layers,
    accent: "text-sky-600 dark:text-sky-400",
    summary:
      "Mix free Machine Translation, context-aware AI LLMs, or Hybrid MT → AI Polish — and save each setup as a named profile.",
    bullets: [
      "Every API key input has an inline Get Key ↗ button that takes you straight to the provider's official key page.",
      "Start instantly with Free MT (MyMemory / Chrome Built-in), or connect Gemini Helium, OpenRouter, OpenAI, Claude, DeepSeek, or local Ollama.",
      "Switch saved profiles right from the Studio toolbar or Translate panel. Keys remain strictly in your browser (Session Only by default).",
    ],
    previewTitle: "1-Click Profile Switching",
    previewTags: [
      "MyMemory · Free",
      "Gemini Helium · Malay",
      "Hybrid MT → AI",
      "Local Ollama",
    ],
  },
  {
    id: 3,
    badge: "Step 3 · Translate",
    title: "Safe AI & Machine Translation",
    icon: Sparkles,
    accent: "text-emerald-600 dark:text-emerald-400",
    summary:
      "Built for full-length movies and series: timestamps are never sent to LLMs, tags are masked, and every batch checkpoints locally.",
    bullets: [
      "Inline formatting tags (<i>, {\\an8}) are masked and automatically restored with parity validation.",
      "Set a hard Max Spend Cap ($) and resume interrupted jobs from IndexedDB checkpoints without paying twice.",
      "Editing any cue automatically sets its userEdited lock icon so AI/MT runs never overwrite your manual fixes.",
    ],
    previewTitle: "Safety Guardrails",
    previewTags: [
      "Tag Masking",
      "Spend Cap ($)",
      "Auto-Resume",
      "userEdited Lock",
    ],
  },
  {
    id: 4,
    badge: "Step 4 · QC & Edit",
    title: "Pro QC Profiles, Shortcuts & Snapshots",
    icon: Gauge,
    accent: "text-amber-600 dark:text-amber-400",
    summary:
      "Spot reading-speed spikes, overlaps, and glossary drift instantly across 3,000+ virtualized cues.",
    bullets: [
      "Switch between YouTube (20 CPS), Netflix Adult (17 CPS), and Netflix Kids (13 CPS) style profiles with clickable filter pills.",
      "Press Alt+↓ / Alt+↑ to jump directly between QC-flagged cues, Ctrl+L to lock a cue, and ? for the full shortcut sheet.",
      "Use 3-Tone Rephrase (Literal / Natural / Short), Shorten for CPS, and Named Snapshots with red/green side-by-side diffs.",
    ],
    previewTitle: "Pro Editing Toolkit",
    previewTags: ["Netflix 17 CPS", "Alt+↓ Jump", "3-Tone Rephrase", "Diff Snapshots"],
  },
  {
    id: 5,
    badge: "Step 5 · Export",
    title: "Live Style Preview & Portable Export",
    icon: Download,
    accent: "text-emerald-600 dark:text-emerald-400",
    summary:
      "Verify preflight QC, preview ASS styling in 16:9 or 9:16 safe zones, and export to 12 formats or a portable backup.",
    bullets: [
      "Export single files or multi-tab season ZIP archives to SRT, VTT, ASS/SSA, SBV, SUB, TTML, SMI, LRC, TXT, CSV, or JSON.",
      "Create Bilingual Stacked subtitles or Dual-Style ASS (clean-netflix, anime-fansub, high-contrast-dual) with Auto RTL BiDi marks.",
      "Download a portable .subproj.json workspace backup anytime (strictly zero API keys included).",
    ],
    previewTitle: "Export Modes",
    previewTags: [
      "12 Output Formats",
      "16:9 / 9:16 Preview",
      "Dual-Style ASS",
      ".subproj.json Backup",
    ],
  },
] as const;

export function TutorialModal({
  open,
  onClose,
  onLoadSampleAndClose,
}: TutorialModalProps) {
  const [stepIdx, setStepIdx] = useState(0);

  if (!open) return null;

  const current = TUTORIAL_STEPS[stepIdx];
  const Icon = current.icon;
  const isFirst = stepIdx === 0;
  const isLast = stepIdx === TUTORIAL_STEPS.length - 1;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 dark:bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Subtitle Studio Quick Tutorial"
    >
      <div className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-zinc-800 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-sky-300/80 dark:border-sky-500/30 bg-sky-100/75 dark:bg-sky-500/15 text-sky-600 dark:text-sky-400">
              <BookOpen className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                Subtitle Studio — 1-Minute Tutorial
              </h2>
              <p className="text-xs text-slate-600 dark:text-zinc-400">
                {current.badge} ({stepIdx + 1} of {TUTORIAL_STEPS.length})
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-slate-600 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-900 hover:text-slate-950 dark:hover:text-zinc-100"
            aria-label="Close tutorial"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5">
          {/* Mini visual hero card */}
          <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 p-4">
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950">
                <Icon className={cn("h-5 w-5", current.accent)} />
              </span>
              <div>
                <span className="font-mono text-[10px] uppercase tracking-wider text-slate-600 dark:text-zinc-400">
                  {current.badge}
                </span>
                <h3 className="mt-0.5 text-base font-semibold text-slate-900 dark:text-zinc-50">
                  {current.title}
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-zinc-400">
                  {current.summary}
                </p>
              </div>
            </div>

            <div className="mt-4 rounded-lg border border-slate-200/90 dark:border-zinc-800/90 bg-white/95 dark:bg-zinc-950/90 p-3">
              <div className="flex items-center justify-between text-[10px] font-medium uppercase tracking-wide text-slate-500 dark:text-zinc-500">
                <span>{current.previewTitle}</span>
                {stepIdx === 2 && (
                  <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                    <Lock className="h-3 w-3" />
                    Protected
                  </span>
                )}
                {stepIdx === 1 && (
                  <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                    <ShieldCheck className="h-3 w-3" />
                    Keys Local Only
                  </span>
                )}
                {stepIdx === 3 && (
                  <span className="inline-flex items-center gap-1 text-sky-600 dark:text-sky-400">
                    <History className="h-3 w-3" />
                    Undo + Diffs
                  </span>
                )}
                {stepIdx === 0 && (
                  <span className="inline-flex items-center gap-1 text-slate-600 dark:text-zinc-400">
                    <KeyRound className="h-3 w-3" />
                    Zero Uploads
                  </span>
                )}
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {current.previewTags.map((tag) => (
                  <span
                    key={tag}
                    className="rounded-md border border-slate-200 dark:border-zinc-800 bg-slate-100 dark:bg-zinc-900 px-2 py-1 font-mono text-[11px] text-slate-800 dark:text-zinc-200"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            </div>
          </div>

          {/* Bullet points */}
          <ul className="space-y-2.5 text-xs leading-relaxed text-slate-700 dark:text-zinc-300">
            {current.bullets.map((bullet) => (
              <li key={bullet} className="flex items-start gap-2.5">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />
                <span>{bullet}</span>
              </li>
            ))}
          </ul>

          {/* Step Indicator Dots */}
          <div className="flex items-center justify-center gap-2 pt-1">
            {TUTORIAL_STEPS.map((s, idx) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setStepIdx(idx)}
                aria-label={`Go to tutorial step ${idx + 1}`}
                className={cn(
                  "h-2 rounded-full transition-all",
                  idx === stepIdx
                    ? "w-6 bg-emerald-400"
                    : "w-2 bg-slate-200 dark:bg-zinc-700 hover:bg-slate-400 dark:hover:bg-zinc-500"
                )}
              />
            ))}
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900/50 px-5 py-3.5">
          <button
            type="button"
            disabled={isFirst}
            onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-900 px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-zinc-200 hover:bg-slate-200/80 dark:hover:bg-zinc-800 disabled:opacity-40"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back</span>
          </button>

          <div className="flex items-center gap-2">
            {!isLast ? (
              <button
                type="button"
                onClick={() =>
                  setStepIdx((i) => Math.min(TUTORIAL_STEPS.length - 1, i + 1))
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 dark:bg-emerald-500 px-4 py-1.5 text-xs font-semibold text-white dark:text-zinc-950 hover:bg-emerald-500 dark:hover:bg-emerald-400"
              >
                <span>Next</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-900 px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-zinc-200 hover:bg-slate-200/80 dark:hover:bg-zinc-800"
                >
                  Done
                </button>
                {onLoadSampleAndClose && (
                  <button
                    type="button"
                    onClick={onLoadSampleAndClose}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 dark:bg-emerald-500 px-4 py-1.5 text-xs font-semibold text-white dark:text-zinc-950 hover:bg-emerald-500 dark:hover:bg-emerald-400"
                  >
                    <FileText className="h-3.5 w-3.5" />
                    <span>Load Sample SRT & Start Editing</span>
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
