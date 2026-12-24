import Link from "next/link";
import { ArrowLeftRight, Home, Sparkles, Wrench } from "lucide-react";

export default function NotFound() {
  return (
    <div className="mx-auto flex w-full max-w-lg flex-1 flex-col items-center justify-center px-4 py-16 text-center">
      <div className="w-full rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 p-8">
        <p className="font-mono text-xs font-semibold uppercase tracking-widest text-emerald-600 dark:text-emerald-400">
          404 · Not Found
        </p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 dark:text-zinc-50">
          That subtitle route doesn&apos;t exist
        </h1>
        <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-zinc-400">
          Jump back into the workspace using one of the routes below.
        </p>

        <div className="mt-6 grid grid-cols-2 gap-2.5">
          <Link
            href="/"
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-800 px-3 py-2 text-xs font-medium text-slate-900 dark:text-zinc-100 hover:bg-slate-200 dark:hover:bg-zinc-700"
          >
            <Home className="h-3.5 w-3.5" />
            <span>Home</span>
          </Link>
          <Link
            href="/studio"
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 dark:bg-emerald-500 px-3 py-2 text-xs font-semibold text-white dark:text-zinc-950 hover:bg-emerald-500 dark:hover:bg-emerald-400"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Studio</span>
          </Link>
          <Link
            href="/convert"
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-800 px-3 py-2 text-xs font-medium text-slate-900 dark:text-zinc-100 hover:bg-slate-200 dark:hover:bg-zinc-700"
          >
            <ArrowLeftRight className="h-3.5 w-3.5" />
            <span>Convert</span>
          </Link>
          <Link
            href="/tools"
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-800 px-3 py-2 text-xs font-medium text-slate-900 dark:text-zinc-100 hover:bg-slate-200 dark:hover:bg-zinc-700"
          >
            <Wrench className="h-3.5 w-3.5" />
            <span>Tools</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
