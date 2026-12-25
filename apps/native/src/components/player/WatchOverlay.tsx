import { Edit3, Film, Languages, Loader2, SlidersHorizontal } from "lucide-react";
import type {
  PlayerSnapshot,
  VideoEnginePreference,
} from "../../lib/native/playerAdapter";
import type { SubtitleOverlayMode } from "./LiveCueOverlay";
import { TransportBar } from "./TransportBar";

export interface WatchOverlayProps {
  visible: boolean;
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
  onStreamPopoverChange: (open: boolean) => void;
}

export function WatchOverlay({
  visible,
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
  onStreamPopoverChange,
}: WatchOverlayProps) {
  return (
    <div
      data-air-video-controls="true"
      className={`pointer-events-none absolute inset-0 z-20 flex flex-col justify-between p-3 transition-opacity duration-200 sm:p-4 ${
        visible ? "opacity-100" : "opacity-0"
      }`}
    >
      {/* Top Watch HUD Bar */}
      <div
        className={`flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-950/80 px-3 py-2 text-white backdrop-blur-md ${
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
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600/90 px-2.5 py-1 text-xs font-semibold text-white hover:bg-indigo-500"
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
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-sky-500"
          >
            <Edit3 className="h-3.5 w-3.5" />
            Edit Current Cue
          </button>
          <button
            type="button"
            onClick={onSwitchToStudio}
            className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-2.5 py-1 text-xs font-medium text-white hover:bg-white/20"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Studio Mode
          </button>
        </div>
      </div>

      {/* Bottom Transport HUD */}
      <div className={visible ? "pointer-events-auto" : "pointer-events-none"}>
        <TransportBar
          snapshot={snapshot}
          shellMode="watch"
          loopActiveCue={loopActiveCue}
          overlayMode={overlayMode}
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
          onStreamPopoverChange={onStreamPopoverChange}
        />
      </div>
    </div>
  );
}
