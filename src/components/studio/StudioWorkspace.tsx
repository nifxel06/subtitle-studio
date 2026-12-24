"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from "react";
import {
  AlertTriangle,
  BookMarked,
  BookOpen,
  CheckCircle2,
  Compass,
  Download,
  FilePlus2,
  FileText,
  FolderUp,
  HardDriveDownload,
  History,
  Keyboard,
  KeyRound,
  Layers,
  Redo2,
  Search,
  Sparkles,
  Trash2,
  Undo2,
  Wand2,
  X,
} from "lucide-react";
import { ACCEPT_ATTRIBUTE, Dropzone } from "@/components/Dropzone";
import { SiteFooter } from "@/components/SiteFooter";
import { ByokSettingsModal } from "@/components/studio/ByokSettingsModal";
import {
  CueGrid,
  type CueScrollRequest,
} from "@/components/studio/CueGrid";
import { ExportModal } from "@/components/studio/ExportModal";
import { GlossaryModal } from "@/components/studio/GlossaryModal";
import {
  QcFilterBar,
  type StudioQcFilter,
} from "@/components/studio/QcFilterBar";
import { SetupGuideModal } from "@/components/studio/SetupGuideModal";
import { ShortcutsModal } from "@/components/studio/ShortcutsModal";
import { SnapshotDiffModal } from "@/components/studio/SnapshotDiffModal";
import { TranslatePanel } from "@/components/studio/TranslatePanel";
import { TutorialModal } from "@/components/studio/TutorialModal";
import type { MtProviderConfig } from "@/lib/ai/mt";
import type { ProviderConfig } from "@/lib/ai/providers";
import { cn } from "@/lib/cn";
import { triggerTextDownload } from "@/lib/download";
import type { GlossaryProfile } from "@/lib/glossary";
import {
  applyProfile,
  ensureDefaultGlossary,
  exportWorkspaceBackup,
  getActiveProfileId,
  hasCompletedSetup,
  listProfiles,
  loadMtConfig,
  loadProviderConfig,
  parseWorkspaceBackup,
  type AppliedProfileResult,
  type StudioProfile,
} from "@/lib/storage";
import { DEFAULT_ENCODING_CANDIDATES } from "@/lib/subtitles/encoding";
import {
  analyzeDocumentQc,
  autoRepair,
  type QcProfileId,
} from "@/lib/subtitles/tools";
import { useStudioStore } from "@/store";

const SAMPLE_SRT_CONTENT = [
  "1",
  "00:00:01,000 --> 00:00:04,200",
  "[soft rain falling]",
  "<i>Welcome to Subtitle Studio.</i>",
  "",
  "2",
  "00:00:04,000 --> 00:00:06,100",
  "Notice this cue overlaps the previous cue by 200ms.",
  "",
  "3",
  "00:00:06,500 --> 00:00:07,600",
  "This single line is intentionally very fast and exceeds forty-two characters to trigger QC!",
  "",
  "4",
  "00:00:08,200 --> 00:00:11,000",
  "ALICE: Try Auto-Repair, Find & Replace, or AI Translation.",
  "",
  "5",
  "00:00:11,500 --> 00:00:14,800",
  "Every change supports Undo/Redo and stays 100% local in your browser.",
  "",
].join("\n");

export function StudioWorkspace() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const backupInputRef = useRef<HTMLInputElement | null>(null);

  const documentsMap = useStudioStore((s) => s.documents);
  const activeDocId = useStudioStore((s) => s.activeDocId);
  const rawBytesByDocId = useStudioStore((s) => s.rawBytesByDocId);
  const glossariesByDocId = useStudioStore((s) => s.glossariesByDocId);
  const snapshotsByDocId = useStudioStore((s) => s.snapshotsByDocId);
  const undoStack = useStudioStore((s) => s.undoStack);
  const redoStack = useStudioStore((s) => s.redoStack);
  const isTranslating = useStudioStore((s) => s.isTranslating);
  const pendingPersistCount = useStudioStore((s) => s.pendingPersistCount);
  const storageError = useStudioStore((s) => s.storageError);
  const addDocumentsAsync = useStudioStore((s) => s.addDocumentsAsync);
  const setActiveDoc = useStudioStore((s) => s.setActiveDoc);
  const removeDoc = useStudioStore((s) => s.removeDoc);
  const redecodeDoc = useStudioStore((s) => s.redecodeDoc);
  const updateDoc = useStudioStore((s) => s.updateDoc);
  const undo = useStudioStore((s) => s.undo);
  const redo = useStudioStore((s) => s.redo);
  const importWorkspaceBackup = useStudioStore((s) => s.importWorkspaceBackup);
  const clearStorageError = useStudioStore((s) => s.clearStorageError);
  const clearAllDrafts = useStudioStore((s) => s.clearAllDrafts);
  const hydrateFromIndexedDb = useStudioStore((s) => s.hydrateFromIndexedDb);

  const [providerConfig, setProviderConfig] = useState<ProviderConfig | null>(
    null
  );
  const [mtConfig, setMtConfig] = useState<MtProviderConfig | null>(null);
  const [sourceLang, setSourceLang] = useState("en");
  const [targetLang, setTargetLang] = useState("ms");
  const [engineMode, setEngineMode] = useState<"llm" | "mt" | "hybrid">("llm");
  const [qcProfile, setQcProfile] = useState<QcProfileId>("youtube");
  const [profiles, setProfiles] = useState<StudioProfile[]>([]);
  const [activeProfileId, setActiveProfileIdState] = useState<string | null>(
    null
  );
  const [activeFilter, setActiveFilter] = useState<StudioQcFilter>("all");
  const [showFindReplace, setShowFindReplace] = useState(false);
  const [showTranslatePanel, setShowTranslatePanel] = useState(true);
  const [byokOpen, setByokOpen] = useState(false);
  const [byokInitialTab, setByokInitialTab] = useState<"llm" | "mt">("llm");
  const [exportOpen, setExportOpen] = useState(false);
  const [glossaryOpen, setGlossaryOpen] = useState(false);
  const [snapshotsOpen, setSnapshotsOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [setupGuideOpen, setSetupGuideOpen] = useState(false);
  const [tutorialOpen, setTutorialOpen] = useState(false);
  const [termLockGlossaries, setTermLockGlossaries] = useState<
    GlossaryProfile[]
  >([]);
  const [activeGlossaryId, setActiveGlossaryIdState] = useState<string>("");
  const [termLockEnabled, setTermLockEnabledState] = useState<boolean>(true);
  const [focusedCueId, setFocusedCueId] = useState<string | null>(null);
  const [scrollRequest, setScrollRequest] = useState<CueScrollRequest | null>(
    null
  );
  const [toast, setToast] = useState<string | null>(null);
  const [failedByDocId, setFailedByDocId] = useState<
    Record<string, { ids: string[]; reasons: Record<string, string> }>
  >({});

  const refreshProfiles = useCallback(async () => {
    const [list, activeId] = await Promise.all([
      listProfiles(),
      getActiveProfileId(),
    ]);
    const validActiveId =
      activeId && list.some((p) => p.id === activeId) ? activeId : null;
    setProfiles(list);
    setActiveProfileIdState(validActiveId);
    return { list, activeId: validActiveId };
  }, []);

  useEffect(() => {
    void hydrateFromIndexedDb();
  }, [hydrateFromIndexedDb]);

  // Hydrate browser-only storage configs, mobile drawer default, saved profiles, and Term Lock glossaries after mount
  // so SSR HTML and initial client render match cleanly with zero hydration warnings.
  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      setProviderConfig(loadProviderConfig());
      setMtConfig(loadMtConfig());
      if (typeof window !== "undefined" && window.innerWidth < 1024) {
        setShowTranslatePanel(false);
      }
    });
    void Promise.all([
      listProfiles(),
      getActiveProfileId(),
      ensureDefaultGlossary(),
    ]).then(([list, activeId, glossaryState]) => {
      if (cancelled) return;
      const validActiveId =
        activeId && list.some((p) => p.id === activeId) ? activeId : null;
      setProfiles(list);
      setActiveProfileIdState(validActiveId);
      setTermLockGlossaries(glossaryState.glossaries);
      setActiveGlossaryIdState(glossaryState.activeGlossaryId);
      setTermLockEnabledState(glossaryState.termLockEnabled);
      if (!hasCompletedSetup() && list.length === 0) {
        setSetupGuideOpen(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Warn on tab close ONLY while debounced IndexedDB writes are in-flight
  useEffect(() => {
    if (pendingPersistCount <= 0) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [pendingPersistCount]);

  const documents = useMemo(
    () => Object.values(documentsMap),
    [documentsMap]
  );

  const activeDoc =
    (activeDocId ? documentsMap[activeDocId] : undefined) ?? documents[0] ?? null;

  const activeDocKey = activeDoc?.id ?? "";
  const activeGlossary = activeDocKey ? glossariesByDocId[activeDocKey] : undefined;
  const activeTermLockGlossary = useMemo(
    () =>
      termLockGlossaries.find((g) => g.id === activeGlossaryId) ??
      termLockGlossaries[0] ??
      null,
    [termLockGlossaries, activeGlossaryId]
  );
  const enabledTermLockCount = useMemo(
    () =>
      activeTermLockGlossary
        ? activeTermLockGlossary.terms.filter((t) => t.enabled).length
        : 0,
    [activeTermLockGlossary]
  );
  const activeSnapshotCount = activeDocKey
    ? (snapshotsByDocId[activeDocKey]?.length ?? 0)
    : 0;
  const undoCount = activeDocKey ? (undoStack[activeDocKey]?.length ?? 0) : 0;
  const redoCount = activeDocKey ? (redoStack[activeDocKey]?.length ?? 0) : 0;
  const canUndo = !isTranslating && undoCount > 0;
  const canRedo = !isTranslating && redoCount > 0;
  const safeFocusedCueId =
    activeDoc && focusedCueId && activeDoc.cues.some((c) => c.id === focusedCueId)
      ? focusedCueId
      : null;

  const flashToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 3500);
  }, []);

  const hasAnyTranslation = useMemo(
    () =>
      Boolean(
        activeDoc?.cues.some(
          (c) => c.translatedText && c.translatedText.trim().length > 0
        )
      ),
    [activeDoc]
  );

  const qc = useMemo(
    () =>
      activeDoc
        ? analyzeDocumentQc(activeDoc, {
            profile: qcProfile,
            checkTarget: hasAnyTranslation,
            glossary: activeGlossary,
            termLockTerms: activeTermLockGlossary?.terms,
            termLockEnabled,
          })
        : null,
    [
      activeDoc,
      qcProfile,
      hasAnyTranslation,
      activeGlossary,
      activeTermLockGlossary,
      termLockEnabled,
    ]
  );

  const activeFailed = useMemo(
    () =>
      activeDoc
        ? (failedByDocId[activeDoc.id] ?? { ids: [], reasons: {} })
        : { ids: [], reasons: {} },
    [activeDoc, failedByDocId]
  );

  const visibleCues = useMemo(() => {
    if (!activeDoc || !qc) return [];
    const failedSet = new Set(activeFailed.ids);

    return activeDoc.cues.filter((cue) => {
      const cueQc = qc.byCueId[cue.id];
      switch (activeFilter) {
        case "all":
          return true;
        case "high-cps":
          return Boolean(cueQc?.issues.includes("high-cps"));
        case "too-long":
          return Boolean(cueQc?.issues.includes("too-long"));
        case "overlap":
          return Boolean(cueQc?.issues.includes("overlap"));
        case "invalid-timing":
          return Boolean(cueQc?.issues.includes("invalid-timing"));
        case "duration-gap":
          return Boolean(
            cueQc?.issues.includes("duration-too-short") ||
              cueQc?.issues.includes("duration-too-long") ||
              cueQc?.issues.includes("gap-too-small")
          );
        case "glossary-drift":
          return Boolean(cueQc?.issues.includes("glossary-drift"));
        case "glossary-mismatch":
          return Boolean(cueQc?.issues.includes("glossary-mismatch"));
        case "tag-mismatch":
          return Boolean(cueQc?.issues.includes("tag-mismatch"));
        case "empty-translation":
          return !cue.translatedText || cue.translatedText.trim().length === 0;
        case "locked":
          return Boolean(cue.userEdited);
        case "warnings":
          return Boolean(cue.warnings && cue.warnings.length > 0);
        case "failed":
          return failedSet.has(cue.id);
        default:
          return true;
      }
    });
  }, [activeDoc, qc, activeFilter, activeFailed.ids]);

  const jumpToFlaggedCue = useCallback(
    (direction: 1 | -1) => {
      if (!qc || visibleCues.length === 0) return;
      const flagged = visibleCues.filter(
        (cue) => (qc.byCueId[cue.id]?.issues.length ?? 0) > 0
      );
      if (flagged.length === 0) {
        flashToast("No QC-flagged cues in current view.");
        return;
      }

      const currentIdx = focusedCueId
        ? visibleCues.findIndex((c) => c.id === focusedCueId)
        : -1;

      let chosen = flagged[0];
      if (direction === 1) {
        const next = flagged.find(
          (c) => visibleCues.findIndex((v) => v.id === c.id) > currentIdx
        );
        chosen = next ?? flagged[0];
      } else {
        const prevCandidates = flagged.filter(
          (c) =>
            currentIdx !== -1 &&
            visibleCues.findIndex((v) => v.id === c.id) < currentIdx
        );
        chosen =
          prevCandidates.length > 0
            ? prevCandidates[prevCandidates.length - 1]
            : flagged[flagged.length - 1];
      }

      setFocusedCueId(chosen.id);
      setScrollRequest({
        cueId: chosen.id,
        nonce: Date.now(),
        focusTarget: true,
      });
    },
    [qc, visibleCues, focusedCueId, flashToast]
  );

  // Global keyboard shortcuts (Alt+Up/Down for QC jumps, Ctrl/Cmd+L for lock, Ctrl/Cmd+Z/Y, ?, Esc)
  // Focus safety rules for Undo/Redo:
  // - Never hijack when any modal dialog is open.
  // - Never hijack inside non-cue form controls (search, filter, settings, combobox, API keys, Show Bible).
  // - Inside a cue AutoResizeTextarea (`data-cue-editor="true"`), allow native textarea undo while
  //   there is uncommitted local draft text (`data-dirty="true"`); once clean (`data-dirty="false"`),
  //   route Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z / Ctrl+Y to the bounded Studio history stack.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (shortcutsOpen) {
          setShortcutsOpen(false);
          return;
        }
        if (snapshotsOpen) {
          setSnapshotsOpen(false);
          return;
        }
        if (tutorialOpen) {
          setTutorialOpen(false);
          return;
        }
        if (setupGuideOpen) {
          setSetupGuideOpen(false);
          return;
        }
        if (glossaryOpen) {
          setGlossaryOpen(false);
          return;
        }
      }

      const hasOpenModal =
        byokOpen ||
        exportOpen ||
        glossaryOpen ||
        snapshotsOpen ||
        shortcutsOpen ||
        setupGuideOpen ||
        tutorialOpen ||
        Boolean(document.querySelector('[role="dialog"][aria-modal="true"]'));

      if (hasOpenModal) return;

      const target = event.target as HTMLElement | null;
      const isCueEditor = Boolean(target?.dataset?.cueEditor === "true");
      const isCueEditorDirty = isCueEditor && target?.dataset?.dirty === "true";
      const isTextInput = Boolean(
        target &&
          (target.tagName === "INPUT" ||
            target.tagName === "TEXTAREA" ||
            target.tagName === "SELECT" ||
            target.isContentEditable)
      );

      // Alt+ArrowDown / Alt+ArrowUp works anywhere in Studio when no modal is open
      if (event.altKey && !event.ctrlKey && !event.metaKey) {
        if (event.key === "ArrowDown") {
          event.preventDefault();
          jumpToFlaggedCue(1);
          return;
        }
        if (event.key === "ArrowUp") {
          event.preventDefault();
          jumpToFlaggedCue(-1);
          return;
        }
      }

      const mod = event.metaKey || event.ctrlKey;

      // Ctrl/Cmd+L toggles userEdited lock on focused cue
      if (mod && !event.altKey && event.key.toLowerCase() === "l") {
        if (activeDocKey && safeFocusedCueId && !isTranslating) {
          event.preventDefault();
          updateDoc(
            activeDocKey,
            (draft) => {
              const cue = draft.cues.find((c) => c.id === safeFocusedCueId);
              if (cue) {
                cue.userEdited = !cue.userEdited;
              }
            },
            { recordUndo: true, immediatePersist: true }
          );
          flashToast("Toggled cue lock.");
        }
        return;
      }

      // Undo / Redo: allowed outside inputs OR inside a clean (non-dirty) cue textarea
      const lowerKey = event.key.toLowerCase();
      if (
        activeDocKey &&
        mod &&
        !event.altKey &&
        (lowerKey === "z" || lowerKey === "y")
      ) {
        if (isTextInput && (!isCueEditor || isCueEditorDirty)) {
          return;
        }
        if (isTranslating) {
          event.preventDefault();
          return;
        }
        event.preventDefault();
        if (lowerKey === "z") {
          if (event.shiftKey) {
            redo(activeDocKey);
          } else {
            undo(activeDocKey);
          }
        } else {
          redo(activeDocKey);
        }
        return;
      }

      // Plain-key shortcuts only when outside inputs/textareas
      if (isTextInput) return;

      if (event.key === "?" && !mod && !event.altKey) {
        event.preventDefault();
        setShortcutsOpen((v) => !v);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    activeDocKey,
    safeFocusedCueId,
    isTranslating,
    undo,
    redo,
    updateDoc,
    jumpToFlaggedCue,
    flashToast,
    byokOpen,
    exportOpen,
    glossaryOpen,
    shortcutsOpen,
    snapshotsOpen,
    tutorialOpen,
    setupGuideOpen,
  ]);

  const handleAddFilesFromPicker = async (
    event: ChangeEvent<HTMLInputElement>
  ) => {
    const fileList = event.target.files;
    if (!fileList || fileList.length === 0) return;
    const files = await Promise.all(
      Array.from(fileList).map(async (f) => ({
        bytes: new Uint8Array(await f.arrayBuffer()),
        fileName: f.name,
      }))
    );
    await addDocumentsAsync(files);
    event.target.value = "";
  };

  const handleDownloadWorkspaceBackup = () => {
    if (documents.length === 0) return;
    const json = exportWorkspaceBackup(documents, glossariesByDocId, qcProfile);
    const stamp = new Date().toISOString().slice(0, 10);
    triggerTextDownload(
      json,
      `subtitle-studio-backup-${stamp}.subproj.json`,
      "application/json;charset=utf-8"
    );
    flashToast(
      `Exported ${documents.length} document(s) to .subproj.json (zero API keys included).`
    );
  };

  const handleRestoreWorkspaceBackup = async (
    event: ChangeEvent<HTMLInputElement>
  ) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    try {
      const text = await file.text();
      const parsed = parseWorkspaceBackup(text);
      const count = importWorkspaceBackup(parsed);
      if (parsed.qcProfile) {
        setQcProfile(parsed.qcProfile);
      }
      flashToast(`Restored ${count} document(s) from ${file.name}.`);
    } catch (err) {
      flashToast(
        err instanceof Error ? err.message : "Failed to parse .subproj.json backup."
      );
    }
  };

  const handleLoadSample = () => {
    const bytes = new TextEncoder().encode(SAMPLE_SRT_CONTENT);
    void addDocumentsAsync([{ bytes, fileName: "sample-demo.srt" }]);
    flashToast("Loaded sample-demo.srt with 5 demo cues.");
  };

  const handleQuickAutoRepair = () => {
    if (!activeDoc || isTranslating) return;
    const { doc: repaired, stats } = autoRepair(activeDoc);
    updateDoc(activeDoc.id, () => repaired, {
      recordUndo: true,
      immediatePersist: true,
    });
    flashToast(
      `Auto-Repair complete: ${stats.clampedOverlaps} overlap(s), ${stats.fixedReversed} reversed, ${stats.removedEmpty} empty, ${stats.removedDuplicates} dupes.`
    );
  };

  const handleApplyProfileResult = useCallback(
    (applied: AppliedProfileResult | null) => {
      if (!applied) return;
      if (applied.aiConfig) setProviderConfig(applied.aiConfig);
      if (applied.mtConfig) setMtConfig(applied.mtConfig);
      setSourceLang(applied.profile.defaultSourceLang);
      setTargetLang(applied.profile.defaultTargetLang);
      setQcProfile(applied.profile.qcProfile);
      setEngineMode(
        applied.profile.engineMode === "mt"
          ? "mt"
          : applied.profile.engineMode === "hybrid"
            ? "hybrid"
            : "llm"
      );
      setActiveProfileIdState(applied.profile.id);
      flashToast(`Active profile: ${applied.profile.name}`);
    },
    [flashToast]
  );

  const handleSelectProfile = useCallback(
    async (profileId: string) => {
      if (!profileId) return;
      const applied = await applyProfile(profileId);
      if (applied) {
        handleApplyProfileResult(applied);
        await refreshProfiles();
      }
    },
    [handleApplyProfileResult, refreshProfiles]
  );

  const handleFailedCuesUpdated = useCallback(
    (docId: string, ids: string[], reasons: Record<string, string>) => {
      setFailedByDocId((prev) => ({
        ...prev,
        [docId]: { ids, reasons },
      }));
    },
    []
  );

  const isKeyConfigured = Boolean(
    providerConfig &&
      (providerConfig.apiKey.trim().length > 0 ||
        providerConfig.provider === "custom")
  );

  // Empty state
  if (!activeDoc || !qc) {
    return (
      <div className="flex min-h-[calc(100vh-3.5rem)] w-full flex-col">
        <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-center justify-center gap-6 px-4 py-14 text-center">
          <input
            ref={backupInputRef}
            type="file"
            accept=".json,.subproj.json"
            onChange={(e) => void handleRestoreWorkspaceBackup(e)}
            className="hidden"
            aria-label="Restore .subproj.json workspace backup"
          />

          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300/80 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-700 dark:text-emerald-300">
              <Sparkles className="h-3.5 w-3.5" />
              Text-First Subtitle Studio
            </span>
            <h1 className="mt-4 text-2xl font-semibold tracking-tight text-slate-900 dark:text-zinc-50 sm:text-3xl">
              Drop subtitle files to start editing & translating
            </h1>
            <p className="mt-2 text-sm text-slate-600 dark:text-zinc-400">
              Virtualized for 3,000+ cues with live QC health badges, regex Find &
              Replace, Show Bible glossary extraction, and BYOK AI translation.
            </p>
          </div>

          <Dropzone onFilesLoaded={(files) => void addDocumentsAsync(files)} />

          {profiles.length > 0 && (
            <div className="flex flex-wrap items-center justify-center gap-2 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900/50 px-3.5 py-2 text-xs">
              <Layers className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              <span className="text-slate-600 dark:text-zinc-400">Active Profile:</span>
              <select
                aria-label="Studio profile switcher"
                value={activeProfileId ?? ""}
                onChange={(e) => void handleSelectProfile(e.target.value)}
                className="rounded-md border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2.5 py-1 text-xs font-medium text-slate-900 dark:text-zinc-100 focus:border-emerald-500 focus:outline-none"
              >
                <option value="">Select saved profile...</option>
                {profiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={handleLoadSample}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-900 px-4 py-2 text-xs font-semibold text-slate-900 dark:text-zinc-100 hover:border-emerald-500 dark:hover:border-emerald-500/50 hover:bg-slate-200/80 dark:hover:bg-zinc-800"
            >
              <FileText className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>Load Sample SRT</span>
            </button>

            <button
              type="button"
              onClick={() => backupInputRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-4 py-2 text-xs font-medium text-slate-700 dark:text-zinc-300 hover:border-slate-300 dark:hover:border-zinc-700 hover:text-slate-950 dark:hover:text-white"
            >
              <FolderUp className="h-3.5 w-3.5 text-slate-600 dark:text-zinc-400" />
              <span>Restore .subproj.json</span>
            </button>

            <button
              type="button"
              onClick={() => setByokOpen(true)}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-4 py-2 text-xs font-medium text-slate-700 dark:text-zinc-300 hover:border-slate-300 dark:hover:border-zinc-700 hover:text-slate-950 dark:hover:text-white"
            >
              <KeyRound className="h-3.5 w-3.5 text-slate-600 dark:text-zinc-400" />
              <span>
                {isKeyConfigured
                  ? `BYOK Ready (${providerConfig?.provider})`
                  : "Configure BYOK AI Key"}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setSetupGuideOpen(true)}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-4 py-2 text-xs font-medium text-slate-700 dark:text-zinc-300 hover:border-emerald-400 dark:hover:border-emerald-500/40 hover:text-emerald-800 dark:hover:text-emerald-200"
            >
              <Compass className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>Setup Guide</span>
            </button>

            <button
              type="button"
              onClick={() => setGlossaryOpen(true)}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-4 py-2 text-xs font-medium text-slate-700 dark:text-zinc-300 hover:border-emerald-400 dark:hover:border-emerald-500/40 hover:text-emerald-800 dark:hover:text-emerald-200"
            >
              <BookMarked className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>Glossary ({enabledTermLockCount})</span>
            </button>

            <button
              type="button"
              onClick={() => setTutorialOpen(true)}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-4 py-2 text-xs font-medium text-slate-700 dark:text-zinc-300 hover:border-sky-400 dark:hover:border-sky-500/40 hover:text-sky-800 dark:hover:text-sky-200"
            >
              <BookOpen className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
              <span>Tutorial</span>
            </button>
          </div>

          <GlossaryModal
            open={glossaryOpen}
            glossaries={termLockGlossaries}
            activeGlossaryId={activeGlossaryId}
            termLockEnabled={termLockEnabled}
            onClose={() => setGlossaryOpen(false)}
            onStateChanged={(next) => {
              setTermLockGlossaries(next.glossaries);
              setActiveGlossaryIdState(next.activeGlossaryId);
              setTermLockEnabledState(next.termLockEnabled);
            }}
          />

          <ByokSettingsModal
            key={byokOpen ? `byok-open-${byokInitialTab}` : "byok-closed"}
            open={byokOpen}
            initialTab={byokInitialTab}
            defaultSourceLang={sourceLang}
            defaultTargetLang={targetLang}
            qcProfile={qcProfile}
            onClose={() => setByokOpen(false)}
            onConfigSaved={(cfg) => setProviderConfig(cfg)}
            onMtConfigSaved={(cfg) => setMtConfig(cfg)}
            onProfileApplied={handleApplyProfileResult}
            onProfilesChanged={() => void refreshProfiles()}
          />

          <SetupGuideModal
            key={setupGuideOpen ? "setup-empty-open" : "setup-empty-closed"}
            open={setupGuideOpen}
            onClose={() => setSetupGuideOpen(false)}
            onCompleted={(applied) => {
              handleApplyProfileResult(applied);
              void refreshProfiles();
            }}
            onOpenTutorial={() => setTutorialOpen(true)}
          />

          <TutorialModal
            key={tutorialOpen ? "tut-empty-open" : "tut-empty-closed"}
            open={tutorialOpen}
            onClose={() => setTutorialOpen(false)}
            onLoadSampleAndClose={() => {
              setTutorialOpen(false);
              handleLoadSample();
            }}
          />
        </div>

        <SiteFooter variant="compact" />
      </div>
    );
  }

  const hasRawBytes = Boolean(rawBytesByDocId[activeDoc.id]);

  return (
    <div className="flex h-[calc(100vh-3.5rem)] w-full flex-col overflow-hidden bg-slate-50 dark:bg-zinc-950">
      {/* Hidden multi-file picker for "+ Add Files" */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept={ACCEPT_ATTRIBUTE}
        onChange={(e) => void handleAddFilesFromPicker(e)}
        className="hidden"
        aria-label="Add subtitle files to studio"
      />

      {/* Hidden picker for Restore .subproj.json */}
      <input
        ref={backupInputRef}
        type="file"
        accept=".json,.subproj.json"
        onChange={(e) => void handleRestoreWorkspaceBackup(e)}
        className="hidden"
        aria-label="Restore .subproj.json workspace backup"
      />

      {/* IndexedDB Quota / Storage Recovery Banner */}
      {storageError && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rose-300 dark:border-rose-500/40 bg-rose-100/80 dark:bg-rose-500/15 px-4 py-2 text-xs text-rose-800 dark:text-rose-200">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
            <span>{storageError}</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadWorkspaceBackup}
              className="inline-flex items-center gap-1 rounded border border-emerald-300 dark:border-emerald-500/40 bg-emerald-100 dark:bg-emerald-500/20 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 dark:text-emerald-200 hover:bg-emerald-200/90 dark:hover:bg-emerald-500/30"
            >
              <HardDriveDownload className="h-3 w-3" />
              <span>Download .subproj.json</span>
            </button>
            <button
              type="button"
              onClick={() => void clearAllDrafts()}
              className="inline-flex items-center gap-1 rounded border border-rose-300 dark:border-rose-500/40 bg-rose-100 dark:bg-rose-500/20 px-2.5 py-1 text-[11px] font-semibold text-rose-800 dark:text-rose-200 hover:bg-rose-200/80 dark:hover:bg-rose-500/30"
            >
              <Trash2 className="h-3 w-3" />
              <span>Clear Drafts</span>
            </button>
            <button
              type="button"
              onClick={clearStorageError}
              className="rounded p-1 text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-500/20"
              aria-label="Dismiss storage warning"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Multi-File Tab Bar */}
      <div className="flex items-center gap-1.5 overflow-x-auto border-b border-slate-200 dark:border-zinc-800 bg-slate-100/80 dark:bg-zinc-950 px-3 py-1.5">
        {documents.map((doc) => {
          const isActive = doc.id === activeDoc.id;
          return (
            <div
              key={doc.id}
              className={cn(
                "group flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs transition-colors",
                isActive
                  ? "border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-800/90 text-slate-900 dark:text-zinc-50 shadow-xs dark:shadow-none"
                  : "border-transparent bg-transparent dark:bg-zinc-900/60 text-slate-600 dark:text-zinc-400 hover:bg-white/70 dark:hover:bg-zinc-900 hover:text-slate-900 dark:hover:text-zinc-200"
              )}
            >
              <button
                type="button"
                onClick={() => {
                  setActiveDoc(doc.id);
                  setActiveFilter("all");
                  setFocusedCueId(null);
                }}
                className="flex items-center gap-1.5 text-left"
              >
                <span className="max-w-[180px] truncate font-medium">
                  {doc.fileName}
                </span>
                <span className="font-mono text-[10px] uppercase text-slate-500 dark:text-zinc-500">
                  {doc.sourceFormat}
                </span>
                {doc.encodingNeedsReview && (
                  <AlertTriangle
                    className="h-3 w-3 text-amber-600 dark:text-amber-400"
                    aria-label="Encoding needs review"
                  />
                )}
              </button>
              <button
                type="button"
                onClick={() => removeDoc(doc.id)}
                className="rounded p-0.5 text-slate-500 dark:text-zinc-500 opacity-70 hover:bg-slate-200 dark:hover:bg-zinc-700 hover:text-slate-950 dark:hover:text-zinc-100 hover:opacity-100"
                aria-label={`Close ${doc.fileName}`}
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          );
        })}

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-dashed border-slate-300 dark:border-zinc-700 px-2.5 py-1 text-xs font-medium text-slate-600 dark:text-zinc-400 hover:border-slate-400 dark:hover:border-zinc-500 hover:text-slate-900 dark:hover:text-zinc-200"
        >
          <FilePlus2 className="h-3.5 w-3.5" />
          <span>Add Files</span>
        </button>

        {/* Encoding Review & Quick Re-Decode Selector */}
        {hasRawBytes && (
          <div className="ml-auto flex shrink-0 items-center gap-1.5 pl-3">
            {activeDoc.encodingNeedsReview && (
              <span className="inline-flex items-center gap-1 rounded border border-amber-300 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-2 py-0.5 text-[11px] text-amber-800 dark:text-amber-300">
                <AlertTriangle className="h-3 w-3" />
                Encoding
              </span>
            )}
            <select
              aria-label="Re-decode active file with encoding"
              value={activeDoc.detectedEncoding}
              onChange={(e) => redecodeDoc(activeDoc.id, e.target.value)}
              className="rounded border border-slate-200 dark:border-zinc-800 bg-slate-100 dark:bg-zinc-900 px-2 py-0.5 font-mono text-[11px] text-slate-700 dark:text-zinc-300 focus:border-emerald-500 focus:outline-none"
            >
              {Array.from(
                new Set([
                  activeDoc.detectedEncoding,
                  ...DEFAULT_ENCODING_CANDIDATES,
                ])
              ).map((enc) => (
                <option key={enc} value={enc}>
                  {enc}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Top Action Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 px-3 py-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={!canUndo}
            onClick={() => undo(activeDoc.id)}
            aria-label="Undo"
            title={
              isTranslating
                ? "Disabled while translation is running"
                : canUndo
                  ? `Undo (Ctrl+Z) · ${undoCount} step${undoCount === 1 ? "" : "s"}`
                  : "Undo (Ctrl+Z)"
            }
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-2.5 py-1.5 text-xs font-medium text-slate-800 dark:text-zinc-200 hover:border-slate-300 dark:hover:border-zinc-700 disabled:cursor-not-allowed disabled:opacity-35"
          >
            <Undo2 className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Undo</span>
          </button>

          <button
            type="button"
            disabled={!canRedo}
            onClick={() => redo(activeDoc.id)}
            aria-label="Redo"
            title={
              isTranslating
                ? "Disabled while translation is running"
                : canRedo
                  ? `Redo (Ctrl+Shift+Z) · ${redoCount} step${redoCount === 1 ? "" : "s"}`
                  : "Redo (Ctrl+Shift+Z)"
            }
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-2.5 py-1.5 text-xs font-medium text-slate-800 dark:text-zinc-200 hover:border-slate-300 dark:hover:border-zinc-700 disabled:cursor-not-allowed disabled:opacity-35"
          >
            <Redo2 className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Redo</span>
          </button>

          <span className="mx-1 h-4 w-px bg-slate-100 dark:bg-zinc-800" />

          <button
            type="button"
            disabled={isTranslating}
            onClick={handleQuickAutoRepair}
            title={
              isTranslating
                ? "Disabled while translation is running"
                : "Auto-Repair overlaps, reversed durations, and empty cues"
            }
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-2.5 py-1.5 text-xs font-medium text-slate-800 dark:text-zinc-200 hover:border-slate-300 dark:hover:border-zinc-700 hover:text-slate-950 dark:hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
          >
            <Wand2 className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
            <span>Auto-Repair</span>
          </button>

          <button
            type="button"
            onClick={() => setShowFindReplace((v) => !v)}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors",
              showFindReplace
                ? "border-emerald-300 dark:border-emerald-500/40 bg-emerald-100/75 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-200"
                : "border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-slate-800 dark:text-zinc-200 hover:border-slate-300 dark:hover:border-zinc-700"
            )}
          >
            <Search className="h-3.5 w-3.5" />
            <span>Find & Replace</span>
          </button>

          <button
            type="button"
            onClick={() => setGlossaryOpen(true)}
            aria-label={`Glossary (${enabledTermLockCount})`}
            title={
              termLockEnabled
                ? `Glossary & Term Lock (${enabledTermLockCount} active term${enabledTermLockCount === 1 ? "" : "s"})`
                : "Glossary & Term Lock (paused)"
            }
            className={cn(
              "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors",
              termLockEnabled && enabledTermLockCount > 0
                ? "border-emerald-300/80 dark:border-emerald-500/40 bg-emerald-50/90 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-200 hover:border-emerald-400 dark:hover:border-emerald-500/60"
                : "border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-slate-800 dark:text-zinc-200 hover:border-slate-300 dark:hover:border-zinc-700 hover:text-slate-950 dark:hover:text-white"
            )}
          >
            <BookMarked className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>Glossary</span>
            <span className="rounded bg-slate-100 dark:bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-700 dark:text-zinc-300">
              {enabledTermLockCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setSnapshotsOpen(true)}
            title="Save named snapshots and inspect side-by-side cue diffs"
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-2.5 py-1.5 text-xs font-medium text-slate-800 dark:text-zinc-200 hover:border-slate-300 dark:hover:border-zinc-700 hover:text-slate-950 dark:hover:text-white"
          >
            <History className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
            <span className="hidden md:inline">Snapshots</span>
            {activeSnapshotCount > 0 && (
              <span className="rounded bg-slate-100 dark:bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-700 dark:text-zinc-300">
                {activeSnapshotCount}
              </span>
            )}
          </button>

          <div className="inline-flex items-center overflow-hidden rounded-md border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950">
            <button
              type="button"
              onClick={handleDownloadWorkspaceBackup}
              title="Export portable .subproj.json backup (zero API keys)"
              className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-900 hover:text-slate-950 dark:hover:text-white"
            >
              <HardDriveDownload className="h-3.5 w-3.5 text-slate-600 dark:text-zinc-400" />
              <span className="hidden xl:inline">Backup</span>
            </button>
            <span className="h-4 w-px bg-slate-100 dark:bg-zinc-800" />
            <button
              type="button"
              onClick={() => backupInputRef.current?.click()}
              title="Restore workspace from .subproj.json backup"
              className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-900 hover:text-slate-950 dark:hover:text-white"
            >
              <FolderUp className="h-3.5 w-3.5 text-slate-600 dark:text-zinc-400" />
              <span className="hidden xl:inline">Restore</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {pendingPersistCount > 0 && (
            <span className="rounded border border-slate-200 dark:border-zinc-800 bg-slate-100 dark:bg-zinc-900 px-2 py-1 font-mono text-[10px] text-slate-600 dark:text-zinc-400">
              Saving…
            </span>
          )}

          {toast && (
            <span className="inline-flex items-center gap-1.5 rounded-md border border-emerald-300/80 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-800 dark:text-emerald-200">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>{toast}</span>
            </span>
          )}

          {profiles.length > 0 && (
            <div className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-2 py-1 text-xs">
              <Layers className="h-3 w-3 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <select
                aria-label="Studio profile switcher"
                value={activeProfileId ?? ""}
                onChange={(e) => void handleSelectProfile(e.target.value)}
                className="max-w-[150px] truncate bg-transparent text-xs font-medium text-slate-800 dark:text-zinc-200 focus:outline-none"
              >
                <option
                  value=""
                  className="bg-white text-slate-900 dark:bg-zinc-950 dark:text-zinc-100"
                >
                  Profile...
                </option>
                {profiles.map((p) => (
                  <option
                    key={p.id}
                    value={p.id}
                    className="bg-white text-slate-900 dark:bg-zinc-950 dark:text-zinc-100"
                  >
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <button
            type="button"
            onClick={() => setSetupGuideOpen(true)}
            title="Open Setup Guide wizard"
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-2 py-1.5 text-xs font-medium text-slate-700 dark:text-zinc-300 hover:border-slate-300 dark:hover:border-zinc-700 hover:text-slate-950 dark:hover:text-zinc-100"
          >
            <Compass className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
            <span className="hidden lg:inline">Setup Guide</span>
          </button>

          <button
            type="button"
            onClick={() => setTutorialOpen(true)}
            title="Open 1-minute interactive tutorial"
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-2 py-1.5 text-xs font-medium text-slate-700 dark:text-zinc-300 hover:border-slate-300 dark:hover:border-zinc-700 hover:text-slate-950 dark:hover:text-zinc-100"
          >
            <BookOpen className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
            <span className="hidden xl:inline">Tutorial</span>
          </button>

          <button
            type="button"
            onClick={() => setShortcutsOpen(true)}
            title="Keyboard shortcuts (?)"
            aria-label="Open keyboard shortcuts cheat sheet"
            className="inline-flex items-center justify-center rounded-md border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-1.5 text-slate-600 dark:text-zinc-400 hover:border-slate-300 dark:hover:border-zinc-700 hover:text-slate-950 dark:hover:text-zinc-100"
          >
            <Keyboard className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setByokOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-slate-800 dark:text-zinc-200 hover:border-slate-400 dark:hover:border-zinc-600 hover:text-slate-950 dark:hover:text-white"
          >
            <span
              className={cn(
                "h-2 w-2 rounded-full",
                isKeyConfigured ? "bg-emerald-400" : "bg-amber-400"
              )}
            />
            <KeyRound className="h-3.5 w-3.5" />
            <span>
              {isKeyConfigured
                ? `BYOK (${providerConfig?.provider})`
                : "BYOK Keys"}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setShowTranslatePanel((v) => !v)}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-semibold transition-colors",
              showTranslatePanel
                ? "border-emerald-400 dark:border-emerald-500/50 bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-200"
                : "border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-900 text-slate-800 dark:text-zinc-200 hover:border-slate-400 dark:hover:border-zinc-600"
            )}
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>AI Translate</span>
          </button>

          <button
            type="button"
            onClick={() => setExportOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 dark:bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-white dark:text-zinc-950 hover:bg-emerald-500 dark:hover:bg-emerald-400"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export</span>
          </button>
        </div>
      </div>

      {/* Main Split Workspace: Left = QC Filter + Virtualized Cue Grid, Right = AI Translate Drawer */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          <QcFilterBar
            doc={activeDoc}
            qc={qc}
            qcProfile={qcProfile}
            onQcProfileChange={setQcProfile}
            activeFilter={activeFilter}
            onFilterChange={setActiveFilter}
            failedCueIds={activeFailed.ids}
            showFindReplace={showFindReplace}
            onToggleFindReplace={() => setShowFindReplace((v) => !v)}
            onJumpToCue={(cueId) => {
              setFocusedCueId(cueId);
              setScrollRequest({ cueId, nonce: Date.now(), focusTarget: false });
            }}
            onActionNotice={flashToast}
          />

          <CueGrid
            doc={activeDoc}
            visibleCues={visibleCues}
            qcByCueId={qc.byCueId}
            failedReasons={activeFailed.reasons}
            providerConfig={providerConfig}
            targetLang={targetLang}
            scrollRequest={scrollRequest}
            focusedCueId={safeFocusedCueId}
            onFocusCue={setFocusedCueId}
          />
        </div>

        <TranslatePanel
          open={showTranslatePanel}
          onClose={() => setShowTranslatePanel(false)}
          activeDoc={activeDoc}
          allDocs={documents}
          providerConfig={providerConfig}
          mtConfig={mtConfig}
          qcProfile={qcProfile}
          sourceLang={sourceLang}
          onSourceLangChange={setSourceLang}
          engineMode={engineMode}
          onEngineModeChange={setEngineMode}
          profiles={profiles}
          activeProfileId={activeProfileId}
          onSelectProfile={(id) => void handleSelectProfile(id)}
          activeTermLockGlossary={activeTermLockGlossary}
          termLockEnabled={termLockEnabled}
          onOpenGlossaryModal={() => setGlossaryOpen(true)}
          targetLang={targetLang}
          onTargetLangChange={setTargetLang}
          onOpenByokModal={(tab = "llm") => {
            setByokInitialTab(tab);
            setByokOpen(true);
          }}
          onFailedCuesUpdated={handleFailedCuesUpdated}
          onFilterFailedCues={() => setActiveFilter("failed")}
        />
      </div>

      <SiteFooter variant="compact" />

      {/* Modals */}
      <GlossaryModal
        open={glossaryOpen}
        glossaries={termLockGlossaries}
        activeGlossaryId={activeGlossaryId}
        termLockEnabled={termLockEnabled}
        onClose={() => setGlossaryOpen(false)}
        onStateChanged={(next) => {
          setTermLockGlossaries(next.glossaries);
          setActiveGlossaryIdState(next.activeGlossaryId);
          setTermLockEnabledState(next.termLockEnabled);
        }}
      />
      <ByokSettingsModal
        key={byokOpen ? `byok-open-${byokInitialTab}` : "byok-closed"}
        open={byokOpen}
        initialTab={byokInitialTab}
        defaultSourceLang={sourceLang}
        defaultTargetLang={targetLang}
        qcProfile={qcProfile}
        onClose={() => setByokOpen(false)}
        onConfigSaved={(cfg) => {
          setProviderConfig(cfg);
          flashToast(
            cfg
              ? `Saved ${cfg.provider} (${cfg.model}) settings.`
              : "Cleared all stored BYOK keys."
          );
        }}
        onMtConfigSaved={(cfg) => {
          setMtConfig(cfg);
          flashToast(
            cfg
              ? `Saved MT engine (${cfg.provider}) settings.`
              : "Cleared stored MT settings."
          );
        }}
        onProfileApplied={handleApplyProfileResult}
        onProfilesChanged={() => void refreshProfiles()}
      />

      <ExportModal
        key={exportOpen ? `export-${activeDoc.id}` : "export-closed"}
        open={exportOpen}
        activeDoc={activeDoc}
        allDocs={documents}
        onClose={() => setExportOpen(false)}
      />

      <SnapshotDiffModal
        key={snapshotsOpen ? `snap-${activeDoc.id}` : "snap-closed"}
        open={snapshotsOpen}
        activeDoc={activeDoc}
        onClose={() => setSnapshotsOpen(false)}
        onNotice={flashToast}
      />

      <ShortcutsModal
        open={shortcutsOpen}
        onClose={() => setShortcutsOpen(false)}
      />

      <SetupGuideModal
        key={setupGuideOpen ? "setup-active-open" : "setup-active-closed"}
        open={setupGuideOpen}
        onClose={() => setSetupGuideOpen(false)}
        onCompleted={(applied) => {
          handleApplyProfileResult(applied);
          void refreshProfiles();
        }}
        onOpenTutorial={() => setTutorialOpen(true)}
      />

      <TutorialModal
        key={tutorialOpen ? "tut-active-open" : "tut-active-closed"}
        open={tutorialOpen}
        onClose={() => setTutorialOpen(false)}
        onLoadSampleAndClose={() => {
          setTutorialOpen(false);
          handleLoadSample();
        }}
      />
    </div>
  );
}
