"use client";

import { Keyboard, X } from "lucide-react";

export interface ShortcutsModalProps {
  open: boolean;
  onClose: () => void;
}

const SHORTCUT_ITEMS: ReadonlyArray<{
  keys: string[];
  description: string;
  scope: string;
}> = [
  {
    keys: ["Alt", "↓"],
    description: "Jump to next QC-flagged cue and scroll it into view",
    scope: "Global",
  },
  {
    keys: ["Alt", "↑"],
    description: "Jump to previous QC-flagged cue and scroll it into view",
    scope: "Global",
  },
  {
    keys: ["Ctrl / ⌘", "Enter"],
    description: "Commit current cue edit and jump focus to the next cue's target",
    scope: "Cue Editor",
  },
  {
    keys: ["Ctrl / ⌘", "L"],
    description: "Toggle user-edited lock on the currently focused cue",
    scope: "Cue Focused",
  },
  {
    keys: ["Ctrl / ⌘", "Z"],
    description: "Undo last document change",
    scope: "Outside Inputs",
  },
  {
    keys: ["Ctrl / ⌘", "Shift", "Z"],
    description: "Redo last undone change",
    scope: "Outside Inputs",
  },
  {
    keys: ["?"],
    description: "Open this keyboard shortcuts cheat sheet",
    scope: "Outside Inputs",
  },
  {
    keys: ["Esc"],
    description: "Close active modal or cancel timestamp edit",
    scope: "Global",
  },
];

export function ShortcutsModal({ open, onClose }: ShortcutsModalProps) {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="shortcuts-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 dark:bg-black/75 p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-zinc-800 px-5 py-4">
          <div className="flex items-center gap-2">
            <Keyboard className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            <h2
              id="shortcuts-modal-title"
              className="text-sm font-semibold text-slate-900 dark:text-zinc-100"
            >
              Studio Keyboard Shortcuts
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-slate-600 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-900 hover:text-slate-950 dark:hover:text-zinc-100"
            aria-label="Close shortcuts modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="divide-y divide-slate-200/80 dark:divide-zinc-800/80 px-5 py-2">
          {SHORTCUT_ITEMS.map((item, idx) => (
            <div
              key={idx}
              className="flex items-center justify-between gap-4 py-2.5 text-xs"
            >
              <div>
                <p className="text-slate-800 dark:text-zinc-200">{item.description}</p>
                <p className="mt-0.5 text-[10px] text-slate-500 dark:text-zinc-500">{item.scope}</p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {item.keys.map((k, kIdx) => (
                  <kbd
                    key={kIdx}
                    className="rounded border border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-900 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-slate-800 dark:text-zinc-200"
                  >
                    {k}
                  </kbd>
                ))}
              </div>
            </div>
          ))}
        </div>

        <div className="flex justify-end border-t border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/40 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-slate-100 dark:bg-zinc-800 px-3.5 py-1.5 text-xs font-medium text-slate-900 dark:text-zinc-100 hover:bg-slate-200 dark:hover:bg-zinc-700"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
