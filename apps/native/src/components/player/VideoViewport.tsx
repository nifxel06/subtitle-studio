import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type {
  BilingualLineOrder,
  SubtitleCue,
} from "@subtitle-studio/core/subtitles";
import {
  AlertCircle,
  Film,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Volume2,
} from "lucide-react";
import type { OrientationMode } from "../../lib/native/displayControl";
import type { StudioSplitPreset } from "../../lib/native/nativeProfileAdapter";
import type {
  PlayerAdapter,
  PlayerSnapshot,
  VideoEnginePreference,
} from "../../lib/native/playerAdapter";
import { LiveCueOverlay, type SubtitleOverlayMode } from "./LiveCueOverlay";
import { TransportBar } from "./TransportBar";
import {
  WatchGestureTapMachine,
  classifyTapZone,
  computeSwipeVolume,
  isInteractiveGestureTarget,
  shouldEngageVolumeSwipe,
  type SwipeSession,
} from "./watchGestures";
import { WatchOverlay } from "./WatchOverlay";

export interface VideoViewportProps {
  adapter: PlayerAdapter;
  snapshot: PlayerSnapshot;
  shellMode: "watch" | "studio";
  isFullscreen: boolean;
  supportsFullscreen: boolean;
  supportsOrientationLock: boolean;
  orientationMode: OrientationMode;
  studioSplitPreset: StudioSplitPreset;
  studioVideoCollapsed: boolean;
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
  onToggleFullscreen: () => void;
  onToggleOrientation: () => void;
  onChangeStudioSplitPreset: (preset: StudioSplitPreset) => void;
  onToggleStudioVideoCollapsed: () => void;
}

interface GestureFeedback {
  kind: "seek-back" | "seek-forward" | "play" | "pause" | "volume";
  label: string;
  position: "left" | "center" | "right";
}

const HUD_AUTO_HIDE_MS = 3500;
const LAYOUT_SETTLE_DELAY_MS = 150;

export function VideoViewport({
  adapter,
  snapshot,
  shellMode,
  isFullscreen,
  supportsFullscreen,
  supportsOrientationLock,
  orientationMode,
  studioSplitPreset,
  studioVideoCollapsed,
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
  onToggleFullscreen,
  onToggleOrientation,
  onChangeStudioSplitPreset,
  onToggleStudioVideoCollapsed,
}: VideoViewportProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const controlsOverlayRef = useRef<HTMLDivElement | null>(null);
  const dockedBarRef = useRef<HTMLDivElement | null>(null);

  const [hudVisible, setHudVisible] = useState(true);
  const [streamPopoverOpen, setStreamPopoverOpen] = useState(false);
  const [gestureFeedback, setGestureFeedback] =
    useState<GestureFeedback | null>(null);

  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const singleTapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const layoutSettleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const tapMachineRef = useRef<WatchGestureTapMachine>(
    new WatchGestureTapMachine()
  );
  const swipeRef = useRef<SwipeSession | null>(null);

  const isWatch = shellMode === "watch";
  const isImmersiveWatch = isWatch || isFullscreen;

  const scheduleLayoutRefresh = useCallback(() => {
    requestAnimationFrame(() => {
      adapter.refreshLayout();
    });
    if (layoutSettleTimerRef.current) {
      clearTimeout(layoutSettleTimerRef.current);
    }
    layoutSettleTimerRef.current = setTimeout(() => {
      layoutSettleTimerRef.current = null;
      adapter.refreshLayout();
    }, LAYOUT_SETTLE_DELAY_MS);
  }, [adapter]);

  // Attach persistent <video> element once and keep it mounted across Watch/Studio/Fullscreen transitions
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

  // Refresh native surface geometry whenever layout, fullscreen, orientation, or split preset changes
  useEffect(() => {
    const regions: Element[] = [];
    if (controlsOverlayRef.current) regions.push(controlsOverlayRef.current);
    if (dockedBarRef.current) regions.push(dockedBarRef.current);
    adapter.registerControlRegions(regions);
    scheduleLayoutRefresh();
  }, [
    adapter,
    shellMode,
    isFullscreen,
    orientationMode,
    studioSplitPreset,
    studioVideoCollapsed,
    scheduleLayoutRefresh,
  ]);

  // Observe container resize AND window resize/orientationchange for post-insets native surface settle
  useEffect(() => {
    const el = stageRef.current;
    const observer =
      el && typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => {
            adapter.refreshLayout();
          })
        : null;
    if (observer && el) {
      observer.observe(el);
    }

    const handleWindowMetrics = () => {
      scheduleLayoutRefresh();
    };
    window.addEventListener("resize", handleWindowMetrics);
    window.addEventListener("orientationchange", handleWindowMetrics);

    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", handleWindowMetrics);
      window.removeEventListener("orientationchange", handleWindowMetrics);
    };
  }, [adapter, scheduleLayoutRefresh]);

  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const scheduleAutoHide = useCallback(() => {
    clearHideTimer();
    if (
      isImmersiveWatch &&
      snapshot.status === "playing" &&
      !streamPopoverOpen
    ) {
      hideTimerRef.current = setTimeout(() => {
        setHudVisible(false);
      }, HUD_AUTO_HIDE_MS);
    }
  }, [clearHideTimer, isImmersiveWatch, snapshot.status, streamPopoverOpen]);

  const bumpHudVisibility = useCallback(() => {
    setHudVisible(true);
    scheduleAutoHide();
  }, [scheduleAutoHide]);

  const showTransientFeedback = useCallback(
    (feedback: GestureFeedback, durationMs = 850) => {
      setGestureFeedback(feedback);
      if (feedbackTimerRef.current) {
        clearTimeout(feedbackTimerRef.current);
      }
      feedbackTimerRef.current = setTimeout(() => {
        feedbackTimerRef.current = null;
        setGestureFeedback(null);
      }, durationMs);
    },
    []
  );

  // Clean up all timers on unmount
  useEffect(() => {
    return () => {
      clearHideTimer();
      if (singleTapTimerRef.current) clearTimeout(singleTapTimerRef.current);
      if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
      if (layoutSettleTimerRef.current) {
        clearTimeout(layoutSettleTimerRef.current);
      }
    };
  }, [clearHideTimer]);

  // Reset tap machine when leaving Watch/Fullscreen mode
  useEffect(() => {
    if (!isImmersiveWatch) {
      tapMachineRef.current.reset();
      swipeRef.current = null;
    }
  }, [isImmersiveWatch]);

  const handleStagePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!isImmersiveWatch || !snapshot.source) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (isInteractiveGestureTarget(e.target)) return;

    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    const relX = e.clientX - rect.left;

    swipeRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startVolume: snapshot.muted ? 0 : snapshot.volume,
      containerHeight: rect.height,
      inRightHalf: relX >= rect.width / 2,
      engaged: false,
    };
  };

  const handleStagePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!isImmersiveWatch) return;

    const session = swipeRef.current;
    if (session && session.pointerId === e.pointerId) {
      if (
        !session.engaged &&
        shouldEngageVolumeSwipe(session, e.clientX, e.clientY)
      ) {
        session.engaged = true;
        tapMachineRef.current.reset();
        if (singleTapTimerRef.current) {
          clearTimeout(singleTapTimerRef.current);
          singleTapTimerRef.current = null;
        }
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // Ignore pointer capture errors on synthetic events
        }
      }

      if (session.engaged) {
        const deltaY = e.clientY - session.startY;
        const nextVol = computeSwipeVolume(
          session.startVolume,
          deltaY,
          session.containerHeight
        );
        if (snapshot.muted && nextVol > 0) {
          void adapter.setMuted(false);
        }
        void adapter.setVolume(nextVol);
        showTransientFeedback(
          {
            kind: "volume",
            label: `Volume ${Math.round(nextVol * 100)}%`,
            position: "right",
          },
          900
        );
        return;
      }
    }

    if (e.pointerType === "mouse") {
      bumpHudVisibility();
    }
  };

  const handleStagePointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const session = swipeRef.current;
    if (!session || session.pointerId !== e.pointerId) return;
    swipeRef.current = null;

    if (session.engaged) {
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore release errors
      }
      return;
    }

    if (!isImmersiveWatch || !snapshot.source) return;
    if (isInteractiveGestureTarget(e.target)) return;

    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    const relX = e.clientX - rect.left;
    const zone = classifyTapZone(relX, rect.width);
    const now = Date.now();
    const resolution = tapMachineRef.current.registerTap(zone, now);

    if (singleTapTimerRef.current) {
      clearTimeout(singleTapTimerRef.current);
      singleTapTimerRef.current = null;
    }

    if (resolution.type === "pending-single") {
      singleTapTimerRef.current = setTimeout(() => {
        singleTapTimerRef.current = null;
        if (!tapMachineRef.current.consumePendingSingleTap(now)) return;
        setHudVisible((prev) => {
          const next = !prev;
          if (next) {
            scheduleAutoHide();
          } else {
            clearHideTimer();
          }
          return next;
        });
      }, resolution.delayMs);
    } else if (resolution.type === "seek") {
      void adapter.stepBy(resolution.stepMs);
      const absSec = Math.round(Math.abs(resolution.totalMs) / 1000);
      showTransientFeedback(
        {
          kind: resolution.zone === "left" ? "seek-back" : "seek-forward",
          label:
            resolution.zone === "left" ? `« ${absSec}s` : `${absSec}s »`,
          position: resolution.zone,
        },
        850
      );
    } else if (resolution.type === "toggle-play") {
      const willPlay = snapshot.status !== "playing";
      void adapter.togglePlayPause();
      showTransientFeedback(
        {
          kind: willPlay ? "play" : "pause",
          label: willPlay ? "Play" : "Pause",
          position: "center",
        },
        750
      );
    }
  };

  const handleStagePointerCancel = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (swipeRef.current && swipeRef.current.pointerId === e.pointerId) {
      swipeRef.current = null;
    }
  };

  const effectiveWatchHudVisible =
    isImmersiveWatch &&
    (hudVisible || snapshot.status !== "playing" || streamPopoverOpen);

  return (
    <section
      className={
        isFullscreen
          ? "fixed inset-0 z-40 flex h-dvh w-dvw flex-col overflow-hidden bg-black"
          : `overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-[#131C31] ${
              isWatch ? "flex flex-1 flex-col" : "sticky top-16 z-10 lg:static"
            }`
      }
    >
      {/* Persistent Video Aperture Stage */}
      <div
        ref={stageRef}
        onPointerDown={handleStagePointerDown}
        onPointerMove={handleStagePointerMove}
        onPointerUp={handleStagePointerUp}
        onPointerCancel={handleStagePointerCancel}
        className={`native-video-aperture relative w-full bg-black ${
          isImmersiveWatch ? "native-gesture-layer" : ""
        } ${
          isFullscreen
            ? "min-h-0 flex-1"
            : isWatch
              ? "min-h-[360px] flex-1 sm:min-h-[520px] lg:min-h-[620px]"
              : studioVideoCollapsed
                ? "aspect-video max-lg:h-0 max-lg:overflow-hidden max-lg:aspect-auto"
                : "aspect-video"
        }`}
      >
        {/* ONE persistent <video> element — never unmounts on Watch/Studio/Fullscreen/Collapse */}
        <video
          ref={videoRef}
          playsInline
          className="h-full w-full object-contain"
        />

        {/* Idle / Empty State */}
        {!snapshot.source && (
          <div
            data-air-video-controls="true"
            data-gesture-ignore="true"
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

        {/* Transient Gesture Feedback Pill (Double-Tap Seek / Play-Pause / Volume Swipe) */}
        {gestureFeedback && (
          <div
            data-air-video-controls="true"
            role="status"
            aria-live="polite"
            className={`pointer-events-none absolute inset-y-0 z-30 flex items-center ${
              gestureFeedback.position === "left"
                ? "left-6 sm:left-12"
                : gestureFeedback.position === "right"
                  ? "right-6 sm:right-12"
                  : "inset-x-0 justify-center"
            }`}
          >
            <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-slate-950/85 px-4 py-2 text-sm font-semibold text-white shadow-xl backdrop-blur-md">
              {gestureFeedback.kind === "seek-back" && (
                <RotateCcw className="h-4 w-4 text-sky-400" />
              )}
              {gestureFeedback.kind === "seek-forward" && (
                <RotateCw className="h-4 w-4 text-sky-400" />
              )}
              {gestureFeedback.kind === "play" && (
                <Play className="h-4 w-4 text-sky-400" />
              )}
              {gestureFeedback.kind === "pause" && (
                <Pause className="h-4 w-4 text-sky-400" />
              )}
              {gestureFeedback.kind === "volume" && (
                <Volume2 className="h-4 w-4 text-sky-400" />
              )}
              <span>{gestureFeedback.label}</span>
            </div>
          </div>
        )}

        {/* Error Banner */}
        {snapshot.error && (
          <div
            data-air-video-controls="true"
            data-gesture-ignore="true"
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
            isImmersiveWatch && effectiveWatchHudVisible
              ? "bottom-28 sm:bottom-32"
              : isFullscreen
                ? "bottom-4 sm:bottom-6"
                : "bottom-2"
          } transition-all duration-200`}
        >
          <LiveCueOverlay
            activeCues={activeCues}
            overlayMode={overlayMode}
            bilingualOrder={bilingualOrder}
            compact={!isImmersiveWatch}
            fullscreen={isFullscreen}
          />
        </div>

        {/* Watch Mode / Fullscreen Floating HUD Container */}
        <div ref={controlsOverlayRef} data-air-video-controls="true">
          {isImmersiveWatch && (
            <WatchOverlay
              visible={effectiveWatchHudVisible}
              isFullscreen={isFullscreen}
              supportsFullscreen={supportsFullscreen}
              supportsOrientationLock={supportsOrientationLock}
              orientationMode={orientationMode}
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
              onToggleFullscreen={onToggleFullscreen}
              onToggleOrientation={onToggleOrientation}
              onStreamPopoverChange={setStreamPopoverOpen}
            />
          )}
        </div>
      </div>

      {/* Studio Mode Docked Transport Bar */}
      <div ref={dockedBarRef} data-air-video-controls="true">
        {!isImmersiveWatch && (
          <TransportBar
            snapshot={snapshot}
            shellMode="studio"
            loopActiveCue={loopActiveCue}
            overlayMode={overlayMode}
            compact
            isFullscreen={false}
            supportsFullscreen={supportsFullscreen}
            supportsOrientationLock={supportsOrientationLock}
            orientationMode={orientationMode}
            studioSplitPreset={studioSplitPreset}
            studioVideoCollapsed={studioVideoCollapsed}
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
            onToggleFullscreen={onToggleFullscreen}
            onToggleOrientation={onToggleOrientation}
            onChangeStudioSplitPreset={onChangeStudioSplitPreset}
            onToggleStudioVideoCollapsed={onToggleStudioVideoCollapsed}
          />
        )}
      </div>
    </section>
  );
}
