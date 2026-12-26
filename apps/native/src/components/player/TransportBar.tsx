import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Columns2,
  Cpu,
  Edit3,
  Globe,
  Languages,
  Loader2,
  Maximize2,
  Minimize2,
  PanelLeftClose,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  RotateCw,
  Settings,
  Smartphone,
  Subtitles,
  Type,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import {
  ANDROID_BACK_EVENT,
  type OrientationMode,
} from "../../lib/native/displayControl";
import type { StudioSplitPreset } from "../../lib/native/nativeProfileAdapter";
import type {
  PlayerSnapshot,
  VideoEnginePreference,
} from "../../lib/native/playerAdapter";
import {
  getSubtitlePresetLabel,
  type SubtitleStyleSettings,
} from "../../lib/native/subtitleStyle";
import type { SubtitleOverlayMode } from "./LiveCueOverlay";

export interface TransportBarProps {
  snapshot: PlayerSnapshot;
  shellMode: "watch" | "studio";
  loopActiveCue: boolean;
  overlayMode: SubtitleOverlayMode;
  subtitleStyle?: SubtitleStyleSettings;
  compact?: boolean;
  isFullscreen?: boolean;
  supportsFullscreen?: boolean;
  supportsOrientationLock?: boolean;
  orientationMode?: OrientationMode;
  studioSplitPreset?: StudioSplitPreset;
  studioVideoCollapsed?: boolean;
  canInspectMkv?: boolean;
  mkvTrackCount?: number;
  mkvInspecting?: boolean;
  onOpenMkvTracks?: () => void;
  onOpenSubtitleStyle?: () => void;
  onEditCurrentCue?: () => void;
  onOpenStreamUrl: (url: string) => void;
  onTogglePlayPause: () => void;
  onStepBy: (deltaMs: number) => void;
  onSeek: (timeMs: number) => void;
  onSetVolume: (volume: number) => void;
  onToggleMute: () => void;
  onToggleLoopActiveCue: () => void;
  onChangeOverlayMode: (mode: SubtitleOverlayMode) => void;
  onSelectAudioTrack: (trackId: string | null) => void;
  onSelectSubtitleTrack: (trackId: string | null) => void;
  onChangeEngine: (engine: VideoEnginePreference) => void;
  onToggleFullscreen?: () => void;
  onToggleOrientation?: () => void;
  onChangeStudioSplitPreset?: (preset: StudioSplitPreset) => void;
  onToggleStudioVideoCollapsed?: () => void;
  onPopoverOpenChange?: (open: boolean) => void;
  onHudInteractionChange?: (interacting: boolean) => void;
}

const ENGINE_LABELS: Record<VideoEnginePreference, string> = {
  auto: "Auto",
  gstreamer: "GStreamer",
  mpv: "mpv",
  media3: "Media3",
  libvlc: "LibVLC",
};

const OVERLAY_MODES: ReadonlyArray<{
  id: SubtitleOverlayMode;
  label: string;
  title: string;
}> = [
  { id: "off", label: "Off", title: "Hide Studio subtitle overlay" },
  {
    id: "source",
    label: "Original",
    title: "Show original subtitle language only",
  },
  {
    id: "target",
    label: "Translated",
    title: "Show translated subtitle language only",
  },
  {
    id: "bilingual",
    label: "Bilingual",
    title: "Show both translated and original lines stacked",
  },
];

const SPLIT_PRESETS: ReadonlyArray<{
  id: StudioSplitPreset;
  label: string;
  title: string;
}> = [
  { id: "compact", label: "Small", title: "Small video pane (36% width)" },
  { id: "balanced", label: "Medium", title: "Medium video pane (44% width)" },
  { id: "wide", label: "Large", title: "Large video pane (52% width)" },
];

function formatCompactTime(ms: number): string {
  const safeSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const seconds = safeSeconds % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  if (hours > 0) {
    return `${hours}:${pad(minutes)}:${pad(seconds)}`;
  }
  return `${pad(minutes)}:${pad(seconds)}`;
}

export function TransportBar({
  snapshot,
  shellMode,
  loopActiveCue,
  overlayMode,
  subtitleStyle,
  compact = false,
  isFullscreen = false,
  supportsFullscreen = true,
  supportsOrientationLock = false,
  orientationMode = "auto",
  studioSplitPreset = "balanced",
  studioVideoCollapsed = false,
  canInspectMkv = false,
  mkvTrackCount = 0,
  mkvInspecting = false,
  onOpenMkvTracks,
  onOpenSubtitleStyle,
  onEditCurrentCue,
  onOpenStreamUrl,
  onTogglePlayPause,
  onStepBy,
  onSeek,
  onSetVolume,
  onToggleMute,
  onToggleLoopActiveCue,
  onChangeOverlayMode,
  onSelectAudioTrack,
  onSelectSubtitleTrack,
  onChangeEngine,
  onToggleFullscreen,
  onToggleOrientation,
  onChangeStudioSplitPreset,
  onToggleStudioVideoCollapsed,
  onPopoverOpenChange,
  onHudInteractionChange,
}: TransportBarProps) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [volumePopoverOpen, setVolumePopoverOpen] = useState(false);
  const [streamUrlInput, setStreamUrlInput] = useState("");

  const settingsWrapRef = useRef<HTMLDivElement | null>(null);
  const settingsDialogRef = useRef<HTMLDivElement | null>(null);
  const volumeWrapRef = useRef<HTMLDivElement | null>(null);

  const hasSource = Boolean(snapshot.source);
  const isPlaying = snapshot.status === "playing";
  const maxDuration = Math.max(snapshot.durationMs, snapshot.currentTimeMs, 1);

  const notifyPopoverState = (nextSettings: boolean, nextVolume: boolean) => {
    onPopoverOpenChange?.(nextSettings || nextVolume);
  };

  const toggleSettings = () => {
    const next = !settingsOpen;
    setSettingsOpen(next);
    if (next) setVolumePopoverOpen(false);
    notifyPopoverState(next, false);
  };

  const closeAllPopovers = () => {
    if (!settingsOpen && !volumePopoverOpen) return;
    setSettingsOpen(false);
    setVolumePopoverOpen(false);
    notifyPopoverState(false, false);
  };

  useEffect(() => {
    if (!settingsOpen && !volumePopoverOpen) return;

    const handleOutsidePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (
        settingsWrapRef.current &&
        target &&
        settingsWrapRef.current.contains(target)
      ) {
        return;
      }
      if (
        settingsDialogRef.current &&
        target &&
        settingsDialogRef.current.contains(target)
      ) {
        return;
      }
      if (
        volumeWrapRef.current &&
        target &&
        volumeWrapRef.current.contains(target)
      ) {
        return;
      }
      setSettingsOpen(false);
      setVolumePopoverOpen(false);
      onPopoverOpenChange?.(false);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setSettingsOpen(false);
        setVolumePopoverOpen(false);
        onPopoverOpenChange?.(false);
      }
    };

    const handleAndroidBack = (event: Event) => {
      event.preventDefault();
      setSettingsOpen(false);
      setVolumePopoverOpen(false);
      onPopoverOpenChange?.(false);
    };

    document.addEventListener("pointerdown", handleOutsidePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    window.addEventListener(ANDROID_BACK_EVENT, handleAndroidBack, true);
    return () => {
      document.removeEventListener("pointerdown", handleOutsidePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener(ANDROID_BACK_EVENT, handleAndroidBack, true);
    };
  }, [settingsOpen, volumePopoverOpen, onPopoverOpenChange]);

  const handleLoadStream = () => {
    const trimmed = streamUrlInput.trim();
    if (!trimmed) return;
    onOpenStreamUrl(trimmed);
    setStreamUrlInput("");
    closeAllPopovers();
  };

  const isLightWatchHud = !compact && !isFullscreen;

  const ghostBtnClass = compact
    ? "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white"
    : isLightWatchHud
      ? "text-slate-700 hover:bg-slate-200/75 hover:text-slate-950 dark:text-slate-200 dark:hover:bg-white/15 dark:hover:text-white"
      : "text-slate-200 hover:bg-white/15 hover:text-white";

  const showSplitControls =
    compact &&
    shellMode === "studio" &&
    !isFullscreen &&
    Boolean(onChangeStudioSplitPreset);

  return (
    <div
      data-air-video-controls=""
      data-gesture-ignore="true"
      onPointerDown={() => onHudInteractionChange?.(true)}
      onPointerUp={() => onHudInteractionChange?.(false)}
      onPointerCancel={() => onHudInteractionChange?.(false)}
      className={`relative select-none ${
        compact
          ? "border-t border-slate-200 bg-white px-3 py-2 dark:border-white/8 dark:bg-[#111827]"
          : isLightWatchHud
            ? "rounded-2xl border border-slate-200/80 bg-white/88 px-3.5 py-2 text-slate-900 shadow-lg backdrop-blur-md dark:border-white/10 dark:bg-slate-950/75 dark:text-slate-100"
            : "rounded-2xl border border-white/10 bg-slate-950/75 px-3.5 py-2 text-slate-100 shadow-lg backdrop-blur-md"
      }`}
    >
      {/* Row 1: Full-width slim timeline scrubber with compact tabular timestamps */}
      <div className="flex items-center gap-2.5">
        <span
          className={`w-12 shrink-0 font-mono text-[11px] tabular-nums ${
            compact || isLightWatchHud
              ? "text-slate-600 dark:text-slate-200"
              : "text-slate-200"
          }`}
        >
          {formatCompactTime(snapshot.currentTimeMs)}
        </span>
        <div className="flex flex-1 items-center py-2.5">
          <input
            type="range"
            aria-label="Video playback timeline"
            min={0}
            max={maxDuration}
            step={50}
            disabled={!hasSource}
            value={Math.min(snapshot.currentTimeMs, maxDuration)}
            onPointerDown={() => onHudInteractionChange?.(true)}
            onPointerUp={() => onHudInteractionChange?.(false)}
            onPointerCancel={() => onHudInteractionChange?.(false)}
            onBlur={() => onHudInteractionChange?.(false)}
            onChange={(e) => onSeek(Number(e.target.value))}
            className="native-touch-scrubber h-1.5 w-full cursor-pointer accent-sky-500 disabled:cursor-not-allowed disabled:opacity-40"
          />
        </div>
        <span
          className={`w-12 shrink-0 text-right font-mono text-[11px] tabular-nums ${
            compact || isLightWatchHud
              ? "text-slate-500 dark:text-slate-300"
              : "text-slate-300"
          }`}
        >
          {formatCompactTime(snapshot.durationMs)}
        </span>
      </div>

      {/* Row 2: Single flex-nowrap control bar */}
      <div className="flex flex-nowrap items-center justify-between gap-1.5">
        {/* Left group: Play/Pause, -5s, +5s, Loop, Volume */}
        <div className="flex min-w-0 flex-nowrap items-center gap-1">
          <button
            type="button"
            disabled={!hasSource}
            onClick={onTogglePlayPause}
            aria-label={isPlaying ? "Pause video" : "Play video"}
            title={isPlaying ? "Pause (Space)" : "Play (Space)"}
            className="native-touch-target inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-sky-600 text-white transition hover:bg-sky-500 disabled:opacity-40"
          >
            {isPlaying ? (
              <Pause className="h-4 w-4" />
            ) : (
              <Play className="h-4 w-4 translate-x-[0.5px]" />
            )}
          </button>

          <button
            type="button"
            disabled={!hasSource}
            onClick={() => onStepBy(-5000)}
            title="Back 5s (Left Arrow)"
            aria-label="Seek back 5 seconds"
            className={`native-touch-target inline-flex h-8 shrink-0 items-center justify-center gap-0.5 rounded-lg px-1.5 text-[11px] font-medium transition disabled:opacity-40 sm:px-2 ${ghostBtnClass}`}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span className={compact ? "hidden 2xl:inline" : "hidden sm:inline"}>
              5s
            </span>
          </button>

          <button
            type="button"
            disabled={!hasSource}
            onClick={() => onStepBy(5000)}
            title="Forward 5s (Right Arrow)"
            aria-label="Seek forward 5 seconds"
            className={`native-touch-target inline-flex h-8 shrink-0 items-center justify-center gap-0.5 rounded-lg px-1.5 text-[11px] font-medium transition disabled:opacity-40 sm:px-2 ${ghostBtnClass}`}
          >
            <span className={compact ? "hidden 2xl:inline" : "hidden sm:inline"}>
              5s
            </span>
            <RotateCw className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={onToggleLoopActiveCue}
            aria-pressed={loopActiveCue}
            aria-label="Loop active cue"
            title="Loop active cue (L)"
            className={`native-touch-target inline-flex h-8 shrink-0 items-center justify-center gap-1 rounded-lg px-1.5 text-[11px] font-medium transition sm:px-2 ${
              loopActiveCue
                ? "bg-amber-500/20 text-amber-600 ring-1 ring-amber-500/40 dark:text-amber-300"
                : ghostBtnClass
            }`}
          >
            <Repeat className="h-3.5 w-3.5" />
            <span className={compact ? "hidden 2xl:inline" : "hidden sm:inline"}>
              Loop
            </span>
          </button>

          <span
            aria-hidden="true"
            className={`mx-0.5 hidden h-4 w-px shrink-0 ${
              compact ? "2xl:inline-block" : "sm:inline-block"
            } ${
              compact || isLightWatchHud
                ? "bg-slate-200 dark:bg-white/15"
                : "bg-white/15"
            }`}
          />

          {/* Mute + inline slider on full-width Watch/Fullscreen md+, compact volume popover in Studio or phones */}
          <div ref={volumeWrapRef} className="relative flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => {
                const usePopover =
                  compact ||
                  (typeof window !== "undefined" && window.innerWidth < 768);
                if (usePopover) {
                  const next = !volumePopoverOpen;
                  setVolumePopoverOpen(next);
                  if (next) setSettingsOpen(false);
                  notifyPopoverState(false, next);
                } else {
                  onToggleMute();
                }
              }}
              aria-expanded={compact ? volumePopoverOpen : undefined}
              aria-label={
                compact
                  ? "Volume controls"
                  : snapshot.muted
                    ? "Unmute"
                    : "Mute"
              }
              title={
                compact
                  ? "Volume controls"
                  : snapshot.muted
                    ? "Unmute (M)"
                    : "Mute (M)"
              }
              className={`native-touch-target inline-flex h-8 w-8 items-center justify-center rounded-lg transition ${
                volumePopoverOpen
                  ? "bg-sky-500/20 text-sky-600 ring-1 ring-sky-500/40 dark:text-sky-300"
                  : ghostBtnClass
              }`}
            >
              {snapshot.muted || snapshot.volume === 0 ? (
                <VolumeX className="h-4 w-4" />
              ) : (
                <Volume2 className="h-4 w-4" />
              )}
            </button>

            {!compact && (
              <input
                type="range"
                aria-label="Volume"
                min={0}
                max={1}
                step={0.05}
                value={snapshot.muted ? 0 : snapshot.volume}
                onChange={(e) => onSetVolume(Number(e.target.value))}
                className="hidden h-1 w-16 cursor-pointer accent-sky-500 md:block"
              />
            )}

            {volumePopoverOpen && (
              <div
                data-air-video-controls=""
                data-air-video-popover="true"
                role="dialog"
                aria-label="Volume controls"
                className="absolute bottom-full left-0 z-50 mb-2 flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 shadow-xl dark:border-white/10 dark:bg-[#182235]"
              >
                <button
                  type="button"
                  onClick={onToggleMute}
                  className="text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
                  aria-label={snapshot.muted ? "Unmute" : "Mute"}
                >
                  {snapshot.muted || snapshot.volume === 0 ? (
                    <VolumeX className="h-4 w-4" />
                  ) : (
                    <Volume2 className="h-4 w-4" />
                  )}
                </button>
                <input
                  type="range"
                  aria-label="Volume slider"
                  min={0}
                  max={1}
                  step={0.05}
                  value={snapshot.muted ? 0 : snapshot.volume}
                  onChange={(e) => onSetVolume(Number(e.target.value))}
                  className="h-1.5 w-24 cursor-pointer accent-sky-500"
                />
                <span className="w-8 text-right font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-300">
                  {Math.round((snapshot.muted ? 0 : snapshot.volume) * 100)}%
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Right group: Extract & Translate / CC, Edit Cue (Watch Mode), Settings ⚙, Portrait collapse, Rotate (phone), Fullscreen */}
        <div className="flex shrink-0 flex-nowrap items-center gap-1 sm:gap-1.5">
          {canInspectMkv && onOpenMkvTracks && (
            <button
              type="button"
              onClick={onOpenMkvTracks}
              title={
                !compact
                  ? "Extract & Translate embedded MKV subtitles"
                  : "Embedded MKV subtitle tracks"
              }
              aria-label={
                !compact
                  ? "Extract and translate embedded MKV subtitles"
                  : "Embedded MKV subtitle tracks"
              }
              className={`native-touch-target inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-medium transition md:px-2.5 ${
                !compact
                  ? "bg-sky-600 text-white hover:bg-sky-500"
                  : mkvTrackCount > 0
                    ? "bg-sky-500/15 text-sky-700 ring-1 ring-sky-500/30 hover:bg-sky-500/22 dark:text-sky-300"
                    : ghostBtnClass
              }`}
            >
              {mkvInspecting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Languages className="h-3.5 w-3.5" />
              )}
              <span className={!compact ? "hidden md:inline" : "hidden xl:inline"}>
                {!compact ? "Extract & Translate" : "CC"}
              </span>
              {!mkvInspecting && mkvTrackCount > 0 && (
                <span
                  className={`rounded-full px-1.5 text-[10px] font-semibold tabular-nums ${
                    !compact ? "bg-white/20" : "bg-sky-500/22"
                  }`}
                >
                  {mkvTrackCount}
                </span>
              )}
            </button>
          )}

          {!compact && onEditCurrentCue && (
            <button
              type="button"
              onClick={onEditCurrentCue}
              title="Edit subtitle cue at current timestamp"
              aria-label="Edit current cue"
              className={`native-touch-target inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-medium transition md:px-2.5 ${
                isLightWatchHud
                  ? "border border-sky-500/30 bg-sky-500/12 text-sky-700 hover:bg-sky-500/20 dark:border-white/15 dark:bg-white/12 dark:text-white dark:hover:bg-white/20"
                  : "border border-white/15 bg-white/12 text-white hover:bg-white/20"
              }`}
            >
              <Edit3 className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Edit Cue</span>
            </button>
          )}

          {/* Player Settings ⚙ Popover Trigger & Menu */}
          <div ref={settingsWrapRef} className="relative">
            <button
              type="button"
              onClick={toggleSettings}
              aria-expanded={settingsOpen}
              aria-haspopup="dialog"
              aria-label="Player settings"
              title="Player settings"
              className={`native-touch-target inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition ${
                settingsOpen
                  ? "bg-sky-500/20 text-sky-600 ring-1 ring-sky-500/40 dark:text-sky-300"
                  : ghostBtnClass
              }`}
            >
              <Settings className="h-4 w-4" />
            </button>

            {settingsOpen &&
              typeof document !== "undefined" &&
              createPortal(
                <div
                  data-air-video-controls=""
                  data-gesture-ignore="true"
                  role="dialog"
                  aria-modal="true"
                  aria-label="Player settings"
                  onClick={closeAllPopovers}
                  className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-0 backdrop-blur-xs sm:items-center sm:p-4"
                >
                  <div
                    ref={settingsDialogRef}
                    onClick={(e) => e.stopPropagation()}
                    onFocusCapture={() => onHudInteractionChange?.(true)}
                    onBlurCapture={() => onHudInteractionChange?.(false)}
                    className="flex max-h-[86dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white text-left text-xs text-slate-800 shadow-2xl sm:max-w-lg sm:rounded-2xl dark:border-white/10 dark:bg-[#111827] dark:text-slate-100"
                  >
                    {/* Header */}
                    <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-4 py-3.5 sm:px-5 dark:border-white/8">
                      <div className="flex items-center gap-2.5">
                        <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-sky-500/12 text-sky-600 dark:bg-sky-500/15 dark:text-sky-400">
                          <Settings className="h-4 w-4" />
                        </span>
                        <div>
                          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                            Player Settings
                          </h2>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            Subtitle overlay, tracks, playback &amp; decoder
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={closeAllPopovers}
                        aria-label="Close player settings"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-xl text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-white/8 dark:hover:text-white"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>

                    {/* Scrollable Organized Settings Body */}
                    <div className="safe-area-modal-body flex-1 space-y-3.5 overflow-y-auto overscroll-contain p-4 sm:p-5">
                      {/* 1. Subtitle Preview on Video */}
                      <section className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/75 p-3.5 dark:border-white/8 dark:bg-[#0B101B]/80">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100">
                            <Subtitles className="h-3.5 w-3.5 text-sky-500" />
                            Subtitle Overlay
                          </span>
                          <span className="text-[11px] text-slate-400 dark:text-slate-500">
                            Live video preview
                          </span>
                        </div>
                        <div className="grid grid-cols-4 gap-1 rounded-xl border border-slate-200 bg-slate-200/60 p-1 dark:border-white/8 dark:bg-[#111827]">
                          {OVERLAY_MODES.map((item) => (
                            <button
                              key={item.id}
                              type="button"
                              title={item.title}
                              onClick={() => onChangeOverlayMode(item.id)}
                              aria-pressed={overlayMode === item.id}
                              className={`rounded-lg px-2 py-1.5 text-[11px] font-medium transition ${
                                overlayMode === item.id
                                  ? "bg-white text-sky-700 shadow-xs dark:bg-sky-600 dark:text-white"
                                  : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                              }`}
                            >
                              {item.label}
                            </button>
                          ))}
                        </div>
                        {onOpenSubtitleStyle && (
                          <button
                            type="button"
                            onClick={() => {
                              closeAllPopovers();
                              onOpenSubtitleStyle();
                            }}
                            className="native-touch-target flex w-full items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-left text-xs font-medium text-slate-700 transition hover:border-sky-400 hover:text-sky-700 dark:border-white/10 dark:bg-[#111827] dark:text-slate-200 dark:hover:border-sky-500/50 dark:hover:text-sky-300"
                          >
                            <span className="inline-flex items-center gap-2">
                              <Type className="h-3.5 w-3.5 text-sky-500" />
                              Customize Subtitle Appearance…
                            </span>
                            <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/12 px-2 py-0.5 text-[10px] font-semibold text-sky-700 dark:bg-sky-500/20 dark:text-sky-300">
                              {subtitleStyle
                                ? getSubtitlePresetLabel(subtitleStyle.presetId)
                                : "Cinema"}
                              <ChevronRight className="h-3 w-3" />
                            </span>
                          </button>
                        )}
                      </section>

                      {/* 2. Audio & Embedded Subtitle Tracks */}
                      {(snapshot.audioTracks.length > 0 ||
                        snapshot.subtitleTracks.length > 0) && (
                        <section className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/75 p-3.5 dark:border-white/8 dark:bg-[#0B101B]/80">
                          <span className="block text-xs font-semibold text-slate-800 dark:text-slate-100">
                            Media Tracks
                          </span>
                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            {snapshot.audioTracks.length > 0 && (
                              <label className="block space-y-1">
                                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                  Audio Track
                                </span>
                                <select
                                  aria-label="Audio track"
                                  value={snapshot.activeAudioTrackId ?? ""}
                                  onChange={(e) =>
                                    onSelectAudioTrack(e.target.value || null)
                                  }
                                  className="h-9 w-full rounded-xl border border-slate-200 bg-white px-2.5 text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-white/10 dark:bg-[#111827] dark:text-slate-100"
                                >
                                  {snapshot.audioTracks.map((track) => (
                                    <option key={track.id} value={track.id}>
                                      {track.label}
                                    </option>
                                  ))}
                                </select>
                              </label>
                            )}

                            {snapshot.subtitleTracks.length > 0 && (
                              <label className="block space-y-1">
                                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                  Embedded Subtitle
                                </span>
                                <select
                                  aria-label="Embedded video subtitle track"
                                  value={snapshot.activeSubtitleTrackId ?? ""}
                                  onChange={(e) =>
                                    onSelectSubtitleTrack(
                                      e.target.value || null
                                    )
                                  }
                                  className="h-9 w-full rounded-xl border border-slate-200 bg-white px-2.5 text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-white/10 dark:bg-[#111827] dark:text-slate-100"
                                >
                                  <option value="">Off (Use Studio Overlay)</option>
                                  {snapshot.subtitleTracks.map((track) => (
                                    <option key={track.id} value={track.id}>
                                      {track.label}
                                    </option>
                                  ))}
                                </select>
                              </label>
                            )}
                          </div>
                        </section>
                      )}

                      {/* 3. Fine Seek Nudge & Studio Video Pane Size */}
                      <div
                        className={`grid grid-cols-1 gap-3 ${
                          showSplitControls ? "lg:grid-cols-2" : ""
                        }`}
                      >
                        <section className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/75 p-3.5 dark:border-white/8 dark:bg-[#0B101B]/80">
                          <span className="block text-xs font-semibold text-slate-800 dark:text-slate-100">
                            Fine Seek Nudge
                          </span>
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              disabled={!hasSource}
                              onClick={() => onStepBy(-500)}
                              className="inline-flex h-9 items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition hover:border-sky-400 hover:text-sky-700 disabled:opacity-40 dark:border-white/10 dark:bg-[#111827] dark:text-slate-200 dark:hover:border-sky-500/50 dark:hover:text-sky-300"
                            >
                              <ChevronLeft className="h-3.5 w-3.5" />
                              -0.5s
                            </button>
                            <button
                              type="button"
                              disabled={!hasSource}
                              onClick={() => onStepBy(500)}
                              className="inline-flex h-9 items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition hover:border-sky-400 hover:text-sky-700 disabled:opacity-40 dark:border-white/10 dark:bg-[#111827] dark:text-slate-200 dark:hover:border-sky-500/50 dark:hover:text-sky-300"
                            >
                              +0.5s
                              <ChevronRight className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </section>

                        {showSplitControls && (
                          <section className="hidden space-y-2 rounded-xl border border-slate-200 bg-slate-50/75 p-3.5 lg:block dark:border-white/8 dark:bg-[#0B101B]/80">
                            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100">
                              <Columns2 className="h-3.5 w-3.5 text-sky-500" />
                              Video Pane Size
                            </span>
                            <div className="grid grid-cols-3 gap-1 rounded-xl border border-slate-200 bg-slate-200/60 p-1 dark:border-white/8 dark:bg-[#111827]">
                              {SPLIT_PRESETS.map((preset) => (
                                <button
                                  key={preset.id}
                                  type="button"
                                  title={preset.title}
                                  aria-pressed={studioSplitPreset === preset.id}
                                  onClick={() =>
                                    onChangeStudioSplitPreset?.(preset.id)
                                  }
                                  className={`rounded-lg px-2 py-1 text-[11px] font-medium transition ${
                                    studioSplitPreset === preset.id
                                      ? "bg-white text-sky-700 shadow-xs dark:bg-sky-600 dark:text-white"
                                      : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                                  }`}
                                >
                                  {preset.label}
                                </button>
                              ))}
                            </div>
                          </section>
                        )}
                      </div>

                      {/* 4. Video Decoder Engine */}
                      {snapshot.capabilities.availableEngines.length > 1 && (
                        <section className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/75 p-3.5 dark:border-white/8 dark:bg-[#0B101B]/80">
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100">
                              <Cpu className="h-3.5 w-3.5 text-indigo-500" />
                              Video Engine
                            </span>
                            <span className="text-[11px] text-slate-400 dark:text-slate-500">
                              Switch if audio/MKV fails
                            </span>
                          </div>
                          <div
                            role="radiogroup"
                            aria-label="Video playback engine"
                            className="flex flex-wrap gap-1.5"
                          >
                            {snapshot.capabilities.availableEngines.map(
                              (eng) => {
                                const active =
                                  snapshot.enginePreference === eng;
                                return (
                                  <button
                                    key={eng}
                                    type="button"
                                    role="radio"
                                    aria-checked={active}
                                    onClick={() => onChangeEngine(eng)}
                                    className={`flex-1 rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                                      active
                                        ? "border-sky-500/50 bg-sky-600 text-white shadow-xs"
                                        : "border-slate-200 bg-white text-slate-700 hover:border-sky-400 hover:text-sky-700 dark:border-white/10 dark:bg-[#111827] dark:text-slate-300 dark:hover:border-sky-500/40 dark:hover:text-white"
                                    }`}
                                  >
                                    {ENGINE_LABELS[eng]}
                                  </button>
                                );
                              }
                            )}
                          </div>
                        </section>
                      )}

                      {/* 5. Stream URL Quick Loader */}
                      <section className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/75 p-3.5 dark:border-white/8 dark:bg-[#0B101B]/80">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100">
                          <Globe className="h-3.5 w-3.5 text-sky-500" />
                          Load Stream URL
                        </span>
                        <div className="flex gap-2">
                          <input
                            type="url"
                            value={streamUrlInput}
                            onChange={(e) => setStreamUrlInput(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") handleLoadStream();
                              if (e.key === "Escape") closeAllPopovers();
                            }}
                            placeholder="https://example.com/video.mp4 or .m3u8"
                            className="h-9 min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-white/10 dark:bg-[#111827] dark:text-white"
                          />
                          <button
                            type="button"
                            onClick={handleLoadStream}
                            className="h-9 shrink-0 rounded-xl bg-sky-600 px-3.5 text-xs font-semibold text-white transition hover:bg-sky-500"
                          >
                            Load
                          </button>
                        </div>
                      </section>
                    </div>
                  </div>
                </div>,
                document.body
              )}
          </div>

          {/* Studio Mode collapse/hide video preview toggle (all screen sizes) */}
          {compact &&
            shellMode === "studio" &&
            !isFullscreen &&
            onToggleStudioVideoCollapsed && (
              <button
                type="button"
                onClick={onToggleStudioVideoCollapsed}
                aria-expanded={!studioVideoCollapsed}
                aria-label="Hide video preview"
                title="Hide video preview (focus on subtitle studio)"
                className={`native-touch-target inline-flex h-8 shrink-0 items-center justify-center gap-1 rounded-lg px-2 text-[11px] font-medium transition ${ghostBtnClass}`}
              >
                <PanelLeftClose className="hidden h-4 w-4 lg:block" />
                <ChevronUp className="h-3.5 w-3.5 lg:hidden" />
                <span className="hidden sm:inline">Hide</span>
              </button>
            )}

          {/* Orientation Lock (Android phones only) */}
          {!compact && supportsOrientationLock && onToggleOrientation && (
            <button
              type="button"
              onClick={onToggleOrientation}
              aria-pressed={orientationMode === "landscape"}
              aria-label={
                orientationMode === "landscape"
                  ? "Unlock screen rotation"
                  : "Lock landscape orientation"
              }
              title={
                orientationMode === "landscape"
                  ? "Unlock rotation (Auto)"
                  : "Lock landscape"
              }
              className={`native-touch-target inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition ${
                orientationMode === "landscape"
                  ? "bg-sky-500/25 text-sky-300 ring-1 ring-sky-400/40"
                  : ghostBtnClass
              }`}
            >
              <Smartphone className="h-4 w-4" />
            </button>
          )}

          {/* Fullscreen Toggle */}
          {supportsFullscreen && onToggleFullscreen && (
            <button
              type="button"
              onClick={onToggleFullscreen}
              aria-pressed={isFullscreen}
              aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
              title={
                isFullscreen ? "Exit Fullscreen (F / Esc)" : "Fullscreen (F)"
              }
              className={`native-touch-target inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition ${
                isFullscreen
                  ? "bg-sky-600 text-white hover:bg-sky-500"
                  : ghostBtnClass
              }`}
            >
              {isFullscreen ? (
                <Minimize2 className="h-4 w-4" />
              ) : (
                <Maximize2 className="h-4 w-4" />
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
