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
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Volume2,
} from "lucide-react";
import type { OrientationMode } from "../../lib/native/displayControl";
import type { StudioSplitPreset } from "../../lib/native/nativeProfileAdapter";
import type {
  PlayerAdapter,
  PlayerSnapshot,
  VideoEnginePreference,
} from "../../lib/native/playerAdapter";
import {
  computeEffectiveHudVisible,
  isImmersiveWatchUi,
  shouldAutoHideHud,
} from "./fullscreenHud";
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
  const subtitleOverlayRef = useRef<HTMLDivElement | null>(null);
  const controlsOverlayRef = useRef<HTMLDivElement | null>(null);
  const dockedBarRef = useRef<HTMLDivElement | null>(null);

  const [hudVisible, setHudVisible] = useState(true);
  const [streamPopoverOpen, setStreamPopoverOpen] = useState(false);
  const [hudInteracting, setHudInteracting] = useState(false);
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
  const isImmersiveWatch = isImmersiveWatchUi(isFullscreen, shellMode);

  const effectiveWatchHudVisible = computeEffectiveHudVisible({
    isFullscreen,
    shellMode,
    hudVisible,
    status: snapshot.status,
    streamPopoverOpen,
    hudInteracting,
  });

  const collectControlRegions = useCallback((): Element[] => {
    const regions: Element[] = [];
    if (subtitleOverlayRef.current) regions.push(subtitleOverlayRef.current);
    if (controlsOverlayRef.current) regions.push(controlsOverlayRef.current);
    if (dockedBarRef.current) regions.push(dockedBarRef.current);
    if (typeof document !== "undefined") {
      for (const dialog of document.querySelectorAll('[role="dialog"]')) {
        regions.push(dialog);
      }
    }
    return regions;
  }, []);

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
    adapter.attachElement(videoEl, collectControlRegions());
    return () => {
      adapter.attachElement(null);
    };
  }, [adapter, collectControlRegions]);

  // Re-register control regions & refresh native surface geometry on layout, fullscreen, or HUD transitions
  useEffect(() => {
    adapter.registerControlRegions(collectControlRegions());
    scheduleLayoutRefresh();
  }, [
    adapter,
    collectControlRegions,
    shellMode,
    isFullscreen,
    effectiveWatchHudVisible,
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

  // Guarantee controls are visible immediately on Fullscreen / Watch entry (zero-flash render-time adjustment)
  const [prevModeFlags, setPrevModeFlags] = useState({
    isFullscreen,
    isWatch,
  });
  if (
    prevModeFlags.isFullscreen !== isFullscreen ||
    prevModeFlags.isWatch !== isWatch
  ) {
    const enteredFullscreen = !prevModeFlags.isFullscreen && isFullscreen;
    const enteredWatch = !prevModeFlags.isWatch && isWatch;
    setPrevModeFlags({ isFullscreen, isWatch });
    if (enteredFullscreen || enteredWatch) {
      setHudVisible(true);
      setHudInteracting(false);
    } else if (!isFullscreen && !isWatch) {
      setHudInteracting(false);
    }
  }

  // Manage HUD auto-hide timer deterministically based on playback & interaction state
  useEffect(() => {
    clearHideTimer();
    const shouldHide = shouldAutoHideHud({
      isFullscreen,
      shellMode,
      hudVisible,
      status: snapshot.status,
      streamPopoverOpen,
      hudInteracting,
    });
    if (!shouldHide) return;

    hideTimerRef.current = setTimeout(() => {
      hideTimerRef.current = null;
      setHudVisible(false);
    }, HUD_AUTO_HIDE_MS);

    return () => {
      clearHideTimer();
    };
  }, [
    clearHideTimer,
    isFullscreen,
    shellMode,
    hudVisible,
    snapshot.status,
    streamPopoverOpen,
    hudInteracting,
  ]);

  const bumpHudVisibility = useCallback(() => {
    setHudVisible(true);
    clearHideTimer();
    if (
      shouldAutoHideHud({
        isFullscreen,
        shellMode,
        hudVisible: true,
        status: snapshot.status,
        streamPopoverOpen,
        hudInteracting,
      })
    ) {
      hideTimerRef.current = setTimeout(() => {
        hideTimerRef.current = null;
        setHudVisible(false);
      }, HUD_AUTO_HIDE_MS);
    }
  }, [
    clearHideTimer,
    isFullscreen,
    shellMode,
    snapshot.status,
    streamPopoverOpen,
    hudInteracting,
  ]);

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

  const handleGesturePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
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

  const handleGesturePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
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

  const handleGesturePointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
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
        setHudVisible((prev) => !prev);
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

  const handleGesturePointerCancel = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (swipeRef.current && swipeRef.current.pointerId === e.pointerId) {
      swipeRef.current = null;
    }
  };

  return (
    <section
      className={
        isFullscreen
          ? "native-video-fullscreen-shell fixed inset-0 z-40 flex h-dvh w-dvw flex-col overflow-hidden bg-black"
          : `overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-[#131C31] ${
              isWatch ? "flex flex-1 flex-col" : "sticky top-16 z-10 lg:static"
            }`
      }
    >
      {/* Persistent Video Aperture Stage */}
      <div
        ref={stageRef}
        className={`native-video-aperture relative w-full bg-black ${
          isFullscreen
            ? "min-h-0 flex-1"
            : isWatch
              ? "min-h-[360px] flex-1 sm:min-h-[520px] lg:min-h-[620px]"
              : studioVideoCollapsed
                ? "aspect-video max-lg:h-0 max-lg:overflow-hidden max-lg:aspect-auto"
                : "aspect-video"
        }`}
      >
        {/* Layer z-0: ONE persistent <video> element — never unmounts on Watch/Studio/Fullscreen/Collapse */}
        <video
          ref={videoRef}
          playsInline
          className="relative z-0 h-full w-full object-contain"
        />

        {/* Layer z-10: Dedicated Watch/Fullscreen touch & pointer gesture capture layer */}
        {isImmersiveWatch && snapshot.source && (
          <div
            aria-hidden="true"
            onPointerDown={handleGesturePointerDown}
            onPointerMove={handleGesturePointerMove}
            onPointerUp={handleGesturePointerUp}
            onPointerCancel={handleGesturePointerCancel}
            className="native-gesture-layer absolute inset-0 z-10"
          />
        )}

        {/* Idle / Empty State */}
        {!snapshot.source && (
          <div
            data-air-video-controls=""
            data-gesture-ignore="true"
            className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-gradient-to-br from-slate-900 via-[#0E172A] to-[#090D16] p-4 text-center text-white"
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
            data-air-video-controls=""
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
            data-air-video-controls=""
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
            data-air-video-controls=""
            data-gesture-ignore="true"
            role="alert"
            className="absolute left-3 right-3 top-3 z-30 flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-950/90 px-3 py-2 text-xs text-rose-100"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            <span>{snapshot.error}</span>
          </div>
        )}

        {/* Layer z-20: Live Editable Studio Subtitle Overlay */}
        <div
          ref={subtitleOverlayRef}
          data-air-video-controls=""
          className={`pointer-events-none absolute inset-x-0 z-20 ${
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

        {/* Layer z-30: Watch Mode / Fullscreen Floating HUD Container (strictly absolute inset-0) */}
        <div
          ref={controlsOverlayRef}
          data-air-video-controls=""
          className="pointer-events-none absolute inset-0 z-30"
        >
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
              onHudInteractionChange={setHudInteracting}
            />
          )}

          {/* Subtle fallback corner controls when HUD auto-hides in fullscreen */}
          {isFullscreen && !effectiveWatchHudVisible && (
            <div
              data-air-video-controls=""
              data-gesture-ignore="true"
              className="safe-area-hud pointer-events-none absolute inset-0 z-30 flex items-start justify-end"
            >
              <div className="pointer-events-auto flex items-center gap-1.5 opacity-45 transition-opacity hover:opacity-100 focus-within:opacity-100">
                <button
                  type="button"
                  onClick={bumpHudVisibility}
                  aria-label="Show player controls"
                  className="native-touch-target inline-flex items-center gap-1 rounded-lg bg-slate-950/75 px-2.5 py-1.5 text-[11px] font-medium text-white backdrop-blur-md hover:bg-slate-900"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  <span>Controls</span>
                </button>
                <button
                  type="button"
                  onClick={onToggleFullscreen}
                  aria-label="Exit fullscreen"
                  className="native-touch-target inline-flex items-center justify-center rounded-lg bg-slate-950/75 p-1.5 text-white backdrop-blur-md hover:bg-slate-900"
                >
                  <Minimize2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Studio Mode Docked Transport Bar */}
      <div ref={dockedBarRef} data-air-video-controls="">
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
