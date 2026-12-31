import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Cpu,
  Download,
  ExternalLink,
  Loader2,
  RefreshCw,
  Scale,
  ShieldCheck,
  X,
} from "lucide-react";
import {
  THIRD_PARTY_NOTICES,
  buildDiagnosticsSummary,
  type ThirdPartyNoticeEntry,
} from "../../lib/native/aboutNotices";
import {
  DEFAULT_RELEASES_PAGE_URL,
  checkForAppUpdate,
  type AppUpdateCheckResult,
} from "../../lib/native/updateCheck";
import { BrandLogo } from "../BrandLogo";

export interface AboutLicensesModalProps {
  open: boolean;
  appVersion: string;
  platform: string;
  videoEngine: string;
  supportsFullscreen: boolean;
  onClose: () => void;
}

const CATEGORY_LABELS: Record<ThirdPartyNoticeEntry["category"], string> = {
  media: "Media & LGPL",
  framework: "Framework",
  library: "Library",
};

export function AboutLicensesModal({
  open,
  appVersion,
  platform,
  videoEngine,
  supportsFullscreen,
  onClose,
}: AboutLicensesModalProps) {
  const [copied, setCopied] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>("libvlc");
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateResult, setUpdateResult] = useState<AppUpdateCheckResult | null>(
    null
  );
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  if (!open || typeof document === "undefined") {
    return null;
  }

  const diagnosticsText = buildDiagnosticsSummary({
    appVersion,
    platform,
    videoEngine,
    supportsFullscreen,
  });

  const handleCopyDiagnostics = async () => {
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(diagnosticsText);
      } else {
        const ta = document.createElement("textarea");
        ta.value = diagnosticsText;
        ta.setAttribute("readonly", "true");
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures cleanly
    }
  };

  const handleCheckForUpdates = async () => {
    if (checkingUpdate) return;
    setCheckingUpdate(true);
    setUpdateResult(null);
    const result = await checkForAppUpdate(appVersion);
    if (!mountedRef.current) return;
    setUpdateResult(result);
    setCheckingUpdate(false);
  };

  return createPortal(
    <div
      data-air-video-controls=""
      data-gesture-ignore="true"
      role="dialog"
      aria-modal="true"
      aria-label="About Subtitle Studio and Open Source Licenses"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-0 backdrop-blur-xs md:items-center md:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[88dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white text-slate-900 shadow-2xl md:max-w-2xl md:rounded-2xl dark:border-white/10 dark:bg-[#111827] dark:text-slate-100"
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-4 py-3.5 sm:px-5 dark:border-white/8">
          <div className="flex min-w-0 items-center gap-3">
            <BrandLogo size={36} title="Subtitle Studio" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold text-slate-900 sm:text-base dark:text-white">
                  Subtitle Studio
                </h2>
                <span className="rounded-full bg-sky-500/12 px-2 py-0.5 font-mono text-[11px] font-semibold text-sky-700 dark:bg-sky-500/20 dark:text-sky-300">
                  v{appVersion}
                </span>
              </div>
              <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                Local-first video player &amp; AI subtitle workbench
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close about and licenses"
            className="native-touch-target inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-white/8 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="safe-area-modal-body flex-1 space-y-4 overflow-y-auto overscroll-contain p-4 text-xs sm:p-5">
          {/* Runtime Pills + Opt-In Check for Updates & Copy Diagnostics */}
          <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/85 p-3.5 dark:border-white/8 dark:bg-[#0B101B]">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium capitalize text-slate-700 dark:border-white/10 dark:bg-[#182235] dark:text-slate-200">
                  <Cpu className="h-3.5 w-3.5 text-sky-500" />
                  {platform}
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:border-white/10 dark:bg-[#182235] dark:text-slate-200">
                  Engine: <strong className="uppercase">{videoEngine}</strong>
                </span>
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Local-first · Keys stay on-device
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={checkingUpdate}
                  onClick={() => void handleCheckForUpdates()}
                  className="native-touch-target inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-2xs transition hover:border-sky-400 hover:text-sky-700 disabled:cursor-not-allowed disabled:opacity-60 dark:border-white/10 dark:bg-[#182235] dark:text-slate-200 dark:hover:border-sky-500/50 dark:hover:text-sky-300"
                >
                  {checkingUpdate ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-500" />
                      <span>Checking…</span>
                    </>
                  ) : (
                    <>
                      <RefreshCw className="h-3.5 w-3.5 text-sky-500" />
                      <span>Check for Updates</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => void handleCopyDiagnostics()}
                  className="native-touch-target inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-2xs transition hover:border-sky-400 hover:text-sky-700 dark:border-white/10 dark:bg-[#182235] dark:text-slate-200 dark:hover:border-sky-500/50 dark:hover:text-sky-300"
                >
                  {copied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-500" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5 text-sky-500" />
                      <span>Copy Diagnostics</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {updateResult && (
              <div
                role="status"
                aria-live="polite"
                className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-[11px] ${
                  updateResult.status === "update-available"
                    ? "border-sky-500/35 bg-sky-500/10 text-sky-900 dark:border-sky-400/35 dark:bg-sky-500/15 dark:text-sky-100"
                    : updateResult.status === "up-to-date"
                      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-900 dark:border-emerald-400/30 dark:bg-emerald-500/12 dark:text-emerald-200"
                      : "border-amber-500/35 bg-amber-500/10 text-amber-900 dark:border-amber-400/30 dark:bg-amber-500/12 dark:text-amber-200"
                }`}
              >
                {updateResult.status === "up-to-date" && (
                  <>
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                      <span>
                        You&apos;re on the latest version (v
                        {updateResult.currentVersion})
                      </span>
                    </span>
                    <a
                      href={updateResult.releaseUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-emerald-700 hover:underline dark:text-emerald-300"
                    >
                      <span>Release Notes</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </>
                )}

                {updateResult.status === "update-available" && (
                  <>
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      <Download className="h-3.5 w-3.5 shrink-0 text-sky-600 dark:text-sky-400" />
                      <span>
                        Update available:{" "}
                        <strong className="font-mono">
                          v{updateResult.latestVersion}
                        </strong>{" "}
                        (current: v{updateResult.currentVersion})
                      </span>
                    </span>
                    <a
                      href={updateResult.releaseUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-sky-500"
                    >
                      <span>Open Release Page</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </>
                )}

                {updateResult.status === "error" && (
                  <>
                    <span className="inline-flex min-w-0 items-center gap-1.5 font-medium">
                      <AlertCircle className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                      <span className="break-words">{updateResult.message}</span>
                    </span>
                    <a
                      href={DEFAULT_RELEASES_PAGE_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex shrink-0 items-center gap-1 font-medium text-amber-800 hover:underline dark:text-amber-300"
                    >
                      <span>Open Releases</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </>
                )}
              </div>
            )}
          </div>

          {/* LGPL Dynamic Linking & Privacy Compliance Summary */}
          <div className="rounded-xl border border-sky-500/25 bg-sky-500/8 p-3.5 dark:bg-sky-500/10">
            <div className="flex items-center gap-2 text-xs font-semibold text-sky-900 dark:text-sky-200">
              <Scale className="h-4 w-4 text-sky-600 dark:text-sky-400" />
              <span>LGPL Dynamic Linking &amp; Privacy Notice</span>
            </div>
            <p className="mt-1.5 text-[11px] leading-relaxed text-slate-700 dark:text-slate-300">
              Subtitle Studio dynamically links against{" "}
              <strong>LibVLC</strong> (Android) and <strong>GStreamer</strong>{" "}
              (Windows &amp; Linux) under the{" "}
              <strong>LGPL-2.1-or-later</strong> license. Upstream source code
              and relinking notices are listed below and shipped in{" "}
              <code className="rounded bg-black/5 px-1 py-0.5 font-mono text-[10px] dark:bg-white/10">
                THIRD_PARTY_NOTICES.md
              </code>
              . All subtitle projects, glossaries, and BYOK API keys are stored
              strictly on your device with zero telemetry or cloud accounts.
            </p>
          </div>

          {/* Third-Party Component Cards */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Third-Party Open Source Notices ({THIRD_PARTY_NOTICES.length})
              </h3>
            </div>

            <div className="space-y-2">
              {THIRD_PARTY_NOTICES.map((entry) => {
                const isExpanded = expandedId === entry.id;
                return (
                  <div
                    key={entry.id}
                    className="rounded-xl border border-slate-200 bg-white transition dark:border-white/8 dark:bg-[#0B101B]"
                  >
                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      onClick={() =>
                        setExpandedId(isExpanded ? null : entry.id)
                      }
                      className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-semibold text-slate-900 dark:text-white">
                            {entry.name}
                          </span>
                          <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-700 dark:bg-white/10 dark:text-slate-300">
                            {entry.license}
                          </span>
                          <span className="rounded-md bg-sky-500/10 px-1.5 py-0.5 text-[10px] font-medium text-sky-700 dark:text-sky-300">
                            {CATEGORY_LABELS[entry.category]}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                          {entry.platforms} · {entry.summary}
                        </p>
                      </div>
                      {isExpanded ? (
                        <ChevronUp className="h-4 w-4 shrink-0 text-slate-400" />
                      ) : (
                        <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
                      )}
                    </button>

                    {isExpanded && (
                      <div className="space-y-2 border-t border-slate-100 px-3.5 py-2.5 text-[11px] leading-relaxed text-slate-600 dark:border-white/6 dark:text-slate-300">
                        <p>{entry.summary}</p>
                        {entry.lgplDynamicLinkNotice && (
                          <p className="rounded-lg bg-slate-50 p-2.5 text-slate-700 dark:bg-white/5 dark:text-slate-200">
                            {entry.lgplDynamicLinkNotice}
                          </p>
                        )}
                        <div className="flex items-center justify-between gap-2 pt-0.5">
                          <span className="text-[10px] text-slate-400">
                            Platforms: {entry.platforms}
                          </span>
                          <a
                            href={entry.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-medium text-sky-600 hover:underline dark:text-sky-400"
                          >
                            <span>Upstream Repository</span>
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Sticky Footer */}
        <div className="safe-area-modal-footer flex shrink-0 items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/90 px-4 pt-3 sm:px-5 dark:border-white/8 dark:bg-[#0B101B]/90">
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            Subtitle Studio Native · v{appVersion}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="native-touch-target inline-flex items-center justify-center rounded-xl bg-sky-600 px-5 py-2 text-xs font-semibold text-white transition hover:bg-sky-500"
          >
            Done
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
