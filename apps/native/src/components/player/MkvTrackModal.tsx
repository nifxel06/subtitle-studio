import { useEffect, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  FileText,
  Film,
  Languages,
  Loader2,
  RefreshCw,
  Subtitles,
  X,
} from "lucide-react";
import type { MkvSubtitleTrack } from "../../lib/native/mkvBridge";

export interface MkvExtractingAction {
  trackNumber: number;
  openTranslate: boolean;
}

export interface MkvTrackModalProps {
  open: boolean;
  videoName: string | null;
  tracks: MkvSubtitleTrack[];
  inspecting: boolean;
  inspectError: string | null;
  extractingAction: MkvExtractingAction | null;
  extractError: string | null;
  hasUnsavedStudioEdits: boolean;
  currentCueCount: number;
  onClose: () => void;
  onRefresh: () => void;
  onExtractTrack: (track: MkvSubtitleTrack, openTranslate: boolean) => void;
  onOpenVideoGuide?: () => void;
}

interface PendingExtractAction {
  track: MkvSubtitleTrack;
  openTranslate: boolean;
}

function getCodecBadgeLabel(track: MkvSubtitleTrack): string {
  const upper = track.codecId.toUpperCase();
  if (upper === "S_TEXT/UTF8" || upper === "S_TEXT/ASCII") return "SRT";
  if (upper === "S_TEXT/ASS") return "ASS";
  if (upper === "S_TEXT/SSA") return "SSA";
  if (upper === "S_TEXT/WEBVTT") return "VTT";
  if (upper === "S_HDMV/PGS") return "PGS";
  if (upper === "S_VOBSUB") return "VobSub";
  if (upper === "S_DVBSUB") return "DVBSub";
  return track.codecId;
}

export function MkvTrackModal({
  open,
  videoName,
  tracks,
  inspecting,
  inspectError,
  extractingAction,
  extractError,
  hasUnsavedStudioEdits,
  currentCueCount,
  onClose,
  onRefresh,
  onExtractTrack,
  onOpenVideoGuide,
}: MkvTrackModalProps) {
  const [pendingAction, setPendingAction] =
    useState<PendingExtractAction | null>(null);

  const isBusy = extractingAction !== null;

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isBusy) {
        if (pendingAction) {
          setPendingAction(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, isBusy, pendingAction, onClose]);

  if (!open) return null;

  const handleClose = () => {
    if (isBusy) return;
    setPendingAction(null);
    onClose();
  };

  const handleRequestExtract = (
    track: MkvSubtitleTrack,
    openTranslate: boolean
  ) => {
    if (!track.extractable || isBusy) return;
    if (hasUnsavedStudioEdits && currentCueCount > 0) {
      setPendingAction({ track, openTranslate });
      return;
    }
    setPendingAction(null);
    onExtractTrack(track, openTranslate);
  };

  const handleConfirmPending = () => {
    if (!pendingAction || isBusy) return;
    const action = pendingAction;
    setPendingAction(null);
    onExtractTrack(action.track, action.openTranslate);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="mkv-tracks-modal-title"
      data-air-video-controls=""
      data-gesture-ignore="true"
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/75 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div className="flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white shadow-2xl sm:max-h-[85dvh] sm:rounded-2xl dark:border-slate-700/80 dark:bg-[#131C31]">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-4 py-3.5 dark:border-slate-800">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-500/10 text-sky-600 dark:text-sky-400">
              <Subtitles className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="mkv-tracks-modal-title"
                className="text-sm font-semibold text-slate-900 dark:text-white"
              >
                Embedded MKV Subtitle Tracks
              </h2>
              <p className="flex items-center gap-1 truncate text-xs text-slate-500 dark:text-slate-400">
                <Film className="h-3 w-3 shrink-0" />
                <span className="truncate">
                  {videoName ?? "No MKV video loaded"}
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={inspecting || isBusy}
              onClick={onRefresh}
              title="Re-scan MKV headers"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-[#090D16] dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${inspecting ? "animate-spin" : ""}`}
              />
              Refresh
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={handleClose}
              aria-label="Close embedded MKV tracks modal"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          {inspectError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-800 dark:text-rose-200"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
              <span>{inspectError}</span>
            </div>
          )}

          {extractError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-800 dark:text-rose-200"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
              <span>{extractError}</span>
            </div>
          )}

          {/* Loading State */}
          {inspecting && tracks.length === 0 && (
            <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 py-10 text-xs text-slate-600 dark:border-slate-800 dark:bg-[#090D16] dark:text-slate-300">
              <Loader2 className="h-5 w-5 animate-spin text-sky-500" />
              <span>Inspecting Matroska headers…</span>
            </div>
          )}

          {/* Empty State */}
          {!inspecting && !inspectError && tracks.length === 0 && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-600 dark:border-slate-800 dark:bg-[#090D16] dark:text-slate-400">
              No embedded subtitle tracks were found in this MKV/WebM container.
            </div>
          )}

          {/* Track List */}
          {tracks.length > 0 && (
            <ul className="space-y-2.5">
              {tracks.map((track) => {
                const isExtractingStudio =
                  extractingAction?.trackNumber === track.trackNumber &&
                  !extractingAction.openTranslate;
                const isExtractingTranslate =
                  extractingAction?.trackNumber === track.trackNumber &&
                  extractingAction.openTranslate;
                const codecBadge = getCodecBadgeLabel(track);

                return (
                  <li
                    key={track.trackNumber}
                    className={`rounded-xl border p-3 transition ${
                      track.extractable
                        ? "border-slate-200 bg-[#F8FAFC] dark:border-slate-800 dark:bg-[#090D16]"
                        : "border-slate-200/80 bg-slate-50/70 opacity-85 dark:border-slate-800/80 dark:bg-[#090D16]/70"
                    }`}
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      {/* Metadata */}
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded-md bg-slate-200 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                            #{track.trackNumber}
                          </span>
                          <span className="truncate text-xs font-semibold text-slate-900 dark:text-white">
                            {track.name?.trim() || "Untitled Track"}
                          </span>
                          {track.language && (
                            <span className="rounded-full bg-sky-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-sky-700 dark:text-sky-300">
                              {track.language}
                            </span>
                          )}
                          <span
                            className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${
                              track.extractable
                                ? "bg-indigo-500/15 text-indigo-700 dark:text-indigo-300"
                                : "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                            }`}
                          >
                            {codecBadge}
                          </span>
                          {track.isDefault && (
                            <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
                              Default
                            </span>
                          )}
                          {track.isForced && (
                            <span className="rounded-full bg-violet-500/15 px-2 py-0.5 text-[10px] font-medium text-violet-700 dark:text-violet-300">
                              Forced
                            </span>
                          )}
                        </div>

                        {!track.extractable && (
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-amber-700 dark:text-amber-300">
                            <span>
                              {track.format === "bitmap"
                                ? "Bitmap track — requires OCR"
                                : track.unsupportedReason ||
                                  "Unsupported text codec"}
                            </span>
                            {track.format === "bitmap" && onOpenVideoGuide && (
                              <button
                                type="button"
                                onClick={onOpenVideoGuide}
                                className="font-semibold text-sky-700 underline underline-offset-2 hover:text-sky-600 dark:text-sky-400 dark:hover:text-sky-300"
                              >
                                Why?
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Actions */}
                      <div className="flex flex-wrap items-center gap-1.5 sm:shrink-0">
                        <button
                          type="button"
                          disabled={!track.extractable || isBusy}
                          onClick={() => handleRequestExtract(track, false)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-45 dark:border-slate-700 dark:bg-[#131C31] dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          {isExtractingStudio ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-500" />
                          ) : (
                            <FileText className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                          )}
                          Extract to Studio
                        </button>

                        <button
                          type="button"
                          disabled={!track.extractable || isBusy}
                          onClick={() => handleRequestExtract(track, true)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-sky-500 disabled:cursor-not-allowed disabled:opacity-45"
                        >
                          {isExtractingTranslate ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Languages className="h-3.5 w-3.5" />
                          )}
                          Extract &amp; Translate
                        </button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Footer */}
        <div className="safe-area-modal-footer flex items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-4 py-2.5 text-[11px] text-slate-500 dark:border-slate-800 dark:bg-[#090D16] dark:text-slate-400">
          <span className="truncate">
            Supports SRT, ASS/SSA &amp; WebVTT embedded tracks
          </span>
          <button
            type="button"
            disabled={isBusy}
            onClick={handleClose}
            className="shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-[#131C31] dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Close
          </button>
        </div>
      </div>

      {/* Centered Confirmation Popup for Unsaved Studio Edits */}
      {pendingAction && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="mkv-replace-warning-title"
          aria-describedby="mkv-replace-warning-desc"
          data-air-video-controls=""
          data-gesture-ignore="true"
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
          onClick={(e) => {
            e.stopPropagation();
            if (e.target === e.currentTarget && !isBusy) {
              setPendingAction(null);
            }
          }}
        >
          <div className="w-full max-w-md overflow-hidden rounded-2xl border border-amber-500/40 bg-white p-5 shadow-2xl dark:border-amber-400/35 dark:bg-[#131C31]">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1 space-y-1.5">
                <h3
                  id="mkv-replace-warning-title"
                  className="text-sm font-semibold text-slate-900 dark:text-white"
                >
                  Replace unsaved Studio edits?
                </h3>
                <p
                  id="mkv-replace-warning-desc"
                  className="text-xs leading-relaxed text-slate-600 dark:text-slate-300"
                >
                  You have unsaved changes in Studio ({currentCueCount} cues).
                  Extracting Track #{pendingAction.track.trackNumber}
                  {pendingAction.track.name
                    ? ` (${pendingAction.track.name})`
                    : ""}{" "}
                  will load it into Studio and replace the current working
                  document.
                </p>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingAction(null)}
                className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-[#090D16] dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmPending}
                className="rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-amber-500"
              >
                {pendingAction.openTranslate
                  ? "Replace & Extract to Translate"
                  : "Replace & Extract"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
