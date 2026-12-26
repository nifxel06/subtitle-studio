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
  Sun,
  Volume2,
  VolumeX,
} from "lucide-react";
import {
  getNativeScreenBrightness,
  setNativeScreenBrightness,
  type OrientationMode,
} from "../../lib/native/displayControl";
import type { StudioSplitPreset } from "../../lib/native/nativeProfileAdapter";
import type {
  PlayerAdapter,
  PlayerSnapshot,
  VideoEnginePreference,
} from "../../lib/native/playerAdapter";
import {
  DEFAULT_SUBTITLE_STYLE,
  type SubtitleStyleSettings,
} from "../../lib/native/subtitleStyle";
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
  classifyVerticalSwipeKind,
  computeSwipeLevel,
  isInteractiveGestureTarget,
  shouldEngageVerticalSwipe,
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
  subtitleStyle?: SubtitleStyleSettings;
  subtitleStyleOpen?: boolean;
  bilingualOrder?: BilingualLineOrder;
  canInspectMkv?: boolean;
  mkvTrackCount?: number;
  mkvInspecting?: boolean;
  onOpenMkvTracks?: () => void;
  onOpenSubtitleStyle?: () => void;
  onOpenVideoFile: () => void;
  onOpenStreamUrl: (url: string) => void;
  onToggleLoopActiveCue: () => void;
  onChangeOverlayMode: (mode: SubtitleOverlayMode) => void;
  onSelectSubtitleTrack?: (trackId: string | null) => void;
  onChangeEngine: (engine: VideoEnginePreference) => void;
  onChangeShellMode: (mode: "watch" | "studio") => void;
  onEditCurrentCue: () => void;
  onToggleFullscreen: () => void;
  onToggleOrientation: () => void;
  onChangeStudioSplitPreset: (preset: StudioSplitPreset) => void;
  onToggleStudioVideoCollapsed: () => void;
  externalOverlayOpen?: boolean;
}

interface GestureFeedback {
  kind:
    | "seek-back"
    | "seek-forward"
    | "play"
    | "pause"
    | "volume"
    | "brightness";
  label: string;
  position: "left" | "center" | "right";
  level?: number;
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
  subtitleStyle = DEFAULT_SUBTITLE_STYLE,
  subtitleStyleOpen = false,
  bilingualOrder,
  canInspectMkv = false,
  mkvTrackCount = 0,
  mkvInspecting = false,
  onOpenMkvTracks,
  onOpenSubtitleStyle,
  onOpenVideoFile,
  onOpenStreamUrl,
  onToggleLoopActiveCue,
  onChangeOverlayMode,
  onSelectSubtitleTrack,
  onChangeEngine,
  onChangeShellMode,
  onEditCurrentCue,
  onToggleFullscreen,
  onToggleOrientation,
  onChangeStudioSplitPreset,
  onToggleStudioVideoCollapsed,
  externalOverlayOpen = false,
}: VideoViewportProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const subtitleOverlayRef = useRef<HTMLDivElement | null>(null);
  const controlsOverlayRef = useRef<HTMLDivElement | null>(null);
  const dockedBarRef = useRef<HTMLDivElement | null>(null);

  const [hudVisible, setHudVisible] = useState(true);
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [hudInteracting, setHudInteracting] = useState(false);
  const [brightness, setBrightness] = useState(1);
  const [nativeBrightnessApplied, setNativeBrightnessApplied] = useState(false);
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
  const anyOverlayPopoverOpen = popoverOpen || subtitleStyleOpen;

  const effectiveWatchHudVisible = computeEffectiveHudVisible({
    isFullscreen,
    shellMode,
    hudVisible,
    status: snapshot.status,
    streamPopoverOpen: anyOverlayPopoverOpen,
    hudInteracting,
  });

  const collectControlRegions = useCallback((): Element[] => {
    const regions: Element[] = [];
    if (subtitleOverlayRef.current) regions.push(subtitleOverlayRef.current);
    if (controlsOverlayRef.current) regions.push(controlsOverlayRef.current);
    if (dockedBarRef.current) regions.push(dockedBarRef.current);
    if (typeof document !== "undefined") {
      for (const el of document.querySelectorAll(
        '[role="dialog"], [data-air-video-popover="true"]'
      )) {
        regions.push(el);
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
    popoverOpen,
    subtitleStyleOpen,
    subtitleStyle,
    activeCues.length,
    externalOverlayOpen,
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
      streamPopoverOpen: anyOverlayPopoverOpen,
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
    anyOverlayPopoverOpen,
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
        streamPopoverOpen: anyOverlayPopoverOpen,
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
    anyOverlayPopoverOpen,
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

  // Read initial Android/native screen brightness once so the first left-side swipe starts seamlessly
  useEffect(() => {
    let cancelled = false;
    void getNativeScreenBrightness().then((res) => {
      if (cancelled) return;
      setBrightness(res.brightness);
      if (res.applied) {
        setNativeBrightnessApplied(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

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
    const kind = classifyVerticalSwipeKind(relX, rect.width);
    const currentVol = snapshot.muted ? 0 : snapshot.volume;

    swipeRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startVolume: currentVol,
      startLevel: kind === "brightness" ? brightness : currentVol,
      kind,
      containerHeight: rect.height,
      inRightHalf: kind === "volume",
      engaged: false,
    };
  };

  const handleGesturePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!isImmersiveWatch) return;

    const session = swipeRef.current;
    if (session && session.pointerId === e.pointerId) {
      if (
        !session.engaged &&
        shouldEngageVerticalSwipe(session, e.clientX, e.clientY)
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
        const kind = session.kind ?? (session.inRightHalf ? "volume" : "brightness");

        if (kind === "brightness") {
          const nextBrightness = computeSwipeLevel(
            session.startLevel ?? brightness,
            deltaY,
            session.containerHeight,
            0.05
          );
          setBrightness(nextBrightness);
          void setNativeScreenBrightness(nextBrightness).then((res) => {
            if (res.applied) {
              setNativeBrightnessApplied(true);
            }
          });
          showTransientFeedback(
            {
              kind: "brightness",
              label: `${Math.round(nextBrightness * 100)}%`,
              position: "left",
              level: nextBrightness,
            },
            1000
          );
          return;
        }

        const nextVol = computeSwipeLevel(
          session.startLevel ?? session.startVolume,
          deltaY,
          session.containerHeight,
          0
        );
        if (snapshot.muted && nextVol > 0) {
          void adapter.setMuted(false);
        }
        void adapter.setVolume(nextVol);
        showTransientFeedback(
          {
            kind: "volume",
            label: `${Math.round(nextVol * 100)}%`,
            position: "right",
            level: nextVol,
          },
          1000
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
          : `rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-white/8 dark:bg-[#111827] ${
              isWatch ? "flex flex-1 flex-col overflow-hidden" : "sticky top-14 z-10 lg:static"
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
              ? "min-h-[240px] flex-1"
              : studioVideoCollapsed
                ? "aspect-video overflow-hidden rounded-t-2xl max-lg:h-0 max-lg:aspect-auto"
                : "aspect-video overflow-hidden rounded-t-2xl max-lg:max-h-[34dvh]"
        }`}
      >
        {/* Layer z-0: ONE persistent <video> element — absolute inset-0 guarantees full stage bounds (never collapses to 150px intrinsic height) */}
        <video
          ref={videoRef}
          playsInline
          className="absolute inset-0 z-0 h-full w-full object-contain"
        />

        {/* Fallback visual brightness scrim on desktop/browser when native screen brightness is unavailable */}
        {!nativeBrightnessApplied && brightness < 0.99 && snapshot.source && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-[5] bg-black transition-opacity duration-75"
            style={{
              opacity: Math.max(0, Math.min(0.8, (1 - brightness) * 0.78)),
            }}
          />
        )}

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

        {/* Minimal Idle / Empty State */}
        {!snapshot.source && (
          <div
            data-air-video-controls=""
            data-gesture-ignore="true"
            className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-slate-100 p-5 text-center text-slate-800 dark:bg-[#090D16] dark:text-white"
          >
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-slate-200 bg-white shadow-2xs dark:border-white/10 dark:bg-white/5">
              <Film className="h-5 w-5 text-sky-600 dark:text-slate-300" />
            </div>
            <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
              Open a video to preview
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={onOpenVideoFile}
                className="rounded-xl border border-slate-300 bg-white px-4 py-1.5 text-xs font-medium text-slate-800 shadow-2xs transition hover:bg-slate-50 dark:border-white/15 dark:bg-white/10 dark:text-white dark:hover:bg-white/20"
              >
                Open Video
              </button>
              {!isImmersiveWatch && (
                <button
                  type="button"
                  onClick={onToggleStudioVideoCollapsed}
                  className="rounded-xl px-3 py-1.5 text-xs font-medium text-slate-500 transition hover:bg-slate-200/70 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-slate-200"
                >
                  Hide Preview
                </button>
              )}
            </div>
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

        {/* Transient Gesture Feedback (Vertical Brightness/Volume Bar + Seek/Play Pills) */}
        {gestureFeedback && (
          <div
            data-air-video-controls=""
            role="status"
            aria-live="polite"
            className={`pointer-events-none absolute inset-y-0 z-30 flex items-center ${
              gestureFeedback.position === "left"
                ? "left-5 sm:left-9"
                : gestureFeedback.position === "right"
                  ? "right-5 sm:right-9"
                  : "inset-x-0 justify-center"
            }`}
          >
            {gestureFeedback.kind === "volume" ||
            gestureFeedback.kind === "brightness" ? (
              <div className="flex min-w-[58px] flex-col items-center gap-3 rounded-3xl border border-white/15 bg-slate-950/78 px-3.5 py-4 text-white shadow-2xl backdrop-blur-lg sm:min-w-[66px] sm:px-4 sm:py-5">
                <span className="text-center text-xs font-bold tabular-nums tracking-tight sm:text-sm">
                  {gestureFeedback.label}
                </span>
                <div className="relative h-40 w-2.5 overflow-hidden rounded-full bg-white/22 sm:h-48 sm:w-3">
                  <div
                    className={`absolute inset-x-0 bottom-0 rounded-full transition-[height] duration-75 ${
                      gestureFeedback.kind === "brightness"
                        ? "bg-amber-400 shadow-[0_0_12px_rgba(251,191,36,0.55)]"
                        : "bg-sky-400 shadow-[0_0_12px_rgba(56,189,248,0.55)]"
                    }`}
                    style={{
                      height: `${Math.round(
                        Math.max(0, Math.min(1, gestureFeedback.level ?? 0)) *
                          100
                      )}%`,
                    }}
                  />
                </div>
                {gestureFeedback.kind === "brightness" ? (
                  <Sun className="h-5 w-5 text-amber-400 sm:h-6 sm:w-6" />
                ) : (gestureFeedback.level ?? 0) <= 0 ? (
                  <VolumeX className="h-5 w-5 text-slate-400 sm:h-6 sm:w-6" />
                ) : (
                  <Volume2 className="h-5 w-5 text-sky-400 sm:h-6 sm:w-6" />
                )}
              </div>
            ) : (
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
                <span>{gestureFeedback.label}</span>
              </div>
            )}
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
        <LiveCueOverlay
          overlayRef={subtitleOverlayRef}
          activeCues={activeCues}
          overlayMode={overlayMode}
          styleSettings={subtitleStyle}
          surface={
            isFullscreen ? "fullscreen" : isWatch ? "watch" : "studio"
          }
          hudVisible={isImmersiveWatch ? effectiveWatchHudVisible : false}
          bilingualOrder={bilingualOrder}
          compact={!isImmersiveWatch}
          fullscreen={isFullscreen}
        />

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
              subtitleStyle={subtitleStyle}
              canInspectMkv={canInspectMkv}
              mkvTrackCount={mkvTrackCount}
              mkvInspecting={mkvInspecting}
              onOpenMkvTracks={onOpenMkvTracks}
              onOpenSubtitleStyle={onOpenSubtitleStyle}
              onOpenStreamUrl={onOpenStreamUrl}
              onTogglePlayPause={() => void adapter.togglePlayPause()}
              onStepBy={(delta) => void adapter.stepBy(delta)}
              onSeek={(ms) => void adapter.seek(ms)}
              onSetVolume={(v) => void adapter.setVolume(v)}
              onToggleMute={() => void adapter.setMuted(!snapshot.muted)}
              onToggleLoopActiveCue={onToggleLoopActiveCue}
              onChangeOverlayMode={onChangeOverlayMode}
              onSelectAudioTrack={(id) => void adapter.selectAudioTrack(id)}
              onSelectSubtitleTrack={(id) => {
                if (onSelectSubtitleTrack) {
                  onSelectSubtitleTrack(id);
                } else {
                  void adapter.selectSubtitleTrack(id);
                }
              }}
              onChangeEngine={onChangeEngine}
              onSwitchToStudio={() => onChangeShellMode("studio")}
              onEditCurrentCue={onEditCurrentCue}
              onToggleFullscreen={onToggleFullscreen}
              onToggleOrientation={onToggleOrientation}
              onPopoverOpenChange={setPopoverOpen}
              onHudInteractionChange={setHudInteracting}
            />
          )}
        </div>
      </div>

      {/* Studio Mode Docked Transport Bar */}
      <div
        ref={dockedBarRef}
        data-air-video-controls=""
        className={!isImmersiveWatch ? "rounded-b-2xl" : undefined}
      >
        {!isImmersiveWatch && (
          <TransportBar
            snapshot={snapshot}
            shellMode="studio"
            loopActiveCue={loopActiveCue}
            overlayMode={overlayMode}
            subtitleStyle={subtitleStyle}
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
            onOpenSubtitleStyle={onOpenSubtitleStyle}
            onOpenStreamUrl={onOpenStreamUrl}
            onTogglePlayPause={() => void adapter.togglePlayPause()}
            onStepBy={(delta) => void adapter.stepBy(delta)}
            onSeek={(ms) => void adapter.seek(ms)}
            onSetVolume={(v) => void adapter.setVolume(v)}
            onToggleMute={() => void adapter.setMuted(!snapshot.muted)}
            onToggleLoopActiveCue={onToggleLoopActiveCue}
            onChangeOverlayMode={onChangeOverlayMode}
            onSelectAudioTrack={(id) => void adapter.selectAudioTrack(id)}
            onSelectSubtitleTrack={(id) => {
              if (onSelectSubtitleTrack) {
                onSelectSubtitleTrack(id);
              } else {
                void adapter.selectSubtitleTrack(id);
              }
            }}
            onChangeEngine={onChangeEngine}
            onToggleFullscreen={onToggleFullscreen}
            onToggleOrientation={onToggleOrientation}
            onChangeStudioSplitPreset={onChangeStudioSplitPreset}
            onToggleStudioVideoCollapsed={onToggleStudioVideoCollapsed}
            onPopoverOpenChange={setPopoverOpen}
          />
        )}
      </div>
    </section>
  );
}
