import { Suspense } from "react";
import type { Metadata } from "next";
import { ToolsWorkbench } from "@/components/ToolsWorkbench";

export const metadata: Metadata = {
  title: "Subtitle Sync, Repair, SDH Cleaner & Dual Merger",
  description:
    "Shift subtitle timings, convert FPS, two-point drift sync, auto-repair overlaps, strip SDH annotations, and merge dual-language tracks locally in your browser.",
  alternates: {
    canonical: "/tools",
  },
};

export default function ToolsPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto flex w-full max-w-6xl flex-1 items-center justify-center px-4 py-16 text-sm text-slate-600 dark:text-zinc-400">
          Loading toolkit...
        </div>
      }
    >
      <ToolsWorkbench />
    </Suspense>
  );
}
