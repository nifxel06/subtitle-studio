import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  QC_PROFILES,
  analyzeSubtitles,
  autoRepair,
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
  Cpu,
  Download,
  Film,
  FolderOpen,
  Languages,
  ListVideo,
  Loader2,
  MonitorPlay,
  Moon,
  Redo2,
  Save,
  SlidersHorizontal,
  Sun,
  Undo2,
  Wrench,
  X,
} from "lucide-react";
import { BrandLogo } from "./components/BrandLogo";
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
import { MkvTrackModal } from "./components/player/MkvTrackModal";
import { VideoViewport } from "./components/player/VideoViewport";
import {
  WakeLockController,
  canInspectMkvSource,
  createPlayerAdapter,
  extractBaseFileName,
  extractMkvTrack,
  findActiveCuesAtTime,
  findNearestCueIndexAtTime,
  getBrowserFallbackCapabilities,
  getDisplayCapabilities,
  inspectMkvTracks,
  isAndroidContentSource,
  nativeProfileAdapter,
  openSubtitleFile,
  openVideoFile,
  saveSubtitleFile,
  selectPreferredMkvTrack,
  setNativeFullscreen,
  setOrientationLock,
  shouldWrapLoop,
  type DisplayCapabilities,
  type LoopRange,
  type MkvSubtitleTrack,
  type NativeDeviceSettings,
  type OrientationMode,
  type PlayerSnapshot,
  type StudioSplitPreset,
  type VideoEnginePreference,
} from "./lib/native";
import {
  SAMPLE_GLOSSARY_TERMS,
  SAMPLE_SRT_SOURCE,
  SAMPLE_SUBTITLE_FILENAME,
  SAMPLE_TRANSLATIONS_WITH_DRIFT,
} from "./lib/sampleSubtitle";
import { getAppRuntimeInfo, type AppRuntimeInfo } from "./lib/tauriRuntime";

type ShellMode = "watch" | "studio";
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

function createSampleDocument(): SubtitleDocument {
  const bytes = new TextEncoder().encode(SAMPLE_SRT_SOURCE);
  const base = parseSubtitles(bytes, SAMPLE_SUBTITLE_FILENAME);
  return {
    ...base,
    cues: base.cues.map((cue, idx) => ({
      ...cue,
      translatedText: SAMPLE_TRANSLATIONS_WITH_DRIFT[idx] ?? "",
    })),
  };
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
  const [qcProfile, setQcProfile] = useState<QcProfileId>("netflix-adult");
  const [qcFilter, setQcFilter] = useState<QcFilter>("all");
  const [doc, setDoc] = useState<SubtitleDocument>(createSampleDocument);
  const [currentFilePath, setCurrentFilePath] = useState<string | undefined>(
    undefined
  );
  const [activeCueId, setActiveCueId] = useState<string | null>(null);
  const [isTranslating, setIsTranslating] = useState(false);

  // Persistent PlayerAdapter & reactive snapshot (never recreated across Watch/Studio toggles)
  const [playerAdapter] = useState(() => createPlayerAdapter());
  const [playerSnapshot, setPlayerSnapshot] = useState<PlayerSnapshot>(() =>
    playerAdapter.getSnapshot()
  );
  const [followPlayback, setFollowPlayback] = useState<boolean>(true);
  const [loopActiveCue, setLoopActiveCue] = useState<boolean>(false);
  const [overlayMode, setOverlayMode] =
    useState<SubtitleOverlayMode>("bilingual");
  const [scrollToCueRequest, setScrollToCueRequest] =
    useState<ScrollToCueRequest | null>(null);
  const lastLoopWrapAtRef = useRef<number>(0);

  // M4: Cross-platform Fullscreen, Orientation Lock, Wake-Lock & Responsive Studio Split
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

  // Glossaries & Term Lock
  const [glossaries, setGlossaries] = useState<GlossaryProfile[]>(() => [
    sanitizeGlossaryProfile({
      id: DEFAULT_GLOSSARY_ID,
      name: DEFAULT_GLOSSARY_NAME,
      terms: SAMPLE_GLOSSARY_TERMS,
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
  const [isDefaultSampleDoc, setIsDefaultSampleDoc] = useState(true);

  // Embedded MKV track inspection & extraction state
  const [mkvModalOpen, setMkvModalOpen] = useState(false);
  const [mkvTracks, setMkvTracks] = useState<MkvSubtitleTrack[]>([]);
  const [mkvInspectedUri, setMkvInspectedUri] = useState<string | null>(null);
  const [mkvInspecting, setMkvInspecting] = useState(false);
  const [mkvInspectError, setMkvInspectError] = useState<string | null>(null);
  const [mkvExtractingTrack, setMkvExtractingTrack] = useState<number | null>(
    null
  );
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
  const translatePanelRef = useRef<HTMLDivElement | null>(null);

  const [deviceSettings, setDeviceSettings] = useState<NativeDeviceSettings>(
    {}
  );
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

      const isFreshDefault =
        hydratedGlossaries.glossaries.length === 1 &&
        hydratedGlossaries.glossaries[0].id === DEFAULT_GLOSSARY_ID &&
        hydratedGlossaries.glossaries[0].terms.length === 0 &&
        savedProjects.length === 0;

      if (isFreshDefault) {
        const seeded = await nativeProfileAdapter.upsertGlossary({
          ...hydratedGlossaries.glossaries[0],
          terms: SAMPLE_GLOSSARY_TERMS,
          updatedAt: Date.now(),
        });
        if (!active) return;
        setGlossaries([seeded]);
        setActiveGlossaryId(seeded.id);
      } else {
        setGlossaries(hydratedGlossaries.glossaries);
        setActiveGlossaryId(hydratedGlossaries.activeGlossaryId);
      }

      setTermLockEnabled(hydratedGlossaries.termLockEnabled);
      setDeviceSettings(savedSettings);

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
        setIsDefaultSampleDoc(false);
        setActiveCueId(latest.doc.cues[0]?.id ?? null);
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

        setIsDefaultSampleDoc(false);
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
      setIsFullscreen(next);
      await setNativeFullscreen(next);
      if (!next && orientationMode !== "auto") {
        setOrientationMode("auto");
        await setOrientationLock("auto");
      }
    },
    [orientationMode]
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

  // Focus-safe & modal-safe global keyboard shortcuts (Undo/Redo + Playback + Fullscreen controls)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey) {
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
        glossaryOpen ||
        exportOpen ||
        mkvModalOpen ||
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
    glossaryOpen,
    exportOpen,
    mkvModalOpen,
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
      setMkvExtractingTrack(track.trackNumber);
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

        const bytes = new TextEncoder().encode(extracted.content);
        const parsed = parseSubtitles(bytes, extracted.suggestedFilename);

        setUndoStack([]);
        setRedoStack([]);
        coalesceRef.current = null;
        revisionRef.current = 1;
        setDoc(parsed);
        setCurrentFilePath(undefined);
        setIsDefaultSampleDoc(false);
        setHasUnsavedEdits(false);
        setQcFilter("all");
        scheduleProjectPersist(parsed, true, undefined);

        // Make sure Studio edits/translations immediately preview over the video
        if (openTranslate) {
          setOverlayMode("bilingual");
        } else {
          setOverlayMode((prev) => (prev === "off" ? "source" : prev));
        }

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
          requestAnimationFrame(() => {
            translatePanelRef.current?.scrollIntoView({
              behavior: "smooth",
              block: "nearest",
            });
          });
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
            `Extracted Track #${track.trackNumber} (${parsed.cues.length} cues) → ${extracted.suggestedFilename}`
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
          setMkvExtractingTrack(null);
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
      ) ?? null;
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

      if (hasUnsavedEdits && !isDefaultSampleDoc) {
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
    isDefaultSampleDoc,
    formatMkvTrackLabel,
    extractAndLoadMkvTrack,
  ]);

  const handleToggleTheme = () => {
    const nextDark = !isDark;
    setIsDark(nextDark);
    applyThemeChoice(nextDark);
    void nativeProfileAdapter.saveDeviceSettings({
      theme: nextDark ? "dark" : "light",
    });
  };

  const handleOpenVideoFile = async () => {
    const result = await openVideoFile();
    if (result.cancelled) return;
    // Cancel any in-flight extraction from a previous video and reset auto-extract state
    mkvExtractSeqRef.current += 1;
    autoExtractedVideoUriRef.current = null;
    pendingFocusCueAfterAutoExtractRef.current = false;
    setMkvExtractingTrack(null);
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
    setMkvTracks([]);
    setMkvInspectedUri(null);
    setMkvInspecting(false);
    setMkvInspectError(null);
    setMkvExtractingTrack(null);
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
      (!hasUnsavedEdits || isDefaultSampleDoc);

    if (willAutoExtract) {
      pendingFocusCueAfterAutoExtractRef.current = true;
    }

    const nearestIdx = findNearestCueIndexAtTime(
      doc.cues,
      playerSnapshot.currentTimeMs
    );
    const targetCue = nearestIdx >= 0 ? doc.cues[nearestIdx] : doc.cues[0];
    setShellMode("studio");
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
    setIsDefaultSampleDoc(false);
    setHasUnsavedEdits(false);
    setExtractTranslateBanner(null);
    setStudioEmbeddedNotice(null);
    setActiveCueId(parsed.cues[0]?.id ?? null);
    setQcFilter("all");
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

  const activeTermCount = activeTerms.filter((t) => t.enabled).length;
  const isWatch = shellMode === "watch";
  const studioLeftWidthClass =
    studioSplitPreset === "compact"
      ? "lg:w-[36%]"
      : studioSplitPreset === "wide"
        ? "lg:w-[52%]"
        : "lg:w-[44%]";

  return (
    <div className="flex min-h-screen flex-col bg-[#F8FAFC] text-slate-900 transition-colors dark:bg-[#090D16] dark:text-slate-100">
      {/* Header Toolbar (hidden via CSS in fullscreen so VideoViewport never unmounts) */}
      <header
        className={`sticky top-0 z-30 border-b border-slate-200/90 bg-white/95 backdrop-blur dark:border-slate-800/80 dark:bg-[#131C31]/95 ${
          isFullscreen ? "hidden" : ""
        }`}
      >
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2.5 px-3 py-2.5 sm:px-4">
          {/* Brand */}
          <div className="flex items-center gap-2.5">
            <BrandLogo size={32} title="Subtitle Studio" />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="truncate text-sm font-semibold tracking-tight text-slate-900 dark:text-white">
                  Subtitle Studio
                </h1>
                <span className="rounded-full border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-[10px] font-medium text-sky-700 dark:text-sky-300">
                  Native M4
                </span>
              </div>
              <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                {doc.fileName} • {doc.cues.length} cues
              </p>
            </div>
          </div>

          {/* Primary File & Edit Actions */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => void handleOpenVideoFile()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/30 bg-sky-500/10 px-2.5 py-1.5 text-xs font-medium text-sky-700 hover:bg-sky-500/20 dark:text-sky-300"
            >
              <Film className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Open Video</span>
            </button>

            {showMkvTrackControls && (
              <button
                type="button"
                onClick={handleOpenMkvModal}
                className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/35 bg-indigo-500/10 px-2.5 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-500/20 dark:text-indigo-300"
              >
                {mkvInspecting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Languages className="h-3.5 w-3.5" />
                )}
                <span>MKV Tracks</span>
                {!mkvInspecting && mkvTracks.length > 0 && (
                  <span className="rounded-full bg-indigo-500/20 px-1.5 py-0.2 text-[10px] font-semibold">
                    {mkvTracks.length}
                  </span>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={() => void handleOpenFile()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-[#090D16] dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <FolderOpen className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
              <span className="hidden sm:inline">Open Sub</span>
            </button>

            <button
              type="button"
              onClick={() => void handleQuickSave()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-[#090D16] dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Save className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              <span className="hidden sm:inline">Save</span>
            </button>

            <button
              type="button"
              onClick={() => setExportOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-sky-500"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export</span>
            </button>

            <button
              type="button"
              onClick={() => setGlossaryOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-[#090D16] dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <BookMarked className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
              <span>Glossary ({activeTermCount})</span>
            </button>

            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-[#090D16]">
              <button
                type="button"
                onClick={handleUndo}
                disabled={isTranslating || undoStack.length === 0}
                title="Undo (Ctrl/Cmd+Z)"
                aria-label="Undo"
                className="rounded-md p-1.5 text-slate-700 hover:bg-white disabled:opacity-40 dark:text-slate-200 dark:hover:bg-[#131C31]"
              >
                <Undo2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={handleRedo}
                disabled={isTranslating || redoStack.length === 0}
                title="Redo (Ctrl/Cmd+Shift+Z)"
                aria-label="Redo"
                className="rounded-md p-1.5 text-slate-700 hover:bg-white disabled:opacity-40 dark:text-slate-200 dark:hover:bg-[#131C31]"
              >
                <Redo2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Mode Switcher + IPC Pill + Theme */}
          <div className="flex items-center gap-2">
            <div
              role="group"
              aria-label="Workspace mode"
              className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-[#090D16]"
            >
              <button
                type="button"
                onClick={() => handleChangeShellMode("watch")}
                aria-pressed={isWatch}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                  isWatch
                    ? "bg-white text-sky-700 shadow-xs dark:bg-[#131C31] dark:text-sky-300"
                    : "text-slate-600 dark:text-slate-400"
                }`}
              >
                <MonitorPlay className="h-3.5 w-3.5" />
                <span className="hidden md:inline">Watch</span>
              </button>
              <button
                type="button"
                onClick={() => handleChangeShellMode("studio")}
                aria-pressed={!isWatch}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                  !isWatch
                    ? "bg-white text-sky-700 shadow-xs dark:bg-[#131C31] dark:text-sky-300"
                    : "text-slate-600 dark:text-slate-400"
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span className="hidden md:inline">Studio</span>
              </button>
            </div>

            <div
              className="hidden items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] text-slate-600 xl:inline-flex dark:border-slate-700 dark:bg-[#090D16] dark:text-slate-300"
              title={`Runtime: ${runtimeState.info.mode} (${runtimeState.info.platform}/${runtimeState.info.arch})`}
            >
              <Cpu className="h-3 w-3 text-sky-500" />
              <span>
                {runtimeState.loading
                  ? "IPC…"
                  : runtimeState.isTauri
                    ? `${runtimeState.info.platform}/${runtimeState.info.arch}`
                    : "Browser Preview"}
              </span>
            </div>

            <button
              type="button"
              onClick={handleToggleTheme}
              aria-label={
                isDark ? "Switch to light theme" : "Switch to dark theme"
              }
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-[#090D16] dark:text-slate-200 dark:hover:bg-slate-800"
            >
              {isDark ? (
                <Sun className="h-4 w-4 text-amber-400" />
              ) : (
                <Moon className="h-4 w-4 text-indigo-600" />
              )}
            </button>
          </div>
        </div>
      </header>

      {toastMessage && !isFullscreen && (
        <div
          role="status"
          className="mx-auto mt-2.5 w-full max-w-[1440px] px-3 sm:px-4"
        >
          <div className="rounded-xl border border-sky-500/30 bg-sky-500/10 px-3.5 py-2 text-xs font-medium text-sky-900 dark:text-sky-200">
            {toastMessage}
          </div>
        </div>
      )}

      {/* Unified Persistent Layout — VideoViewport NEVER unmounts when switching Watch <-> Studio <-> Fullscreen */}
      <main
        className={
          isFullscreen
            ? "flex min-h-0 flex-1 flex-col"
            : `mx-auto flex w-full max-w-[1440px] flex-1 px-3 py-3 sm:px-4 sm:py-4 ${
                isWatch ? "min-h-0 flex-col" : "flex-col"
              }`
        }
      >
        <div
          className={
            isWatch || isFullscreen
              ? "flex min-h-0 flex-1 flex-col"
              : "flex flex-col gap-4 lg:flex-row lg:items-start"
          }
        >
          {/* Persistent Video Column (Full Viewport in Watch/Fullscreen; Configurable Split Pane in Studio) */}
          <div
            className={
              isWatch || isFullscreen
                ? "flex min-h-0 flex-1 flex-col"
                : `space-y-4 lg:shrink-0 ${studioLeftWidthClass}`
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
              activeCues={playingCues}
              loopActiveCue={loopActiveCue}
              overlayMode={overlayMode}
              canInspectMkv={showMkvTrackControls}
              mkvTrackCount={mkvTracks.length}
              mkvInspecting={mkvInspecting}
              onOpenMkvTracks={handleOpenMkvModal}
              onOpenVideoFile={() => void handleOpenVideoFile()}
              onOpenStreamUrl={(url) => void handleOpenStreamUrl(url)}
              onToggleLoopActiveCue={() => setLoopActiveCue((prev) => !prev)}
              onChangeOverlayMode={setOverlayMode}
              onChangeEngine={(eng) => void handleChangeEngine(eng)}
              onChangeShellMode={handleChangeShellMode}
              onEditCurrentCue={handleEditCurrentCueFromWatch}
              onToggleFullscreen={handleToggleFullscreen}
              onToggleOrientation={handleToggleOrientation}
              onChangeStudioSplitPreset={handleChangeStudioSplitPreset}
              onToggleStudioVideoCollapsed={() =>
                setStudioVideoCollapsed((prev) => !prev)
              }
            />

            {/* Direct Translate Panel docked under video in Studio Mode */}
            <div
              ref={translatePanelRef}
              className={isWatch || isFullscreen ? "hidden" : "block"}
            >
              <NativeTranslatePanel
                doc={doc}
                qcProfile={qcProfile}
                termLockTerms={activeTerms}
                termLockEnabled={termLockEnabled}
                isTranslating={isTranslating}
                initialSettings={deviceSettings}
                extractBanner={extractTranslateBanner}
                onDismissExtractBanner={() => setExtractTranslateBanner(null)}
                onSetTranslating={setIsTranslating}
                onApplyBatchUpdates={handleApplyBatchUpdates}
                onApplyTranslatedDoc={handleApplyTranslatedDoc}
                onSaveDeviceSettings={handleSaveDeviceSettings}
              />
            </div>
          </div>

          {/* Studio CueGrid & QC Workbench Column (hidden without unmounting video in Watch/Fullscreen) */}
          <div
            className={
              isWatch || isFullscreen
                ? "hidden"
                : "min-w-0 space-y-3 lg:flex-1"
            }
          >
            {studioEmbeddedNotice && (
              <div
                role="status"
                className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-3.5 py-2.5 text-xs ${
                  studioEmbeddedNotice.kind === "bitmap-only"
                    ? "border-amber-500/35 bg-amber-500/10 text-amber-900 dark:text-amber-200"
                    : studioEmbeddedNotice.kind === "dirty-available"
                      ? "border-sky-500/35 bg-sky-500/10 text-sky-900 dark:text-sky-200"
                      : "border-indigo-500/35 bg-indigo-500/10 text-indigo-900 dark:text-indigo-200"
                }`}
              >
                <div className="flex min-w-0 items-center gap-2">
                  {studioEmbeddedNotice.kind === "extracting" ? (
                    <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-indigo-500" />
                  ) : (
                    <Languages className="h-3.5 w-3.5 shrink-0" />
                  )}
                  <span className="font-medium">
                    {studioEmbeddedNotice.message}
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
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
                      className="rounded-lg border border-current/25 bg-white/70 px-2.5 py-1 text-[11px] font-semibold hover:bg-white dark:bg-[#090D16]/70 dark:hover:bg-[#090D16]"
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

            <section className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs dark:border-slate-800 dark:bg-[#131C31]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
                    <span>QC:</span>
                    <select
                      value={qcProfile}
                      onChange={(e) => setQcProfile(e.target.value as QcProfileId)}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs text-slate-900 dark:border-slate-700 dark:bg-[#090D16] dark:text-white"
                    >
                      {(["youtube", "netflix-adult", "netflix-kids"] as const).map(
                        (id) => (
                          <option key={id} value={id}>
                            {QC_PROFILES[id].label}
                          </option>
                        )
                      )}
                    </select>
                  </label>

                  <button
                    type="button"
                    disabled={isTranslating}
                    onClick={handleAutoRepair}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-[#090D16] dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <Wrench className="h-3.5 w-3.5 text-amber-500" />
                    Auto-Repair
                  </button>

                  <button
                    type="button"
                    onClick={() => setFollowPlayback((prev) => !prev)}
                    aria-pressed={followPlayback}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                      followPlayback
                        ? "border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300"
                        : "border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-[#090D16] dark:text-slate-400"
                    }`}
                  >
                    <ListVideo className="h-3.5 w-3.5" />
                    Follow Playback
                  </button>
                </div>

                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  {filteredCues.length}/{doc.cues.length} cues • Undo{" "}
                  {undoStack.length}/{MAX_UNDO_SNAPSHOTS}
                </span>
              </div>

              {/* QC Filter Pills */}
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {(
                  [
                    { id: "all", label: `All (${doc.cues.length})` },
                    { id: "flagged", label: `Flagged (${qcCounts.flagged})` },
                    { id: "high-cps", label: `High CPS (${qcCounts.highCps})` },
                    { id: "too-long", label: `Too Long (${qcCounts.tooLong})` },
                    { id: "overlap", label: `Overlaps (${qcCounts.overlap})` },
                    {
                      id: "glossary-mismatch",
                      label: `Glossary Mismatch (${qcCounts.glossaryMismatch})`,
                    },
                    {
                      id: "empty-translation",
                      label: `Untranslated (${qcCounts.emptyTranslation})`,
                    },
                  ] as const
                ).map((pill) => (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => setQcFilter(pill.id)}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
                      qcFilter === pill.id
                        ? "bg-sky-600 text-white"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-[#090D16] dark:text-slate-300 dark:hover:bg-slate-800"
                    }`}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>
            </section>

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
            />
          </div>
        </div>
      </main>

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
        extractingTrackNumber={mkvExtractingTrack}
        extractError={mkvExtractError}
        hasUnsavedStudioEdits={hasUnsavedEdits}
        currentCueCount={doc.cues.length}
        onClose={() => setMkvModalOpen(false)}
        onRefresh={() => void runMkvInspection(playerSnapshot.source)}
        onExtractTrack={(track, openTranslate) =>
          void handleExtractMkvTrack(track, openTranslate)
        }
      />
    </div>
  );
}
