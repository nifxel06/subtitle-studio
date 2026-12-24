"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ArrowLeftRight,
  BookOpen,
  Home,
  ShieldCheck,
  Sparkles,
  Wrench,
} from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";
import { ThemeToggle } from "@/components/ThemeToggle";
import { TutorialModal } from "@/components/studio/TutorialModal";
import { cn } from "@/lib/cn";
import { useStudioStore } from "@/store";

const NAV_ITEMS = [
  { href: "/", label: "Home", icon: Home, matchExact: true },
  { href: "/studio", label: "Studio", icon: Sparkles, matchExact: false },
  { href: "/convert", label: "Convert", icon: ArrowLeftRight, matchExact: false },
  { href: "/tools", label: "Tools", icon: Wrench, matchExact: false },
] as const;

export function Navbar() {
  const pathname = usePathname();
  const docCount = useStudioStore((s) => Object.keys(s.documents).length);
  const hydrateFromIndexedDb = useStudioStore((s) => s.hydrateFromIndexedDb);
  const [guideOpen, setGuideOpen] = useState(false);

  useEffect(() => {
    void hydrateFromIndexedDb();
  }, [hydrateFromIndexedDb]);

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-slate-200/90 bg-white/85 backdrop-blur-md dark:border-zinc-800/80 dark:bg-zinc-950/90">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-2 px-3 sm:gap-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-2 sm:gap-6">
            <Link
              href="/"
              className="flex shrink-0 items-center gap-2 text-sm font-semibold tracking-tight text-slate-900 hover:text-slate-950 sm:gap-2.5 dark:text-zinc-100 dark:hover:text-white"
            >
              <BrandLogo size={28} className="shrink-0" />
              <span className="hidden xs:inline sm:inline">Subtitle Studio</span>
            </Link>

            <nav
              className="flex min-w-0 items-center gap-0.5 overflow-x-auto sm:gap-1"
              aria-label="Main navigation"
            >
              {NAV_ITEMS.map(({ href, label, icon: Icon, matchExact }) => {
                const active = matchExact
                  ? pathname === href
                  : pathname === href || pathname.startsWith(`${href}/`);
                return (
                  <Link
                    key={href}
                    href={href}
                    className={cn(
                      "inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1.5 text-xs font-medium transition-colors sm:gap-1.5 sm:px-3 sm:text-sm",
                      active
                        ? "bg-slate-200/80 text-slate-900 dark:bg-zinc-800/90 dark:text-zinc-50"
                        : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-zinc-200"
                    )}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span>{label}</span>
                    {href === "/studio" && docCount > 0 && (
                      <span className="ml-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-emerald-100 px-1.5 font-mono text-[11px] font-semibold text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300">
                        {docCount}
                      </span>
                    )}
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
            <ThemeToggle />

            <button
              type="button"
              onClick={() => setGuideOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs font-medium text-slate-700 shadow-xs transition-colors hover:border-slate-300 hover:bg-slate-100 hover:text-slate-900 sm:px-2.5 dark:border-zinc-800 dark:bg-zinc-900/80 dark:text-zinc-300 dark:shadow-none dark:hover:border-zinc-700 dark:hover:text-white"
              title="Open 1-minute interactive tutorial guide"
            >
              <BookOpen className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
              <span className="hidden sm:inline">Guide</span>
            </button>

            <div className="hidden items-center gap-2 rounded-full border border-slate-200 bg-slate-100/90 px-3 py-1 text-xs text-slate-600 md:inline-flex dark:border-zinc-800 dark:bg-zinc-900/80 dark:text-zinc-400">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>Local-First · Keys Stay in Browser</span>
            </div>
          </div>
        </div>
      </header>

      <TutorialModal
        key={guideOpen ? "nav-tutorial-open" : "nav-tutorial-closed"}
        open={guideOpen}
        onClose={() => setGuideOpen(false)}
      />
    </>
  );
}
