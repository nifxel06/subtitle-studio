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
  stripSubtitleFormatting,
  type CueQcIssue,
  type QcProfileId,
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
  MonitorPlay,
  Moon,
  Redo2,
  Save,
  SlidersHorizontal,
  Sun,
  Undo2,
  Wrench,
} from "lucide-react";
import { BrandLogo } from "./components/BrandLogo";
import { NativeCueGrid } from "./components/NativeCueGrid";
import { NativeExportModal } from "./components/NativeExportModal";
import { NativeGlossaryModal } from "./components/NativeGlossaryModal";
import { NativeTranslatePanel } from "./components/NativeTranslatePanel";
import {
  nativeProfileAdapter,
  openSubtitleFile,
  saveSubtitleFile,
  type NativeDeviceSettings,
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

  // Hydrate runtime info, persisted project, glossaries, and device settings
  useEffect(() => {
    let active = true;

    void getAppRuntimeInfo().then((result) => {
      if (!active) return;
      setRuntimeState({ ...result, loading: false });
    });

    void (async () => {
      const [hydratedGlossaries, savedProjects, savedSettings] =
        await Promise.all([
          nativeProfileAdapter.ensureDefaultGlossary(),
          nativeProfileAdapter.listProjects(),
          nativeProfileAdapter.loadDeviceSettings(),
        ]);

      if (!active) return;

      // Seed sample terms on brand-new empty default glossary so M1 workbench demonstrates Term Lock out of the box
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

      if (savedProjects.length > 0) {
        const latest = savedProjects[0];
        revisionRef.current = Math.max(1, latest.revision ?? 1);
        setDoc(latest.doc);
        setCurrentFilePath(latest.filePath);
        setActiveCueId(latest.doc.cues[0]?.id ?? null);
      }
    })();

    return () => {
      active = false;
      if (persistTimerRef.current) {
        clearTimeout(persistTimerRef.current);
      }
    };
  }, []);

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
    setRedoStack((stack) => [...stack, cloneDocDeep(doc)].slice(-MAX_UNDO_SNAPSHOTS));
    setDoc(previous);
    scheduleProjectPersist(previous, true);
  }, [isTranslating, undoStack, doc, scheduleProjectPersist]);

  const handleRedo = useCallback(() => {
    if (isTranslating || redoStack.length === 0) return;
    coalesceRef.current = null;
    const nextDoc = redoStack[redoStack.length - 1];
    setRedoStack((stack) => stack.slice(0, -1));
    setUndoStack((stack) => [...stack, cloneDocDeep(doc)].slice(-MAX_UNDO_SNAPSHOTS));
    setDoc(nextDoc);
    scheduleProjectPersist(nextDoc, true);
  }, [isTranslating, redoStack, doc, scheduleProjectPersist]);

  // Global keyboard shortcuts: Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z, Ctrl+Y
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      const key = e.key.toLowerCase();
      if (key === "z" && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if ((key === "z" && e.shiftKey) || key === "y") {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleUndo, handleRedo]);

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

  const handleToggleTheme = () => {
    const nextDark = !isDark;
    setIsDark(nextDark);
    applyThemeChoice(nextDark);
    void nativeProfileAdapter.saveDeviceSettings({
      theme: nextDark ? "dark" : "light",
    });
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

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900 transition-colors dark:bg-[#090D16] dark:text-slate-100">
      {/* Header Toolbar */}
      <header className="sticky top-0 z-20 border-b border-slate-200/90 bg-white/95 backdrop-blur dark:border-slate-800/80 dark:bg-[#131C31]/95">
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
                  Native M1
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
              onClick={() => void handleOpenFile()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-[#090D16] dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <FolderOpen className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
              <span className="hidden sm:inline">Open File</span>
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
                onClick={() => setShellMode("watch")}
                aria-pressed={shellMode === "watch"}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                  shellMode === "watch"
                    ? "bg-white text-sky-700 shadow-xs dark:bg-[#131C31] dark:text-sky-300"
                    : "text-slate-600 dark:text-slate-400"
                }`}
              >
                <MonitorPlay className="h-3.5 w-3.5" />
                <span className="hidden md:inline">Watch</span>
              </button>
              <button
                type="button"
                onClick={() => setShellMode("studio")}
                aria-pressed={shellMode === "studio"}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                  shellMode === "studio"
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

      {toastMessage && (
        <div
          role="status"
          className="mx-auto mt-3 max-w-[1440px] px-3 sm:px-4"
        >
          <div className="rounded-xl border border-sky-500/30 bg-sky-500/10 px-3.5 py-2 text-xs font-medium text-sky-900 dark:text-sky-200">
            {toastMessage}
          </div>
        </div>
      )}

      {/* Main Layout */}
      <main className="mx-auto max-w-[1440px] space-y-4 px-3 py-4 sm:px-4">
        {/* Watch Mode Viewport Placeholder (M2 tauri-plugin-video ready) */}
        {shellMode === "watch" && (
          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-[#131C31]">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2.5 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Film className="h-4 w-4 text-sky-500" />
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Watch Mode Viewport (Reserved for M2 tauri-plugin-video)
                </h2>
              </div>
              {activeCue && (
                <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                  {formatSrtTimestamp(activeCue.startMs)} →{" "}
                  {formatSrtTimestamp(activeCue.endMs)}
                </span>
              )}
            </div>
            <div className="relative flex aspect-video max-h-[420px] w-full flex-col justify-between bg-gradient-to-br from-slate-900 via-[#0E172A] to-[#090D16] p-4 text-white">
              <span className="self-start rounded-full border border-slate-700/80 bg-slate-900/80 px-2.5 py-0.5 text-[11px] text-slate-300">
                Native Hardware Media Surface • M2 Slot
              </span>
              {activeCue && (
                <div className="mx-auto max-w-2xl text-center">
                  <div className="inline-flex flex-col gap-1 rounded-xl bg-black/75 px-4 py-2.5">
                    <p className="text-sm font-semibold text-white sm:text-base">
                      {stripSubtitleFormatting(
                        activeCue.translatedText || activeCue.rawText
                      )}
                    </p>
                    {activeCue.translatedText && (
                      <p className="text-xs text-sky-200/90 sm:text-sm">
                        {stripSubtitleFormatting(activeCue.rawText)}
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>
          </section>
        )}

        {/* Studio Mode Workbench Grid */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Left / Main: QC Bar + Virtualized CueGrid */}
          <div className="space-y-3 lg:col-span-8">
            <section className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs dark:border-slate-800 dark:bg-[#131C31]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
                    <span>QC Profile:</span>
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
                </div>

                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  Showing {filteredCues.length}/{doc.cues.length} • Undo{" "}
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
              isTranslating={isTranslating}
              onSelectCue={setActiveCueId}
              onChangeSource={handleChangeSource}
              onChangeTarget={handleChangeTarget}
              onToggleLock={handleToggleLock}
              onSplitCue={handleSplitCue}
              onMergeWithNext={handleMergeWithNext}
            />
          </div>

          {/* Right Rail: Native Direct Translate Panel */}
          <div className="lg:col-span-4">
            <NativeTranslatePanel
              doc={doc}
              qcProfile={qcProfile}
              termLockTerms={activeTerms}
              termLockEnabled={termLockEnabled}
              isTranslating={isTranslating}
              initialSettings={deviceSettings}
              onSetTranslating={setIsTranslating}
              onApplyBatchUpdates={handleApplyBatchUpdates}
              onApplyTranslatedDoc={handleApplyTranslatedDoc}
              onSaveDeviceSettings={handleSaveDeviceSettings}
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
          showToast(`Exported ${fileName ?? doc.fileName}`);
        }}
      />
    </div>
  );
}
