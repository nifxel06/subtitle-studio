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
  onOpenVideoFile: () => void;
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
  onStreamPopoverChange: (open: boolean) => void;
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
  onOpenVideoFile,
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
  onStreamPopoverChange,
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
        className={`flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-950/75 px-3 py-2 text-white backdrop-blur-md ${
          visible ? "pointer-events-auto" : "pointer-events-none"
        }`}
      >
        <div className="flex min-w-0 items-center gap-2">
          <Film className="h-4 w-4 shrink-0 text-sky-400" />
          <span className="truncate text-xs font-semibold sm:text-sm">
            {snapshot.source?.name ?? "No video loaded"}
          </span>
          <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-medium uppercase text-sky-300">
            {snapshot.enginePreference}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {canInspectMkv && onOpenMkvTracks && (
            <button
              type="button"
              onClick={onOpenMkvTracks}
              className="native-touch-target inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600/90 px-2.5 py-1 text-xs font-semibold text-white hover:bg-indigo-500"
            >
              {mkvInspecting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Languages className="h-3.5 w-3.5" />
              )}
              <span>Extract &amp; Translate</span>
              {!mkvInspecting && mkvTrackCount > 0 && (
                <span className="rounded-full bg-white/20 px-1.5 py-0.2 text-[10px] font-bold">
                  {mkvTrackCount}
                </span>
              )}
            </button>
          )}
          <button
            type="button"
            onClick={onEditCurrentCue}
            className="native-touch-target inline-flex items-center justify-center gap-1.5 rounded-lg bg-sky-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-sky-500"
          >
            <Edit3 className="h-3.5 w-3.5" />
            <span>Edit Current Cue</span>
          </button>
          <button
            type="button"
            onClick={onSwitchToStudio}
            className="native-touch-target inline-flex items-center justify-center gap-1.5 rounded-lg bg-white/10 px-2.5 py-1 text-xs font-medium text-white hover:bg-white/20"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>Studio Mode</span>
          </button>
          {supportsOrientationLock && (
            <button
              type="button"
              onClick={onToggleOrientation}
              aria-pressed={orientationMode === "landscape"}
              title={
                orientationMode === "landscape"
                  ? "Unlock screen rotation (Auto)"
                  : "Lock landscape orientation"
              }
              className={`native-touch-target inline-flex items-center justify-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                orientationMode === "landscape"
                  ? "bg-sky-500/30 text-sky-200 ring-1 ring-sky-400/50"
                  : "bg-white/10 text-white hover:bg-white/20"
              }`}
            >
              <Smartphone className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">
                {orientationMode === "landscape" ? "Landscape" : "Rotate"}
              </span>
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
              className={`native-touch-target inline-flex items-center justify-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium ${
                isFullscreen
                  ? "bg-sky-600 text-white hover:bg-sky-500"
                  : "bg-white/10 text-white hover:bg-white/20"
              }`}
            >
              {isFullscreen ? (
                <Minimize2 className="h-3.5 w-3.5" />
              ) : (
                <Maximize2 className="h-3.5 w-3.5" />
              )}
              <span className="hidden sm:inline">
                {isFullscreen ? "Exit Fullscreen" : "Fullscreen"}
              </span>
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
          onOpenVideoFile={onOpenVideoFile}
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
          onChangeShellMode={(mode) => {
            if (mode === "studio") onSwitchToStudio();
          }}
          onToggleFullscreen={onToggleFullscreen}
          onToggleOrientation={onToggleOrientation}
          onStreamPopoverChange={onStreamPopoverChange}
          onHudInteractionChange={onHudInteractionChange}
        />
      </div>
    </div>
  );
}
