import { Film, SlidersHorizontal, Smartphone } from "lucide-react";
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
      {/* Clean Minimal Top Watch HUD Bar (Studio button only shown in fullscreen where app header is hidden) */}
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

        {(isFullscreen || supportsOrientationLock) && (
          <div className="flex shrink-0 flex-nowrap items-center gap-1.5">
            {isFullscreen && (
              <button
                type="button"
                onClick={onSwitchToStudio}
                aria-label="Switch to Studio Mode"
                title="Switch to Studio Mode"
                className="native-touch-target inline-flex h-8 items-center justify-center gap-1.5 rounded-lg bg-white/10 px-2 text-xs font-medium text-slate-100 transition hover:bg-white/20 md:px-2.5"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span className="hidden md:inline">Studio</span>
              </button>
            )}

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
          </div>
        )}
      </div>

      {/* Bottom Transport HUD (with Extract & Translate and Edit Cue docked cleanly on the right) */}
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
          onEditCurrentCue={onEditCurrentCue}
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
