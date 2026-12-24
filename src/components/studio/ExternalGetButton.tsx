"use client";

import { ExternalLink } from "lucide-react";
import { cn } from "@/lib/cn";

export interface ExternalGetButtonProps {
  href: string;
  label: string;
  title?: string;
  variant?: "emerald" | "sky" | "neutral";
  className?: string;
}

/**
 * Compact inline external redirect button placed next to API key / endpoint inputs.
 * Opens the provider's official portal safely in a new tab.
 */
export function ExternalGetButton({
  href,
  label,
  title,
  variant = "neutral",
  className,
}: ExternalGetButtonProps) {
  const cleanLabel = label.replace(/\s*↗\s*$/, "").trim();

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      title={title ?? `Open ${cleanLabel} in a new tab`}
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-lg border px-2.5 py-2 text-[11px] font-semibold whitespace-nowrap transition-colors",
        variant === "emerald" &&
          "border-emerald-300 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:border-emerald-400/60 hover:bg-emerald-100 dark:hover:bg-emerald-500/20",
        variant === "sky" &&
          "border-sky-300 dark:border-sky-500/40 bg-sky-50 dark:bg-sky-500/10 text-sky-700 dark:text-sky-300 hover:border-sky-400/60 hover:bg-sky-100 dark:hover:bg-sky-500/20",
        variant === "neutral" &&
          "border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-900 text-slate-800 dark:text-zinc-200 hover:border-slate-400 dark:hover:border-zinc-500 hover:bg-slate-200/80 dark:hover:bg-zinc-800 hover:text-slate-950 dark:hover:text-white",
        className
      )}
    >
      <span>{cleanLabel}</span>
      <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
    </a>
  );
}
