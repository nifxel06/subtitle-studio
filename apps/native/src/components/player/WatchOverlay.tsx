import {
  Edit3,
  Film,
  Languages,
  Loader2,
  Maximize2,
  Minimize2,
  SlidersHorizontal,
  Smartphone,
} from "lucide-react";
import type { OrientationMode } from "../../lib/native/displayControl";
import type {
  PlayerSnapshot,
  VideoEnginePreference,
} from "../../lib/native/playerAdapter";
import type { SubtitleOverlayMode } from "./LiveCueOverlay";
import { TransportBar } from "./TransportBar";

export interface WatchOverlayProps {
  visible: boolean;
  isFullscreen: boolean;
  supportsFullscreen: boolean;
  supportsOrientationLock: boolean;
  orientationMode: OrientationMode;
  snapshot: PlayerSnapshot;
  loopActiveCue: boolean;
  overlayMode: SubtitleOverlayMode;
  canInspectMkv?: boolean;
  mkvTrackCount?: number;
  mkvInspecting?: boolean;
  onOpenMkvTracks?: () => void;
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
  onSwitchToStudio: () => void;
  onEditCurrentCue: () => void;
  onToggleFullscreen: () => void;
  onToggleOrientation: () => void;
  onPopoverOpenChange: (open: boolean) => void;
  onHudInteractionChange?: (interacting: boolean) => void;
}

export function WatchOverlay({
  visible,
  isFullscreen,
  supportsFullscreen,
  supportsOrientationLock,
  orientationMode,
  snapshot,
  loopActiveCue,
  overlayMode,
  canInspectMkv = false,
  mkvTrackCount = 0,
  mkvInspecting = false,
  onOpenMkvTracks,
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
  onSwitchToStudio,
  onEditCurrentCue,
  onToggleFullscreen,
  onToggleOrientation,
  onPopoverOpenChange,
  onHudInteractionChange,
}: WatchOverlayProps) {
  return (
    <div
      data-air-video-controls=""
      className={`pointer-events-none absolute inset-0 z-30 flex flex-col justify-between transition-opacity duration-200 ${
        isFullscreen ? "safe-area-hud" : "p-3 sm:p-4"
      } ${visible ? "opacity-100" : "opacity-0"}`}
    >
      {/* Top Watch HUD Bar */}
      <div
        data-gesture-ignore="true"
        onPointerDown={() => onHudInteractionChange?.(true)}
        onPointerUp={() => onHudInteractionChange?.(false)}
        onPointerCancel={() => onHudInteractionChange?.(false)}
        className={`flex flex-nowrap items-center justify-between gap-2 rounded-2xl border border-white/10 bg-slate-950/75 px-3.5 py-2 text-white shadow-lg backdrop-blur-md ${
          visible ? "pointer-events-auto" : "pointer-events-none"
        }`}
      >
        <div className="flex min-w-0 items-center gap-2">
          <Film className="h-4 w-4 shrink-0 text-sky-400" />
          <span className="truncate text-xs font-medium text-slate-100 sm:text-sm">
            {snapshot.source?.name ?? "No video loaded"}
          </span>
        </div>

        <div className="flex shrink-0 flex-nowrap items-center gap-1.5">
          {canInspectMkv && onOpenMkvTracks && (
            <button
              type="button"
              onClick={onOpenMkvTracks}
              title="Extract & Translate embedded MKV subtitles"
              className="native-touch-target inline-flex h-8 items-center justify-center gap-1.5 rounded-lg bg-indigo-600/90 px-2.5 text-xs font-medium text-white transition hover:bg-indigo-500"
            >
              {mkvInspecting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Languages className="h-3.5 w-3.5" />
              )}
              <span className="hidden md:inline">Extract &amp; Translate</span>
              {!mkvInspecting && mkvTrackCount > 0 && (
                <span className="rounded-full bg-white/20 px-1.5 text-[10px] font-semibold tabular-nums">
                  {mkvTrackCount}
                </span>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={onEditCurrentCue}
            title="Edit subtitle cue at current timestamp"
            className="native-touch-target inline-flex h-8 items-center justify-center gap-1.5 rounded-lg bg-sky-600 px-2.5 text-xs font-medium text-white transition hover:bg-sky-500"
          >
            <Edit3 className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Edit Cue</span>
          </button>

          <button
            type="button"
            onClick={onSwitchToStudio}
            title="Switch to Studio Mode"
            className="native-touch-target inline-flex h-8 items-center justify-center gap-1.5 rounded-lg bg-white/10 px-2.5 text-xs font-medium text-slate-100 transition hover:bg-white/20"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Studio</span>
          </button>

          {supportsOrientationLock && (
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
              className={`native-touch-target inline-flex h-8 w-8 items-center justify-center rounded-lg transition ${
                orientationMode === "landscape"
                  ? "bg-sky-500/30 text-sky-200 ring-1 ring-sky-400/50"
                  : "bg-white/10 text-white hover:bg-white/20"
              }`}
            >
              <Smartphone className="h-3.5 w-3.5" />
            </button>
          )}

          {supportsFullscreen && (
            <button
              type="button"
              onClick={onToggleFullscreen}
              aria-pressed={isFullscreen}
              aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
              title={
                isFullscreen ? "Exit Fullscreen (F / Esc)" : "Fullscreen (F)"
              }
              className={`native-touch-target inline-flex h-8 items-center justify-center gap-1 rounded-lg px-2.5 text-xs font-medium transition ${
                isFullscreen
                  ? "bg-white/15 text-white hover:bg-white/25"
                  : "bg-white/10 text-white hover:bg-white/20"
              }`}
            >
              {isFullscreen ? (
                <Minimize2 className="h-3.5 w-3.5" />
              ) : (
                <Maximize2 className="h-3.5 w-3.5" />
              )}
              {isFullscreen && <span className="hidden sm:inline">Exit</span>}
            </button>
          )}
        </div>
      </div>

      {/* Bottom Transport HUD */}
      <div
        data-gesture-ignore="true"
        className={visible ? "pointer-events-auto" : "pointer-events-none"}
      >
        <TransportBar
          snapshot={snapshot}
          shellMode="watch"
          loopActiveCue={loopActiveCue}
          overlayMode={overlayMode}
          isFullscreen={isFullscreen}
          supportsFullscreen={supportsFullscreen}
          supportsOrientationLock={supportsOrientationLock}
          orientationMode={orientationMode}
          canInspectMkv={canInspectMkv}
          mkvTrackCount={mkvTrackCount}
          mkvInspecting={mkvInspecting}
          onOpenMkvTracks={onOpenMkvTracks}
          onOpenStreamUrl={onOpenStreamUrl}
          onTogglePlayPause={onTogglePlayPause}
          onStepBy={onStepBy}
          onSeek={onSeek}
          onSetVolume={onSetVolume}
          onToggleMute={onToggleMute}
          onToggleLoopActiveCue={onToggleLoopActiveCue}
          onChangeOverlayMode={onChangeOverlayMode}
          onSelectAudioTrack={onSelectAudioTrack}
          onSelectSubtitleTrack={onSelectSubtitleTrack}
          onChangeEngine={onChangeEngine}
          onToggleFullscreen={onToggleFullscreen}
          onToggleOrientation={onToggleOrientation}
          onPopoverOpenChange={onPopoverOpenChange}
          onHudInteractionChange={onHudInteractionChange}
        />
      </div>
    </div>
  );
}
