import { Film, SlidersHorizontal, Smartphone } from "lucide-react";
import type { OrientationMode } from "../../lib/native/displayControl";
import type {
  PlayerSnapshot,
  VideoEnginePreference,
} from "../../lib/native/playerAdapter";
import type { SubtitleStyleSettings } from "../../lib/native/subtitleStyle";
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
  subtitleStyle?: SubtitleStyleSettings;
  canInspectMkv?: boolean;
  mkvTrackCount?: number;
  mkvInspecting?: boolean;
  onOpenMkvTracks?: () => void;
  onOpenSubtitleStyle?: () => void;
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
  subtitleStyle,
  canInspectMkv = false,
  mkvTrackCount = 0,
  mkvInspecting = false,
  onOpenMkvTracks,
  onOpenSubtitleStyle,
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
  const showRightHudActions =
    isFullscreen || supportsOrientationLock || Boolean(onOpenSubtitleStyle);

  return (
    <div
      data-air-video-controls=""
      className={`pointer-events-none absolute inset-0 z-30 flex flex-col justify-between transition-opacity duration-200 ${
        isFullscreen ? "safe-area-hud" : "p-3 sm:p-4"
      } ${visible ? "opacity-100" : "opacity-0"}`}
    >
      {/* Clean Minimal Top Watch HUD Row: compact content-hugging title pill on left + compact controls on right */}
      <div className="flex flex-nowrap items-start justify-between gap-2">
        <div
          data-gesture-ignore="true"
          onPointerDown={() => onHudInteractionChange?.(true)}
          onPointerUp={() => onHudInteractionChange?.(false)}
          onPointerCancel={() => onHudInteractionChange?.(false)}
          className={`inline-flex min-w-0 max-w-[min(100%,26rem)] items-center gap-2 rounded-full border px-3 py-1.5 shadow-md backdrop-blur-md transition ${
            isFullscreen
              ? "border-white/12 bg-slate-950/70 text-white"
              : "border-slate-200/80 bg-white/85 text-slate-900 dark:border-white/12 dark:bg-slate-950/70 dark:text-white"
          } ${visible ? "pointer-events-auto" : "pointer-events-none"}`}
        >
          <Film
            className={`h-3.5 w-3.5 shrink-0 ${
              isFullscreen
                ? "text-sky-400"
                : "text-sky-600 dark:text-sky-400"
            }`}
          />
          <span className="truncate text-xs font-medium sm:text-[13px]">
            {snapshot.source?.name ?? "No video loaded"}
          </span>
        </div>

        {showRightHudActions && (
          <div
            data-gesture-ignore="true"
            onPointerDown={() => onHudInteractionChange?.(true)}
            onPointerUp={() => onHudInteractionChange?.(false)}
            onPointerCancel={() => onHudInteractionChange?.(false)}
            className={`flex shrink-0 flex-nowrap items-center gap-1 rounded-full border p-1 shadow-md backdrop-blur-md transition ${
              isFullscreen
                ? "border-white/12 bg-slate-950/70 text-white"
                : "border-slate-200/80 bg-white/85 text-slate-800 dark:border-white/12 dark:bg-slate-950/70 dark:text-white"
            } ${visible ? "pointer-events-auto" : "pointer-events-none"}`}
          >
            {onOpenSubtitleStyle && (
              <button
                type="button"
                onClick={onOpenSubtitleStyle}
                aria-label="Subtitle Style"
                title="Subtitle Style"
                className={`native-touch-target inline-flex h-7 items-center justify-center rounded-full px-2 text-xs font-semibold tracking-tight transition ${
                  isFullscreen
                    ? "bg-white/10 text-white hover:bg-white/20"
                    : "text-slate-700 hover:bg-slate-200/70 dark:bg-white/10 dark:text-white dark:hover:bg-white/20"
                }`}
              >
                Aa
              </button>
            )}

            {isFullscreen && (
              <button
                type="button"
                onClick={onSwitchToStudio}
                aria-label="Switch to Studio Mode"
                title="Switch to Studio Mode"
                className="native-touch-target inline-flex h-7 items-center justify-center gap-1.5 rounded-full bg-white/10 px-2.5 text-xs font-medium text-slate-100 transition hover:bg-white/20"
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
                className={`native-touch-target inline-flex h-7 w-7 items-center justify-center rounded-full transition ${
                  orientationMode === "landscape"
                    ? "bg-sky-500/25 text-sky-600 ring-1 ring-sky-500/40 dark:text-sky-200"
                    : isFullscreen
                      ? "bg-white/10 text-white hover:bg-white/20"
                      : "text-slate-700 hover:bg-slate-200/70 dark:bg-white/10 dark:text-white dark:hover:bg-white/20"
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
          subtitleStyle={subtitleStyle}
          isFullscreen={isFullscreen}
          supportsFullscreen={supportsFullscreen}
          supportsOrientationLock={supportsOrientationLock}
          orientationMode={orientationMode}
          canInspectMkv={canInspectMkv}
          mkvTrackCount={mkvTrackCount}
          mkvInspecting={mkvInspecting}
          onOpenMkvTracks={onOpenMkvTracks}
          onOpenSubtitleStyle={onOpenSubtitleStyle}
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
