import { useState } from "react";
import { formatVttTimestamp } from "@subtitle-studio/core/subtitles";
import {
  ChevronLeft,
  ChevronRight,
  Cpu,
  Film,
  Globe,
  Languages,
  Loader2,
  MonitorPlay,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Subtitles,
  Volume2,
  VolumeX,
} from "lucide-react";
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
  onChangeShellMode: (mode: "watch" | "studio") => void;
  onStreamPopoverChange?: (open: boolean) => void;
}

const ENGINE_LABELS: Record<VideoEnginePreference, string> = {
  auto: "Engine: Auto",
  gstreamer: "GStreamer",
  mpv: "mpv",
  media3: "Media3",
  libvlc: "LibVLC (MKV/ASS)",
};

export function TransportBar({
  snapshot,
  shellMode,
  loopActiveCue,
  overlayMode,
  compact = false,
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
  onChangeShellMode,
  onStreamPopoverChange,
}: TransportBarProps) {
  const [streamOpen, setStreamOpen] = useState(false);
  const [streamUrlInput, setStreamUrlInput] = useState("");

  const hasSource = Boolean(snapshot.source);
  const isPlaying = snapshot.status === "playing";
  const maxDuration = Math.max(snapshot.durationMs, snapshot.currentTimeMs, 1);

  const toggleStreamPopover = (next: boolean) => {
    setStreamOpen(next);
    onStreamPopoverChange?.(next);
  };

  const handleLoadStream = () => {
    const trimmed = streamUrlInput.trim();
    if (!trimmed) return;
    onOpenStreamUrl(trimmed);
    setStreamUrlInput("");
    toggleStreamPopover(false);
  };

  return (
    <div
      data-air-video-controls="true"
      className={`space-y-2 ${
        compact
          ? "border-t border-slate-200 bg-white/95 px-3 py-2.5 dark:border-slate-800 dark:bg-[#131C31]/95"
          : "rounded-xl bg-slate-950/85 px-3.5 py-2.5 text-slate-100 backdrop-blur-md"
      }`}
    >
      {/* Timeline Scrubber */}
      <div className="flex items-center gap-2.5">
        <span
          className={`w-20 shrink-0 font-mono text-[11px] ${
            compact ? "text-slate-600 dark:text-slate-300" : "text-slate-200"
          }`}
        >
          {formatVttTimestamp(snapshot.currentTimeMs)}
        </span>
        <input
          type="range"
          aria-label="Video playback timeline"
          min={0}
          max={maxDuration}
          step={50}
          disabled={!hasSource}
          value={Math.min(snapshot.currentTimeMs, maxDuration)}
          onChange={(e) => onSeek(Number(e.target.value))}
          className="h-1.5 flex-1 cursor-pointer accent-sky-500 disabled:cursor-not-allowed disabled:opacity-40"
        />
        <span
          className={`w-20 shrink-0 text-right font-mono text-[11px] ${
            compact ? "text-slate-500 dark:text-slate-400" : "text-slate-300"
          }`}
        >
          {formatVttTimestamp(snapshot.durationMs)}
        </span>
      </div>

      {/* Primary Controls Row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {/* Playback & Stepping */}
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            disabled={!hasSource}
            onClick={onTogglePlayPause}
            aria-label={isPlaying ? "Pause video" : "Play video"}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-sky-600 text-white transition hover:bg-sky-500 disabled:opacity-40"
          >
            {isPlaying ? (
              <Pause className="h-4 w-4" />
            ) : (
              <Play className="h-4 w-4" />
            )}
          </button>

          <button
            type="button"
            disabled={!hasSource}
            onClick={() => onStepBy(-5000)}
            title="Back 5s (Left Arrow)"
            className={`inline-flex items-center gap-0.5 rounded-lg px-2 py-1 text-[11px] font-medium disabled:opacity-40 ${
              compact
                ? "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-[#090D16] dark:text-slate-200 dark:hover:bg-slate-800"
                : "bg-white/10 text-white hover:bg-white/20"
            }`}
          >
            <RotateCcw className="h-3 w-3" />
            5s
          </button>

          <button
            type="button"
            disabled={!hasSource}
            onClick={() => onStepBy(-500)}
            title="Back 0.5s (Shift+Left)"
            className={`inline-flex items-center rounded-lg px-1.5 py-1 text-[11px] font-medium disabled:opacity-40 ${
              compact
                ? "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-[#090D16] dark:text-slate-200 dark:hover:bg-slate-800"
                : "bg-white/10 text-white hover:bg-white/20"
            }`}
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            0.5s
          </button>

          <button
            type="button"
            disabled={!hasSource}
            onClick={() => onStepBy(500)}
            title="Forward 0.5s (Shift+Right)"
            className={`inline-flex items-center rounded-lg px-1.5 py-1 text-[11px] font-medium disabled:opacity-40 ${
              compact
                ? "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-[#090D16] dark:text-slate-200 dark:hover:bg-slate-800"
                : "bg-white/10 text-white hover:bg-white/20"
            }`}
          >
            0.5s
            <ChevronRight className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            disabled={!hasSource}
            onClick={() => onStepBy(5000)}
            title="Forward 5s (Right Arrow)"
            className={`inline-flex items-center gap-0.5 rounded-lg px-2 py-1 text-[11px] font-medium disabled:opacity-40 ${
              compact
                ? "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-[#090D16] dark:text-slate-200 dark:hover:bg-slate-800"
                : "bg-white/10 text-white hover:bg-white/20"
            }`}
          >
            5s
            <RotateCw className="h-3 w-3" />
          </button>

          <button
            type="button"
            onClick={onToggleLoopActiveCue}
            aria-pressed={loopActiveCue}
            title="Loop active cue (L)"
            className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition ${
              loopActiveCue
                ? "bg-amber-500/20 text-amber-600 ring-1 ring-amber-500/50 dark:text-amber-300"
                : compact
                  ? "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-[#090D16] dark:text-slate-300 dark:hover:bg-slate-800"
                  : "bg-white/10 text-slate-200 hover:bg-white/20"
            }`}
          >
            <Repeat className="h-3 w-3" />
            Loop
          </button>
        </div>

        {/* Volume + Open Video + Stream URL */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={snapshot.muted ? "Unmute" : "Mute"}
            className={`inline-flex h-7 w-7 items-center justify-center rounded-lg ${
              compact
                ? "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-[#090D16] dark:text-slate-200"
                : "bg-white/10 text-white hover:bg-white/20"
            }`}
          >
            {snapshot.muted || snapshot.volume === 0 ? (
              <VolumeX className="h-3.5 w-3.5" />
            ) : (
              <Volume2 className="h-3.5 w-3.5" />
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
            className="w-16 cursor-pointer accent-sky-500"
          />

          <button
            type="button"
            onClick={onOpenVideoFile}
            className="inline-flex items-center gap-1 rounded-lg bg-sky-600/90 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-sky-500"
          >
            <Film className="h-3 w-3" />
            Open Video
          </button>

          <button
            type="button"
            onClick={() => toggleStreamPopover(!streamOpen)}
            aria-expanded={streamOpen}
            title="Open HTTP/HTTPS stream URL"
            className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium ${
              compact
                ? "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-[#090D16] dark:text-slate-200"
                : "bg-white/10 text-white hover:bg-white/20"
            }`}
          >
            <Globe className="h-3 w-3" />
            URL
          </button>

          <button
            type="button"
            onClick={() =>
              onChangeShellMode(shellMode === "watch" ? "studio" : "watch")
            }
            title="Toggle Watch / Studio Mode (E)"
            className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium ${
              compact
                ? "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-[#090D16] dark:text-slate-200"
                : "bg-white/10 text-white hover:bg-white/20"
            }`}
          >
            {shellMode === "watch" ? (
              <>
                <SlidersHorizontal className="h-3 w-3" />
                Studio
              </>
            ) : (
              <>
                <MonitorPlay className="h-3 w-3" />
                Watch
              </>
            )}
          </button>
        </div>
      </div>

      {/* Stream URL Inline Popover */}
      {streamOpen && (
        <div className="flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-slate-900/95 p-2">
          <input
            type="url"
            value={streamUrlInput}
            onChange={(e) => setStreamUrlInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") handleLoadStream();
              if (e.key === "Escape") toggleStreamPopover(false);
            }}
            placeholder="https://example.com/sample.mp4 or .m3u8"
            className="flex-1 rounded-md border border-slate-700 bg-[#090D16] px-2.5 py-1 text-xs text-white outline-none focus:border-sky-500"
          />
          <button
            type="button"
            onClick={handleLoadStream}
            className="rounded-md bg-sky-600 px-3 py-1 text-xs font-semibold text-white hover:bg-sky-500"
          >
            Load
          </button>
        </div>
      )}

      {/* Secondary Row: Studio Overlay Mode + Tracks + Engine */}
      <div className="flex flex-wrap items-center gap-2 text-[11px]">
        <label className="inline-flex items-center gap-1">
          <Subtitles className="h-3.5 w-3.5 text-sky-500" />
          <select
            aria-label="Studio subtitle overlay mode"
            value={overlayMode}
            onChange={(e) =>
              onChangeOverlayMode(e.target.value as SubtitleOverlayMode)
            }
            className={`rounded-md border px-1.5 py-0.5 text-[11px] ${
              compact
                ? "border-slate-300 bg-slate-50 text-slate-800 dark:border-slate-700 dark:bg-[#090D16] dark:text-slate-100"
                : "border-slate-700 bg-slate-900 text-slate-100"
            }`}
          >
            <option value="bilingual">Overlay: Bilingual</option>
            <option value="target">Overlay: Target</option>
            <option value="source">Overlay: Source</option>
            <option value="off">Overlay: Off</option>
          </select>
        </label>

        {snapshot.audioTracks.length > 0 && (
          <select
            aria-label="Audio track"
            value={snapshot.activeAudioTrackId ?? ""}
            onChange={(e) => onSelectAudioTrack(e.target.value || null)}
            className={`max-w-44 truncate rounded-md border px-1.5 py-0.5 text-[11px] ${
              compact
                ? "border-slate-300 bg-slate-50 text-slate-800 dark:border-slate-700 dark:bg-[#090D16] dark:text-slate-100"
                : "border-slate-700 bg-slate-900 text-slate-100"
            }`}
          >
            {snapshot.audioTracks.map((track) => (
              <option key={track.id} value={track.id}>
                {track.label}
              </option>
            ))}
          </select>
        )}

        {snapshot.subtitleTracks.length > 0 && (
          <select
            aria-label="Embedded video subtitle track"
            value={snapshot.activeSubtitleTrackId ?? ""}
            onChange={(e) => onSelectSubtitleTrack(e.target.value || null)}
            className={`max-w-44 truncate rounded-md border px-1.5 py-0.5 text-[11px] ${
              compact
                ? "border-slate-300 bg-slate-50 text-slate-800 dark:border-slate-700 dark:bg-[#090D16] dark:text-slate-100"
                : "border-slate-700 bg-slate-900 text-slate-100"
            }`}
          >
            <option value="">Embedded Sub: Off</option>
            {snapshot.subtitleTracks.map((track) => (
              <option key={track.id} value={track.id}>
                {track.label}
              </option>
            ))}
          </select>
        )}

        {canInspectMkv && onOpenMkvTracks && (
          <button
            type="button"
            onClick={onOpenMkvTracks}
            title="Inspect & extract embedded MKV subtitle tracks"
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium transition ${
              compact
                ? "border-indigo-500/40 bg-indigo-500/10 text-indigo-700 hover:bg-indigo-500/20 dark:text-indigo-300"
                : "border-indigo-400/40 bg-indigo-500/20 text-indigo-100 hover:bg-indigo-500/35"
            }`}
          >
            {mkvInspecting ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <Languages className="h-3 w-3" />
            )}
            <span>MKV Tracks</span>
            {!mkvInspecting && mkvTrackCount > 0 && (
              <span className="rounded-full bg-indigo-500/25 px-1.5 text-[10px] font-semibold">
                {mkvTrackCount}
              </span>
            )}
          </button>
        )}

        {snapshot.capabilities.availableEngines.length > 1 && (
          <label className="inline-flex items-center gap-1">
            <Cpu className="h-3.5 w-3.5 text-indigo-400" />
            <select
              aria-label="Video playback engine"
              value={snapshot.enginePreference}
              onChange={(e) =>
                onChangeEngine(e.target.value as VideoEnginePreference)
              }
              className={`rounded-md border px-1.5 py-0.5 text-[11px] ${
                compact
                  ? "border-slate-300 bg-slate-50 text-slate-800 dark:border-slate-700 dark:bg-[#090D16] dark:text-slate-100"
                  : "border-slate-700 bg-slate-900 text-slate-100"
              }`}
            >
              {snapshot.capabilities.availableEngines.map((eng) => (
                <option key={eng} value={eng}>
                  {ENGINE_LABELS[eng]}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
    </div>
  );
}
