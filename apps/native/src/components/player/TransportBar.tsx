import { useEffect, useRef, useState } from "react";
import {
  ChevronDown,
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
  Pause,
  Play,
  Repeat,
  RotateCcw,
  RotateCw,
  Settings,
  Smartphone,
  Subtitles,
  Volume2,
  VolumeX,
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
import type { SubtitleOverlayMode } from "./LiveCueOverlay";

export interface TransportBarProps {
  snapshot: PlayerSnapshot;
  shellMode: "watch" | "studio";
  loopActiveCue: boolean;
  overlayMode: SubtitleOverlayMode;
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

  const ghostBtnClass = compact
    ? "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white"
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
          : "rounded-2xl border border-white/10 bg-slate-950/75 px-3.5 py-2 text-slate-100 shadow-lg backdrop-blur-md"
      }`}
    >
      {/* Row 1: Full-width slim timeline scrubber with compact tabular timestamps */}
      <div className="flex items-center gap-2.5">
        <span
          className={`w-12 shrink-0 font-mono text-[11px] tabular-nums ${
            compact ? "text-slate-600 dark:text-slate-300" : "text-slate-200"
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
            compact ? "text-slate-500 dark:text-slate-400" : "text-slate-300"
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
            <span className="hidden sm:inline">5s</span>
          </button>

          <button
            type="button"
            disabled={!hasSource}
            onClick={() => onStepBy(5000)}
            title="Forward 5s (Right Arrow)"
            aria-label="Seek forward 5 seconds"
            className={`native-touch-target inline-flex h-8 shrink-0 items-center justify-center gap-0.5 rounded-lg px-1.5 text-[11px] font-medium transition disabled:opacity-40 sm:px-2 ${ghostBtnClass}`}
          >
            <span className="hidden sm:inline">5s</span>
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
            <span className="hidden sm:inline">Loop</span>
          </button>

          <span
            aria-hidden="true"
            className={`mx-0.5 hidden h-4 w-px shrink-0 sm:inline-block ${
              compact ? "bg-slate-200 dark:bg-white/10" : "bg-white/15"
            }`}
          />

          {/* Mute + inline slider on md+ tablets/desktop, compact volume popover on phones */}
          <div ref={volumeWrapRef} className="relative flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => {
                if (typeof window !== "undefined" && window.innerWidth < 768) {
                  const next = !volumePopoverOpen;
                  setVolumePopoverOpen(next);
                  if (next) setSettingsOpen(false);
                  notifyPopoverState(false, next);
                } else {
                  onToggleMute();
                }
              }}
              aria-label={snapshot.muted ? "Unmute" : "Mute"}
              title={snapshot.muted ? "Unmute (M)" : "Mute (M)"}
              className={`native-touch-target inline-flex h-8 w-8 items-center justify-center rounded-lg transition ${ghostBtnClass}`}
            >
              {snapshot.muted || snapshot.volume === 0 ? (
                <VolumeX className="h-4 w-4" />
              ) : (
                <Volume2 className="h-4 w-4" />
              )}
            </button>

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
                  ? "bg-indigo-600/90 text-white hover:bg-indigo-500"
                  : mkvTrackCount > 0
                    ? "bg-indigo-500/12 text-indigo-700 ring-1 ring-indigo-500/30 hover:bg-indigo-500/20 dark:text-indigo-300"
                    : ghostBtnClass
              }`}
            >
              {mkvInspecting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Languages className="h-3.5 w-3.5" />
              )}
              <span className={!compact ? "hidden md:inline" : "hidden sm:inline"}>
                {!compact ? "Extract & Translate" : "CC"}
              </span>
              {!mkvInspecting && mkvTrackCount > 0 && (
                <span
                  className={`rounded-full px-1.5 text-[10px] font-semibold tabular-nums ${
                    !compact ? "bg-white/20" : "bg-indigo-500/25"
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
              className="native-touch-target inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-sky-600 px-2 text-xs font-medium text-white transition hover:bg-sky-500 md:px-2.5"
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

            {settingsOpen && (
              <div
                data-air-video-controls=""
                data-air-video-popover="true"
                role="dialog"
                aria-label="Player settings"
                onFocusCapture={() => onHudInteractionChange?.(true)}
                onBlurCapture={() => onHudInteractionChange?.(false)}
                className="absolute bottom-full right-0 z-50 mb-2 max-h-[min(58dvh,22rem)] w-76 max-w-[calc(100vw-2rem)] space-y-3 overflow-y-auto overscroll-contain rounded-2xl border border-slate-200 bg-white px-3.5 pb-3.5 text-left text-xs text-slate-800 shadow-2xl dark:border-white/10 dark:bg-[#182235] dark:text-slate-100"
              >
                <div className="sticky top-0 z-10 -mx-3.5 flex items-center justify-between border-b border-slate-200 bg-white/95 px-3.5 pb-2 pt-3 backdrop-blur-xs dark:border-white/8 dark:bg-[#182235]/95">
                  <span className="text-xs font-semibold text-slate-900 dark:text-white">
                    Player Settings
                  </span>
                  <button
                    type="button"
                    onClick={closeAllPopovers}
                    className="text-[10px] font-medium text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                  >
                    Close
                  </button>
                </div>

                {/* Fine Seek Nudge (-0.5s / +0.5s) */}
                <div className="space-y-1.5">
                  <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    Fine Seek Nudge
                  </span>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      disabled={!hasSource}
                      onClick={() => onStepBy(-500)}
                      className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-white/8 dark:bg-[#0B101B] dark:text-slate-200 dark:hover:bg-white/10"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                      -0.5s
                    </button>
                    <button
                      type="button"
                      disabled={!hasSource}
                      onClick={() => onStepBy(500)}
                      className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-white/8 dark:bg-[#0B101B] dark:text-slate-200 dark:hover:bg-white/10"
                    >
                      +0.5s
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* Live Subtitle Overlay */}
                <div className="space-y-1.5">
                  <span className="flex items-center gap-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    <Subtitles className="h-3.5 w-3.5 text-sky-500" />
                    Subtitle Preview on Video
                  </span>
                  <div className="grid grid-cols-4 gap-1 rounded-xl border border-slate-200 bg-slate-100 p-0.5 dark:border-white/8 dark:bg-[#0B101B]">
                    {OVERLAY_MODES.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        title={item.title}
                        onClick={() => onChangeOverlayMode(item.id)}
                        aria-pressed={overlayMode === item.id}
                        className={`rounded-lg px-1 py-1 text-[10px] font-medium transition ${
                          overlayMode === item.id
                            ? "bg-white text-sky-700 shadow-xs dark:bg-[#182235] dark:text-sky-300"
                            : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                        }`}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                  <p className="text-[10px] text-slate-400 dark:text-slate-500">
                    Show original text, translated text, or both stacked.
                  </p>
                </div>

                {/* Studio Video Pane Size (desktop / landscape tablet split only) */}
                {showSplitControls && (
                  <div className="hidden space-y-1.5 lg:block">
                    <span className="flex items-center gap-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      <Columns2 className="h-3.5 w-3.5 text-sky-500" />
                      Video Pane Size
                    </span>
                    <div className="grid grid-cols-3 gap-1 rounded-xl border border-slate-200 bg-slate-100 p-0.5 dark:border-white/8 dark:bg-[#0B101B]">
                      {SPLIT_PRESETS.map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          title={preset.title}
                          aria-pressed={studioSplitPreset === preset.id}
                          onClick={() => onChangeStudioSplitPreset?.(preset.id)}
                          className={`rounded-lg px-2 py-1 text-[11px] font-medium transition ${
                            studioSplitPreset === preset.id
                              ? "bg-white text-sky-700 shadow-xs dark:bg-[#182235] dark:text-sky-300"
                              : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                          }`}
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                    <p className="text-[10px] text-slate-400 dark:text-slate-500">
                      Resize the left video panel vs. right editor panel.
                    </p>
                  </div>
                )}

                {/* Audio & Embedded Subtitle Tracks */}
                {(snapshot.audioTracks.length > 0 ||
                  snapshot.subtitleTracks.length > 0) && (
                  <div className="space-y-2 border-t border-slate-200 pt-2.5 dark:border-white/8">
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
                          className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-white/10 dark:bg-[#0B101B] dark:text-slate-100"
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
                          Embedded Subtitle Track
                        </span>
                        <select
                          aria-label="Embedded video subtitle track"
                          value={snapshot.activeSubtitleTrackId ?? ""}
                          onChange={(e) =>
                            onSelectSubtitleTrack(e.target.value || null)
                          }
                          className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-white/10 dark:bg-[#0B101B] dark:text-slate-100"
                        >
                          <option value="">Off</option>
                          {snapshot.subtitleTracks.map((track) => (
                            <option key={track.id} value={track.id}>
                              {track.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                  </div>
                )}

                {/* Video Engine Selector */}
                {snapshot.capabilities.availableEngines.length > 1 && (
                  <label className="block space-y-1 border-t border-slate-200 pt-2.5 dark:border-white/8">
                    <span className="flex items-center gap-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      <Cpu className="h-3.5 w-3.5 text-indigo-400" />
                      Video Engine
                    </span>
                    <select
                      aria-label="Video playback engine"
                      value={snapshot.enginePreference}
                      onChange={(e) =>
                        onChangeEngine(e.target.value as VideoEnginePreference)
                      }
                      className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-white/10 dark:bg-[#0B101B] dark:text-slate-100"
                    >
                      {snapshot.capabilities.availableEngines.map((eng) => (
                        <option key={eng} value={eng}>
                          {ENGINE_LABELS[eng]}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                {/* Stream URL Quick Loader */}
                <div className="space-y-1.5 border-t border-slate-200 pt-2.5 dark:border-white/8">
                  <span className="flex items-center gap-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    <Globe className="h-3.5 w-3.5 text-sky-500" />
                    Stream URL
                  </span>
                  <div className="flex gap-1.5">
                    <input
                      type="url"
                      value={streamUrlInput}
                      onChange={(e) => setStreamUrlInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") handleLoadStream();
                        if (e.key === "Escape") closeAllPopovers();
                      }}
                      placeholder="https://… (.mp4 / .m3u8)"
                      className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-white/10 dark:bg-[#0B101B] dark:text-white"
                    />
                    <button
                      type="button"
                      onClick={handleLoadStream}
                      className="shrink-0 rounded-lg bg-sky-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-sky-500"
                    >
                      Load
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Portrait-only collapse video preview toggle */}
          {compact &&
            shellMode === "studio" &&
            !isFullscreen &&
            onToggleStudioVideoCollapsed && (
              <button
                type="button"
                onClick={onToggleStudioVideoCollapsed}
                aria-expanded={!studioVideoCollapsed}
                aria-label={
                  studioVideoCollapsed
                    ? "Expand video preview"
                    : "Collapse video preview"
                }
                title={
                  studioVideoCollapsed
                    ? "Show video preview"
                    : "Collapse video preview"
                }
                className={`native-touch-target inline-flex h-8 shrink-0 items-center justify-center gap-1 rounded-lg px-2 text-[11px] font-medium transition lg:hidden ${
                  studioVideoCollapsed
                    ? "bg-sky-500/15 text-sky-700 ring-1 ring-sky-500/35 dark:text-sky-300"
                    : "border border-slate-200 bg-slate-100/80 text-slate-700 hover:bg-slate-200/80 dark:border-white/10 dark:bg-white/8 dark:text-slate-200 dark:hover:bg-white/15"
                }`}
              >
                {studioVideoCollapsed ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronUp className="h-3.5 w-3.5" />
                )}
                <span className="hidden sm:inline">
                  {studioVideoCollapsed ? "Show" : "Hide"}
                </span>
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
