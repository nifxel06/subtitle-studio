import { BrandLogo } from "@/components/BrandLogo";
import { PwaInstallButton } from "@/components/PwaInstallButton";
import {
  APP_NAME,
  APP_VERSION,
  COPYRIGHT_YEAR,
  GITHUB_LICENSE_URL,
  GITHUB_RELEASES_URL,
  GITHUB_REPO_URL,
} from "@/lib/appMeta";
import { cn } from "@/lib/cn";

export interface SiteFooterProps {
  variant?: "full" | "compact";
  className?: string;
}

function GitHubIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className={className}
    >
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z"
      />
    </svg>
  );
}

export function SiteFooter({ variant = "full", className }: SiteFooterProps) {
  if (variant === "compact") {
    return (
      <footer
        className={cn(
          "shrink-0 border-t border-slate-200 bg-slate-100/90 px-3 py-1.5 text-xs text-slate-600 dark:border-zinc-800/80 dark:bg-zinc-950 dark:text-zinc-400",
          className
        )}
      >
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <div className="flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-zinc-500">
            <BrandLogo size={16} className="shrink-0" />
            <span>
              &copy; {COPYRIGHT_YEAR} {APP_NAME}
            </span>
            <span aria-hidden="true" className="text-slate-300 dark:text-zinc-700">
              &middot;
            </span>
            <a
              href={GITHUB_LICENSE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="transition-colors hover:text-slate-900 dark:hover:text-zinc-200"
            >
              MIT License
            </a>
          </div>

          <div className="flex items-center gap-2.5 text-[11px]">
            <PwaInstallButton compact />
            <a
              href={GITHUB_RELEASES_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-700 transition-colors hover:border-sky-400 hover:text-sky-700 dark:border-zinc-800 dark:bg-zinc-900/80 dark:text-zinc-300 dark:hover:border-emerald-500/40 dark:hover:text-emerald-300"
              title="View releases on GitHub"
            >
              v{APP_VERSION}
            </a>
            <a
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-slate-600 transition-colors hover:text-slate-950 dark:text-zinc-400 dark:hover:text-zinc-100"
            >
              <GitHubIcon className="h-3.5 w-3.5 shrink-0" />
              <span>GitHub</span>
            </a>
          </div>
        </div>
      </footer>
    );
  }

  return (
    <footer
      className={cn(
        "mt-auto w-full border-t border-slate-200 bg-white/80 dark:border-zinc-800/80 dark:bg-zinc-950/60",
        className
      )}
    >
      <div className="mx-auto flex w-full max-w-6xl flex-col items-center justify-between gap-3 px-4 py-6 text-xs text-slate-600 sm:flex-row sm:px-6 dark:text-zinc-400">
        <div className="flex flex-wrap items-center justify-center gap-2 text-center sm:justify-start">
          <BrandLogo size={16} className="shrink-0" />
          <span>
            &copy; {COPYRIGHT_YEAR} {APP_NAME}
          </span>
          <span aria-hidden="true" className="text-slate-300 dark:text-zinc-700">
            &middot;
          </span>
          <a
            href={GITHUB_LICENSE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="text-slate-700 transition-colors hover:text-sky-700 dark:text-zinc-300 dark:hover:text-emerald-300"
          >
            MIT License
          </a>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-3">
          <PwaInstallButton />
          <a
            href={GITHUB_RELEASES_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-medium text-slate-700 transition-colors hover:border-sky-400 hover:text-sky-700 dark:border-zinc-800 dark:bg-zinc-900/90 dark:text-zinc-300 dark:hover:border-emerald-500/40 dark:hover:text-emerald-300"
            title="View release notes on GitHub"
          >
            v{APP_VERSION}
          </a>
          <a
            href={GITHUB_REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 shadow-xs transition-colors hover:border-slate-300 hover:bg-slate-100 hover:text-slate-950 dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-300 dark:shadow-none dark:hover:border-zinc-700 dark:hover:bg-zinc-900 dark:hover:text-white"
          >
            <GitHubIcon className="h-3.5 w-3.5 shrink-0" />
            <span>GitHub</span>
          </a>
        </div>
      </div>
    </footer>
  );
}
