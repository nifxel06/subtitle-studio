"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ArrowLeftRight,
  BookOpen,
  Captions,
  Home,
  ShieldCheck,
  Sparkles,
  Wrench,
} from "lucide-react";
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
      <header className="sticky top-0 z-40 border-b border-zinc-800/80 bg-zinc-950/90 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-6">
            <Link
              href="/"
              className="flex items-center gap-2.5 text-sm font-semibold tracking-tight text-zinc-100 hover:text-white"
            >
              <span className="flex h-7 w-7 items-center justify-center rounded-md border border-emerald-500/30 bg-emerald-500/15 text-emerald-400">
                <Captions className="h-4 w-4" />
              </span>
              <span>Subtitle Studio</span>
            </Link>

            <nav className="flex items-center gap-1" aria-label="Main navigation">
              {NAV_ITEMS.map(({ href, label, icon: Icon, matchExact }) => {
                const active = matchExact
                  ? pathname === href
                  : pathname === href || pathname.startsWith(`${href}/`);
                return (
                  <Link
                    key={href}
                    href={href}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
                      active
                        ? "bg-zinc-800/90 text-zinc-50"
                        : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
                    )}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{label}</span>
                    {href === "/studio" && docCount > 0 && (
                      <span className="ml-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-emerald-500/20 px-1.5 font-mono text-[11px] font-semibold text-emerald-300">
                        {docCount}
                      </span>
                    )}
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setGuideOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-md border border-zinc-800 bg-zinc-900/80 px-2.5 py-1 text-xs font-medium text-zinc-300 hover:border-zinc-700 hover:text-white"
              title="Open 1-minute interactive tutorial guide"
            >
              <BookOpen className="h-3.5 w-3.5 text-sky-400" />
              <span>Guide</span>
            </button>

            <div className="hidden items-center gap-2 rounded-full border border-zinc-800 bg-zinc-900/80 px-3 py-1 text-xs text-zinc-400 md:inline-flex">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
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
