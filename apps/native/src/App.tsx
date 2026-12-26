import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  DEFAULT_MAX_SNAPSHOTS,
  QC_PROFILES,
  analyzeSubtitles,
  areSelectedCueIdsContiguous,
  autoRepair,
  balanceDocumentLines,
  createDocumentSnapshot,
  formatSrtTimestamp,
  mergeCueGroup,
  mergeCueWithNext,
  normalizeDocumentEllipsis,
  parseSubtitles,
  pruneSnapshots,
  serializeSubtitle,
  splitCueInList,
  type DocumentSnapshotKind,
  type DocumentSnapshotRecord,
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
  ArrowLeftRight,
  BookMarked,
  ChevronDown,
  Download,
  Film,
  FolderOpen,
  Globe,
  HelpCircle,
  History,
  Info,
  Languages,
  ListVideo,
  Loader2,
  LogOut,
  MonitorPlay,
  Moon,
  MoreHorizontal,
  PanelLeftOpen,
  Play,
  Plus,
  Redo2,
  Save,
  Search,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Undo2,
  WrapText,
  Wrench,
  X,
} from "lucide-react";
import { BrandLogo } from "./components/BrandLogo";
import { NativeConvertView } from "./components/convert/NativeConvertView";
import { AboutLicensesModal } from "./components/guide/AboutLicensesModal";
import { OnboardingWizard } from "./components/guide/OnboardingWizard";
import { SetupGuideModal } from "./components/guide/SetupGuideModal";
import {
  NativeCueGrid,
  type ScrollToCueRequest,
} from "./components/NativeCueGrid";
import { NativeExportModal } from "./components/NativeExportModal";
import { NativeFindReplaceModal } from "./components/NativeFindReplaceModal";
import { NativeGlossaryModal } from "./components/NativeGlossaryModal";
import { NativeSnapshotsModal } from "./components/NativeSnapshotsModal";
import {
  NativeTranslatePanel,
  type ExtractedTranslateBanner,
} from "./components/NativeTranslatePanel";
import type { SubtitleOverlayMode } from "./components/player/LiveCueOverlay";
import {
  MkvTrackModal,
  type MkvExtractingAction,
} from "./components/player/MkvTrackModal";
import { SubtitleStyleDrawer } from "./components/player/SubtitleStyleDrawer";
import { VideoViewport } from "./components/player/VideoViewport";
import { NativeToolsView } from "./components/tools/NativeToolsView";
import {
  ANDROID_BACK_EVENT,
  DEFAULT_SUBTITLE_STYLE,
  FALLBACK_NATIVE_APP_VERSION,
  WakeLockController,
  appendOpenedTabs,
  applySafeAreaCssVars,
  canInspectMkvSource,
  classifyLaunchFiles,
  closeStudioTab,
  createEmptyStudioTab,
  createPlayerAdapter,
  createStudioTabFromDoc,
  detectDevicePlatform,
  evaluateSetupReadiness,
  exitNativeApp,
  extractBaseFileName,
  extractMkvTrack,
  findActiveCuesAtTime,
  findNearestCueIndexAtTime,
  getAppVersion,
  getBrowserFallbackCapabilities,
  getDisplayCapabilities,
  getNativeSafeAreaInsets,
  inspectMkvTracks,
  isAndroidContentSource,
  nativeProfileAdapter,
  normalizeVideoPathToUri,
  openSubtitleFiles,
  openVideoFile,
  readSubtitleFromPath,
  resolveAndroidBackAction,
  sanitizeSubtitleStyle,
  saveSubtitleFile,
  selectPreferredMkvTrack,
  setNativeFullscreen,
  setNativeStatusBarStyle,
  setOrientationLock,
  shouldWrapLoop,
  takeLaunchFiles,
  type DisplayCapabilities,
  type LoopRange,
  type MediaTrackItem,
  type MkvSubtitleTrack,
  type NativeDeviceSettings,
  type NativeStudioTab,
  type OrientationMode,
  type PlayerSnapshot,
  type SetupGuideTab,
  type StudioSplitPreset,
  type SubtitleStyleSettings,
  type VideoEnginePreference,
} from "./lib/native";
import { getAppRuntimeInfo, type AppRuntimeInfo } from "./lib/tauriRuntime";

type ShellMode = "watch" | "studio" | "convert" | "tools";
type StudioRightTab = "editor" | "translate";
type QcFilter =
  | "all"
  | "flagged"
  | "high-cps"
  | "too-long"
  | "overlap"
  | "invalid-timing"
  | "duration-gap"
  | "glossary-drift"
  | "glossary-mismatch"
  | "tag-mismatch"
  | "empty-translation"
  | "locked"
  | "warnings";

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

  // Multi-file Studio workspace tabs (each tab owns its own cues, undo/redo, dirty state, path, and linked video)
  const [tabs, setTabs] = useState<NativeStudioTab[]>(() => [
    createEmptyStudioTab(),
  ]);
  const [activeTabId, setActiveTabId] = useState<string>("empty-subtitle-doc");
  const [pendingCloseTabId, setPendingCloseTabId] = useState<string | null>(
    null
  );
  const [isTranslating, setIsTranslating] = useState(false);

  // Derived active tab shortcuts
  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) ?? tabs[0],
    [tabs, activeTabId]
  );
  const pendingCloseTab = useMemo(
    () =>
      pendingCloseTabId
        ? (tabs.find((t) => t.id === pendingCloseTabId) ?? null)
        : null,
    [pendingCloseTabId, tabs]
  );
  const doc = activeTab.doc;
  const currentFilePath = activeTab.filePath;
  const activeCueId = activeTab.activeCueId;
  const undoStack = activeTab.undoStack;
  const redoStack = activeTab.redoStack;
  const hasUnsavedEdits = activeTab.isDirty;
  const anyUnsavedEdits = useMemo(() => tabs.some((t) => t.isDirty), [tabs]);

  const activeTabIdRef = useRef<string>(activeTab.id);
  const tabsRef = useRef<NativeStudioTab[]>(tabs);
  useEffect(() => {
    activeTabIdRef.current = activeTab.id;
    tabsRef.current = tabs;
  }, [activeTab.id, tabs]);

  // Find & Replace, Snapshots, Multi-Cue Selection, and A/B Preview modal state
  const [findReplaceOpen, setFindReplaceOpen] = useState(false);
  const [highlightedCueId, setHighlightedCueId] = useState<string | null>(null);
  const [selectedCueIds, setSelectedCueIds] = useState<Set<string>>(
    () => new Set()
  );
  const lastSelectedCueIdRef = useRef<string | null>(null);
  const [snapshotsOpen, setSnapshotsOpen] = useState(false);
  const [snapshotsByDocId, setSnapshotsByDocId] = useState<
    Record<string, DocumentSnapshotRecord[]>
  >({});
  const [abModalOpen, setAbModalOpen] = useState(false);

  // Header dropdown menus, Stream URL dialog & Android Exit confirmation
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const [openMenuOpen, setOpenMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [streamModalOpen, setStreamModalOpen] = useState(false);
  const [streamModalUrl, setStreamModalUrl] = useState("");
  const [exitConfirmOpen, setExitConfirmOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [appVersion, setAppVersion] = useState<string>(
    FALLBACK_NATIVE_APP_VERSION
  );
  const launchFilesConsumedRef = useRef(false);
  const modeMenuRef = useRef<HTMLDivElement | null>(null);
  const openMenuRef = useRef<HTMLDivElement | null>(null);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const safeAreaSettleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const videoLayoutRestoreTimerRef = useRef<ReturnType<
    typeof setTimeout
  > | null>(null);

  // Persistent PlayerAdapter & reactive snapshot (never recreated across Watch/Studio toggles)
  const [playerAdapter] = useState(() => createPlayerAdapter());
  const [playerSnapshot, setPlayerSnapshot] = useState<PlayerSnapshot>(() =>
    playerAdapter.getSnapshot()
  );
  const [followPlayback, setFollowPlayback] = useState<boolean>(true);
  const [loopActiveCue, setLoopActiveCue] = useState<boolean>(false);
  const [overlayMode, setOverlayMode] = useState<SubtitleOverlayMode>("source");
  const [subtitleStyle, setSubtitleStyle] = useState<SubtitleStyleSettings>(
    () => ({ ...DEFAULT_SUBTITLE_STYLE })
  );
  const [subtitleStyleOpen, setSubtitleStyleOpen] = useState<boolean>(false);
  const subtitleStylePersistTimerRef = useRef<ReturnType<
    typeof setTimeout
  > | null>(null);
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

  // Typing undo coalescing ref
  const coalesceRef = useRef<{ key: string; timestamp: number } | null>(null);

  // Per-document monotonic revision & debounced persistence timers
  const revisionsRef = useRef<Map<string, number>>(new Map());
  const persistTimersRef = useRef<
    Map<string, ReturnType<typeof setTimeout>>
  >(new Map());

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
      if (videoLayoutRestoreTimerRef.current) {
        clearTimeout(videoLayoutRestoreTimerRef.current);
      }
    };
  }, [syncSafeAreaInsets]);

  // Keep Android status bar & navigation bar icon contrast matched to Light/Dark theme
  useEffect(() => {
    void setNativeStatusBarStyle(!isDark);
  }, [isDark]);

  // Dismiss header dropdown popovers on outside pointerdown or Escape
  useEffect(() => {
    if (!modeMenuOpen && !openMenuOpen && !moreMenuOpen) return;

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (
        modeMenuRef.current &&
        target &&
        modeMenuRef.current.contains(target)
      ) {
        return;
      }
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
      setModeMenuOpen(false);
      setOpenMenuOpen(false);
      setMoreMenuOpen(false);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setModeMenuOpen(false);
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
  }, [modeMenuOpen, openMenuOpen, moreMenuOpen]);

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
      const prevRev = revisionsRef.current.get(nextDoc.id) ?? 1;
      const nextRev = prevRev + 1;
      revisionsRef.current.set(nextDoc.id, nextRev);

      const existingTimer = persistTimersRef.current.get(nextDoc.id);
      if (existingTimer) {
        clearTimeout(existingTimer);
        persistTimersRef.current.delete(nextDoc.id);
      }

      const resolvedPath =
        filePathOverride !== undefined
          ? filePathOverride
          : tabsRef.current.find((t) => t.id === nextDoc.id)?.filePath;

      const writeNow = () => {
        persistTimersRef.current.delete(nextDoc.id);
        void nativeProfileAdapter
          .saveProject({
            id: nextDoc.id,
            fileName: nextDoc.fileName,
            filePath: resolvedPath,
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
        const timer = setTimeout(writeNow, PERSIST_DEBOUNCE_MS);
        persistTimersRef.current.set(nextDoc.id, timer);
      }
    },
    []
  );

  // Hydrate snapshots lazily for whichever tab is currently active
  useEffect(() => {
    const targetDocId = activeTab.doc.id;
    if (activeTab.isEmptyPlaceholder && activeTab.doc.cues.length === 0) return;
    let cancelled = false;
    void nativeProfileAdapter.listSnapshots(targetDocId).then((loaded) => {
      if (cancelled) return;
      setSnapshotsByDocId((prev) =>
        prev[targetDocId] ? prev : { ...prev, [targetDocId]: loaded }
      );
    });
    return () => {
      cancelled = true;
    };
  }, [activeTab.doc.id, activeTab.isEmptyPlaceholder, activeTab.doc.cues.length]);

  const activeDocSnapshots = useMemo(
    () => snapshotsByDocId[doc.id] ?? [],
    [snapshotsByDocId, doc.id]
  );

  const captureSnapshot = useCallback(
    (
      targetTabId: string,
      label?: string,
      kind: DocumentSnapshotKind = "manual"
    ) => {
      const targetTab = tabsRef.current.find((t) => t.id === targetTabId);
      if (!targetTab || targetTab.doc.cues.length === 0) return null;
      const snap = createDocumentSnapshot(targetTab.doc, { label, kind });
      setSnapshotsByDocId((prev) => {
        const currentList = prev[targetTab.doc.id] ?? [];
        const nextList = pruneSnapshots(
          [snap, ...currentList],
          DEFAULT_MAX_SNAPSHOTS
        );
        void nativeProfileAdapter
          .saveSnapshots(targetTab.doc.id, nextList, DEFAULT_MAX_SNAPSHOTS)
          .catch(() => {
            // Best-effort atomic disk write
          });
        return { ...prev, [targetTab.doc.id]: nextList };
      });
      return snap;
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

      if (typeof savedSettings.studioVideoCollapsed === "boolean") {
        setStudioVideoCollapsed(savedSettings.studioVideoCollapsed);
      }

      if (savedSettings.subtitleStyle) {
        setSubtitleStyle(sanitizeSubtitleStyle(savedSettings.subtitleStyle));
      }

      if (savedProjects.length > 0) {
        const latest = savedProjects[0];
        const rev = Math.max(1, latest.revision ?? 1);
        revisionsRef.current.set(latest.doc.id, rev);
        const restoredTab = createStudioTabFromDoc(latest.doc, {
          filePath: latest.filePath,
          revision: rev,
          isDirty: false,
        });
        setTabs([restoredTab]);
        setActiveTabId(restoredTab.id);
        const hasTranslations = latest.doc.cues.some((c) =>
          Boolean(c.translatedText?.trim())
        );
        setOverlayMode(hasTranslations ? "target" : "source");
      }

      const resolvedVersion = await getAppVersion();
      if (active) {
        setAppVersion(resolvedVersion);
      }

      if (!launchFilesConsumedRef.current) {
        launchFilesConsumedRef.current = true;
        const launchPaths = await takeLaunchFiles();
        if (active && launchPaths.length > 0) {
          const { videoPaths, subtitlePaths } = classifyLaunchFiles(launchPaths);

          let openedSubtitleCount = 0;
          if (subtitlePaths.length > 0) {
            const openedDocs: Array<{
              doc: SubtitleDocument;
              filePath?: string;
            }> = [];
            for (const subPath of subtitlePaths) {
              const item = await readSubtitleFromPath(subPath);
              if (!item) continue;
              const parsedDoc = parseSubtitles(item.bytes, item.fileName);
              revisionsRef.current.set(parsedDoc.id, 1);
              openedDocs.push({ doc: parsedDoc, filePath: item.filePath });
            }

            if (active && openedDocs.length > 0) {
              openedSubtitleCount = openedDocs.length;
              setTabs((prev) => {
                const { tabs: nextTabs, activeTabId: nextActiveId } =
                  appendOpenedTabs(prev, activeTabIdRef.current, openedDocs);
                setActiveTabId(nextActiveId);
                return nextTabs;
              });
              const firstHasTranslations = openedDocs[0].doc.cues.some((c) =>
                Boolean(c.translatedText?.trim())
              );
              setOverlayMode(firstHasTranslations ? "target" : "source");
              setShellMode("studio");
              setStudioTab("editor");
            }
          }

          if (active && videoPaths.length > 0) {
            const videoPath = videoPaths[0];
            const videoName = extractBaseFileName(videoPath);
            setStudioVideoCollapsed(false);
            setShellMode(openedSubtitleCount > 0 ? "studio" : "watch");
            await playerAdapter.load(
              {
                name: videoName,
                uri: normalizeVideoPathToUri(videoPath),
                rawPath: videoPath,
                isObjectUrl: false,
              },
              { autoplay: false }
            );
          }
        }
      }
    })();

    const timersMap = persistTimersRef.current;
    return () => {
      active = false;
      for (const timer of timersMap.values()) {
        clearTimeout(timer);
      }
      if (subtitleStylePersistTimerRef.current) {
        clearTimeout(subtitleStylePersistTimerRef.current);
        subtitleStylePersistTimerRef.current = null;
      }
      timersMap.clear();
    };
  }, [playerAdapter]);

  const setActiveCueId = useCallback((cueId: string | null) => {
    const targetId = activeTabIdRef.current;
    setTabs((prev) =>
      prev.map((tab) =>
        tab.id === targetId ? { ...tab, activeCueId: cueId } : tab
      )
    );
  }, []);

  const setCurrentFilePath = useCallback(
    (nextPath: string | undefined, tabId?: string) => {
      const targetId = tabId ?? activeTabIdRef.current;
      setTabs((prev) =>
        prev.map((tab) =>
          tab.id === targetId ? { ...tab, filePath: nextPath } : tab
        )
      );
    },
    []
  );

  const setHasUnsavedEdits = useCallback((dirty: boolean, tabId?: string) => {
    const targetId = tabId ?? activeTabIdRef.current;
    setTabs((prev) =>
      prev.map((tab) => (tab.id === targetId ? { ...tab, isDirty: dirty } : tab))
    );
  }, []);

  const commitDocChange = useCallback(
    (
      updater: (prev: SubtitleDocument) => SubtitleDocument,
      options: {
        tabId?: string;
        coalesceKey?: string;
        immediatePersist?: boolean;
        recordUndo?: boolean;
      } = {}
    ) => {
      const {
        tabId,
        coalesceKey,
        immediatePersist = false,
        recordUndo = true,
      } = options;
      const targetTabId = tabId ?? activeTabIdRef.current;

      setTabs((prevTabs) => {
        const idx = prevTabs.findIndex((t) => t.id === targetTabId);
        if (idx < 0) return prevTabs;
        const tab = prevTabs[idx];
        const nextDoc = updater(tab.doc);
        if (nextDoc === tab.doc) return prevTabs;

        let nextUndo = tab.undoStack;
        let nextRedo = tab.redoStack;

        if (recordUndo) {
          const now = Date.now();
          const fullCoalesceKey = coalesceKey
            ? `${targetTabId}:${coalesceKey}`
            : undefined;
          const canCoalesce =
            Boolean(fullCoalesceKey) &&
            coalesceRef.current?.key === fullCoalesceKey &&
            now - coalesceRef.current!.timestamp < TYPING_COALESCE_WINDOW_MS;

          if (!canCoalesce) {
            const snapshot = cloneDocDeep(tab.doc);
            const updated = [...tab.undoStack, snapshot];
            nextUndo =
              updated.length > MAX_UNDO_SNAPSHOTS
                ? updated.slice(updated.length - MAX_UNDO_SNAPSHOTS)
                : updated;
          }

          coalesceRef.current = fullCoalesceKey
            ? { key: fullCoalesceKey, timestamp: now }
            : null;
          nextRedo = [];
        } else {
          coalesceRef.current = null;
        }

        const nextTab: NativeStudioTab = {
          ...tab,
          doc: nextDoc,
          undoStack: nextUndo,
          redoStack: nextRedo,
          isDirty: true,
          isEmptyPlaceholder: false,
        };

        scheduleProjectPersist(nextDoc, immediatePersist, tab.filePath);

        const nextTabs = [...prevTabs];
        nextTabs[idx] = nextTab;
        return nextTabs;
      });
    },
    [scheduleProjectPersist]
  );

  const handleUndo = useCallback(() => {
    if (isTranslating || undoStack.length === 0) return;
    coalesceRef.current = null;
    const targetId = activeTab.id;
    const previous = undoStack[undoStack.length - 1];
    setTabs((prevTabs) =>
      prevTabs.map((tab) => {
        if (tab.id !== targetId || tab.undoStack.length === 0) return tab;
        const prevSnap = tab.undoStack[tab.undoStack.length - 1];
        return {
          ...tab,
          doc: prevSnap,
          undoStack: tab.undoStack.slice(0, -1),
          redoStack: [...tab.redoStack, cloneDocDeep(tab.doc)].slice(
            -MAX_UNDO_SNAPSHOTS
          ),
          isDirty: true,
        };
      })
    );
    scheduleProjectPersist(previous, true, activeTab.filePath);
  }, [isTranslating, undoStack, activeTab, scheduleProjectPersist]);

  const handleRedo = useCallback(() => {
    if (isTranslating || redoStack.length === 0) return;
    coalesceRef.current = null;
    const targetId = activeTab.id;
    const nextDoc = redoStack[redoStack.length - 1];
    setTabs((prevTabs) =>
      prevTabs.map((tab) => {
        if (tab.id !== targetId || tab.redoStack.length === 0) return tab;
        const redoSnap = tab.redoStack[tab.redoStack.length - 1];
        return {
          ...tab,
          doc: redoSnap,
          redoStack: tab.redoStack.slice(0, -1),
          undoStack: [...tab.undoStack, cloneDocDeep(tab.doc)].slice(
            -MAX_UNDO_SNAPSHOTS
          ),
          isDirty: true,
        };
      })
    );
    scheduleProjectPersist(nextDoc, true, activeTab.filePath);
  }, [isTranslating, redoStack, activeTab, scheduleProjectPersist]);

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
    let durationGap = 0;
    let locked = 0;
    let warnings = 0;
    let missingTarget = 0;

    for (const cue of doc.cues) {
      if (cue.userEdited) locked += 1;
      if (cue.warnings && cue.warnings.length > 0) warnings += 1;
      if (!cue.translatedText || cue.translatedText.trim().length === 0) {
        missingTarget += 1;
      }
      const res = qcSummary.byCueId[cue.id];
      if (!res) continue;
      if (res.issues.length > 0) flagged += 1;
      if (
        res.issues.includes("duration-too-short") ||
        res.issues.includes("duration-too-long") ||
        res.issues.includes("gap-too-small")
      ) {
        durationGap += 1;
      }
    }

    return {
      flagged,
      highCps: qcSummary.highCpsCount,
      tooLong: qcSummary.tooLongCount,
      overlap: qcSummary.overlapCount,
      invalidTiming: qcSummary.invalidTimingCount,
      durationGap,
      glossaryDrift: qcSummary.glossaryDriftCount,
      glossaryMismatch: qcSummary.glossaryMismatchCount,
      tagMismatch: qcSummary.tagMismatchCount,
      emptyTranslation: missingTarget,
      locked,
      warnings,
    };
  }, [doc.cues, qcSummary]);

  const filteredCues = useMemo(() => {
    if (qcFilter === "all") return doc.cues;
    return doc.cues.filter((cue) => {
      if (qcFilter === "locked") return Boolean(cue.userEdited);
      if (qcFilter === "warnings") {
        return Boolean(cue.warnings && cue.warnings.length > 0);
      }
      if (qcFilter === "empty-translation") {
        return !cue.translatedText || cue.translatedText.trim().length === 0;
      }
      const qc = qcSummary.byCueId[cue.id];
      if (!qc) return false;
      if (qcFilter === "flagged") return qc.issues.length > 0;
      if (qcFilter === "duration-gap") {
        return (
          qc.issues.includes("duration-too-short") ||
          qc.issues.includes("duration-too-long") ||
          qc.issues.includes("gap-too-small")
        );
      }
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
      setModeMenuOpen(false);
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
      setModeMenuOpen(false);
      setOpenMenuOpen(false);
      setMoreMenuOpen(false);
      if (mode !== "watch" && isFullscreen) {
        void handleSetFullscreen(false);
      }
      const enteringUtility = mode === "convert" || mode === "tools";
      const leavingUtility = shellMode === "convert" || shellMode === "tools";

      if (enteringUtility && playerSnapshot.status === "playing") {
        void playerAdapter.pause();
      }

      setShellMode(mode);

      // Re-sync native video surface bounds cleanly whenever returning from Convert/Tools to Watch/Studio
      if (leavingUtility && !enteringUtility) {
        requestAnimationFrame(() => {
          playerAdapter.refreshLayout();
        });
        if (videoLayoutRestoreTimerRef.current) {
          clearTimeout(videoLayoutRestoreTimerRef.current);
        }
        videoLayoutRestoreTimerRef.current = setTimeout(() => {
          videoLayoutRestoreTimerRef.current = null;
          playerAdapter.refreshLayout();
        }, 150);
      }
    },
    [
      isFullscreen,
      handleSetFullscreen,
      shellMode,
      playerSnapshot.status,
      playerAdapter,
    ]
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

  const handleSetStudioVideoCollapsed = useCallback(
    (collapsed: boolean) => {
      setStudioVideoCollapsed(collapsed);
      setDeviceSettings((prev) => ({
        ...prev,
        studioVideoCollapsed: collapsed,
      }));
      void nativeProfileAdapter.saveDeviceSettings({
        studioVideoCollapsed: collapsed,
      });
      if (
        collapsed &&
        shellMode === "studio" &&
        !isFullscreen &&
        playerSnapshot.status === "playing"
      ) {
        void playerAdapter.pause();
      }
      if (!collapsed) {
        requestAnimationFrame(() => {
          playerAdapter.refreshLayout();
        });
        if (videoLayoutRestoreTimerRef.current) {
          clearTimeout(videoLayoutRestoreTimerRef.current);
        }
        videoLayoutRestoreTimerRef.current = setTimeout(() => {
          videoLayoutRestoreTimerRef.current = null;
          playerAdapter.refreshLayout();
        }, 150);
      }
    },
    [shellMode, isFullscreen, playerSnapshot.status, playerAdapter]
  );

  const handleChangeSubtitleStyle = useCallback(
    (next: SubtitleStyleSettings) => {
      const sanitized = sanitizeSubtitleStyle(next);
      setSubtitleStyle(sanitized);
      setDeviceSettings((prev) => ({ ...prev, subtitleStyle: sanitized }));
      if (subtitleStylePersistTimerRef.current) {
        clearTimeout(subtitleStylePersistTimerRef.current);
      }
      subtitleStylePersistTimerRef.current = setTimeout(() => {
        subtitleStylePersistTimerRef.current = null;
        void nativeProfileAdapter.saveDeviceSettings({
          subtitleStyle: sanitized,
        });
      }, 220);
    },
    []
  );

  const handleResetSubtitleStyle = useCallback(() => {
    const reset = { ...DEFAULT_SUBTITLE_STYLE };
    setSubtitleStyle(reset);
    setDeviceSettings((prev) => ({ ...prev, subtitleStyle: reset }));
    if (subtitleStylePersistTimerRef.current) {
      clearTimeout(subtitleStylePersistTimerRef.current);
      subtitleStylePersistTimerRef.current = null;
    }
    void nativeProfileAdapter.saveDeviceSettings({ subtitleStyle: reset });
  }, []);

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
  // returns from Convert/Tools back to Studio cleanly, and prompts a double-check Exit confirmation.
  useEffect(() => {
    const onAndroidBack = (event: Event) => {
      if (event.defaultPrevented) return;

      const action = resolveAndroidBackAction({
        exitConfirmOpen,
        hasOpenModal:
          aboutOpen ||
          subtitleStyleOpen ||
          onboardingOpen ||
          setupGuideOpen ||
          findReplaceOpen ||
          snapshotsOpen ||
          abModalOpen ||
          pendingCloseTabId !== null ||
          streamModalOpen ||
          mkvModalOpen ||
          glossaryOpen ||
          exportOpen,
        hasOpenPopover: modeMenuOpen || openMenuOpen || moreMenuOpen,
        isFullscreen,
      });

      switch (action) {
        case "close-exit-confirm":
          setExitConfirmOpen(false);
          break;
        case "close-modal":
          if (aboutOpen) setAboutOpen(false);
          else if (subtitleStyleOpen) setSubtitleStyleOpen(false);
          else if (pendingCloseTabId !== null) setPendingCloseTabId(null);
          else if (findReplaceOpen) setFindReplaceOpen(false);
          else if (snapshotsOpen) setSnapshotsOpen(false);
          else if (abModalOpen) setAbModalOpen(false);
          else if (onboardingOpen) handleSkipOnboarding();
          else if (setupGuideOpen) setSetupGuideOpen(false);
          else if (streamModalOpen) setStreamModalOpen(false);
          else if (mkvModalOpen) setMkvModalOpen(false);
          else if (glossaryOpen) setGlossaryOpen(false);
          else if (exportOpen) setExportOpen(false);
          break;
        case "close-popover":
          setModeMenuOpen(false);
          setOpenMenuOpen(false);
          setMoreMenuOpen(false);
          break;
        case "exit-fullscreen":
          void handleSetFullscreen(false);
          break;
        case "prompt-exit":
          if (shellMode === "convert" || shellMode === "tools") {
            handleChangeShellMode("studio");
          } else {
            setExitConfirmOpen(true);
          }
          break;
      }
    };

    window.addEventListener(ANDROID_BACK_EVENT, onAndroidBack);
    return () => window.removeEventListener(ANDROID_BACK_EVENT, onAndroidBack);
  }, [
    exitConfirmOpen,
    aboutOpen,
    subtitleStyleOpen,
    onboardingOpen,
    setupGuideOpen,
    findReplaceOpen,
    snapshotsOpen,
    abModalOpen,
    pendingCloseTabId,
    streamModalOpen,
    mkvModalOpen,
    glossaryOpen,
    exportOpen,
    modeMenuOpen,
    openMenuOpen,
    moreMenuOpen,
    isFullscreen,
    shellMode,
    handleSetFullscreen,
    handleChangeShellMode,
    handleSkipOnboarding,
  ]);

  // Focus-safe & modal-safe global keyboard shortcuts (Undo/Redo + Ctrl/Cmd+F + Playback + Fullscreen controls)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (exitConfirmOpen && e.key === "Escape") {
        e.preventDefault();
        setExitConfirmOpen(false);
        return;
      }

      if (aboutOpen && e.key === "Escape") {
        e.preventDefault();
        setAboutOpen(false);
        return;
      }

      if (subtitleStyleOpen && e.key === "Escape") {
        e.preventDefault();
        setSubtitleStyleOpen(false);
        return;
      }

      if (pendingCloseTabId !== null && e.key === "Escape") {
        e.preventDefault();
        setPendingCloseTabId(null);
        return;
      }

      if (e.metaKey || e.ctrlKey) {
        if (
          aboutOpen ||
          subtitleStyleOpen ||
          onboardingOpen ||
          setupGuideOpen ||
          glossaryOpen ||
          exportOpen ||
          mkvModalOpen ||
          streamModalOpen ||
          snapshotsOpen ||
          abModalOpen ||
          exitConfirmOpen ||
          pendingCloseTabId !== null
        ) {
          return;
        }
        const key = e.key.toLowerCase();
        if (key === "f" && shellMode === "studio" && !isFullscreen) {
          e.preventDefault();
          setStudioTab("editor");
          setFindReplaceOpen(true);
        } else if (key === "z" && !e.shiftKey) {
          e.preventDefault();
          handleUndo();
        } else if ((key === "z" && e.shiftKey) || key === "y") {
          e.preventDefault();
          handleRedo();
        }
        return;
      }

      if (
        aboutOpen ||
        subtitleStyleOpen ||
        onboardingOpen ||
        setupGuideOpen ||
        findReplaceOpen ||
        snapshotsOpen ||
        abModalOpen ||
        pendingCloseTabId !== null ||
        glossaryOpen ||
        exportOpen ||
        mkvModalOpen ||
        streamModalOpen ||
        exitConfirmOpen ||
        isEditableElement(e.target)
      ) {
        return;
      }

      // Disable video playback shortcuts inside Convert & Tools workspaces so typing/interacting never triggers playback
      if (shellMode === "convert" || shellMode === "tools") {
        if (e.key === "Escape") {
          e.preventDefault();
          handleChangeShellMode("studio");
        }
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
    aboutOpen,
    subtitleStyleOpen,
    onboardingOpen,
    setupGuideOpen,
    findReplaceOpen,
    snapshotsOpen,
    abModalOpen,
    pendingCloseTabId,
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

        coalesceRef.current = null;
        revisionsRef.current.set(parsed.id, 1);

        const initialFocusCueId =
          focusCurrentTimeCue && parsed.cues.length > 0
            ? (() => {
                const nearestIdx = findNearestCueIndexAtTime(
                  parsed.cues,
                  playerTimeMsRef.current
                );
                return (
                  (nearestIdx >= 0 ? parsed.cues[nearestIdx] : parsed.cues[0])
                    ?.id ?? null
                );
              })()
            : parsed.cues[0]?.id ?? null;

        // Replace untouched active/linked tab for the same video, or append cleanly as a new tab
        let nextActiveId = parsed.id;
        setTabs((prevTabs) => {
          const sameVideoIdx = prevTabs.findIndex(
            (t) => t.linkedVideoUri === currentSource.uri && !t.isDirty
          );
          if (sameVideoIdx >= 0) {
            const replacement = createStudioTabFromDoc(parsed, {
              linkedVideoUri: currentSource.uri,
              revision: 1,
            });
            replacement.activeCueId = initialFocusCueId;
            nextActiveId = replacement.id;
            const copy = [...prevTabs];
            copy[sameVideoIdx] = replacement;
            return copy;
          }
          const appended = appendOpenedTabs(prevTabs, activeTabIdRef.current, [
            {
              doc: parsed,
              linkedVideoUri: currentSource.uri,
              revision: 1,
            },
          ]);
          nextActiveId = appended.activeTabId;
          return appended.tabs.map((t) =>
            t.id === nextActiveId ? { ...t, activeCueId: initialFocusCueId } : t
          );
        });
        setActiveTabId(nextActiveId);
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

        if (focusCurrentTimeCue && initialFocusCueId) {
          setScrollToCueRequest({
            cueId: initialFocusCueId,
            focusTarget: true,
            nonce: Date.now(),
          });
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
    if (studioVideoCollapsed) {
      handleSetStudioVideoCollapsed(false);
    }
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

    if (studioVideoCollapsed) {
      handleSetStudioVideoCollapsed(false);
    }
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
    if (studioVideoCollapsed) {
      handleSetStudioVideoCollapsed(false);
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
    const result = await openSubtitleFiles();
    if (result.cancelled || result.files.length === 0) return;

    const openedInputs = result.files.map((item) => {
      const parsed = parseSubtitles(item.bytes, item.fileName);
      revisionsRef.current.set(parsed.id, 1);
      return {
        doc: parsed,
        filePath: item.filePath,
        revision: 1,
      };
    });

    const appended = appendOpenedTabs(
      tabsRef.current,
      activeTabIdRef.current,
      openedInputs
    );
    coalesceRef.current = null;
    setTabs(appended.tabs);
    setActiveTabId(appended.activeTabId);
    setExtractTranslateBanner(null);
    setStudioEmbeddedNotice(null);
    setQcFilter("all");

    const firstNewTab = appended.tabs.find(
      (t) => t.id === appended.activeTabId
    );
    if (firstNewTab) {
      const hasTranslations = firstNewTab.doc.cues.some((c) =>
        Boolean(c.translatedText?.trim())
      );
      setOverlayMode(hasTranslations ? "target" : "source");
    }

    for (const tabId of appended.addedIds) {
      const addedTab = appended.tabs.find((t) => t.id === tabId);
      if (addedTab) {
        scheduleProjectPersist(addedTab.doc, true, addedTab.filePath);
      }
    }

    if (openedInputs.length === 1) {
      const first = openedInputs[0].doc;
      showToast(
        `Opened ${first.fileName} (${first.cues.length} cues, ${first.detectedEncoding})`
      );
    } else {
      const totalCues = openedInputs.reduce(
        (sum, item) => sum + item.doc.cues.length,
        0
      );
      showToast(`Added ${openedInputs.length} files (${totalCues} total cues)`);
    }
  };

  const handleOpenDocsInStudio = (docs: SubtitleDocument[]) => {
    if (docs.length === 0) {
      handleChangeShellMode("studio");
      return;
    }
    const openedInputs = docs.map((item) => {
      revisionsRef.current.set(item.id, 1);
      return {
        doc: item,
        revision: 1,
      };
    });
    const appended = appendOpenedTabs(
      tabsRef.current,
      activeTabIdRef.current,
      openedInputs
    );
    coalesceRef.current = null;
    setTabs(appended.tabs);
    setActiveTabId(appended.activeTabId);
    setQcFilter("all");
    setHighlightedCueId(null);

    const firstNewTab = appended.tabs.find(
      (t) => t.id === appended.activeTabId
    );
    if (firstNewTab) {
      const hasTranslations = firstNewTab.doc.cues.some((c) =>
        Boolean(c.translatedText?.trim())
      );
      setOverlayMode(hasTranslations ? "target" : "source");
    }

    for (const tabId of appended.addedIds) {
      const addedTab = appended.tabs.find((t) => t.id === tabId);
      if (addedTab) {
        scheduleProjectPersist(addedTab.doc, true, addedTab.filePath);
      }
    }

    handleChangeShellMode("studio");
    setStudioTab("editor");
    showToast(
      docs.length === 1
        ? `Opened ${docs[0].fileName} in Studio`
        : `Opened ${docs.length} files in Studio`
    );
  };

  const handleApplyToolDocToTab = (
    tabId: string,
    nextDoc: SubtitleDocument,
    snapshotLabel: string
  ) => {
    captureSnapshot(tabId, snapshotLabel, "auto");
    commitDocChange(() => nextDoc, {
      tabId,
      immediatePersist: true,
      recordUndo: true,
    });
  };

  const handleSelectTab = (tabId: string) => {
    if (tabId === activeTab.id) return;
    coalesceRef.current = null;
    setActiveTabId(tabId);
    setQcFilter("all");
    setHighlightedCueId(null);
    setSelectedCueIds(new Set());
    lastSelectedCueIdRef.current = null;
    const nextTab = tabs.find((t) => t.id === tabId);
    if (nextTab) {
      const hasTranslations = nextTab.doc.cues.some((c) =>
        Boolean(c.translatedText?.trim())
      );
      setOverlayMode(hasTranslations ? "target" : "source");
    }
  };

  const performCloseTab = useCallback(
    (targetTabId: string) => {
      const existingTimer = persistTimersRef.current.get(targetTabId);
      if (existingTimer) {
        clearTimeout(existingTimer);
        persistTimersRef.current.delete(targetTabId);
      }
      const closed = closeStudioTab(tabs, activeTab.id, targetTabId);
      coalesceRef.current = null;
      setTabs(closed.tabs);
      setActiveTabId(closed.activeTabId);
      setPendingCloseTabId(null);
      setQcFilter("all");
      setHighlightedCueId(null);
      setSelectedCueIds(new Set());
      lastSelectedCueIdRef.current = null;
    },
    [tabs, activeTab.id]
  );

  // Derived valid selection scoped to current active document cues (never leaks stale IDs across tabs/edits)
  const validSelectedCueIds = useMemo(() => {
    if (selectedCueIds.size === 0) return selectedCueIds;
    const docIdSet = new Set(doc.cues.map((c) => c.id));
    const next = new Set<string>();
    for (const id of selectedCueIds) {
      if (docIdSet.has(id)) next.add(id);
    }
    return next;
  }, [selectedCueIds, doc.cues]);

  const canMergeSelectedCues = useMemo(
    () =>
      !isTranslating &&
      validSelectedCueIds.size >= 2 &&
      areSelectedCueIdsContiguous(doc.cues, validSelectedCueIds),
    [isTranslating, doc.cues, validSelectedCueIds]
  );

  const handleToggleCueSelection = (cueId: string, shiftKey = false) => {
    if (shiftKey && lastSelectedCueIdRef.current) {
      const anchorIdx = filteredCues.findIndex(
        (c) => c.id === lastSelectedCueIdRef.current
      );
      const targetIdx = filteredCues.findIndex((c) => c.id === cueId);
      if (anchorIdx >= 0 && targetIdx >= 0) {
        const [start, end] =
          anchorIdx <= targetIdx
            ? [anchorIdx, targetIdx]
            : [targetIdx, anchorIdx];
        setSelectedCueIds((prev) => {
          const next = new Set(prev);
          for (let i = start; i <= end; i += 1) {
            next.add(filteredCues[i].id);
          }
          return next;
        });
        lastSelectedCueIdRef.current = cueId;
        return;
      }
    }

    setSelectedCueIds((prev) => {
      const next = new Set(prev);
      if (next.has(cueId)) {
        next.delete(cueId);
      } else {
        next.add(cueId);
      }
      return next;
    });
    lastSelectedCueIdRef.current = cueId;
  };

  const handleSelectAllVisibleCues = () => {
    setSelectedCueIds(new Set(filteredCues.map((c) => c.id)));
  };

  const handleClearCueSelection = () => {
    setSelectedCueIds(new Set());
    lastSelectedCueIdRef.current = null;
  };

  const handleMergeSelectedCues = () => {
    if (!canMergeSelectedCues) return;
    captureSnapshot(
      activeTab.id,
      `Before Merge (${validSelectedCueIds.size} cues)`,
      "auto"
    );
    const mergedResult = mergeCueGroup(doc.cues, validSelectedCueIds);
    if (!mergedResult) return;
    commitDocChange(
      (prev) => ({
        ...prev,
        cues: mergedResult.cues,
      }),
      { immediatePersist: true, recordUndo: true }
    );
    setActiveCueId(mergedResult.mergedId);
    handleClearCueSelection();
    showToast(`Merged ${validSelectedCueIds.size} cues into 1.`);
  };

  const handleBulkLockSelectedCues = (locked: boolean) => {
    if (isTranslating || validSelectedCueIds.size === 0) return;
    const count = validSelectedCueIds.size;
    commitDocChange(
      (prev) => ({
        ...prev,
        cues: prev.cues.map((cue) =>
          validSelectedCueIds.has(cue.id) ? { ...cue, userEdited: locked } : cue
        ),
      }),
      { immediatePersist: true, recordUndo: true }
    );
    showToast(
      locked
        ? `Locked ${count} cue${count === 1 ? "" : "s"} from AI overwrites.`
        : `Unlocked ${count} cue${count === 1 ? "" : "s"}.`
    );
  };

  const handleBulkDeleteSelectedCues = () => {
    if (isTranslating || validSelectedCueIds.size === 0) return;
    const count = validSelectedCueIds.size;
    captureSnapshot(
      activeTab.id,
      `Before Delete (${count} cue${count === 1 ? "" : "s"})`,
      "auto"
    );
    commitDocChange(
      (prev) => ({
        ...prev,
        cues: prev.cues
          .filter((cue) => !validSelectedCueIds.has(cue.id))
          .map((cue, idx) => ({ ...cue, index: idx + 1 })),
      }),
      { immediatePersist: true, recordUndo: true }
    );
    handleClearCueSelection();
    showToast(`Deleted ${count} cue${count === 1 ? "" : "s"} (Undo available).`);
  };

  const handleRequestCloseTab = (tabId: string) => {
    if (isTranslating) return;
    const target = tabs.find((t) => t.id === tabId);
    if (!target) return;
    if (target.isDirty && target.doc.cues.length > 0) {
      setPendingCloseTabId(tabId);
      return;
    }
    performCloseTab(tabId);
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
      if (res.filePath) setCurrentFilePath(res.filePath, activeTab.id);
      setHasUnsavedEdits(false, activeTab.id);
      showToast(`Saved ${res.fileName ?? doc.fileName}`);
    } else if (res.error) {
      showToast(res.error);
    }
  };

  const handleAutoRepair = () => {
    if (isTranslating || doc.cues.length === 0) return;
    captureSnapshot(activeTab.id, "Before Auto-Repair", "auto");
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

  const handleSmartWrap = () => {
    if (isTranslating || doc.cues.length === 0) return;
    const maxChars = QC_PROFILES[qcProfile].maxCharsPerLine;
    captureSnapshot(activeTab.id, "Before Smart Wrap & Ellipsis", "auto");
    commitDocChange(
      (prev) => {
        const wrapped = balanceDocumentLines(prev, maxChars, "both");
        const normalized = normalizeDocumentEllipsis(wrapped, "both");
        let changedCount = 0;
        for (let i = 0; i < normalized.cues.length; i += 1) {
          const before = prev.cues[i];
          const after = normalized.cues[i];
          if (
            !before ||
            before.rawText !== after.rawText ||
            (before.translatedText ?? "") !== (after.translatedText ?? "")
          ) {
            changedCount += 1;
          }
        }
        showToast(
          changedCount > 0
            ? `Smart Wrap (${maxChars}ch) & Ellipsis updated ${changedCount} cue${changedCount === 1 ? "" : "s"}.`
            : `All cues already fit within ${maxChars}ch with clean ellipses.`
        );
        return normalized;
      },
      { immediatePersist: true }
    );
  };

  const handleCreateManualSnapshot = (label?: string) => {
    if (doc.cues.length === 0) return;
    const snap = captureSnapshot(activeTab.id, label, "manual");
    if (snap) {
      showToast(`Saved snapshot "${snap.label}".`);
    }
  };

  const handleRestoreSnapshot = (snapshot: DocumentSnapshotRecord) => {
    if (isTranslating) return;
    commitDocChange(() => cloneDocDeep(snapshot.doc), {
      immediatePersist: true,
      recordUndo: true,
    });
    setSnapshotsOpen(false);
    showToast(
      `Restored "${snapshot.label}" (previous state kept on Undo stack).`
    );
  };

  const handleDeleteSnapshot = (snapshotId: string) => {
    const docId = doc.id;
    setSnapshotsByDocId((prev) => {
      const nextList = (prev[docId] ?? []).filter((s) => s.id !== snapshotId);
      void nativeProfileAdapter
        .saveSnapshots(docId, nextList, DEFAULT_MAX_SNAPSHOTS)
        .catch(() => {});
      return { ...prev, [docId]: nextList };
    });
  };

  const handleClearAutoSnapshots = () => {
    const docId = doc.id;
    setSnapshotsByDocId((prev) => {
      const nextList = (prev[docId] ?? []).filter((s) => s.kind !== "auto");
      void nativeProfileAdapter
        .saveSnapshots(docId, nextList, DEFAULT_MAX_SNAPSHOTS)
        .catch(() => {});
      return { ...prev, [docId]: nextList };
    });
    showToast("Cleared automatic snapshots for this document.");
  };

  const handleJumpToMatchedCue = useCallback(
    (cueId: string) => {
      setQcFilter("all");
      setActiveCueId(cueId);
      setScrollToCueRequest({
        cueId,
        focusTarget: false,
        nonce: Date.now(),
      });
    },
    [setActiveCueId]
  );

  const handleApplyFindReplace = (
    nextDoc: SubtitleDocument,
    meta: {
      isReplaceAll: boolean;
      replacedCount: number;
      affectedCues: number;
      skippedLockedCues: number;
    }
  ) => {
    if (meta.isReplaceAll) {
      captureSnapshot(activeTab.id, "Before Replace All", "auto");
    }
    commitDocChange(() => nextDoc, {
      immediatePersist: true,
      recordUndo: true,
    });
    if (meta.isReplaceAll) {
      const lockedNote =
        meta.skippedLockedCues > 0
          ? ` (${meta.skippedLockedCues} locked skipped)`
          : "";
      showToast(
        `Replaced ${meta.replacedCount} match${meta.replacedCount === 1 ? "" : "es"} in ${meta.affectedCues} cue${meta.affectedCues === 1 ? "" : "s"}${lockedNote}.`
      );
    }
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
    (updates: Record<string, string>, tabId?: string) => {
      const targetTabId = tabId ?? activeTabIdRef.current;
      const hasNonEmptyUpdate = Object.values(updates).some((v) =>
        Boolean(v?.trim())
      );
      if (hasNonEmptyUpdate && targetTabId === activeTabIdRef.current) {
        setOverlayMode((prev) => (prev === "source" ? "target" : prev));
      }
      setTabs((prevTabs) =>
        prevTabs.map((tab) => {
          if (tab.id !== targetTabId) return tab;
          const nextDoc: SubtitleDocument = {
            ...tab.doc,
            cues: tab.doc.cues.map((cue) => {
              if (cue.userEdited) return cue;
              const translated = updates[cue.id];
              return translated !== undefined
                ? { ...cue, translatedText: translated }
                : cue;
            }),
          };
          scheduleProjectPersist(nextDoc, false, tab.filePath);
          return {
            ...tab,
            doc: nextDoc,
            isDirty: true,
            isEmptyPlaceholder: false,
          };
        })
      );
    },
    [scheduleProjectPersist]
  );

  const handleApplyTranslatedDoc = useCallback(
    (nextDoc: SubtitleDocument, tabId?: string) => {
      const targetTabId = tabId ?? activeTabIdRef.current;
      commitDocChange(() => nextDoc, {
        tabId: targetTabId,
        immediatePersist: true,
      });
      const hasTranslated = nextDoc.cues.some((c) =>
        Boolean(c.translatedText?.trim())
      );
      if (hasTranslated && targetTabId === activeTabIdRef.current) {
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
  const isConvert = shellMode === "convert";
  const isTools = shellMode === "tools";
  const isConvertOrTools = isConvert || isTools;
  const openSubtitleTabCount = useMemo(
    () => tabs.filter((t) => !t.isEmptyPlaceholder || t.doc.cues.length > 0).length,
    [tabs]
  );

  const WORKSPACE_MODES = [
    { id: "watch" as const, label: "Watch", icon: MonitorPlay },
    { id: "studio" as const, label: "Studio", icon: SlidersHorizontal },
    { id: "convert" as const, label: "Convert", icon: ArrowLeftRight },
    { id: "tools" as const, label: "Tools", icon: Wrench },
  ];
  const activeWorkspaceMeta =
    WORKSPACE_MODES.find((m) => m.id === shellMode) ?? WORKSPACE_MODES[1];
  const ActiveWorkspaceIcon = activeWorkspaceMeta.icon;

  const studioLeftWidthClass =
    studioSplitPreset === "compact"
      ? "lg:w-[34%] lg:min-w-[310px]"
      : studioSplitPreset === "wide"
        ? "lg:w-[48%] lg:min-w-[360px]"
        : "lg:w-[39%] lg:min-w-[340px]";

  const allVisibleCuesSelected =
    filteredCues.length > 0 &&
    filteredCues.every((cue) => validSelectedCueIds.has(cue.id));

  const previewCue = playingCues[0] ?? activeCue ?? null;
  const isPreviewCuePlaying = Boolean(playingCues[0]);

  const embeddedNoticeBanner = studioEmbeddedNotice ? (
    <div
      role="status"
      className={`flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
        studioEmbeddedNotice.kind === "bitmap-only"
          ? "border-amber-500/30 bg-amber-500/10 text-amber-900 dark:text-amber-200"
          : studioEmbeddedNotice.kind === "dirty-available"
            ? "border-sky-500/30 bg-sky-500/10 text-sky-900 dark:text-sky-200"
            : "border-indigo-500/30 bg-indigo-500/10 text-indigo-900 dark:text-indigo-200"
      }`}
    >
      <div className="flex min-w-0 flex-1 items-center gap-2">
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
                void extractAndLoadMkvTrack(studioEmbeddedNotice.track!, {
                  isAuto: false,
                })
              }
              className="rounded-lg bg-sky-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-sky-500"
            >
              Load Track #{studioEmbeddedNotice.track.trackNumber}
            </button>
          )}

        {studioEmbeddedNotice.kind !== "extracting" && (
          <button
            type="button"
            onClick={handleOpenMkvModal}
            className="rounded-lg border border-current/25 bg-white/70 px-2 py-1 text-[11px] font-semibold hover:bg-white dark:bg-[#0B101B]/70 dark:hover:bg-[#0B101B]"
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
            className="rounded-md p-0.5 opacity-70 hover:opacity-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </div>
  ) : null;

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
        isConvertOrTools
          ? "min-h-dvh"
          : isWatch && !isFullscreen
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
                <span className="hidden truncate text-[11px] text-slate-500 xl:inline dark:text-slate-400">
                  {doc.cues.length > 0
                    ? `${doc.fileName} · ${doc.cues.length} cues`
                    : "No subtitle loaded"}
                </span>
              </div>
            </div>
          </div>

          {/* Center: Responsive Authoritative 4-Workspace Switcher */}
          {/* Portrait Phones (< sm): Compact single-button Mode Switcher ▾ dropdown (zero overflow at 360px) */}
          <div ref={modeMenuRef} className="relative shrink-0 sm:hidden">
            <button
              type="button"
              onClick={() => {
                setModeMenuOpen((prev) => !prev);
                setOpenMenuOpen(false);
                setMoreMenuOpen(false);
              }}
              aria-expanded={modeMenuOpen}
              aria-haspopup="menu"
              aria-label="Switch workspace mode"
              className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-100 px-2.5 text-xs font-semibold text-sky-700 transition hover:bg-slate-200/70 dark:border-white/10 dark:bg-[#0B101B] dark:text-sky-300 dark:hover:bg-white/8"
            >
              <ActiveWorkspaceIcon className="h-3.5 w-3.5 shrink-0" />
              <span>{activeWorkspaceMeta.label}</span>
              {shellMode === "studio" && openSubtitleTabCount > 1 && (
                <span className="rounded-full bg-sky-500/18 px-1.5 py-0.2 font-mono text-[10px] font-semibold tabular-nums text-sky-700 dark:text-sky-200">
                  {openSubtitleTabCount}
                </span>
              )}
              <ChevronDown className="h-3 w-3 opacity-70" />
            </button>

            {modeMenuOpen && (
              <div
                data-air-video-controls=""
                data-air-video-popover="true"
                role="menu"
                aria-label="Workspace modes"
                className="absolute left-1/2 top-full z-50 mt-1.5 w-44 -translate-x-1/2 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl dark:border-white/10 dark:bg-[#182235]"
              >
                {WORKSPACE_MODES.map((item) => {
                  const Icon = item.icon;
                  const active = shellMode === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={active}
                      onClick={() => handleChangeShellMode(item.id)}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition ${
                        active
                          ? "bg-sky-500/12 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300"
                          : "text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-white/8"
                      }`}
                    >
                      <span className="inline-flex items-center gap-2">
                        <Icon className="h-3.5 w-3.5" />
                        <span>{item.label}</span>
                      </span>
                      {item.id === "studio" && openSubtitleTabCount > 1 && (
                        <span className="rounded-full bg-slate-200/80 px-1.5 py-0.2 font-mono text-[10px] font-semibold tabular-nums text-slate-700 dark:bg-white/10 dark:text-slate-300">
                          {openSubtitleTabCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Tablets & Desktop (>= sm): Clean 4-item segmented pill */}
          <div
            role="group"
            aria-label="Workspace mode"
            className="hidden shrink-0 items-center rounded-xl border border-slate-200 bg-slate-100 p-0.5 sm:inline-flex dark:border-white/8 dark:bg-[#0B101B]"
          >
            {WORKSPACE_MODES.map((item) => {
              const Icon = item.icon;
              const active = shellMode === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleChangeShellMode(item.id)}
                  aria-pressed={active}
                  className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium transition md:gap-1.5 md:px-2.5 ${
                    active
                      ? "bg-white text-sky-700 shadow-xs dark:bg-[#182235] dark:text-sky-300"
                      : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{item.label}</span>
                  {item.id === "studio" && openSubtitleTabCount > 1 && (
                    <span className="rounded-full bg-sky-500/15 px-1.5 py-0.2 font-mono text-[10px] font-semibold tabular-nums text-sky-700 dark:text-sky-300">
                      {openSubtitleTabCount}
                    </span>
                  )}
                </button>
              );
            })}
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
                  setModeMenuOpen(false);
                }}
                aria-expanded={openMenuOpen}
                aria-haspopup="menu"
                aria-label="Open media or subtitles"
                title="Open video or subtitle"
                className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-medium text-slate-700 transition hover:bg-slate-100 sm:px-2.5 dark:text-slate-200 dark:hover:bg-white/8"
              >
                <FolderOpen className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                <span className="hidden md:inline">Open</span>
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
              <span className="hidden lg:inline">Save</span>
              {hasUnsavedEdits && (
                <span
                  aria-label="Unsaved changes"
                  className="h-1.5 w-1.5 rounded-full bg-amber-500"
                />
              )}
            </button>

            {/* Compact Undo / Redo Icon Buttons */}
            <div className="hidden items-center gap-0.5 md:inline-flex">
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

            <span
              aria-hidden="true"
              className="mx-0.5 hidden h-4 w-px bg-slate-200 md:inline-block dark:bg-white/10"
            />

            {/* Uncollapsed Tablet/Desktop Header Actions (Glossary, Theme, Setup Guide) */}
            <div className="hidden items-center gap-0.5 md:inline-flex">
              <button
                type="button"
                onClick={() => setGlossaryOpen(true)}
                aria-label={`Glossary (${activeTermCount} terms)`}
                title={`Glossary (${activeTermCount} terms)`}
                className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/8 dark:hover:text-white"
              >
                <BookMarked className="h-3.5 w-3.5 text-indigo-500" />
                <span className="hidden xl:inline">Glossary</span>
                {activeTermCount > 0 && (
                  <span className="rounded-full bg-indigo-500/15 px-1.5 py-0.2 font-mono text-[10px] font-semibold tabular-nums text-indigo-700 dark:text-indigo-300">
                    {activeTermCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={handleToggleTheme}
                aria-label={
                  isDark ? "Switch to Light theme" : "Switch to Dark theme"
                }
                title={isDark ? "Switch to Light theme" : "Switch to Dark theme"}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/8 dark:hover:text-white"
              >
                {isDark ? (
                  <Sun className="h-3.5 w-3.5 text-amber-400" />
                ) : (
                  <Moon className="h-3.5 w-3.5 text-indigo-500" />
                )}
              </button>

              <button
                type="button"
                onClick={() => openSetupGuide("quickstart")}
                aria-label="Open Setup Guide"
                title="Setup Guide"
                className="relative inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/8 dark:hover:text-white"
              >
                <HelpCircle className="h-3.5 w-3.5 text-sky-500" />
                {!setupReadiness.translationReady && (
                  <span
                    aria-hidden="true"
                    className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-sky-500"
                  />
                )}
              </button>

              <button
                type="button"
                onClick={() => setAboutOpen(true)}
                aria-label={`About and licenses (v${appVersion})`}
                title={`About & Licenses · v${appVersion}`}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/8 dark:hover:text-white"
              >
                <Info className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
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

            {/* More (⋯) Dropdown Popover (compact overflow on narrow screens < md only) */}
            <div ref={moreMenuRef} className="relative md:hidden">
              <button
                type="button"
                onClick={() => {
                  setMoreMenuOpen((prev) => !prev);
                  setOpenMenuOpen(false);
                  setModeMenuOpen(false);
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

                    <button
                      type="button"
                      role="menuitem"
                      disabled={doc.cues.length === 0}
                      onClick={() => {
                        setMoreMenuOpen(false);
                        handleChangeShellMode("studio");
                        setStudioTab("editor");
                        setFindReplaceOpen(true);
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-slate-700 transition hover:bg-slate-100 disabled:opacity-40 dark:text-slate-200 dark:hover:bg-white/8"
                    >
                      <Search className="h-3.5 w-3.5 text-sky-500" />
                      <span>Find &amp; Replace</span>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      disabled={doc.cues.length === 0}
                      onClick={() => {
                        setMoreMenuOpen(false);
                        setSnapshotsOpen(true);
                      }}
                      className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-slate-700 transition hover:bg-slate-100 disabled:opacity-40 dark:text-slate-200 dark:hover:bg-white/8"
                    >
                      <span className="inline-flex items-center gap-2">
                        <History className="h-3.5 w-3.5 text-amber-500" />
                        <span>Snapshots</span>
                      </span>
                      {activeDocSnapshots.length > 0 && (
                        <span className="rounded-full bg-slate-100 px-1.5 py-0.2 text-[10px] font-semibold tabular-nums text-slate-600 dark:bg-white/10 dark:text-slate-300">
                          {activeDocSnapshots.length}
                        </span>
                      )}
                    </button>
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
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      setAboutOpen(true);
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/8 dark:hover:text-white"
                  >
                    <span className="inline-flex items-center gap-2">
                      <Info className="h-3.5 w-3.5 text-slate-400" />
                      <span>About &amp; Licenses</span>
                    </span>
                    <span className="font-mono text-[10px] text-slate-400">
                      v{appVersion}
                    </span>
                  </button>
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

      {/* Convert & Tools Workspaces (Watch/Studio <video> stays mounted & hidden underneath so playback state never resets) */}
      {isConvert && (
        <section
          aria-label="Universal Batch Subtitle Converter"
          className="flex min-h-0 flex-1 flex-col"
        >
          <NativeConvertView
            studioTabs={tabs}
            onOpenDocsInStudio={handleOpenDocsInStudio}
            onSwitchToStudio={() => handleChangeShellMode("studio")}
            onShowToast={showToast}
          />
        </section>
      )}

      {isTools && (
        <section
          aria-label="Subtitle Utility and Repair Toolkit"
          className="flex min-h-0 flex-1 flex-col"
        >
          <NativeToolsView
            studioTabs={tabs}
            activeStudioTabId={activeTab.id}
            qcProfile={qcProfile}
            onSelectStudioTab={handleSelectTab}
            onOpenSubtitleFiles={handleOpenFile}
            onApplyDocToTab={handleApplyToolDocToTab}
            onOpenDocsInStudio={handleOpenDocsInStudio}
            onSwitchToStudio={() => handleChangeShellMode("studio")}
            onShowToast={showToast}
          />
        </section>
      )}

      {/* Unified Persistent Layout — VideoViewport NEVER unmounts when switching Watch <-> Studio <-> Convert <-> Tools <-> Fullscreen */}
      <main
        className={
          isConvertOrTools
            ? "hidden"
            : isFullscreen
              ? "flex min-h-0 flex-1 flex-col"
              : `safe-area-main mx-auto flex w-full max-w-[1600px] flex-1 px-3 py-2 sm:px-4 ${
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
              : "flex flex-1 flex-col gap-2.5 lg:min-h-0 lg:flex-row lg:gap-3"
          }
        >
          {/* Option 1 Studio Left Column: Dedicated to VideoViewport + Active Cue Card + Auto-loaded Embedded Track Banner (collapsible via CSS without unmounting <video>) */}
          <div
            className={
              isWatch || isFullscreen
                ? "flex min-h-0 flex-1 flex-col"
                : studioVideoCollapsed
                  ? "hidden"
                  : `flex flex-col gap-2 lg:h-full lg:shrink-0 lg:overflow-y-auto ${studioLeftWidthClass}`
            }
          >
            <VideoViewport
              adapter={playerAdapter}
              snapshot={playerSnapshot}
              shellMode={isWatch ? "watch" : "studio"}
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
              subtitleStyle={subtitleStyle}
              subtitleStyleOpen={subtitleStyleOpen}
              canInspectMkv={showMkvTrackControls}
              mkvTrackCount={mkvTracks.length}
              mkvInspecting={mkvInspecting}
              onOpenMkvTracks={handleOpenMkvModal}
              onOpenSubtitleStyle={() => setSubtitleStyleOpen(true)}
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
                handleSetStudioVideoCollapsed(!studioVideoCollapsed)
              }
              externalOverlayOpen={
                isConvertOrTools ||
                aboutOpen ||
                subtitleStyleOpen ||
                modeMenuOpen ||
                openMenuOpen ||
                moreMenuOpen ||
                onboardingOpen ||
                setupGuideOpen ||
                findReplaceOpen ||
                snapshotsOpen ||
                abModalOpen ||
                pendingCloseTabId !== null ||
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
                  : "hidden rounded-2xl border border-slate-200 bg-white p-2.5 shadow-xs lg:block xl:p-3 dark:border-white/8 dark:bg-[#111827]"
              }
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className="inline-flex shrink-0 items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      {isPreviewCuePlaying && (
                        <span className="h-1.5 w-1.5 rounded-full bg-sky-500" />
                      )}
                      {isPreviewCuePlaying ? "Now Playing" : "Active Cue"}
                    </span>
                    {previewCue && (
                      <button
                        type="button"
                        onClick={() => handleSeekToCue(previewCue)}
                        title="Seek video to this cue"
                        className="inline-flex min-w-0 items-center gap-1 truncate rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[10.5px] tabular-nums text-slate-700 transition hover:bg-sky-500/15 hover:text-sky-700 dark:bg-white/6 dark:text-slate-300 dark:hover:text-sky-300"
                      >
                        <Play className="h-2.5 w-2.5 shrink-0 text-sky-500" />
                        <span className="truncate">
                          {formatSrtTimestamp(previewCue.startMs)} →{" "}
                          {formatSrtTimestamp(previewCue.endMs)}
                        </span>
                      </button>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {studioTab === "translate" && previewCue && (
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
                    <button
                      type="button"
                      onClick={() => setSubtitleStyleOpen(true)}
                      aria-label="Subtitle Style"
                      title="Customize subtitle appearance (Aa)"
                      className="inline-flex h-6 items-center justify-center rounded-md border border-slate-200 bg-slate-50 px-1.5 text-[11px] font-semibold tracking-tight text-slate-700 transition hover:border-sky-400 hover:bg-sky-500/10 hover:text-sky-700 dark:border-white/10 dark:bg-[#0B101B] dark:text-slate-200 dark:hover:border-sky-500/50 dark:hover:text-sky-300"
                    >
                      Aa
                    </button>
                  </div>
                </div>

                {previewCue ? (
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
                ) : (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Open a video or subtitle file to preview cues.
                  </p>
                )}
              </div>
            </div>

            {/* Auto-loaded Embedded Track Banner placed directly beneath Active Cue (and below Video on stacked mobile/portrait) */}
            {!isWatch && !isFullscreen && embeddedNoticeBanner}
          </div>

          {/* Option 1 Studio Right Column: Multi-File Tab Strip + Tabbed Editor (N) | Translate Workspace */}
          <div
            className={
              isWatch || isFullscreen
                ? "hidden"
                : "flex min-w-0 flex-1 flex-col gap-1.5 lg:h-full lg:min-h-0"
            }
          >
            {/* Slim Multi-File Tab Strip (+ Add Files) */}
            <div className="flex h-8 shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-1.5 dark:border-white/8 dark:bg-[#111827]">
              <div
                role="tablist"
                aria-label="Open subtitle files"
                className="flex min-w-0 flex-1 flex-nowrap items-center gap-1 overflow-x-auto no-scrollbar"
              >
                {tabs.map((tab) => {
                  const isActive = tab.id === activeTab.id;
                  const formatBadge = (
                    tab.doc.sourceFormat || "srt"
                  ).toUpperCase();
                  return (
                    <div
                      key={tab.id}
                      role="tab"
                      aria-selected={isActive}
                      className={`group inline-flex h-6 max-w-[180px] shrink-0 items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition ${
                        isActive
                          ? "border-sky-500/40 bg-sky-500/12 text-sky-900 dark:border-sky-400/40 dark:bg-sky-500/18 dark:text-sky-100"
                          : "border-transparent bg-slate-100/80 text-slate-600 hover:bg-slate-200/70 hover:text-slate-900 dark:bg-white/5 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-slate-200"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => handleSelectTab(tab.id)}
                        title={tab.doc.fileName}
                        className="flex min-w-0 items-center gap-1.5 text-left"
                      >
                        <span className="truncate">{tab.doc.fileName}</span>
                        <span className="shrink-0 rounded bg-slate-200/80 px-1 py-0.2 font-mono text-[9px] font-semibold text-slate-600 dark:bg-white/10 dark:text-slate-300">
                          {formatBadge}
                        </span>
                        {tab.isDirty && (
                          <span
                            aria-label="Unsaved changes"
                            className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500"
                          />
                        )}
                      </button>

                      {(tabs.length > 1 || tab.doc.cues.length > 0) && (
                        <button
                          type="button"
                          disabled={isTranslating}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleRequestCloseTab(tab.id);
                          }}
                          aria-label={`Close ${tab.doc.fileName}`}
                          title="Close tab"
                          className="ml-0.5 rounded p-0.5 text-slate-400 transition hover:bg-slate-200/80 hover:text-slate-800 disabled:opacity-35 dark:hover:bg-white/15 dark:hover:text-white"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              <button
                type="button"
                disabled={isTranslating}
                onClick={() => void handleOpenFile()}
                title="Add one or more subtitle files as tabs"
                className="inline-flex h-6 shrink-0 items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 text-[11px] font-medium text-slate-700 transition hover:border-sky-400 hover:text-sky-700 disabled:opacity-40 dark:border-white/10 dark:bg-[#0B101B] dark:text-slate-200 dark:hover:border-sky-500/50 dark:hover:text-sky-300"
              >
                <Plus className="h-3 w-3 text-sky-500" />
                <span>Add Files</span>
              </button>
            </div>

            {/* Keep embedded track status visible when left video pane is collapsed */}
            {studioVideoCollapsed && embeddedNoticeBanner}

            {/* Top Tab Strip: Optional Show Video + Editor (N) | Translate + Compact Find / Snapshots */}
            <div className="flex shrink-0 items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                {studioVideoCollapsed && (
                  <button
                    type="button"
                    onClick={() => handleSetStudioVideoCollapsed(false)}
                    title="Show video preview pane"
                    aria-label="Show video preview"
                    className="native-touch-target inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg border border-sky-500/35 bg-sky-500/10 px-2.5 text-xs font-medium text-sky-700 transition hover:bg-sky-500/18 dark:border-sky-400/35 dark:bg-sky-500/15 dark:text-sky-300 dark:hover:bg-sky-500/25"
                  >
                    <PanelLeftOpen className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Show Video</span>
                    <span className="sm:hidden">Video</span>
                    {playerSnapshot.source && (
                      <span
                        aria-label="Video loaded"
                        className="h-1.5 w-1.5 rounded-full bg-sky-500"
                      />
                    )}
                  </button>
                )}

                <div
                  role="tablist"
                  aria-label="Studio workspace panel"
                  className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-white/8 dark:bg-[#111827]"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={studioTab === "editor"}
                    onClick={() => setStudioTab("editor")}
                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition ${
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
                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition ${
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
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={doc.cues.length === 0}
                  onClick={() => {
                    setStudioTab("editor");
                    setFindReplaceOpen(true);
                  }}
                  title="Find & Replace (Ctrl/Cmd+F)"
                  aria-label="Find and replace"
                  className="hidden h-7 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-medium text-slate-700 transition hover:border-sky-400 hover:text-sky-700 disabled:opacity-40 sm:inline-flex dark:border-white/10 dark:bg-[#111827] dark:text-slate-200 dark:hover:border-sky-500/50 dark:hover:text-sky-300"
                >
                  <Search className="h-3 w-3 text-sky-500" />
                  <span>Find</span>
                </button>

                <button
                  type="button"
                  disabled={doc.cues.length === 0}
                  onClick={() => setSnapshotsOpen(true)}
                  title="Snapshots & Visual Diff"
                  aria-label="Snapshots"
                  className="hidden h-7 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-medium text-slate-700 transition hover:border-sky-400 hover:text-sky-700 disabled:opacity-40 sm:inline-flex dark:border-white/10 dark:bg-[#111827] dark:text-slate-200 dark:hover:border-sky-500/50 dark:hover:text-sky-300"
                >
                  <History className="h-3 w-3 text-amber-500" />
                  <span>Snapshots</span>
                  {activeDocSnapshots.length > 0 && (
                    <span className="rounded-full bg-slate-100 px-1.5 py-0.2 font-mono text-[10px] tabular-nums text-slate-600 dark:bg-white/10 dark:text-slate-300">
                      {activeDocSnapshots.length}
                    </span>
                  )}
                </button>

                <span className="hidden font-mono text-[11px] tabular-nums text-slate-400 md:inline">
                  {studioTab === "editor"
                    ? `${filteredCues.length}/${doc.cues.length}`
                    : isTranslating
                      ? "Translating…"
                      : `${doc.cues.filter((c) => Boolean(c.translatedText?.trim())).length}/${doc.cues.length} tr.`}
                </span>
              </div>
            </div>

            {/* Editor Panel (kept mounted via CSS hidden so tab switching is instant) */}
            <div
              role="tabpanel"
              aria-label="Subtitle cue editor"
              className={
                studioTab === "editor"
                  ? "flex min-h-0 flex-1 flex-col gap-1.5"
                  : "hidden"
              }
            >
              {/* Single-Row Horizontally Scrollable QC Strip (Inline Select all + Full Web v1.0.8 Filter Parity) */}
              <div className="flex shrink-0 flex-nowrap items-center gap-1.5 overflow-x-auto rounded-xl border border-slate-200 bg-white px-2 py-1 no-scrollbar dark:border-white/8 dark:bg-[#111827]">
                <label
                  title="Select all visible cues"
                  className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700 select-none transition hover:border-sky-400 dark:border-white/10 dark:bg-[#0B101B] dark:text-slate-200 ${
                    filteredCues.length === 0
                      ? "cursor-not-allowed opacity-45"
                      : ""
                  }`}
                >
                  <input
                    type="checkbox"
                    disabled={filteredCues.length === 0}
                    checked={allVisibleCuesSelected}
                    onChange={() => {
                      if (allVisibleCuesSelected) {
                        handleClearCueSelection();
                      } else {
                        handleSelectAllVisibleCues();
                      }
                    }}
                    aria-label="Select all visible subtitle cues"
                    className="h-3.5 w-3.5 cursor-pointer rounded border-slate-300 accent-sky-600 disabled:cursor-not-allowed dark:border-white/20"
                  />
                  <span>Select all</span>
                </label>

                <span
                  aria-hidden="true"
                  className="mx-0.5 h-4 w-px shrink-0 bg-slate-200 dark:bg-white/10"
                />

                <select
                  aria-label="QC preset"
                  value={qcProfile}
                  onChange={(e) => setQcProfile(e.target.value as QcProfileId)}
                  className="shrink-0 rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-800 outline-none focus:border-sky-500 dark:border-white/10 dark:bg-[#0B101B] dark:text-slate-200"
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
                  disabled={isTranslating || doc.cues.length === 0}
                  onClick={handleAutoRepair}
                  title="Fix overlapping & reversed timestamps"
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700 transition hover:bg-slate-100 disabled:opacity-45 dark:border-white/10 dark:bg-[#0B101B] dark:text-slate-200 dark:hover:bg-white/8"
                >
                  <Wrench className="h-3 w-3 text-amber-500" />
                  <span>Auto-Repair</span>
                </button>

                <button
                  type="button"
                  disabled={isTranslating || doc.cues.length === 0}
                  onClick={handleSmartWrap}
                  title="Linguistic 2-line wrap & normalize ... to … (Undoable)"
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700 transition hover:bg-slate-100 disabled:opacity-45 dark:border-white/10 dark:bg-[#0B101B] dark:text-slate-200 dark:hover:bg-white/8"
                >
                  <WrapText className="h-3 w-3 text-emerald-500" />
                  <span>Smart Wrap</span>
                </button>

                <button
                  type="button"
                  onClick={() => setFollowPlayback((prev) => !prev)}
                  aria-pressed={followPlayback}
                  title="Auto-scroll cue list to follow playback"
                  className={`inline-flex shrink-0 items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-medium transition ${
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
                    {
                      id: "all",
                      label: "All",
                      count: doc.cues.length,
                      tone: "neutral",
                    },
                    {
                      id: "flagged",
                      label: "Flagged",
                      count: qcCounts.flagged,
                      tone: "amber",
                    },
                    {
                      id: "high-cps",
                      label: "High CPS",
                      count: qcCounts.highCps,
                      tone: "amber",
                    },
                    {
                      id: "too-long",
                      label: "Too Long",
                      count: qcCounts.tooLong,
                      tone: "amber",
                    },
                    {
                      id: "overlap",
                      label: "Overlaps",
                      count: qcCounts.overlap,
                      tone: "rose",
                    },
                    {
                      id: "invalid-timing",
                      label: "Invalid Timing",
                      count: qcCounts.invalidTiming,
                      tone: "rose",
                    },
                    {
                      id: "duration-gap",
                      label: "Duration/Gap",
                      count: qcCounts.durationGap,
                      tone: "amber",
                    },
                    {
                      id: "glossary-drift",
                      label: "Glossary Drift",
                      count: qcCounts.glossaryDrift,
                      tone: "rose",
                    },
                    {
                      id: "glossary-mismatch",
                      label: "Term Lock",
                      count: qcCounts.glossaryMismatch,
                      tone: "rose",
                    },
                    {
                      id: "tag-mismatch",
                      label: "Tag Mismatch",
                      count: qcCounts.tagMismatch,
                      tone: "rose",
                    },
                    {
                      id: "empty-translation",
                      label: "Missing Target",
                      count: qcCounts.emptyTranslation,
                      tone: "neutral",
                    },
                    {
                      id: "locked",
                      label: "Locked",
                      count: qcCounts.locked,
                      tone: "emerald",
                    },
                    {
                      id: "warnings",
                      label: "Parse Warnings",
                      count: qcCounts.warnings,
                      tone: "amber",
                    },
                  ] as const
                ).map((pill) => {
                  const isActive = qcFilter === pill.id;
                  const hasAlert = pill.count > 0 && pill.id !== "all";
                  const isSubdued = pill.count === 0 && pill.id !== "all";
                  return (
                    <button
                      key={pill.id}
                      type="button"
                      onClick={() => setQcFilter(pill.id)}
                      className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium transition ${
                        isActive
                          ? "bg-sky-600 text-white"
                          : hasAlert && pill.tone === "rose"
                            ? "bg-rose-500/12 text-rose-700 hover:bg-rose-500/20 dark:text-rose-300"
                            : hasAlert && pill.tone === "amber"
                              ? "bg-amber-500/12 text-amber-800 hover:bg-amber-500/20 dark:text-amber-300"
                              : hasAlert && pill.tone === "emerald"
                                ? "bg-emerald-500/12 text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300"
                                : `bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-white/6 dark:text-slate-300 dark:hover:bg-white/10 ${
                                    isSubdued ? "opacity-65" : ""
                                  }`
                      }`}
                    >
                      <span>{pill.label}</span>
                      <span className="font-mono text-[10px] tabular-nums opacity-80">
                        {pill.count}
                      </span>
                    </button>
                  );
                })}
              </div>

              <NativeCueGrid
                cues={filteredCues}
                allCueIndexById={allCueIndexById}
                totalCueCount={doc.cues.length}
                qcByCueId={qcSummary.byCueId}
                activeCueId={activeCue?.id ?? null}
                highlightedCueId={highlightedCueId}
                selectedCueIds={validSelectedCueIds}
                canMergeSelected={canMergeSelectedCues}
                playingCueIds={playingCueIds}
                loopingCueId={loopActiveCue ? (activeCue?.id ?? null) : null}
                followPlayback={followPlayback}
                scrollToCueRequest={scrollToCueRequest}
                isTranslating={isTranslating}
                onSelectCue={setActiveCueId}
                onToggleCueSelection={handleToggleCueSelection}
                onSelectAllVisible={handleSelectAllVisibleCues}
                onClearSelection={handleClearCueSelection}
                onMergeSelected={handleMergeSelectedCues}
                onBulkLockSelected={handleBulkLockSelectedCues}
                onBulkDeleteSelected={handleBulkDeleteSelectedCues}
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
                openTabs={tabs}
                activeTabId={activeTab.id}
                qcProfile={qcProfile}
                termLockTerms={activeTerms}
                termLockEnabled={termLockEnabled}
                isTranslating={isTranslating}
                initialSettings={deviceSettings}
                settingsSyncNonce={settingsSyncNonce}
                extractBanner={extractTranslateBanner}
                abModalOpen={abModalOpen}
                onDismissExtractBanner={() => setExtractTranslateBanner(null)}
                onOpenSetupGuide={() => openSetupGuide("translation")}
                onAbModalOpenChange={setAbModalOpen}
                onCreateAutoSnapshot={(tabId, label) => {
                  captureSnapshot(tabId, label, "auto");
                }}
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

      {/* Inline Unsaved Tab Close Confirmation Dialog (never window.confirm) */}
      {pendingCloseTab && (
        <div
          data-air-video-controls=""
          data-gesture-ignore="true"
          role="dialog"
          aria-modal="true"
          aria-label="Close unsaved subtitle tab"
          onClick={() => setPendingCloseTabId(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-white/10 dark:bg-[#111827]"
          >
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Close “{pendingCloseTab.doc.fileName}”?
              </h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                This tab has unsaved edits. Close it anyway or keep editing to
                save/export first.
              </p>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                autoFocus
                onClick={() => setPendingCloseTabId(null)}
                className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:border-white/10 dark:bg-[#182235] dark:text-slate-200 dark:hover:bg-white/10"
              >
                Keep Open
              </button>
              <button
                type="button"
                onClick={() => performCloseTab(pendingCloseTab.id)}
                className="rounded-xl bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-rose-500"
              >
                Close Tab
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

            {anyUnsavedEdits && (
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
      <NativeFindReplaceModal
        open={findReplaceOpen}
        doc={doc}
        isTranslating={isTranslating}
        onClose={() => setFindReplaceOpen(false)}
        onJumpToCue={handleJumpToMatchedCue}
        onHighlightCue={setHighlightedCueId}
        onApplyReplacement={handleApplyFindReplace}
      />

      <NativeSnapshotsModal
        open={snapshotsOpen}
        doc={doc}
        snapshots={activeDocSnapshots}
        isTranslating={isTranslating}
        onClose={() => setSnapshotsOpen(false)}
        onCreateSnapshot={handleCreateManualSnapshot}
        onRestoreSnapshot={handleRestoreSnapshot}
        onDeleteSnapshot={handleDeleteSnapshot}
        onClearAutoSnapshots={handleClearAutoSnapshots}
      />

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
          if (filePath) setCurrentFilePath(filePath, activeTab.id);
          setHasUnsavedEdits(false, activeTab.id);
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

      <SubtitleStyleDrawer
        open={subtitleStyleOpen}
        styleSettings={subtitleStyle}
        overlayMode={overlayMode}
        activeCue={playingCues[0] ?? previewCue ?? null}
        onChangeStyle={handleChangeSubtitleStyle}
        onResetStyle={handleResetSubtitleStyle}
        onChangeOverlayMode={handleChangeOverlayMode}
        onClose={() => setSubtitleStyleOpen(false)}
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

      <AboutLicensesModal
        open={aboutOpen}
        appVersion={appVersion}
        platform={devicePlatform}
        videoEngine={playerSnapshot.enginePreference}
        supportsFullscreen={displayCapabilities.supportsFullscreen}
        onClose={() => setAboutOpen(false)}
      />
    </div>
  );
}
