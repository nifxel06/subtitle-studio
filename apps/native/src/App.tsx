import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  QC_PROFILES,
  analyzeSubtitles,
  autoRepair,
  formatSrtTimestamp,
  mergeCueWithNext,
  parseSubtitles,
  serializeSubtitle,
  splitCueInList,
  type CueQcIssue,
  type QcProfileId,
  type SubtitleCue,
  type SubtitleDocument,
} from "@subtitle-studio/core/subtitles";
import {
  DEFAULT_GLOSSARY_ID,
  DEFAULT_GLOSSARY_NAME,
  generateGlossaryId,
  sanitizeGlossaryProfile,
  type GlossaryProfile,
} from "@subtitle-studio/core/glossary";
import {
  BookMarked,
  ChevronDown,
  Download,
  Film,
  FolderOpen,
  Globe,
  HelpCircle,
  Languages,
  ListVideo,
  Loader2,
  LogOut,
  MonitorPlay,
  Moon,
  MoreHorizontal,
  Play,
  Redo2,
  Save,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Undo2,
  Wrench,
  X,
} from "lucide-react";
import { BrandLogo } from "./components/BrandLogo";
import { OnboardingWizard } from "./components/guide/OnboardingWizard";
import { SetupGuideModal } from "./components/guide/SetupGuideModal";
import {
  NativeCueGrid,
  type ScrollToCueRequest,
} from "./components/NativeCueGrid";
import { NativeExportModal } from "./components/NativeExportModal";
import { NativeGlossaryModal } from "./components/NativeGlossaryModal";
import {
  NativeTranslatePanel,
  type ExtractedTranslateBanner,
} from "./components/NativeTranslatePanel";
import type { SubtitleOverlayMode } from "./components/player/LiveCueOverlay";
import {
  MkvTrackModal,
  type MkvExtractingAction,
} from "./components/player/MkvTrackModal";
import { VideoViewport } from "./components/player/VideoViewport";
import {
  ANDROID_BACK_EVENT,
  WakeLockController,
  applySafeAreaCssVars,
  canInspectMkvSource,
  createPlayerAdapter,
  detectDevicePlatform,
  evaluateSetupReadiness,
  exitNativeApp,
  extractBaseFileName,
  extractMkvTrack,
  findActiveCuesAtTime,
  findNearestCueIndexAtTime,
  getBrowserFallbackCapabilities,
  getDisplayCapabilities,
  getNativeSafeAreaInsets,
  inspectMkvTracks,
  isAndroidContentSource,
  nativeProfileAdapter,
  openSubtitleFile,
  openVideoFile,
  resolveAndroidBackAction,
  saveSubtitleFile,
  selectPreferredMkvTrack,
  setNativeFullscreen,
  setNativeStatusBarStyle,
  setOrientationLock,
  shouldWrapLoop,
  type DisplayCapabilities,
  type LoopRange,
  type MediaTrackItem,
  type MkvSubtitleTrack,
  type NativeDeviceSettings,
  type OrientationMode,
  type PlayerSnapshot,
  type SetupGuideTab,
  type StudioSplitPreset,
  type VideoEnginePreference,
} from "./lib/native";
import { getAppRuntimeInfo, type AppRuntimeInfo } from "./lib/tauriRuntime";

type ShellMode = "watch" | "studio";
type StudioRightTab = "editor" | "translate";
type QcFilter = "all" | "flagged" | CueQcIssue;

const THEME_STORAGE_KEY = "subtitle-studio-theme";
const MAX_UNDO_SNAPSHOTS = 50;
const TYPING_COALESCE_WINDOW_MS = 700;
const PERSIST_DEBOUNCE_MS = 450;

function readInitialDark(): boolean {
  if (typeof window === "undefined") return true;
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === "dark") return true;
    if (stored === "light") return false;
  } catch {
    // Ignore storage access errors
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function applyThemeChoice(nextDark: boolean): void {
  const systemDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  const meta = document.querySelector('meta[name="color-scheme"]');
  document.documentElement.classList.toggle("dark", nextDark);

  try {
    if (nextDark === systemDark) {
      window.localStorage.removeItem(THEME_STORAGE_KEY);
      if (meta) meta.setAttribute("content", "light dark");
    } else {
      const value = nextDark ? "dark" : "light";
      window.localStorage.setItem(THEME_STORAGE_KEY, value);
      if (meta) meta.setAttribute("content", value);
    }
  } catch {
    if (meta) meta.setAttribute("content", nextDark ? "dark" : "light");
  }
}

function createEmptyDocument(): SubtitleDocument {
  return {
    id: "empty-subtitle-doc",
    fileName: "Untitled",
    sourceFormat: "srt",
    detectedEncoding: "utf-8",
    encodingConfidence: 1,
    encodingNeedsReview: false,
    cues: [],
    warnings: [],
    rawMetadata: {},
  };
}

function buildExtractedSubtitleFileName(
  videoName: string,
  track: MkvSubtitleTrack,
  format: string,
  fallback: string
): string {
  const cleanedVideo = videoName.trim();
  if (!cleanedVideo || /^\d+$/.test(cleanedVideo)) {
    return fallback;
  }
  const stem = cleanedVideo.replace(
    /\.(mkv|mp4|m4v|webm|mov|avi|ts|flv|mka)$/i,
    ""
  );
  const langTag = track.language
    ?.trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "");
  const suffix = langTag || `track${track.trackNumber}`;
  const ext = format.toLowerCase().replace(/[^a-z0-9]/g, "") || "srt";
  return `${stem}.${suffix}.${ext}`;
}

function cloneDocDeep(doc: SubtitleDocument): SubtitleDocument {
  return {
    ...doc,
    cues: doc.cues.map((c) => ({
      ...c,
      ...(c.warnings ? { warnings: c.warnings.map((w) => ({ ...w })) } : {}),
      ...(c.meta ? { meta: { ...c.meta } } : {}),
    })),
    warnings: doc.warnings.map((w) => ({ ...w })),
    rawMetadata: { ...doc.rawMetadata },
  };
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    target.isContentEditable
  );
}

export function App() {
  const [isDark, setIsDark] = useState<boolean>(readInitialDark);
  const [shellMode, setShellMode] = useState<ShellMode>("studio");
  const [studioTab, setStudioTab] = useState<StudioRightTab>("editor");
  const [qcProfile, setQcProfile] = useState<QcProfileId>("netflix-adult");
  const [qcFilter, setQcFilter] = useState<QcFilter>("all");
  const [doc, setDoc] = useState<SubtitleDocument>(createEmptyDocument);
  const [currentFilePath, setCurrentFilePath] = useState<string | undefined>(
    undefined
  );
  const [activeCueId, setActiveCueId] = useState<string | null>(null);
  const [isTranslating, setIsTranslating] = useState(false);

  // Header dropdown menus, Stream URL dialog & Android Exit confirmation
  const [openMenuOpen, setOpenMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [streamModalOpen, setStreamModalOpen] = useState(false);
  const [streamModalUrl, setStreamModalUrl] = useState("");
  const [exitConfirmOpen, setExitConfirmOpen] = useState(false);
  const openMenuRef = useRef<HTMLDivElement | null>(null);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const safeAreaSettleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );

  // Persistent PlayerAdapter & reactive snapshot (never recreated across Watch/Studio toggles)
  const [playerAdapter] = useState(() => createPlayerAdapter());
  const [playerSnapshot, setPlayerSnapshot] = useState<PlayerSnapshot>(() =>
    playerAdapter.getSnapshot()
  );
  const [followPlayback, setFollowPlayback] = useState<boolean>(true);
  const [loopActiveCue, setLoopActiveCue] = useState<boolean>(false);
  const [overlayMode, setOverlayMode] = useState<SubtitleOverlayMode>("source");
  const [scrollToCueRequest, setScrollToCueRequest] =
    useState<ScrollToCueRequest | null>(null);
  const lastLoopWrapAtRef = useRef<number>(0);
  const lastNativeSubTrackRef = useRef<MediaTrackItem | null>(null);

  // Cross-platform Fullscreen, Orientation Lock, Wake-Lock & Responsive Studio Split
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [orientationMode, setOrientationMode] =
    useState<OrientationMode>("auto");
  const [displayCapabilities, setDisplayCapabilities] =
    useState<DisplayCapabilities>(() => getBrowserFallbackCapabilities());
  const [studioSplitPreset, setStudioSplitPreset] =
    useState<StudioSplitPreset>("balanced");
  const [studioVideoCollapsed, setStudioVideoCollapsed] = useState(false);
  const wakeLockRef = useRef<WakeLockController | null>(null);

  // 50-step Bounded Undo / Redo state
  const [undoStack, setUndoStack] = useState<SubtitleDocument[]>([]);
  const [redoStack, setRedoStack] = useState<SubtitleDocument[]>([]);
  const coalesceRef = useRef<{ key: string; timestamp: number } | null>(null);

  // Monotonic per-document revision persistence refs
  const revisionRef = useRef<number>(1);
  const persistTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const currentFilePathRef = useRef<string | undefined>(undefined);

  // Glossaries & Term Lock (clean empty default on fresh install)
  const [glossaries, setGlossaries] = useState<GlossaryProfile[]>(() => [
    sanitizeGlossaryProfile({
      id: DEFAULT_GLOSSARY_ID,
      name: DEFAULT_GLOSSARY_NAME,
      terms: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
      schemaVersion: 1,
      revision: 1,
      deletedAt: null,
    }),
  ]);
  const [activeGlossaryId, setActiveGlossaryId] = useState<string>(
    DEFAULT_GLOSSARY_ID
  );
  const [termLockEnabled, setTermLockEnabled] = useState<boolean>(true);
  const [glossaryOpen, setGlossaryOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [hasUnsavedEdits, setHasUnsavedEdits] = useState(false);

  // Embedded MKV track inspection & extraction state
  const [mkvModalOpen, setMkvModalOpen] = useState(false);
  const [mkvTracks, setMkvTracks] = useState<MkvSubtitleTrack[]>([]);
  const [mkvInspectedUri, setMkvInspectedUri] = useState<string | null>(null);
  const [mkvInspecting, setMkvInspecting] = useState(false);
  const [mkvInspectError, setMkvInspectError] = useState<string | null>(null);
  const [mkvExtractingAction, setMkvExtractingAction] =
    useState<MkvExtractingAction | null>(null);
  const [mkvExtractError, setMkvExtractError] = useState<string | null>(null);
  const [extractTranslateBanner, setExtractTranslateBanner] =
    useState<ExtractedTranslateBanner | null>(null);
  const [studioEmbeddedNotice, setStudioEmbeddedNotice] = useState<{
    kind: "extracting" | "auto-loaded" | "dirty-available" | "bitmap-only";
    message: string;
    track?: MkvSubtitleTrack;
  } | null>(null);
  const mkvInspectSeqRef = useRef<number>(0);
  const mkvExtractSeqRef = useRef<number>(0);
  const autoExtractedVideoUriRef = useRef<string | null>(null);
  const pendingFocusCueAfterAutoExtractRef = useRef<boolean>(false);
  const playerTimeMsRef = useRef<number>(0);

  const [deviceSettings, setDeviceSettings] = useState<NativeDeviceSettings>(
    {}
  );
  const [settingsSyncNonce, setSettingsSyncNonce] = useState(0);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [setupGuideOpen, setSetupGuideOpen] = useState(false);
  const [setupGuideTab, setSetupGuideTab] =
    useState<SetupGuideTab>("quickstart");
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const [runtimeState, setRuntimeState] = useState<{
    info: AppRuntimeInfo;
    isTauri: boolean;
    ipcError?: string;
    loading: boolean;
  }>({
    info: {
      appVersion: "0.1.0",
      platform: "detecting",
      arch: "…",
      mode: "initializing",
    },
    isTauri: false,
    loading: true,
  });

  const syncSafeAreaInsets = useCallback(async () => {
    const insets = await getNativeSafeAreaInsets();
    applySafeAreaCssVars(insets);
  }, []);

  // Sync Android system bar / cutout insets into --native-safe-* CSS vars on mount, resize, and orientation change
  useEffect(() => {
    void syncSafeAreaInsets();
    const handleMetricsChange = () => {
      void syncSafeAreaInsets();
    };
    window.addEventListener("resize", handleMetricsChange);
    window.addEventListener("orientationchange", handleMetricsChange);
    return () => {
      window.removeEventListener("resize", handleMetricsChange);
      window.removeEventListener("orientationchange", handleMetricsChange);
      if (safeAreaSettleTimerRef.current) {
        clearTimeout(safeAreaSettleTimerRef.current);
      }
    };
  }, [syncSafeAreaInsets]);

  // Keep Android status bar & navigation bar icon contrast matched to Light/Dark theme
  useEffect(() => {
    void setNativeStatusBarStyle(!isDark);
  }, [isDark]);

  // Dismiss header dropdown popovers on outside pointerdown or Escape
  useEffect(() => {
    if (!openMenuOpen && !moreMenuOpen) return;

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (
        openMenuRef.current &&
        target &&
        openMenuRef.current.contains(target)
      ) {
        return;
      }
      if (
        moreMenuRef.current &&
        target &&
        moreMenuRef.current.contains(target)
      ) {
        return;
      }
      setOpenMenuOpen(false);
      setMoreMenuOpen(false);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpenMenuOpen(false);
        setMoreMenuOpen(false);
      }
    };

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [openMenuOpen, moreMenuOpen]);

  // Subscribe to persistent PlayerAdapter and clean up on app unmount
  useEffect(() => {
    const wakeLock = new WakeLockController();
    wakeLockRef.current = wakeLock;

    const unsub = playerAdapter.subscribe((snap) => {
      playerTimeMsRef.current = snap.currentTimeMs;
      setPlayerSnapshot(snap);
    });
    return () => {
      unsub();
      wakeLockRef.current = null;
      void wakeLock.destroy();
      void playerAdapter.destroy();
    };
  }, [playerAdapter]);

  // Hold playback wake-lock while actively playing; release immediately on pause/end/idle/error
  useEffect(() => {
    const controller = wakeLockRef.current;
    if (!controller) return;
    void controller.setActive(playerSnapshot.status === "playing");
  }, [playerSnapshot.status]);

  // Keep React fullscreen state synced if browser exits fullscreen via OS Escape
  useEffect(() => {
    const onBrowserFullscreenChange = () => {
      if (!document.fullscreenElement && !runtimeState.isTauri) {
        setIsFullscreen(false);
      }
    };
    document.addEventListener("fullscreenchange", onBrowserFullscreenChange);
    return () => {
      document.removeEventListener(
        "fullscreenchange",
        onBrowserFullscreenChange
      );
    };
  }, [runtimeState.isTauri]);

  useEffect(() => {
    currentFilePathRef.current = currentFilePath;
  }, [currentFilePath]);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
  }, []);

  useEffect(() => {
    if (!toastMessage) return;
    const t = setTimeout(() => setToastMessage(null), 4200);
    return () => clearTimeout(t);
  }, [toastMessage]);

  const scheduleProjectPersist = useCallback(
    (nextDoc: SubtitleDocument, immediate: boolean, filePathOverride?: string) => {
      const nextRev = revisionRef.current + 1;
      revisionRef.current = nextRev;

      if (persistTimerRef.current) {
        clearTimeout(persistTimerRef.current);
        persistTimerRef.current = null;
      }

      const writeNow = () => {
        void nativeProfileAdapter
          .saveProject({
            id: nextDoc.id,
            fileName: nextDoc.fileName,
            filePath: filePathOverride ?? currentFilePathRef.current,
            updatedAt: Date.now(),
            revision: nextRev,
            doc: nextDoc,
          })
          .catch(() => {
            // Surface gracefully if disk write fails
          });
      };

      if (immediate) {
        writeNow();
      } else {
        persistTimerRef.current = setTimeout(writeNow, PERSIST_DEBOUNCE_MS);
      }
    },
    []
  );

  // Hydrate runtime info, display capabilities, persisted project, glossaries, and device-local settings
  useEffect(() => {
    let active = true;

    void getAppRuntimeInfo().then((result) => {
      if (!active) return;
      setRuntimeState({ ...result, loading: false });
    });

    void getDisplayCapabilities().then((caps) => {
      if (!active) return;
      setDisplayCapabilities(caps);
      wakeLockRef.current?.setSupportsNativeKeepScreenOn(
        caps.supportsKeepScreenOn
      );
    });

    void (async () => {
      const [hydratedGlossaries, savedProjects, savedSettings] =
        await Promise.all([
          nativeProfileAdapter.ensureDefaultGlossary(),
          nativeProfileAdapter.listProjects(),
          nativeProfileAdapter.loadDeviceSettings(),
        ]);

      if (!active) return;

      setGlossaries(hydratedGlossaries.glossaries);
      setActiveGlossaryId(hydratedGlossaries.activeGlossaryId);
      setTermLockEnabled(hydratedGlossaries.termLockEnabled);
      setDeviceSettings(savedSettings);
      setSettingsSyncNonce((n) => n + 1);

      if (savedSettings.theme === "dark" || savedSettings.theme === "light") {
        const nextDark = savedSettings.theme === "dark";
        setIsDark(nextDark);
        applyThemeChoice(nextDark);
      }

      if (savedSettings.hasCompletedSetup) {
        if (
          savedSettings.preferredStartMode === "watch" ||
          savedSettings.preferredStartMode === "studio"
        ) {
          setShellMode(savedSettings.preferredStartMode);
        }
      } else {
        setOnboardingOpen(true);
      }

      if (savedSettings.videoEnginePreference) {
        void playerAdapter.setEnginePreference(
          savedSettings.videoEnginePreference
        );
      }

      if (
        savedSettings.studioSplitPreset === "compact" ||
        savedSettings.studioSplitPreset === "balanced" ||
        savedSettings.studioSplitPreset === "wide"
      ) {
        setStudioSplitPreset(savedSettings.studioSplitPreset);
      }

      if (savedProjects.length > 0) {
        const latest = savedProjects[0];
        revisionRef.current = Math.max(1, latest.revision ?? 1);
        setDoc(latest.doc);
        setCurrentFilePath(latest.filePath);
        setActiveCueId(latest.doc.cues[0]?.id ?? null);
        const hasTranslations = latest.doc.cues.some((c) =>
          Boolean(c.translatedText?.trim())
        );
        setOverlayMode(hasTranslations ? "target" : "source");
      }
    })();

    return () => {
      active = false;
      if (persistTimerRef.current) {
        clearTimeout(persistTimerRef.current);
      }
    };
  }, [playerAdapter]);

  const commitDocChange = useCallback(
    (
      updater: (prev: SubtitleDocument) => SubtitleDocument,
      options: {
        coalesceKey?: string;
        immediatePersist?: boolean;
        recordUndo?: boolean;
      } = {}
    ) => {
      const { coalesceKey, immediatePersist = false, recordUndo = true } = options;
      setDoc((prev) => {
        const next = updater(prev);
        if (next === prev) return prev;

        if (recordUndo) {
          const now = Date.now();
          const canCoalesce =
            Boolean(coalesceKey) &&
            coalesceRef.current?.key === coalesceKey &&
            now - coalesceRef.current!.timestamp < TYPING_COALESCE_WINDOW_MS;

          if (!canCoalesce) {
            const snapshot = cloneDocDeep(prev);
            setUndoStack((stack) => {
              const updated = [...stack, snapshot];
              return updated.length > MAX_UNDO_SNAPSHOTS
                ? updated.slice(updated.length - MAX_UNDO_SNAPSHOTS)
                : updated;
            });
          }

          coalesceRef.current = coalesceKey
            ? { key: coalesceKey, timestamp: now }
            : null;
          setRedoStack([]);
        } else {
          coalesceRef.current = null;
        }

        setHasUnsavedEdits(true);
        scheduleProjectPersist(next, immediatePersist);
        return next;
      });
    },
    [scheduleProjectPersist]
  );

  const handleUndo = useCallback(() => {
    if (isTranslating || undoStack.length === 0) return;
    coalesceRef.current = null;
    const previous = undoStack[undoStack.length - 1];
    setUndoStack((stack) => stack.slice(0, -1));
    setRedoStack((stack) =>
      [...stack, cloneDocDeep(doc)].slice(-MAX_UNDO_SNAPSHOTS)
    );
    setDoc(previous);
    setHasUnsavedEdits(true);
    scheduleProjectPersist(previous, true);
  }, [isTranslating, undoStack, doc, scheduleProjectPersist]);

  const handleRedo = useCallback(() => {
    if (isTranslating || redoStack.length === 0) return;
    coalesceRef.current = null;
    const nextDoc = redoStack[redoStack.length - 1];
    setRedoStack((stack) => stack.slice(0, -1));
    setUndoStack((stack) =>
      [...stack, cloneDocDeep(doc)].slice(-MAX_UNDO_SNAPSHOTS)
    );
    setDoc(nextDoc);
    setHasUnsavedEdits(true);
    scheduleProjectPersist(nextDoc, true);
  }, [isTranslating, redoStack, doc, scheduleProjectPersist]);

  const activeGlossary = useMemo(
    () => glossaries.find((g) => g.id === activeGlossaryId) ?? glossaries[0],
    [glossaries, activeGlossaryId]
  );

  const activeTerms = useMemo(
    () => activeGlossary?.terms ?? [],
    [activeGlossary]
  );

  const qcSummary = useMemo(
    () =>
      analyzeSubtitles(doc, {
        profile: qcProfile,
        termLockTerms: activeTerms,
        termLockEnabled,
      }),
    [doc, qcProfile, activeTerms, termLockEnabled]
  );

  const allCueIndexById = useMemo(() => {
    const map = new Map<string, number>();
    doc.cues.forEach((cue, idx) => map.set(cue.id, idx));
    return map;
  }, [doc.cues]);

  const qcCounts = useMemo(() => {
    let flagged = 0;
    for (const res of Object.values(qcSummary.byCueId)) {
      if (res.issues.length > 0) flagged += 1;
    }
    return {
      flagged,
      highCps: qcSummary.highCpsCount,
      tooLong: qcSummary.tooLongCount,
      overlap: qcSummary.overlapCount,
      glossaryMismatch: qcSummary.glossaryMismatchCount,
      emptyTranslation: qcSummary.missingTranslationCount,
    };
  }, [qcSummary]);

  const filteredCues = useMemo(() => {
    if (qcFilter === "all") return doc.cues;
    return doc.cues.filter((cue) => {
      const qc = qcSummary.byCueId[cue.id];
      if (!qc) return false;
      if (qcFilter === "flagged") return qc.issues.length > 0;
      return qc.issues.includes(qcFilter);
    });
  }, [doc.cues, qcSummary, qcFilter]);

  const activeCue = useMemo(
    () => doc.cues.find((c) => c.id === activeCueId) ?? doc.cues[0],
    [doc.cues, activeCueId]
  );

  // Active cues at current video timestamp (live reactive to edits & Split/Merge)
  const playingCues = useMemo(
    () =>
      playerSnapshot.source
        ? findActiveCuesAtTime(doc.cues, playerSnapshot.currentTimeMs)
        : [],
    [doc.cues, playerSnapshot.source, playerSnapshot.currentTimeMs]
  );

  const playingCueIds = useMemo(
    () => new Set(playingCues.map((c) => c.id)),
    [playingCues]
  );

  const activeLoopRange: LoopRange | null = useMemo(() => {
    if (!loopActiveCue || !activeCue) return null;
    return { startMs: activeCue.startMs, endMs: activeCue.endMs };
  }, [loopActiveCue, activeCue]);

  // Loop Active Cue enforcement during playback
  useEffect(() => {
    if (
      !activeLoopRange ||
      playerSnapshot.status !== "playing" ||
      !playerSnapshot.source
    ) {
      return;
    }
    if (shouldWrapLoop(playerSnapshot.currentTimeMs, activeLoopRange)) {
      const now = Date.now();
      if (now - lastLoopWrapAtRef.current > 180) {
        lastLoopWrapAtRef.current = now;
        void playerAdapter.seek(activeLoopRange.startMs);
      }
    }
  }, [
    activeLoopRange,
    playerSnapshot.status,
    playerSnapshot.source,
    playerSnapshot.currentTimeMs,
    playerAdapter,
  ]);

  const handleSetFullscreen = useCallback(
    async (next: boolean) => {
      setOpenMenuOpen(false);
      setMoreMenuOpen(false);
      setIsFullscreen(next);
      await setNativeFullscreen(next);
      if (!next && orientationMode !== "auto") {
        setOrientationMode("auto");
        await setOrientationLock("auto");
      }
      void syncSafeAreaInsets();
      if (safeAreaSettleTimerRef.current) {
        clearTimeout(safeAreaSettleTimerRef.current);
      }
      safeAreaSettleTimerRef.current = setTimeout(() => {
        safeAreaSettleTimerRef.current = null;
        void syncSafeAreaInsets();
      }, 150);
    },
    [orientationMode, syncSafeAreaInsets]
  );

  const handleToggleFullscreen = useCallback(() => {
    void handleSetFullscreen(!isFullscreen);
  }, [handleSetFullscreen, isFullscreen]);

  const handleToggleOrientation = useCallback(() => {
    const next: OrientationMode =
      orientationMode === "landscape" ? "auto" : "landscape";
    setOrientationMode(next);
    void setOrientationLock(next);
  }, [orientationMode]);

  const handleChangeShellMode = useCallback(
    (mode: ShellMode) => {
      if (mode === "studio" && isFullscreen) {
        void handleSetFullscreen(false);
      }
      setShellMode(mode);
    },
    [isFullscreen, handleSetFullscreen]
  );

  const handleChangeStudioSplitPreset = useCallback(
    (preset: StudioSplitPreset) => {
      setStudioSplitPreset(preset);
      setDeviceSettings((prev) => ({ ...prev, studioSplitPreset: preset }));
      void nativeProfileAdapter.saveDeviceSettings({
        studioSplitPreset: preset,
      });
    },
    []
  );

  // Keep Studio's LiveCueOverlay and the native player's built-in subtitle track mutually exclusive
  // so Media3 / GStreamer / LibVLC never render duplicate subtitles behind Studio's editable overlay.
  const studioOverlayActive = overlayMode !== "off" && doc.cues.length > 0;

  useEffect(() => {
    if (playerSnapshot.activeSubtitleTrackId) {
      const matched =
        playerSnapshot.subtitleTracks.find(
          (t) => t.id === playerSnapshot.activeSubtitleTrackId
        ) ?? null;
      if (matched) {
        lastNativeSubTrackRef.current = matched;
      }
    }
    if (
      studioOverlayActive &&
      playerSnapshot.source &&
      playerSnapshot.activeSubtitleTrackId !== null
    ) {
      void playerAdapter.selectSubtitleTrack(null);
    }
  }, [
    studioOverlayActive,
    playerSnapshot.source,
    playerSnapshot.subtitleTracks,
    playerSnapshot.activeSubtitleTrackId,
    playerAdapter,
  ]);

  const handleChangeOverlayMode = useCallback(
    (nextMode: SubtitleOverlayMode) => {
      setOverlayMode(nextMode);
      if (nextMode !== "off" && playerSnapshot.activeSubtitleTrackId !== null) {
        void playerAdapter.selectSubtitleTrack(null);
      }
    },
    [playerAdapter, playerSnapshot.activeSubtitleTrackId]
  );

  const handleSelectSubtitleTrack = useCallback(
    (trackId: string | null) => {
      if (trackId !== null) {
        setOverlayMode("off");
      }
      void playerAdapter.selectSubtitleTrack(trackId);
    },
    [playerAdapter]
  );

  const handleSkipOnboarding = useCallback(() => {
    setOnboardingOpen(false);
    setDeviceSettings((prev) => ({ ...prev, hasCompletedSetup: true }));
    void nativeProfileAdapter.saveDeviceSettings({ hasCompletedSetup: true });
  }, []);

  // Android hardware / gesture Back button handler:
  // closes open dialogs/popovers, exits fullscreen cleanly instead of quitting,
  // and prompts a double-check Exit confirmation before closing the app.
  useEffect(() => {
    const onAndroidBack = (event: Event) => {
      if (event.defaultPrevented) return;

      const action = resolveAndroidBackAction({
        exitConfirmOpen,
        hasOpenModal:
          onboardingOpen ||
          setupGuideOpen ||
          streamModalOpen ||
          mkvModalOpen ||
          glossaryOpen ||
          exportOpen,
        hasOpenPopover: openMenuOpen || moreMenuOpen,
        isFullscreen,
      });

      switch (action) {
        case "close-exit-confirm":
          setExitConfirmOpen(false);
          break;
        case "close-modal":
          if (onboardingOpen) handleSkipOnboarding();
          else if (setupGuideOpen) setSetupGuideOpen(false);
          else if (streamModalOpen) setStreamModalOpen(false);
          else if (mkvModalOpen) setMkvModalOpen(false);
          else if (glossaryOpen) setGlossaryOpen(false);
          else if (exportOpen) setExportOpen(false);
          break;
        case "close-popover":
          setOpenMenuOpen(false);
          setMoreMenuOpen(false);
          break;
        case "exit-fullscreen":
          void handleSetFullscreen(false);
          break;
        case "prompt-exit":
          setExitConfirmOpen(true);
          break;
      }
    };

    window.addEventListener(ANDROID_BACK_EVENT, onAndroidBack);
    return () => window.removeEventListener(ANDROID_BACK_EVENT, onAndroidBack);
  }, [
    exitConfirmOpen,
    onboardingOpen,
    setupGuideOpen,
    streamModalOpen,
    mkvModalOpen,
    glossaryOpen,
    exportOpen,
    openMenuOpen,
    moreMenuOpen,
    isFullscreen,
    handleSetFullscreen,
    handleSkipOnboarding,
  ]);

  // Focus-safe & modal-safe global keyboard shortcuts (Undo/Redo + Playback + Fullscreen controls)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (exitConfirmOpen && e.key === "Escape") {
        e.preventDefault();
        setExitConfirmOpen(false);
        return;
      }

      if (e.metaKey || e.ctrlKey) {
        if (onboardingOpen || setupGuideOpen) return;
        const key = e.key.toLowerCase();
        if (key === "z" && !e.shiftKey) {
          e.preventDefault();
          handleUndo();
        } else if ((key === "z" && e.shiftKey) || key === "y") {
          e.preventDefault();
          handleRedo();
        }
        return;
      }

      if (
        onboardingOpen ||
        setupGuideOpen ||
        glossaryOpen ||
        exportOpen ||
        mkvModalOpen ||
        streamModalOpen ||
        exitConfirmOpen ||
        isEditableElement(e.target)
      ) {
        return;
      }

      if (e.key === "Escape") {
        if (isFullscreen) {
          e.preventDefault();
          void handleSetFullscreen(false);
        }
      } else if (e.key.toLowerCase() === "f") {
        e.preventDefault();
        void handleSetFullscreen(!isFullscreen);
      } else if (e.code === "Space") {
        if (playerSnapshot.source) {
          e.preventDefault();
          void playerAdapter.togglePlayPause();
        }
      } else if (e.key === "ArrowLeft") {
        if (playerSnapshot.source) {
          e.preventDefault();
          void playerAdapter.stepBy(e.shiftKey ? -500 : -5000);
        }
      } else if (e.key === "ArrowRight") {
        if (playerSnapshot.source) {
          e.preventDefault();
          void playerAdapter.stepBy(e.shiftKey ? 500 : 5000);
        }
      } else if (e.key === "ArrowUp") {
        if (playerSnapshot.source) {
          e.preventDefault();
          const base = playerSnapshot.muted ? 0 : playerSnapshot.volume;
          const next = Math.min(1, Math.round((base + 0.05) * 100) / 100);
          if (playerSnapshot.muted && next > 0) {
            void playerAdapter.setMuted(false);
          }
          void playerAdapter.setVolume(next);
        }
      } else if (e.key === "ArrowDown") {
        if (playerSnapshot.source) {
          e.preventDefault();
          const base = playerSnapshot.muted ? 0 : playerSnapshot.volume;
          const next = Math.max(0, Math.round((base - 0.05) * 100) / 100);
          void playerAdapter.setVolume(next);
        }
      } else if (e.key.toLowerCase() === "m") {
        e.preventDefault();
        void playerAdapter.setMuted(!playerSnapshot.muted);
      } else if (e.key.toLowerCase() === "l") {
        e.preventDefault();
        setLoopActiveCue((prev) => !prev);
      } else if (e.key.toLowerCase() === "e") {
        e.preventDefault();
        const nextMode: ShellMode = shellMode === "watch" ? "studio" : "watch";
        handleChangeShellMode(nextMode);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    handleUndo,
    handleRedo,
    handleSetFullscreen,
    handleChangeShellMode,
    onboardingOpen,
    setupGuideOpen,
    glossaryOpen,
    exportOpen,
    mkvModalOpen,
    streamModalOpen,
    exitConfirmOpen,
    isFullscreen,
    shellMode,
    playerSnapshot.source,
    playerSnapshot.muted,
    playerSnapshot.volume,
    playerAdapter,
  ]);

  const canInspectCurrentVideo = useMemo(
    () => canInspectMkvSource(playerSnapshot.source),
    [playerSnapshot.source]
  );

  const showMkvTrackControls = useMemo(() => {
    if (!canInspectCurrentVideo) return false;
    const source = playerSnapshot.source;
    if (
      source &&
      isAndroidContentSource(source) &&
      !mkvInspecting &&
      mkvInspectedUri === source.uri &&
      mkvTracks.length === 0 &&
      !mkvInspectError
    ) {
      return false;
    }
    return true;
  }, [
    canInspectCurrentVideo,
    playerSnapshot.source,
    mkvInspecting,
    mkvInspectedUri,
    mkvTracks.length,
    mkvInspectError,
  ]);

  const formatMkvTrackLabel = useCallback((track: MkvSubtitleTrack): string => {
    const meta: string[] = [];
    if (track.name?.trim()) meta.push(track.name.trim());
    if (track.language?.trim()) meta.push(track.language.trim().toUpperCase());
    meta.push(track.format.toUpperCase());
    return `Track #${track.trackNumber} (${meta.join(" · ")})`;
  }, []);

  const runMkvInspection = useCallback(
    async (
      source: {
        name: string;
        uri: string;
        rawPath?: string;
        isObjectUrl?: boolean;
      } | null
    ) => {
      const seq = mkvInspectSeqRef.current + 1;
      mkvInspectSeqRef.current = seq;
      setMkvExtractError(null);

      if (!source || !canInspectMkvSource(source)) {
        setMkvTracks([]);
        setMkvInspectedUri(null);
        setMkvInspecting(false);
        setMkvInspectError(null);
        return;
      }

      setMkvInspecting(true);
      setMkvInspectError(null);
      try {
        const tracks = await inspectMkvTracks(source);
        if (mkvInspectSeqRef.current !== seq) return;
        setMkvTracks(tracks);
        setMkvInspectedUri(source.uri);
      } catch (err) {
        if (mkvInspectSeqRef.current !== seq) return;
        const msg = err instanceof Error ? err.message : String(err);
        setMkvTracks([]);
        setMkvInspectedUri(source.uri);
        setMkvInspectError(msg);
      } finally {
        if (mkvInspectSeqRef.current === seq) {
          setMkvInspecting(false);
        }
      }
    },
    []
  );

  const handleOpenMkvModal = useCallback(() => {
    setMkvExtractError(null);
    setMkvModalOpen(true);
    if (
      playerSnapshot.source &&
      canInspectMkvSource(playerSnapshot.source) &&
      !mkvInspecting &&
      mkvInspectedUri !== playerSnapshot.source.uri
    ) {
      void runMkvInspection(playerSnapshot.source);
    }
  }, [
    playerSnapshot.source,
    mkvInspecting,
    mkvInspectedUri,
    runMkvInspection,
  ]);

  const extractAndLoadMkvTrack = useCallback(
    async (
      track: MkvSubtitleTrack,
      options: {
        openTranslate?: boolean;
        focusCurrentTimeCue?: boolean;
        isAuto?: boolean;
      } = {}
    ) => {
      const currentSource = playerSnapshot.source;
      if (!currentSource) return;

      const {
        openTranslate = false,
        focusCurrentTimeCue = false,
        isAuto = false,
      } = options;

      const seq = mkvExtractSeqRef.current + 1;
      mkvExtractSeqRef.current = seq;
      setMkvExtractingAction({ trackNumber: track.trackNumber, openTranslate });
      setMkvExtractError(null);
      autoExtractedVideoUriRef.current = currentSource.uri;

      if (isAuto) {
        setStudioEmbeddedNotice({
          kind: "extracting",
          message: `Loading embedded ${formatMkvTrackLabel(track)} into Studio…`,
          track,
        });
      }

      try {
        const extracted = await extractMkvTrack(
          currentSource,
          track.trackNumber
        );
        if (mkvExtractSeqRef.current !== seq) return;

        const targetFileName = buildExtractedSubtitleFileName(
          currentSource.name,
          track,
          extracted.format,
          extracted.suggestedFilename
        );
        const bytes = new TextEncoder().encode(extracted.content);
        const parsed = parseSubtitles(bytes, targetFileName);

        setUndoStack([]);
        setRedoStack([]);
        coalesceRef.current = null;
        revisionRef.current = 1;
        setDoc(parsed);
        setCurrentFilePath(undefined);
        setHasUnsavedEdits(false);
        setQcFilter("all");
        scheduleProjectPersist(parsed, true, undefined);

        // Start with Original subtitle preview until translation completes
        setOverlayMode("source");

        // Switch cleanly to Studio Mode without interrupting video playback
        if (!isAuto) {
          if (isFullscreen) {
            void handleSetFullscreen(false);
          }
          setShellMode("studio");
          setMkvModalOpen(false);
        }

        if (focusCurrentTimeCue && parsed.cues.length > 0) {
          const nearestIdx = findNearestCueIndexAtTime(
            parsed.cues,
            playerTimeMsRef.current
          );
          const targetCue =
            nearestIdx >= 0 ? parsed.cues[nearestIdx] : parsed.cues[0];
          setActiveCueId(targetCue.id);
          setScrollToCueRequest({
            cueId: targetCue.id,
            focusTarget: true,
            nonce: Date.now(),
          });
        } else {
          setActiveCueId(parsed.cues[0]?.id ?? null);
        }

        if (openTranslate) {
          setExtractTranslateBanner({
            message: `Extracted ${parsed.cues.length} cues from Track #${track.trackNumber} — choose target language & start translation`,
            suggestedSourceLang: track.language ?? null,
            nonce: Date.now(),
          });
          setStudioEmbeddedNotice(null);
          setStudioTab("translate");
        } else {
          setExtractTranslateBanner(null);
          setStudioEmbeddedNotice({
            kind: "auto-loaded",
            message: isAuto
              ? `Auto-loaded embedded ${formatMkvTrackLabel(track)} (${parsed.cues.length} cues)`
              : `Loaded embedded ${formatMkvTrackLabel(track)} (${parsed.cues.length} cues)`,
            track,
          });
        }

        if (!isAuto) {
          showToast(
            `Extracted Track #${track.trackNumber} (${parsed.cues.length} cues) → ${targetFileName}`
          );
        }
      } catch (err) {
        if (mkvExtractSeqRef.current !== seq) return;
        const msg = err instanceof Error ? err.message : String(err);
        setMkvExtractError(msg);
        if (isAuto) {
          setStudioEmbeddedNotice(null);
          showToast(`Failed to auto-load embedded subtitle track: ${msg}`);
        }
      } finally {
        if (mkvExtractSeqRef.current === seq) {
          setMkvExtractingAction(null);
        }
      }
    },
    [
      playerSnapshot.source,
      formatMkvTrackLabel,
      isFullscreen,
      handleSetFullscreen,
      scheduleProjectPersist,
      showToast,
    ]
  );

  const handleExtractMkvTrack = useCallback(
    (track: MkvSubtitleTrack, openTranslate: boolean) =>
      extractAndLoadMkvTrack(track, { openTranslate, isAuto: false }),
    [extractAndLoadMkvTrack]
  );

  // Automatically extract the preferred embedded MKV subtitle track when entering Studio Mode
  // (also handles inspection completing after Studio Mode is already open, or opening a new MKV in Studio Mode)
  useEffect(() => {
    const source = playerSnapshot.source;
    if (
      shellMode !== "studio" ||
      !source ||
      mkvInspecting ||
      mkvInspectedUri !== source.uri ||
      mkvTracks.length === 0 ||
      isTranslating
    ) {
      return;
    }

    if (autoExtractedVideoUriRef.current === source.uri) {
      return;
    }

    const activePlayerSubTrack =
      playerSnapshot.subtitleTracks.find(
        (t) => t.id === playerSnapshot.activeSubtitleTrackId
      ) ??
      lastNativeSubTrackRef.current ??
      null;
    const preferred = selectPreferredMkvTrack(
      mkvTracks,
      activePlayerSubTrack,
      playerSnapshot.subtitleTracks
    );

    let cancelled = false;
    void (async () => {
      await Promise.resolve();
      if (cancelled || autoExtractedVideoUriRef.current === source.uri) {
        return;
      }

      if (!preferred) {
        autoExtractedVideoUriRef.current = source.uri;
        pendingFocusCueAfterAutoExtractRef.current = false;
        setStudioEmbeddedNotice({
          kind: "bitmap-only",
          message:
            "Embedded subtitles are bitmap (PGS/VobSub) and require OCR.",
        });
        return;
      }

      if (hasUnsavedEdits && doc.cues.length > 0) {
        autoExtractedVideoUriRef.current = source.uri;
        pendingFocusCueAfterAutoExtractRef.current = false;
        setStudioEmbeddedNotice({
          kind: "dirty-available",
          message: `Embedded subtitles detected in this video — ${formatMkvTrackLabel(preferred)}`,
          track: preferred,
        });
        return;
      }

      const shouldFocusCue = pendingFocusCueAfterAutoExtractRef.current;
      pendingFocusCueAfterAutoExtractRef.current = false;
      await extractAndLoadMkvTrack(preferred, {
        isAuto: true,
        focusCurrentTimeCue: shouldFocusCue,
      });
    })();

    return () => {
      cancelled = true;
    };
  }, [
    shellMode,
    playerSnapshot.source,
    playerSnapshot.subtitleTracks,
    playerSnapshot.activeSubtitleTrackId,
    mkvInspecting,
    mkvInspectedUri,
    mkvTracks,
    isTranslating,
    hasUnsavedEdits,
    doc.cues.length,
    formatMkvTrackLabel,
    extractAndLoadMkvTrack,
  ]);

  const handleSelectTheme = (nextDark: boolean) => {
    setIsDark(nextDark);
    applyThemeChoice(nextDark);
    setDeviceSettings((prev) => ({
      ...prev,
      theme: nextDark ? "dark" : "light",
    }));
    void nativeProfileAdapter.saveDeviceSettings({
      theme: nextDark ? "dark" : "light",
    });
  };

  const handleToggleTheme = () => {
    handleSelectTheme(!isDark);
  };

  const handleOpenVideoFile = async () => {
    const result = await openVideoFile();
    if (result.cancelled) return;
    // Cancel any in-flight extraction from a previous video and reset auto-extract state
    mkvExtractSeqRef.current += 1;
    autoExtractedVideoUriRef.current = null;
    pendingFocusCueAfterAutoExtractRef.current = false;
    lastNativeSubTrackRef.current = null;
    setMkvExtractingAction(null);
    setMkvExtractError(null);
    setMkvTracks([]);
    setMkvInspectedUri(null);
    setStudioEmbeddedNotice(null);

    const nextSource = {
      name: result.name,
      uri: result.uri,
      rawPath: result.rawPath,
      isObjectUrl: result.isObjectUrl,
    };
    await playerAdapter.load(nextSource, { autoplay: false });
    showToast(`Loaded video: ${result.name}`);
    void runMkvInspection(nextSource);
  };

  const handleOpenStreamUrl = async (url: string) => {
    const trimmed = url.trim();
    if (!trimmed) return;
    mkvInspectSeqRef.current += 1;
    mkvExtractSeqRef.current += 1;
    autoExtractedVideoUriRef.current = null;
    pendingFocusCueAfterAutoExtractRef.current = false;
    lastNativeSubTrackRef.current = null;
    setMkvTracks([]);
    setMkvInspectedUri(null);
    setMkvInspecting(false);
    setMkvInspectError(null);
    setMkvExtractingAction(null);
    setMkvExtractError(null);
    setStudioEmbeddedNotice(null);

    await playerAdapter.load(
      {
        name: extractBaseFileName(trimmed) || trimmed,
        uri: trimmed,
        isObjectUrl: false,
      },
      { autoplay: false }
    );
    showToast(`Loaded stream: ${trimmed}`);
  };

  const handleChangeEngine = async (engine: VideoEnginePreference) => {
    await playerAdapter.setEnginePreference(engine);
    setDeviceSettings((prev) => ({ ...prev, videoEnginePreference: engine }));
    void nativeProfileAdapter.saveDeviceSettings({
      videoEnginePreference: engine,
    });
    showToast(`Video engine set to ${engine}`);
  };

  const handleSeekToCue = (cue: SubtitleCue) => {
    setActiveCueId(cue.id);
    if (playerSnapshot.source) {
      void playerAdapter.seek(cue.startMs);
    }
  };

  const handlePlayLoopCue = (cue: SubtitleCue) => {
    setActiveCueId(cue.id);
    if (loopActiveCue && activeCueId === cue.id) {
      setLoopActiveCue(false);
      return;
    }
    setLoopActiveCue(true);
    if (playerSnapshot.source) {
      void playerAdapter.seek(cue.startMs).then(() => playerAdapter.play());
    }
  };

  const handleEditCurrentCueFromWatch = () => {
    if (isFullscreen) {
      void handleSetFullscreen(false);
    }
    const source = playerSnapshot.source;
    const willAutoExtract =
      Boolean(source) &&
      canInspectMkvSource(source) &&
      autoExtractedVideoUriRef.current !== source?.uri &&
      (!hasUnsavedEdits || doc.cues.length === 0);

    if (willAutoExtract) {
      pendingFocusCueAfterAutoExtractRef.current = true;
    }

    const nearestIdx = findNearestCueIndexAtTime(
      doc.cues,
      playerSnapshot.currentTimeMs
    );
    const targetCue = nearestIdx >= 0 ? doc.cues[nearestIdx] : doc.cues[0];
    setShellMode("studio");
    setStudioTab("editor");
    setQcFilter("all");
    if (!willAutoExtract && targetCue) {
      setActiveCueId(targetCue.id);
      setScrollToCueRequest({
        cueId: targetCue.id,
        focusTarget: true,
        nonce: Date.now(),
      });
    }
  };

  const handleOpenFile = async () => {
    const result = await openSubtitleFile();
    if (result.cancelled) return;
    const parsed = parseSubtitles(result.bytes, result.fileName);
    setUndoStack([]);
    setRedoStack([]);
    coalesceRef.current = null;
    revisionRef.current = 1;
    setDoc(parsed);
    setCurrentFilePath(result.filePath);
    setHasUnsavedEdits(false);
    setExtractTranslateBanner(null);
    setStudioEmbeddedNotice(null);
    setActiveCueId(parsed.cues[0]?.id ?? null);
    setQcFilter("all");
    const hasTranslations = parsed.cues.some((c) =>
      Boolean(c.translatedText?.trim())
    );
    setOverlayMode(hasTranslations ? "target" : "source");
    scheduleProjectPersist(parsed, true, result.filePath);
    showToast(
      `Opened ${parsed.fileName} (${parsed.cues.length} cues, ${parsed.detectedEncoding})`
    );
  };

  const handleQuickSave = async () => {
    const serialized = serializeSubtitle(doc, {
      format: doc.sourceFormat === "ssa" ? "ass" : doc.sourceFormat,
      useTranslated: doc.cues.some((c) => Boolean(c.translatedText?.trim())),
      includeBom: false,
      lineEnding: "\n",
    });
    const res = await saveSubtitleFile({
      defaultName: doc.fileName,
      content: serialized.content,
      currentPath: currentFilePath,
    });
    if (res.saved) {
      if (res.filePath) setCurrentFilePath(res.filePath);
      setHasUnsavedEdits(false);
      showToast(`Saved ${res.fileName ?? doc.fileName}`);
    } else if (res.error) {
      showToast(res.error);
    }
  };

  const handleAutoRepair = () => {
    if (isTranslating) return;
    commitDocChange(
      (prev) => {
        const repaired = autoRepair(prev);
        showToast(
          `Auto-Repair: ${repaired.stats.clampedOverlaps} overlaps clamped, ${repaired.stats.fixedReversed} reversed fixed, ${repaired.stats.removedEmpty} empty removed.`
        );
        return repaired.doc;
      },
      { immediatePersist: true }
    );
  };

  const handleSplitCue = (cueId: string) => {
    if (isTranslating) return;
    commitDocChange(
      (prev) => {
        const res = splitCueInList(prev.cues, cueId);
        if (!res) return prev;
        setActiveCueId(res.secondId);
        return { ...prev, cues: res.cues };
      },
      { immediatePersist: true }
    );
  };

  const handleMergeWithNext = (cueId: string) => {
    if (isTranslating) return;
    commitDocChange(
      (prev) => {
        const res = mergeCueWithNext(prev.cues, cueId);
        if (!res) return prev;
        setActiveCueId(res.mergedId);
        return { ...prev, cues: res.cues };
      },
      { immediatePersist: true }
    );
  };

  const handleChangeSource = (cueId: string, nextText: string) => {
    if (isTranslating) return;
    commitDocChange(
      (prev) => ({
        ...prev,
        cues: prev.cues.map((c) =>
          c.id === cueId ? { ...c, rawText: nextText } : c
        ),
      }),
      { coalesceKey: `src:${cueId}` }
    );
  };

  const handleChangeTarget = (cueId: string, nextText: string) => {
    if (isTranslating) return;
    commitDocChange(
      (prev) => ({
        ...prev,
        cues: prev.cues.map((c) =>
          c.id === cueId
            ? { ...c, translatedText: nextText, userEdited: true }
            : c
        ),
      }),
      { coalesceKey: `trg:${cueId}` }
    );
  };

  const handleToggleLock = (cueId: string) => {
    if (isTranslating) return;
    commitDocChange(
      (prev) => ({
        ...prev,
        cues: prev.cues.map((c) =>
          c.id === cueId ? { ...c, userEdited: !c.userEdited } : c
        ),
      }),
      { immediatePersist: true }
    );
  };

  const handleApplyBatchUpdates = useCallback(
    (updates: Record<string, string>) => {
      const hasNonEmptyUpdate = Object.values(updates).some((v) =>
        Boolean(v?.trim())
      );
      if (hasNonEmptyUpdate) {
        setOverlayMode((prev) => (prev === "source" ? "target" : prev));
      }
      setDoc((prev) => {
        const next: SubtitleDocument = {
          ...prev,
          cues: prev.cues.map((cue) => {
            if (cue.userEdited) return cue;
            const translated = updates[cue.id];
            return translated !== undefined
              ? { ...cue, translatedText: translated }
              : cue;
          }),
        };
        scheduleProjectPersist(next, false);
        return next;
      });
    },
    [scheduleProjectPersist]
  );

  const handleApplyTranslatedDoc = useCallback(
    (nextDoc: SubtitleDocument) => {
      commitDocChange(() => nextDoc, { immediatePersist: true });
      const hasTranslated = nextDoc.cues.some((c) =>
        Boolean(c.translatedText?.trim())
      );
      if (hasTranslated) {
        setOverlayMode((prev) => (prev === "source" ? "target" : prev));
      }
    },
    [commitDocChange]
  );

  // Glossary persistence handlers
  const handleSaveGlossary = async (updated: GlossaryProfile) => {
    const saved = await nativeProfileAdapter.upsertGlossary(updated);
    setGlossaries((prev) =>
      prev.map((g) => (g.id === saved.id ? saved : g))
    );
  };

  const handleCreateGlossary = async (name: string) => {
    const now = Date.now();
    const created = await nativeProfileAdapter.upsertGlossary(
      sanitizeGlossaryProfile({
        id: generateGlossaryId("glossary"),
        name,
        terms: [],
        createdAt: now,
        updatedAt: now,
        schemaVersion: 1,
        revision: 1,
        deletedAt: null,
      })
    );
    setGlossaries((prev) => [created, ...prev]);
    setActiveGlossaryId(created.id);
    await nativeProfileAdapter.setActiveGlossaryId(created.id);
  };

  const handleDeleteGlossary = async (id: string) => {
    await nativeProfileAdapter.deleteGlossary(id);
    const remaining = await nativeProfileAdapter.listGlossaries();
    setGlossaries(remaining);
    const nextActive = remaining[0]?.id ?? DEFAULT_GLOSSARY_ID;
    setActiveGlossaryId(nextActive);
    await nativeProfileAdapter.setActiveGlossaryId(nextActive);
  };

  const handleSelectGlossary = async (id: string) => {
    setActiveGlossaryId(id);
    await nativeProfileAdapter.setActiveGlossaryId(id);
  };

  const handleToggleTermLock = async (enabled: boolean) => {
    setTermLockEnabled(enabled);
    await nativeProfileAdapter.setTermLockEnabled(enabled);
  };

  const handleSaveDeviceSettings = (settings: NativeDeviceSettings) => {
    setDeviceSettings((prev) => ({ ...prev, ...settings }));
    void nativeProfileAdapter.saveDeviceSettings(settings);
  };

  const handleWizardSaveSettings = (settings: NativeDeviceSettings) => {
    setDeviceSettings((prev) => ({ ...prev, ...settings }));
    setSettingsSyncNonce((n) => n + 1);
    void nativeProfileAdapter.saveDeviceSettings(settings);
  };

  const openSetupGuide = useCallback((tab: SetupGuideTab = "quickstart") => {
    setOpenMenuOpen(false);
    setMoreMenuOpen(false);
    setSetupGuideTab(tab);
    setSetupGuideOpen(true);
  }, []);

  const handleCompleteOnboarding = (options: {
    startMode: "watch" | "studio";
    openVideo?: boolean;
  }) => {
    setOnboardingOpen(false);
    setShellMode(options.startMode);
    if (options.openVideo) {
      void handleOpenVideoFile();
    }
  };

  const handleReplayOnboarding = () => {
    setSetupGuideOpen(false);
    setOnboardingOpen(true);
  };

  const activeTermCount = activeTerms.filter((t) => t.enabled).length;
  const devicePlatform = useMemo(
    () =>
      detectDevicePlatform(
        displayCapabilities.platform !== "browser"
          ? displayCapabilities.platform
          : runtimeState.info.platform
      ),
    [displayCapabilities.platform, runtimeState.info.platform]
  );

  const setupReadiness = useMemo(
    () =>
      evaluateSetupReadiness({
        settings: deviceSettings,
        glossaryTermCount: activeTermCount,
        videoEnginePreference: playerSnapshot.enginePreference,
        theme: isDark ? "dark" : "light",
      }),
    [
      deviceSettings,
      activeTermCount,
      playerSnapshot.enginePreference,
      isDark,
    ]
  );

  const isWatch = shellMode === "watch";
  const studioLeftWidthClass =
    studioSplitPreset === "compact"
      ? "lg:w-[36%]"
      : studioSplitPreset === "wide"
        ? "lg:w-[52%]"
        : "lg:w-[44%]";

  const previewCue = playingCues[0] ?? activeCue ?? null;
  const isPreviewCuePlaying = Boolean(playingCues[0]);

  const handleSubmitStreamModal = () => {
    const trimmed = streamModalUrl.trim();
    if (!trimmed) return;
    setStreamModalOpen(false);
    setStreamModalUrl("");
    void handleOpenStreamUrl(trimmed);
  };

  return (
    <div
      className={`flex flex-col bg-[#F8FAFC] text-slate-900 transition-colors dark:bg-[#0B101B] dark:text-slate-100 ${
        isWatch && !isFullscreen
          ? "h-dvh overflow-hidden"
          : isFullscreen
            ? "min-h-dvh"
            : "min-h-dvh lg:h-dvh lg:overflow-hidden"
      }`}
    >
      {/* Calm Single-Row 48px Header (padded below Android status bar + side cutouts; hidden via CSS in fullscreen) */}
      <header
        data-air-video-controls=""
        className={`safe-area-header sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-md dark:border-white/8 dark:bg-[#111827]/95 ${
          isFullscreen ? "hidden" : ""
        }`}
      >
        <div className="mx-auto flex h-12 max-w-[1600px] flex-nowrap items-center justify-between gap-2 px-2.5 sm:px-4">
          {/* Left: Compact Logo on Portrait Phones (<sm), Full Title + File Subtitle on sm+/md+ */}
          <div className="flex min-w-0 shrink-0 items-center gap-2 sm:flex-1 sm:gap-2.5">
            <BrandLogo size={26} title="Subtitle Studio" />
            <div className="hidden min-w-0 sm:block">
              <div className="flex items-baseline gap-2">
                <h1 className="truncate text-sm font-semibold tracking-tight text-slate-900 dark:text-white">
                  Subtitle Studio
                </h1>
                <span className="hidden truncate text-[11px] text-slate-500 md:inline dark:text-slate-400">
                  {doc.cues.length > 0
                    ? `${doc.fileName} · ${doc.cues.length} cues`
                    : "No subtitle loaded"}
                </span>
              </div>
            </div>
          </div>

          {/* Center: Single Authoritative Mode Switcher */}
          <div
            role="group"
            aria-label="Workspace mode"
            className="inline-flex shrink-0 items-center rounded-xl border border-slate-200 bg-slate-100 p-0.5 dark:border-white/8 dark:bg-[#0B101B]"
          >
            <button
              type="button"
              onClick={() => handleChangeShellMode("watch")}
              aria-pressed={isWatch}
              className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium transition sm:gap-1.5 sm:px-2.5 ${
                isWatch
                  ? "bg-white text-sky-700 shadow-xs dark:bg-[#182235] dark:text-sky-300"
                  : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
              }`}
            >
              <MonitorPlay className="h-3.5 w-3.5" />
              <span>Watch</span>
            </button>
            <button
              type="button"
              onClick={() => handleChangeShellMode("studio")}
              aria-pressed={!isWatch}
              className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium transition sm:gap-1.5 sm:px-2.5 ${
                !isWatch
                  ? "bg-white text-sky-700 shadow-xs dark:bg-[#182235] dark:text-sky-300"
                  : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>Studio</span>
            </button>
          </div>

          {/* Right: Uncluttered Action Cluster */}
          <div className="flex shrink-0 flex-nowrap items-center justify-end gap-1 sm:flex-1">
            {/* Open ▾ Dropdown Popover */}
            <div ref={openMenuRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setOpenMenuOpen((prev) => !prev);
                  setMoreMenuOpen(false);
                }}
                aria-expanded={openMenuOpen}
                aria-haspopup="menu"
                aria-label="Open media or subtitles"
                title="Open video or subtitle"
                className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-medium text-slate-700 transition hover:bg-slate-100 sm:px-2.5 dark:text-slate-200 dark:hover:bg-white/8"
              >
                <FolderOpen className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                <span className="hidden sm:inline">Open</span>
                <ChevronDown className="h-3 w-3 opacity-60" />
              </button>

              {openMenuOpen && (
                <div
                  data-air-video-controls=""
                  data-air-video-popover="true"
                  role="menu"
                  aria-label="Open media or subtitles"
                  className="absolute right-0 top-full z-50 mt-1.5 w-56 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl dark:border-white/10 dark:bg-[#182235]"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOpenMenuOpen(false);
                      void handleOpenVideoFile();
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-white/8"
                  >
                    <Film className="h-3.5 w-3.5 text-sky-500" />
                    <span>Open Video…</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOpenMenuOpen(false);
                      void handleOpenFile();
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-white/8"
                  >
                    <FolderOpen className="h-3.5 w-3.5 text-emerald-500" />
                    <span>Open Subtitle…</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOpenMenuOpen(false);
                      setStreamModalOpen(true);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-white/8"
                  >
                    <Globe className="h-3.5 w-3.5 text-indigo-400" />
                    <span>Open Stream URL…</span>
                  </button>

                  {showMkvTrackControls && (
                    <>
                      <div className="my-1 border-t border-slate-200 dark:border-white/8" />
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setOpenMenuOpen(false);
                          handleOpenMkvModal();
                        }}
                        className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-indigo-700 transition hover:bg-indigo-500/10 dark:text-indigo-300"
                      >
                        <span className="inline-flex items-center gap-2">
                          {mkvInspecting ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Languages className="h-3.5 w-3.5" />
                          )}
                          <span>Embedded MKV Tracks</span>
                        </span>
                        {!mkvInspecting && mkvTracks.length > 0 && (
                          <span className="rounded-full bg-indigo-500/20 px-1.5 py-0.2 text-[10px] font-semibold tabular-nums">
                            {mkvTracks.length}
                          </span>
                        )}
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>

            {/* Subtle Ghost Save Button with Unsaved Dot (shown on sm+ tablets/desktop; inside More ⋯ on portrait phones) */}
            <button
              type="button"
              onClick={() => void handleQuickSave()}
              aria-label="Save subtitle file"
              title={
                hasUnsavedEdits
                  ? "Save subtitle (unsaved edits)"
                  : "Save subtitle"
              }
              className="relative hidden h-8 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-slate-700 transition hover:bg-slate-100 sm:inline-flex dark:text-slate-200 dark:hover:bg-white/8"
            >
              <Save className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
              <span className="hidden md:inline">Save</span>
              {hasUnsavedEdits && (
                <span
                  aria-label="Unsaved changes"
                  className="h-1.5 w-1.5 rounded-full bg-amber-500"
                />
              )}
            </button>

            {/* Compact Undo / Redo Icon Buttons */}
            <div className="hidden items-center gap-0.5 sm:inline-flex">
              <button
                type="button"
                onClick={handleUndo}
                disabled={isTranslating || undoStack.length === 0}
                title="Undo (Ctrl/Cmd+Z)"
                aria-label="Undo"
                className="inline-flex h-8 w-7 items-center justify-center rounded-lg text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 disabled:opacity-35 dark:text-slate-300 dark:hover:bg-white/8 dark:hover:text-white"
              >
                <Undo2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={handleRedo}
                disabled={isTranslating || redoStack.length === 0}
                title="Redo (Ctrl/Cmd+Shift+Z)"
                aria-label="Redo"
                className="inline-flex h-8 w-7 items-center justify-center rounded-lg text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 disabled:opacity-35 dark:text-slate-300 dark:hover:bg-white/8 dark:hover:text-white"
              >
                <Redo2 className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Single Primary Blue Accent Button in Header */}
            <button
              type="button"
              onClick={() => setExportOpen(true)}
              aria-label="Export subtitle"
              title="Export subtitle"
              className="inline-flex h-8 items-center gap-1 rounded-lg bg-sky-600 px-2.5 text-xs font-semibold text-white transition hover:bg-sky-500 sm:gap-1.5 sm:px-3"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export</span>
            </button>

            {/* More (⋯) Dropdown Popover */}
            <div ref={moreMenuRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setMoreMenuOpen((prev) => !prev);
                  setOpenMenuOpen(false);
                }}
                aria-expanded={moreMenuOpen}
                aria-haspopup="menu"
                aria-label="More options"
                title="More options"
                className="relative inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/8 dark:hover:text-white"
              >
                <MoreHorizontal className="h-4 w-4" />
                {hasUnsavedEdits && (
                  <span
                    aria-hidden="true"
                    className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-amber-500 sm:hidden"
                  />
                )}
              </button>

              {moreMenuOpen && (
                <div
                  data-air-video-controls=""
                  data-air-video-popover="true"
                  role="menu"
                  aria-label="More options"
                  className="absolute right-0 top-full z-50 mt-1.5 w-56 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl dark:border-white/10 dark:bg-[#182235]"
                >
                  {/* Portrait phone Save / Undo / Redo actions (< sm) */}
                  <div className="space-y-1 sm:hidden">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        void handleQuickSave();
                      }}
                      className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-white/8"
                    >
                      <span className="inline-flex items-center gap-2">
                        <Save className="h-3.5 w-3.5 text-sky-500" />
                        <span>Save Subtitle</span>
                      </span>
                      {hasUnsavedEdits && (
                        <span className="rounded-full bg-amber-500/20 px-1.5 py-0.2 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                          Unsaved
                        </span>
                      )}
                    </button>

                    <div className="flex items-center gap-1 px-1 py-0.5">
                      <button
                        type="button"
                        disabled={isTranslating || undoStack.length === 0}
                        onClick={() => {
                          handleUndo();
                          setMoreMenuOpen(false);
                        }}
                        className="flex flex-1 items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:text-slate-200 dark:hover:bg-white/8"
                      >
                        <Undo2 className="h-3.5 w-3.5" />
                        Undo
                      </button>
                      <button
                        type="button"
                        disabled={isTranslating || redoStack.length === 0}
                        onClick={() => {
                          handleRedo();
                          setMoreMenuOpen(false);
                        }}
                        className="flex flex-1 items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:text-slate-200 dark:hover:bg-white/8"
                      >
                        <Redo2 className="h-3.5 w-3.5" />
                        Redo
                      </button>
                    </div>
                    <div className="my-1 border-t border-slate-200 dark:border-white/8" />
                  </div>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      setGlossaryOpen(true);
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-white/8"
                  >
                    <span className="inline-flex items-center gap-2">
                      <BookMarked className="h-3.5 w-3.5 text-indigo-500" />
                      <span>Glossary</span>
                    </span>
                    <span className="rounded-full bg-slate-100 px-1.5 py-0.2 text-[10px] font-semibold tabular-nums text-slate-600 dark:bg-white/10 dark:text-slate-300">
                      {activeTermCount}
                    </span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      handleToggleTheme();
                      setMoreMenuOpen(false);
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-white/8"
                  >
                    <span className="inline-flex items-center gap-2">
                      {isDark ? (
                        <Sun className="h-3.5 w-3.5 text-amber-400" />
                      ) : (
                        <Moon className="h-3.5 w-3.5 text-indigo-500" />
                      )}
                      <span>Theme</span>
                    </span>
                    <span className="text-[11px] text-slate-400">
                      {isDark ? "Dark" : "Light"}
                    </span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => openSetupGuide("quickstart")}
                    className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-white/8"
                  >
                    <span className="inline-flex items-center gap-2">
                      <HelpCircle className="h-3.5 w-3.5 text-sky-500" />
                      <span>Setup Guide</span>
                    </span>
                    {!setupReadiness.translationReady && (
                      <span className="h-1.5 w-1.5 rounded-full bg-sky-500" />
                    )}
                  </button>

                  <div className="my-1.5 border-t border-slate-200 dark:border-white/8" />
                  <div className="px-2.5 py-1 text-[11px] text-slate-400 dark:text-slate-500">
                    Subtitle Studio · v1.0.8
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      {toastMessage && !isFullscreen && (
        <div
          role="status"
          className="mx-auto mt-2 w-full max-w-[1600px] px-3 sm:px-4"
        >
          <div className="rounded-xl border border-sky-500/25 bg-sky-500/10 px-3.5 py-2 text-xs font-medium text-sky-900 dark:text-sky-200">
            {toastMessage}
          </div>
        </div>
      )}

      {/* Unified Persistent Layout — VideoViewport NEVER unmounts when switching Watch <-> Studio <-> Fullscreen */}
      <main
        className={
          isFullscreen
            ? "flex min-h-0 flex-1 flex-col"
            : `safe-area-main mx-auto flex w-full max-w-[1600px] flex-1 px-3 py-3 sm:px-4 ${
                isWatch
                  ? "min-h-0 flex-col"
                  : "flex-col lg:min-h-0 lg:overflow-hidden"
              }`
        }
      >
        <div
          className={
            isWatch || isFullscreen
              ? "flex min-h-0 flex-1 flex-col"
              : "flex flex-1 flex-col gap-3.5 lg:min-h-0 lg:flex-row"
          }
        >
          {/* Option 1 Studio Left Column: Dedicated to VideoViewport + Quiet Active Cue Card */}
          <div
            className={
              isWatch || isFullscreen
                ? "flex min-h-0 flex-1 flex-col"
                : `flex flex-col gap-3 lg:h-full lg:shrink-0 lg:overflow-y-auto ${studioLeftWidthClass}`
            }
          >
            <VideoViewport
              adapter={playerAdapter}
              snapshot={playerSnapshot}
              shellMode={shellMode}
              isFullscreen={isFullscreen}
              supportsFullscreen={displayCapabilities.supportsFullscreen}
              supportsOrientationLock={
                displayCapabilities.supportsOrientationLock
              }
              orientationMode={orientationMode}
              studioSplitPreset={studioSplitPreset}
              studioVideoCollapsed={studioVideoCollapsed}
              activeCues={studioOverlayActive ? playingCues : []}
              loopActiveCue={loopActiveCue}
              overlayMode={overlayMode}
              canInspectMkv={showMkvTrackControls}
              mkvTrackCount={mkvTracks.length}
              mkvInspecting={mkvInspecting}
              onOpenMkvTracks={handleOpenMkvModal}
              onOpenVideoFile={() => void handleOpenVideoFile()}
              onOpenStreamUrl={(url) => void handleOpenStreamUrl(url)}
              onToggleLoopActiveCue={() => setLoopActiveCue((prev) => !prev)}
              onChangeOverlayMode={handleChangeOverlayMode}
              onSelectSubtitleTrack={handleSelectSubtitleTrack}
              onChangeEngine={(eng) => void handleChangeEngine(eng)}
              onChangeShellMode={handleChangeShellMode}
              onEditCurrentCue={handleEditCurrentCueFromWatch}
              onToggleFullscreen={handleToggleFullscreen}
              onToggleOrientation={handleToggleOrientation}
              onChangeStudioSplitPreset={handleChangeStudioSplitPreset}
              onToggleStudioVideoCollapsed={() =>
                setStudioVideoCollapsed((prev) => !prev)
              }
              externalOverlayOpen={
                openMenuOpen ||
                moreMenuOpen ||
                onboardingOpen ||
                setupGuideOpen ||
                streamModalOpen ||
                exitConfirmOpen ||
                glossaryOpen ||
                exportOpen ||
                mkvModalOpen
              }
            />

            {/* Quiet Active Cue Preview Card underneath video in Studio Mode (auto-compacts on shorter landscape tablets) */}
            <div
              className={
                isWatch || isFullscreen
                  ? "hidden"
                  : "hidden rounded-2xl border border-slate-200 bg-white p-2.5 shadow-xs lg:block xl:p-3.5 dark:border-white/8 dark:bg-[#111827]"
              }
            >
              {previewCue ? (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        {isPreviewCuePlaying && (
                          <span className="h-1.5 w-1.5 rounded-full bg-sky-500" />
                        )}
                        {isPreviewCuePlaying ? "Now Playing" : "Active Cue"}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleSeekToCue(previewCue)}
                        title="Seek video to this cue"
                        className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-slate-700 transition hover:bg-sky-500/15 hover:text-sky-700 dark:bg-white/6 dark:text-slate-300 dark:hover:text-sky-300"
                      >
                        <Play className="h-2.5 w-2.5 text-sky-500" />
                        {formatSrtTimestamp(previewCue.startMs)} →{" "}
                        {formatSrtTimestamp(previewCue.endMs)}
                      </button>
                    </div>
                    {studioTab === "translate" && (
                      <button
                        type="button"
                        onClick={() => {
                          setStudioTab("editor");
                          setScrollToCueRequest({
                            cueId: previewCue.id,
                            focusTarget: false,
                            nonce: Date.now(),
                          });
                        }}
                        className="text-[11px] font-medium text-sky-600 hover:underline dark:text-sky-400"
                      >
                        Jump to Editor
                      </button>
                    )}
                  </div>

                  <div className="space-y-1 text-xs">
                    <p className="line-clamp-2 whitespace-pre-line text-slate-600 dark:text-slate-300">
                      {previewCue.rawText}
                    </p>
                    <p
                      className={`line-clamp-2 whitespace-pre-line ${
                        previewCue.translatedText?.trim()
                          ? "font-medium text-slate-900 dark:text-white"
                          : "italic text-slate-400 dark:text-slate-500"
                      }`}
                    >
                      {previewCue.translatedText?.trim() ||
                        "No translation yet"}
                    </p>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Open a video or subtitle file to preview cues.
                </p>
              )}
            </div>
          </div>

          {/* Option 1 Studio Right Column: Tabbed Editor (N) | Translate Workspace */}
          <div
            className={
              isWatch || isFullscreen
                ? "hidden"
                : "flex min-w-0 flex-1 flex-col gap-2.5 lg:h-full lg:min-h-0"
            }
          >
            {doc.cues.length > 0 && (
              <div className="flex items-center justify-between gap-2 px-0.5 text-[11px] text-slate-500 sm:hidden dark:text-slate-400">
                <span className="truncate font-medium text-slate-700 dark:text-slate-200">
                  {doc.fileName}
                </span>
                <span className="shrink-0 font-mono tabular-nums">
                  {doc.cues.length} cues
                </span>
              </div>
            )}
            {studioEmbeddedNotice && (
              <div
                role="status"
                className={`flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-2xl border px-3.5 py-2 text-xs ${
                  studioEmbeddedNotice.kind === "bitmap-only"
                    ? "border-amber-500/30 bg-amber-500/10 text-amber-900 dark:text-amber-200"
                    : studioEmbeddedNotice.kind === "dirty-available"
                      ? "border-sky-500/30 bg-sky-500/10 text-sky-900 dark:text-sky-200"
                      : "border-indigo-500/30 bg-indigo-500/10 text-indigo-900 dark:text-indigo-200"
                }`}
              >
                <div className="flex min-w-0 items-center gap-2">
                  {studioEmbeddedNotice.kind === "extracting" ? (
                    <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-indigo-500" />
                  ) : (
                    <Languages className="h-3.5 w-3.5 shrink-0" />
                  )}
                  <span className="truncate font-medium">
                    {studioEmbeddedNotice.message}
                  </span>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  {studioEmbeddedNotice.kind === "dirty-available" &&
                    studioEmbeddedNotice.track && (
                      <button
                        type="button"
                        onClick={() =>
                          void extractAndLoadMkvTrack(
                            studioEmbeddedNotice.track!,
                            { isAuto: false }
                          )
                        }
                        className="rounded-lg bg-sky-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-sky-500"
                      >
                        Load Track #{studioEmbeddedNotice.track.trackNumber}
                      </button>
                    )}

                  {studioEmbeddedNotice.kind !== "extracting" && (
                    <button
                      type="button"
                      onClick={handleOpenMkvModal}
                      className="rounded-lg border border-current/25 bg-white/70 px-2.5 py-1 text-[11px] font-semibold hover:bg-white dark:bg-[#0B101B]/70 dark:hover:bg-[#0B101B]"
                    >
                      {studioEmbeddedNotice.kind === "auto-loaded"
                        ? "Switch Track"
                        : "Choose Track"}
                    </button>
                  )}

                  {studioEmbeddedNotice.kind !== "extracting" && (
                    <button
                      type="button"
                      onClick={() => setStudioEmbeddedNotice(null)}
                      aria-label="Dismiss embedded subtitle notice"
                      className="rounded-md p-1 opacity-70 hover:opacity-100"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Top Tab Strip: Editor (N) | Translate */}
            <div className="flex shrink-0 items-center justify-between gap-2">
              <div
                role="tablist"
                aria-label="Studio workspace panel"
                className="inline-flex items-center rounded-xl border border-slate-200 bg-slate-100 p-0.5 dark:border-white/8 dark:bg-[#111827]"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={studioTab === "editor"}
                  onClick={() => setStudioTab("editor")}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                    studioTab === "editor"
                      ? "bg-white text-slate-900 shadow-xs dark:bg-[#182235] dark:text-white"
                      : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                  }`}
                >
                  <span>Editor</span>
                  <span className="rounded-full bg-slate-200/80 px-1.5 py-0.2 font-mono text-[10px] tabular-nums text-slate-600 dark:bg-white/10 dark:text-slate-300">
                    {doc.cues.length}
                  </span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={studioTab === "translate"}
                  onClick={() => setStudioTab("translate")}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                    studioTab === "translate"
                      ? "bg-white text-slate-900 shadow-xs dark:bg-[#182235] dark:text-white"
                      : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                  }`}
                >
                  <Sparkles className="h-3.5 w-3.5 text-sky-500" />
                  <span>Translate</span>
                  {isTranslating && (
                    <span
                      aria-label="Translation in progress"
                      className="h-2 w-2 animate-pulse rounded-full bg-sky-500"
                    />
                  )}
                </button>
              </div>

              <span className="hidden font-mono text-[11px] tabular-nums text-slate-400 sm:inline">
                {studioTab === "editor"
                  ? `${filteredCues.length}/${doc.cues.length} cues`
                  : isTranslating
                    ? "Translating…"
                    : `${doc.cues.filter((c) => Boolean(c.translatedText?.trim())).length}/${doc.cues.length} translated`}
              </span>
            </div>

            {/* Editor Panel (kept mounted via CSS hidden so tab switching is instant) */}
            <div
              role="tabpanel"
              aria-label="Subtitle cue editor"
              className={
                studioTab === "editor"
                  ? "flex min-h-0 flex-1 flex-col gap-2.5"
                  : "hidden"
              }
            >
              {/* Single-Row Horizontally Scrollable QC Strip */}
              <div className="flex shrink-0 flex-nowrap items-center gap-1.5 overflow-x-auto rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 no-scrollbar dark:border-white/8 dark:bg-[#111827]">
                <select
                  aria-label="QC preset"
                  value={qcProfile}
                  onChange={(e) => setQcProfile(e.target.value as QcProfileId)}
                  className="shrink-0 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-800 outline-none focus:border-sky-500 dark:border-white/10 dark:bg-[#0B101B] dark:text-slate-200"
                >
                  {(["youtube", "netflix-adult", "netflix-kids"] as const).map(
                    (id) => (
                      <option key={id} value={id}>
                        {QC_PROFILES[id].label}
                      </option>
                    )
                  )}
                </select>

                <button
                  type="button"
                  disabled={isTranslating}
                  onClick={handleAutoRepair}
                  title="Fix overlapping & reversed timestamps"
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700 transition hover:bg-slate-100 disabled:opacity-45 dark:border-white/10 dark:bg-[#0B101B] dark:text-slate-200 dark:hover:bg-white/8"
                >
                  <Wrench className="h-3 w-3 text-amber-500" />
                  <span>Auto-Repair</span>
                </button>

                <button
                  type="button"
                  onClick={() => setFollowPlayback((prev) => !prev)}
                  aria-pressed={followPlayback}
                  title="Auto-scroll cue list to follow playback"
                  className={`inline-flex shrink-0 items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition ${
                    followPlayback
                      ? "border-sky-500/35 bg-sky-500/12 text-sky-700 dark:text-sky-300"
                      : "border-slate-200 bg-slate-50 text-slate-600 dark:border-white/10 dark:bg-[#0B101B] dark:text-slate-400"
                  }`}
                >
                  <ListVideo className="h-3 w-3" />
                  <span>Follow</span>
                </button>

                <span
                  aria-hidden="true"
                  className="mx-0.5 h-4 w-px shrink-0 bg-slate-200 dark:bg-white/10"
                />

                {(
                  [
                    { id: "all", label: "All", count: doc.cues.length },
                    { id: "flagged", label: "Flagged", count: qcCounts.flagged },
                    {
                      id: "high-cps",
                      label: "High CPS",
                      count: qcCounts.highCps,
                    },
                    {
                      id: "too-long",
                      label: "Too Long",
                      count: qcCounts.tooLong,
                    },
                    {
                      id: "overlap",
                      label: "Overlaps",
                      count: qcCounts.overlap,
                    },
                    {
                      id: "glossary-mismatch",
                      label: "Glossary",
                      count: qcCounts.glossaryMismatch,
                    },
                    {
                      id: "empty-translation",
                      label: "Untranslated",
                      count: qcCounts.emptyTranslation,
                    },
                  ] as const
                ).map((pill) => (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => setQcFilter(pill.id)}
                    className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
                      qcFilter === pill.id
                        ? "bg-sky-600 text-white"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-white/6 dark:text-slate-300 dark:hover:bg-white/10"
                    }`}
                  >
                    <span>{pill.label}</span>
                    <span className="font-mono text-[10px] tabular-nums opacity-80">
                      {pill.count}
                    </span>
                  </button>
                ))}
              </div>

              <NativeCueGrid
                cues={filteredCues}
                allCueIndexById={allCueIndexById}
                totalCueCount={doc.cues.length}
                qcByCueId={qcSummary.byCueId}
                activeCueId={activeCue?.id ?? null}
                playingCueIds={playingCueIds}
                loopingCueId={loopActiveCue ? (activeCue?.id ?? null) : null}
                followPlayback={followPlayback}
                scrollToCueRequest={scrollToCueRequest}
                isTranslating={isTranslating}
                onSelectCue={setActiveCueId}
                onSeekToCue={handleSeekToCue}
                onPlayLoopCue={handlePlayLoopCue}
                onChangeSource={handleChangeSource}
                onChangeTarget={handleChangeTarget}
                onToggleLock={handleToggleLock}
                onSplitCue={handleSplitCue}
                onMergeWithNext={handleMergeWithNext}
                onOpenVideoFile={() => void handleOpenVideoFile()}
                onOpenSubtitleFile={() => void handleOpenFile()}
              />
            </div>

            {/* Translate Panel (ALWAYS mounted via CSS hidden so switching tabs never cancels active translations) */}
            <div
              role="tabpanel"
              aria-label="Subtitle translation"
              className={
                studioTab === "translate"
                  ? "flex min-h-0 flex-1 flex-col"
                  : "hidden"
              }
            >
              <NativeTranslatePanel
                doc={doc}
                qcProfile={qcProfile}
                termLockTerms={activeTerms}
                termLockEnabled={termLockEnabled}
                isTranslating={isTranslating}
                initialSettings={deviceSettings}
                settingsSyncNonce={settingsSyncNonce}
                extractBanner={extractTranslateBanner}
                onDismissExtractBanner={() => setExtractTranslateBanner(null)}
                onOpenSetupGuide={() => openSetupGuide("translation")}
                onSetTranslating={setIsTranslating}
                onApplyBatchUpdates={handleApplyBatchUpdates}
                onApplyTranslatedDoc={handleApplyTranslatedDoc}
                onSaveDeviceSettings={handleSaveDeviceSettings}
              />
            </div>
          </div>
        </div>
      </main>

      {/* Open Stream URL Dialog */}
      {streamModalOpen && (
        <div
          data-air-video-controls=""
          role="dialog"
          aria-modal="true"
          aria-label="Open stream URL"
          onClick={() => setStreamModalOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl dark:border-white/10 dark:bg-[#111827]"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Globe className="h-4 w-4 text-sky-500" />
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Open Stream URL
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setStreamModalOpen(false)}
                aria-label="Close stream URL dialog"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-white/8 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <input
              type="url"
              autoFocus
              value={streamModalUrl}
              onChange={(e) => setStreamModalUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleSubmitStreamModal();
                if (e.key === "Escape") setStreamModalOpen(false);
              }}
              placeholder="https://example.com/video.mp4 or .m3u8"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-white/10 dark:bg-[#0B101B] dark:text-white"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setStreamModalOpen(false)}
                className="rounded-lg px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/8"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSubmitStreamModal}
                className="rounded-lg bg-sky-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-sky-500"
              >
                Load Stream
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Android Back Double-Check Exit Confirmation Dialog */}
      {exitConfirmOpen && (
        <div
          data-air-video-controls=""
          role="dialog"
          aria-modal="true"
          aria-label="Exit Subtitle Studio"
          onClick={() => setExitConfirmOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm space-y-3.5 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-white/10 dark:bg-[#111827]"
          >
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-500/12 text-rose-600 dark:text-rose-400">
                <LogOut className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Exit Subtitle Studio?
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Are you sure you want to exit the app?
                </p>
              </div>
            </div>

            {hasUnsavedEdits && (
              <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
                You have unsaved subtitle changes. Local auto-save keeps your
                project, or stay to save/export first.
              </p>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                autoFocus
                onClick={() => setExitConfirmOpen(false)}
                className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:border-white/10 dark:bg-[#182235] dark:text-slate-200 dark:hover:bg-white/10"
              >
                Stay
              </button>
              <button
                type="button"
                onClick={() => {
                  setExitConfirmOpen(false);
                  void exitNativeApp();
                }}
                className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-rose-500"
              >
                Exit App
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modals */}
      <NativeGlossaryModal
        open={glossaryOpen}
        glossaries={glossaries}
        activeGlossaryId={activeGlossaryId}
        termLockEnabled={termLockEnabled}
        onClose={() => setGlossaryOpen(false)}
        onSelectGlossary={(id) => void handleSelectGlossary(id)}
        onToggleTermLock={(enabled) => void handleToggleTermLock(enabled)}
        onCreateGlossary={(name) => void handleCreateGlossary(name)}
        onDeleteGlossary={(id) => void handleDeleteGlossary(id)}
        onSaveGlossary={(updated) => void handleSaveGlossary(updated)}
      />

      <NativeExportModal
        open={exportOpen}
        doc={doc}
        activeCue={activeCue}
        onClose={() => setExportOpen(false)}
        onExportSaved={(filePath, fileName) => {
          if (filePath) setCurrentFilePath(filePath);
          setHasUnsavedEdits(false);
          showToast(`Exported ${fileName ?? doc.fileName}`);
        }}
      />

      <MkvTrackModal
        open={mkvModalOpen}
        videoName={playerSnapshot.source?.name ?? null}
        tracks={mkvTracks}
        inspecting={mkvInspecting}
        inspectError={mkvInspectError}
        extractingAction={mkvExtractingAction}
        extractError={mkvExtractError}
        hasUnsavedStudioEdits={hasUnsavedEdits}
        currentCueCount={doc.cues.length}
        onClose={() => setMkvModalOpen(false)}
        onRefresh={() => void runMkvInspection(playerSnapshot.source)}
        onExtractTrack={(track, openTranslate) =>
          void handleExtractMkvTrack(track, openTranslate)
        }
        onOpenVideoGuide={() => {
          setMkvModalOpen(false);
          openSetupGuide("video-mkv");
        }}
      />

      <OnboardingWizard
        open={onboardingOpen}
        platform={devicePlatform}
        isDark={isDark}
        initialSettings={deviceSettings}
        onSelectTheme={handleSelectTheme}
        onSaveSettings={handleWizardSaveSettings}
        onComplete={handleCompleteOnboarding}
        onSkip={handleSkipOnboarding}
      />

      <SetupGuideModal
        open={setupGuideOpen}
        initialTab={setupGuideTab}
        platform={devicePlatform}
        settings={deviceSettings}
        readiness={setupReadiness}
        hasLoadedVideo={Boolean(playerSnapshot.source)}
        canInspectMkv={showMkvTrackControls}
        mkvTrackCount={mkvTracks.length}
        onClose={() => setSetupGuideOpen(false)}
        onOpenVideo={() => void handleOpenVideoFile()}
        onOpenTranslateTab={() => {
          handleChangeShellMode("studio");
          setStudioTab("translate");
        }}
        onOpenMkvTracks={handleOpenMkvModal}
        onReplayOnboarding={handleReplayOnboarding}
      />
    </div>
  );
}
