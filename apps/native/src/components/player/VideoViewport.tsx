import { useEffect, useRef, useState } from "react";
import type {
  BilingualLineOrder,
  SubtitleCue,
} from "@subtitle-studio/core/subtitles";
import { AlertCircle, Film, Loader2 } from "lucide-react";
import type {
  PlayerAdapter,
  PlayerSnapshot,
  VideoEnginePreference,
} from "../../lib/native/playerAdapter";
import { LiveCueOverlay, type SubtitleOverlayMode } from "./LiveCueOverlay";
import { TransportBar } from "./TransportBar";
import { WatchOverlay } from "./WatchOverlay";

export interface VideoViewportProps {
  adapter: PlayerAdapter;
  snapshot: PlayerSnapshot;
  shellMode: "watch" | "studio";
  activeCues: SubtitleCue[];
  loopActiveCue: boolean;
  overlayMode: SubtitleOverlayMode;
  bilingualOrder?: BilingualLineOrder;
  canInspectMkv?: boolean;
  mkvTrackCount?: number;
  mkvInspecting?: boolean;
  onOpenMkvTracks?: () => void;
  onOpenVideoFile: () => void;
  onOpenStreamUrl: (url: string) => void;
  onToggleLoopActiveCue: () => void;
  onChangeOverlayMode: (mode: SubtitleOverlayMode) => void;
  onChangeEngine: (engine: VideoEnginePreference) => void;
  onChangeShellMode: (mode: "watch" | "studio") => void;
  onEditCurrentCue: () => void;
}

export function VideoViewport({
  adapter,
  snapshot,
  shellMode,
  activeCues,
  loopActiveCue,
  overlayMode,
  bilingualOrder = "target-top",
  canInspectMkv = false,
  mkvTrackCount = 0,
  mkvInspecting = false,
  onOpenMkvTracks,
  onOpenVideoFile,
  onOpenStreamUrl,
  onToggleLoopActiveCue,
  onChangeOverlayMode,
  onChangeEngine,
  onChangeShellMode,
  onEditCurrentCue,
}: VideoViewportProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const controlsOverlayRef = useRef<HTMLDivElement | null>(null);
  const dockedBarRef = useRef<HTMLDivElement | null>(null);

  const [hudVisible, setHudVisible] = useState(true);
  const [streamPopoverOpen, setStreamPopoverOpen] = useState(false);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Attach persistent <video> element once and keep it mounted across Watch/Studio switches
  useEffect(() => {
    const videoEl = videoRef.current;
    const regions: Element[] = [];
    if (controlsOverlayRef.current) regions.push(controlsOverlayRef.current);
    if (dockedBarRef.current) regions.push(dockedBarRef.current);

    adapter.attachElement(videoEl, regions);
    return () => {
      adapter.attachElement(null);
    };
  }, [adapter]);

  // Refresh native surface geometry whenever shellMode or container size changes
  useEffect(() => {
    const regions: Element[] = [];
    if (controlsOverlayRef.current) regions.push(controlsOverlayRef.current);
    if (dockedBarRef.current) regions.push(dockedBarRef.current);
    adapter.registerControlRegions(regions);

    const frame = requestAnimationFrame(() => {
      adapter.refreshLayout();
    });
    return () => cancelAnimationFrame(frame);
  }, [adapter, shellMode]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      adapter.refreshLayout();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [adapter]);

  // Auto-hide Watch HUD during active playback after 3s of pointer inactivity
  const bumpHudVisibility = () => {
    setHudVisible(true);
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    if (
      shellMode === "watch" &&
      snapshot.status === "playing" &&
      !streamPopoverOpen
    ) {
      hideTimerRef.current = setTimeout(() => {
        setHudVisible(false);
      }, 3000);
    }
  };

  useEffect(() => {
    return () => {
      if (hideTimerRef.current) {
        clearTimeout(hideTimerRef.current);
      }
    };
  }, []);

  const effectiveWatchHudVisible =
    shellMode === "watch" &&
    (hudVisible || snapshot.status !== "playing" || streamPopoverOpen);

  const isWatch = shellMode === "watch";

  return (
    <section
      className={`overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-[#131C31] ${
        isWatch ? "flex flex-1 flex-col" : "sticky top-16 z-10 lg:static"
      }`}
    >
      {/* Persistent Video Aperture Stage */}
      <div
        ref={stageRef}
        onPointerMove={isWatch ? bumpHudVisibility : undefined}
        onClick={
          isWatch
            ? () => {
                bumpHudVisibility();
              }
            : undefined
        }
        className={`native-video-aperture relative w-full bg-black ${
          isWatch
            ? "min-h-[360px] flex-1 sm:min-h-[520px] lg:min-h-[620px]"
            : "aspect-video"
        }`}
      >
        {/* ONE persistent <video> element — never unmounts on Watch/Studio toggle */}
        <video
          ref={videoRef}
          playsInline
          className="h-full w-full object-contain"
        />

        {/* Idle / Empty State */}
        {!snapshot.source && (
          <div
            data-air-video-controls="true"
            className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-gradient-to-br from-slate-900 via-[#0E172A] to-[#090D16] p-4 text-center text-white"
          >
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-sky-500/30 bg-sky-500/10">
              <Film className="h-6 w-6 text-sky-400" />
            </div>
            <div>
              <p className="text-sm font-semibold text-white">
                Open a Local Video or Stream
              </p>
              <p className="mt-0.5 text-xs text-slate-400">
                MKV, MP4, WebM, MOV • Native GStreamer / mpv / Media3 / LibVLC
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenVideoFile}
              className="rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-500"
            >
              Open Video File
            </button>
          </div>
        )}

        {/* Loading Spinner */}
        {snapshot.status === "loading" && (
          <div
            data-air-video-controls="true"
            className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-black/40"
          >
            <div className="inline-flex items-center gap-2 rounded-xl bg-slate-950/90 px-3.5 py-2 text-xs font-medium text-white">
              <Loader2 className="h-4 w-4 animate-spin text-sky-400" />
              Opening video…
            </div>
          </div>
        )}

        {/* Error Banner */}
        {snapshot.error && (
          <div
            data-air-video-controls="true"
            role="alert"
            className="absolute left-3 right-3 top-3 z-30 flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-950/90 px-3 py-2 text-xs text-rose-100"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            <span>{snapshot.error}</span>
          </div>
        )}

        {/* Live Editable Studio Subtitle Overlay */}
        <div
          className={`pointer-events-none absolute inset-x-0 z-10 ${
            isWatch && effectiveWatchHudVisible
              ? "bottom-24 sm:bottom-28"
              : "bottom-2"
          } transition-all duration-200`}
        >
          <LiveCueOverlay
            activeCues={activeCues}
            overlayMode={overlayMode}
            bilingualOrder={bilingualOrder}
            compact={!isWatch}
          />
        </div>

        {/* Watch Mode Floating HUD Container */}
        <div ref={controlsOverlayRef} data-air-video-controls="true">
          {isWatch && (
            <WatchOverlay
              visible={effectiveWatchHudVisible}
              snapshot={snapshot}
              loopActiveCue={loopActiveCue}
              overlayMode={overlayMode}
              canInspectMkv={canInspectMkv}
              mkvTrackCount={mkvTrackCount}
              mkvInspecting={mkvInspecting}
              onOpenMkvTracks={onOpenMkvTracks}
              onOpenVideoFile={onOpenVideoFile}
              onOpenStreamUrl={onOpenStreamUrl}
              onTogglePlayPause={() => void adapter.togglePlayPause()}
              onStepBy={(delta) => void adapter.stepBy(delta)}
              onSeek={(ms) => void adapter.seek(ms)}
              onSetVolume={(v) => void adapter.setVolume(v)}
              onToggleMute={() => void adapter.setMuted(!snapshot.muted)}
              onToggleLoopActiveCue={onToggleLoopActiveCue}
              onChangeOverlayMode={onChangeOverlayMode}
              onSelectAudioTrack={(id) => void adapter.selectAudioTrack(id)}
              onSelectSubtitleTrack={(id) =>
                void adapter.selectSubtitleTrack(id)
              }
              onChangeEngine={onChangeEngine}
              onSwitchToStudio={() => onChangeShellMode("studio")}
              onEditCurrentCue={onEditCurrentCue}
              onStreamPopoverChange={setStreamPopoverOpen}
            />
          )}
        </div>
      </div>

      {/* Studio Mode Docked Transport Bar */}
      <div ref={dockedBarRef} data-air-video-controls="true">
        {!isWatch && (
          <TransportBar
            snapshot={snapshot}
            shellMode="studio"
            loopActiveCue={loopActiveCue}
            overlayMode={overlayMode}
            compact
            canInspectMkv={canInspectMkv}
            mkvTrackCount={mkvTrackCount}
            mkvInspecting={mkvInspecting}
            onOpenMkvTracks={onOpenMkvTracks}
            onOpenVideoFile={onOpenVideoFile}
            onOpenStreamUrl={onOpenStreamUrl}
            onTogglePlayPause={() => void adapter.togglePlayPause()}
            onStepBy={(delta) => void adapter.stepBy(delta)}
            onSeek={(ms) => void adapter.seek(ms)}
            onSetVolume={(v) => void adapter.setVolume(v)}
            onToggleMute={() => void adapter.setMuted(!snapshot.muted)}
            onToggleLoopActiveCue={onToggleLoopActiveCue}
            onChangeOverlayMode={onChangeOverlayMode}
            onSelectAudioTrack={(id) => void adapter.selectAudioTrack(id)}
            onSelectSubtitleTrack={(id) => void adapter.selectSubtitleTrack(id)}
            onChangeEngine={onChangeEngine}
            onChangeShellMode={onChangeShellMode}
          />
        )}
      </div>
    </section>
  );
}
