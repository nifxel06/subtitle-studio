import { produce } from "immer";
import { create } from "zustand";
import type { Glossary } from "@/lib/ai/pipeline/glossary";
import type { ParsedWorkspaceBackup } from "@/lib/storage/backup";
import {
  deleteProject,
  deleteProjects,
  listProjects,
  saveProject,
  type ProjectRecord,
} from "@/lib/storage/db";
import { parseSubtitleBytes } from "@/lib/subtitles/parsers";
import {
  mergeCueGroup,
  mergeCueWithNext as mergeCueWithNextPure,
  splitCueInList,
  type MergeCuesResult,
  type SplitCueInListResult,
} from "@/lib/subtitles/tools";
import type { SubtitleDocument } from "@/lib/subtitles/types";
import { parseBatchInWorker } from "@/lib/workers";

export const MAX_UNDO_SNAPSHOTS = 50;
export const TYPING_COALESCE_WINDOW_MS = 700;
const MAX_NAMED_SNAPSHOTS = 15;
const PERSIST_DEBOUNCE_MS = 450;

export interface StudioPersistenceAdapter {
  isAvailable: () => boolean;
  saveProject: (record: ProjectRecord) => Promise<boolean>;
  deleteProject: (id: string) => Promise<void>;
  deleteProjects: (ids: string[]) => Promise<void>;
  listProjects: () => Promise<ProjectRecord[]>;
}

const defaultPersistenceAdapter: StudioPersistenceAdapter = {
  isAvailable: () => typeof indexedDB !== "undefined",
  saveProject,
  deleteProject,
  deleteProjects,
  listProjects,
};

let persistenceAdapter: StudioPersistenceAdapter = defaultPersistenceAdapter;

/**
 * Override the persistence adapter (primarily for unit tests verifying monotonic
 * revision guards and stale-write rejection without browser IndexedDB).
 */
export function setStudioPersistenceAdapter(
  adapter: StudioPersistenceAdapter | null
): void {
  persistenceAdapter = adapter ?? defaultPersistenceAdapter;
}

interface PendingPersistEntry {
  timer: ReturnType<typeof setTimeout>;
  revision: number;
}

const persistTimers = new Map<string, PendingPersistEntry>();
const writeRevisionByDocId = new Map<string, number>();

interface CoalesceWindow {
  docId: string;
  key: string;
  timestamp: number;
}

let activeCoalesceWindow: CoalesceWindow | null = null;

function flushCoalesceWindow(): void {
  activeCoalesceWindow = null;
}

function nextWriteRevision(docId: string): number {
  const next = (writeRevisionByDocId.get(docId) ?? 0) + 1;
  writeRevisionByDocId.set(docId, next);
  return next;
}

export function getDocumentWriteRevision(docId: string): number {
  return writeRevisionByDocId.get(docId) ?? 0;
}

export function resetStudioRuntimeStateForTests(): void {
  for (const entry of persistTimers.values()) {
    clearTimeout(entry.timer);
  }
  persistTimers.clear();
  writeRevisionByDocId.clear();
  activeCoalesceWindow = null;
}

export interface RawSubtitleFileInput {
  bytes: Uint8Array;
  fileName: string;
}

export interface DocumentSnapshot {
  id: string;
  name: string;
  createdAt: number;
  doc: SubtitleDocument;
}

export type DocUpdater = (
  draft: SubtitleDocument
) => SubtitleDocument | void;

export interface UpdateDocOptions {
  recordUndo?: boolean;
  /** Coalesce rapid sequential typing/timing edits on the same cue within ~700ms into 1 undo step. */
  coalesceKey?: string;
  /** Custom coalesce window in ms (defaults to 700ms). */
  coalesceWindowMs?: number;
  /** Persist immediately (cancelling pending debounced timers) instead of waiting for debounce. */
  immediatePersist?: boolean;
  /** Permit state updates while a translation batch is running (used by TranslatePanel batch writes). */
  allowDuringTranslation?: boolean;
}

export interface PersistDocOptions {
  immediate?: boolean;
}

export interface StudioState {
  documents: Record<string, SubtitleDocument>;
  activeDocId: string | null;
  rawBytesByDocId: Record<string, Uint8Array>;
  glossariesByDocId: Record<string, Glossary>;
  snapshotsByDocId: Record<string, DocumentSnapshot[]>;
  undoStack: Record<string, SubtitleDocument[]>;
  redoStack: Record<string, SubtitleDocument[]>;
  selectedCueIdsByDocId: Record<string, string[]>;
  isTranslating: boolean;
  hydrated: boolean;
  pendingPersistCount: number;
  storageError: string | null;

  addDocuments: (files: RawSubtitleFileInput[]) => SubtitleDocument[];
  addDocumentsAsync: (files: RawSubtitleFileInput[]) => Promise<SubtitleDocument[]>;
  addParsedDocument: (doc: SubtitleDocument, rawBytes?: Uint8Array) => SubtitleDocument;
  setActiveDoc: (id: string | null) => void;
  removeDoc: (id: string) => void;
  redecodeDoc: (id: string, encoding: string) => void;
  updateDoc: (
    id: string,
    updater: DocUpdater,
    options?: UpdateDocOptions
  ) => void;
  splitCue: (docId: string, cueId: string) => SplitCueInListResult | null;
  mergeCueWithNext: (docId: string, cueId: string) => MergeCuesResult | null;
  mergeSelectedCues: (
    docId: string,
    cueIds?: string[]
  ) => MergeCuesResult | null;
  toggleSelectCue: (docId: string, cueId: string) => void;
  setSelectedCueIds: (docId: string, cueIds: string[]) => void;
  clearSelectedCues: (docId: string) => void;
  setIsTranslating: (running: boolean) => void;
  undo: (id: string) => void;
  redo: (id: string) => void;
  setGlossary: (id: string, glossary: Glossary) => void;
  saveSnapshot: (docId: string, name: string) => DocumentSnapshot | null;
  restoreSnapshot: (docId: string, snapshotId: string) => boolean;
  deleteSnapshot: (docId: string, snapshotId: string) => void;
  importWorkspaceBackup: (backup: ParsedWorkspaceBackup) => number;
  clearStorageError: () => void;
  clearAllDrafts: () => Promise<void>;
  hydrateFromIndexedDb: () => Promise<void>;
  persistDoc: (id: string, options?: PersistDocOptions) => void;
}

function createSnapshotId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `snap-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `snap-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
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

function pruneSelectionForDoc(
  doc: SubtitleDocument,
  selectedIds: string[] | undefined
): string[] {
  if (!selectedIds || selectedIds.length === 0) return [];
  const validIds = new Set(doc.cues.map((c) => c.id));
  return selectedIds.filter((id) => validIds.has(id));
}

function formatStorageErrorMessage(err: unknown): string {
  const name = err instanceof Error ? err.name : "";
  const msg = err instanceof Error ? err.message : String(err);
  if (
    name === "QuotaExceededError" ||
    msg.toLowerCase().includes("quota") ||
    msg.toLowerCase().includes("storage")
  ) {
    return "Browser IndexedDB storage quota reached. Download a .subproj.json backup or clear old drafts to prevent losing edits.";
  }
  return `Failed to save draft locally (${msg || "storage error"}). Download a .subproj.json backup to keep your work safe.`;
}

function executePersistWrite(
  id: string,
  revision: number,
  getState: () => StudioState,
  setState: (
    updater:
      | Partial<StudioState>
      | ((state: StudioState) => Partial<StudioState>)
  ) => void
): void {
  // Drop stale writes superseded by a newer structural/typing mutation.
  if ((writeRevisionByDocId.get(id) ?? 0) > revision) {
    setState((s) => ({
      pendingPersistCount: Math.max(0, s.pendingPersistCount - 1),
    }));
    return;
  }

  const state = getState();
  const doc = state.documents[id];
  if (!doc) {
    setState((s) => ({
      pendingPersistCount: Math.max(0, s.pendingPersistCount - 1),
    }));
    return;
  }

  const glossary = state.glossariesByDocId[id];
  void persistenceAdapter
    .saveProject({
      id: doc.id,
      fileName: doc.fileName,
      updatedAt: Date.now(),
      revision,
      doc: cloneDocDeep(doc),
      ...(glossary ? { glossary } : {}),
    })
    .then(() => {
      setState((s) => ({
        pendingPersistCount: Math.max(0, s.pendingPersistCount - 1),
        ...(s.storageError ? { storageError: null } : {}),
      }));
    })
    .catch((err) => {
      setState((s) => ({
        pendingPersistCount: Math.max(0, s.pendingPersistCount - 1),
        storageError: formatStorageErrorMessage(err),
      }));
    });
}

function schedulePersist(
  id: string,
  getState: () => StudioState,
  setState: (
    updater:
      | Partial<StudioState>
      | ((state: StudioState) => Partial<StudioState>)
  ) => void,
  options?: PersistDocOptions
): void {
  if (!persistenceAdapter.isAvailable()) return;

  const revision = nextWriteRevision(id);
  const existing = persistTimers.get(id);
  if (existing) {
    clearTimeout(existing.timer);
    persistTimers.delete(id);
    // Reuse the existing pendingPersistCount slot cleanly
  } else {
    setState((state) => ({
      pendingPersistCount: state.pendingPersistCount + 1,
    }));
  }

  if (options?.immediate) {
    executePersistWrite(id, revision, getState, setState);
    return;
  }

  const timer = setTimeout(() => {
    persistTimers.delete(id);
    executePersistWrite(id, revision, getState, setState);
  }, PERSIST_DEBOUNCE_MS);

  persistTimers.set(id, { timer, revision });
}

export const useStudioStore = create<StudioState>((set, get) => ({
  documents: {},
  activeDocId: null,
  rawBytesByDocId: {},
  glossariesByDocId: {},
  snapshotsByDocId: {},
  undoStack: {},
  redoStack: {},
  selectedCueIdsByDocId: {},
  isTranslating: false,
  hydrated: false,
  pendingPersistCount: 0,
  storageError: null,

  addDocuments(files) {
    const parsedDocs: SubtitleDocument[] = [];
    const nextDocs: Record<string, SubtitleDocument> = {};
    const nextBytes: Record<string, Uint8Array> = {};

    for (const file of files) {
      const doc = parseSubtitleBytes(file.bytes, file.fileName);
      parsedDocs.push(doc);
      nextDocs[doc.id] = doc;
      nextBytes[doc.id] = file.bytes;
    }

    if (parsedDocs.length === 0) return [];

    flushCoalesceWindow();

    // Reset undo/redo stacks on new file import so Undo can never restore cues from a prior project.
    set((state) => ({
      documents: { ...state.documents, ...nextDocs },
      rawBytesByDocId: { ...state.rawBytesByDocId, ...nextBytes },
      activeDocId: parsedDocs[0].id,
      undoStack: {},
      redoStack: {},
      selectedCueIdsByDocId: {},
    }));

    for (const doc of parsedDocs) {
      get().persistDoc(doc.id, { immediate: true });
    }

    return parsedDocs;
  },

  async addDocumentsAsync(files) {
    if (files.length === 0) return [];
    const parsedDocs = await parseBatchInWorker(files);
    if (parsedDocs.length === 0) return [];

    const nextDocs: Record<string, SubtitleDocument> = {};
    const nextBytes: Record<string, Uint8Array> = {};

    for (let i = 0; i < parsedDocs.length; i += 1) {
      const doc = parsedDocs[i];
      nextDocs[doc.id] = doc;
      if (files[i]) {
        nextBytes[doc.id] = files[i].bytes;
      }
    }

    flushCoalesceWindow();

    set((state) => ({
      documents: { ...state.documents, ...nextDocs },
      rawBytesByDocId: { ...state.rawBytesByDocId, ...nextBytes },
      activeDocId: parsedDocs[0].id,
      undoStack: {},
      redoStack: {},
      selectedCueIdsByDocId: {},
    }));

    for (const doc of parsedDocs) {
      get().persistDoc(doc.id, { immediate: true });
    }

    return parsedDocs;
  },

  addParsedDocument(doc, rawBytes) {
    flushCoalesceWindow();
    const cloned = cloneDocDeep(doc);
    set((state) => ({
      documents: { ...state.documents, [cloned.id]: cloned },
      rawBytesByDocId: rawBytes
        ? { ...state.rawBytesByDocId, [cloned.id]: rawBytes }
        : state.rawBytesByDocId,
      activeDocId: cloned.id,
      undoStack: {},
      redoStack: {},
      selectedCueIdsByDocId: {},
    }));
    get().persistDoc(cloned.id, { immediate: true });
    return cloned;
  },

  setActiveDoc(id) {
    const state = get();
    const resolved =
      id && state.documents[id]
        ? id
        : id === null
          ? null
          : state.activeDocId;

    if (resolved === state.activeDocId) return;

    flushCoalesceWindow();
    // Reset history when switching projects so Undo/Redo never crosses project boundaries.
    set({
      activeDocId: resolved,
      undoStack: {},
      redoStack: {},
      selectedCueIdsByDocId: {},
    });
  },

  removeDoc(id) {
    flushCoalesceWindow();
    nextWriteRevision(id);

    const pending = persistTimers.get(id);
    let hadPendingTimer = false;
    if (pending) {
      clearTimeout(pending.timer);
      persistTimers.delete(id);
      hadPendingTimer = true;
    }

    set((state) => {
      const nextDocs = { ...state.documents };
      const nextBytes = { ...state.rawBytesByDocId };
      const nextGlossaries = { ...state.glossariesByDocId };
      const nextSnapshots = { ...state.snapshotsByDocId };
      const nextUndo = { ...state.undoStack };
      const nextRedo = { ...state.redoStack };
      const nextSelected = { ...state.selectedCueIdsByDocId };

      delete nextDocs[id];
      delete nextBytes[id];
      delete nextGlossaries[id];
      delete nextSnapshots[id];
      delete nextUndo[id];
      delete nextRedo[id];
      delete nextSelected[id];

      const remainingIds = Object.keys(nextDocs);
      const nextActive =
        state.activeDocId === id
          ? (remainingIds[0] ?? null)
          : state.activeDocId;

      return {
        documents: nextDocs,
        rawBytesByDocId: nextBytes,
        glossariesByDocId: nextGlossaries,
        snapshotsByDocId: nextSnapshots,
        undoStack: nextUndo,
        redoStack: nextRedo,
        selectedCueIdsByDocId: nextSelected,
        activeDocId: nextActive,
        ...(hadPendingTimer
          ? {
              pendingPersistCount: Math.max(0, state.pendingPersistCount - 1),
            }
          : {}),
      };
    });

    if (persistenceAdapter.isAvailable()) {
      void persistenceAdapter.deleteProject(id).catch(() => {
        // Ignore IndexedDB delete errors
      });
    }
  },

  redecodeDoc(id, encoding) {
    if (get().isTranslating) return;
    const state = get();
    const existing = state.documents[id];
    const bytes = state.rawBytesByDocId[id];
    if (!existing || !bytes) return;

    const reparsed = parseSubtitleBytes(bytes, existing.fileName, {
      encoding,
      fps: existing.fps,
    });

    // Preserve document ID and any existing translated/userEdited values where cue IDs align
    const prevById = new Map(existing.cues.map((c) => [c.id, c]));
    const mergedDoc: SubtitleDocument = {
      ...reparsed,
      id: existing.id,
      cues: reparsed.cues.map((cue) => {
        const prev = prevById.get(cue.id);
        if (!prev) return cue;
        return {
          ...cue,
          ...(prev.translatedText !== undefined
            ? { translatedText: prev.translatedText }
            : {}),
          ...(prev.userEdited ? { userEdited: true } : {}),
        };
      }),
    };

    get().updateDoc(id, () => mergedDoc, {
      recordUndo: true,
      immediatePersist: true,
    });
  },

  updateDoc(id, updater, options = { recordUndo: true }) {
    const stateBefore = get();
    if (stateBefore.isTranslating && !options.allowDuringTranslation) {
      return;
    }

    const current = stateBefore.documents[id];
    if (!current) return;

    const recordUndo = options.recordUndo ?? true;
    const nextDoc = produce(current, (draft) => updater(draft));

    if (nextDoc === current) return;

    const now = Date.now();
    const windowMs = options.coalesceWindowMs ?? TYPING_COALESCE_WINDOW_MS;
    const canCoalesce = Boolean(
      recordUndo &&
        options.coalesceKey &&
        activeCoalesceWindow &&
        activeCoalesceWindow.docId === id &&
        activeCoalesceWindow.key === options.coalesceKey &&
        now - activeCoalesceWindow.timestamp <= windowMs &&
        (stateBefore.undoStack[id]?.length ?? 0) > 0
    );

    if (recordUndo && options.coalesceKey) {
      activeCoalesceWindow = {
        docId: id,
        key: options.coalesceKey,
        timestamp: now,
      };
    } else {
      flushCoalesceWindow();
    }

    const snapshotBefore =
      recordUndo && !canCoalesce ? cloneDocDeep(current) : null;

    set((state) => {
      const prevStack = state.undoStack[id] ?? [];
      const nextUndoStack = snapshotBefore
        ? [...prevStack.slice(-(MAX_UNDO_SNAPSHOTS - 1)), snapshotBefore]
        : prevStack;

      const prunedSelection = pruneSelectionForDoc(
        nextDoc,
        state.selectedCueIdsByDocId[id]
      );

      return {
        documents: {
          ...state.documents,
          [id]: nextDoc,
        },
        undoStack: {
          ...state.undoStack,
          [id]: nextUndoStack,
        },
        redoStack: recordUndo
          ? {
              ...state.redoStack,
              [id]: [],
            }
          : state.redoStack,
        selectedCueIdsByDocId: {
          ...state.selectedCueIdsByDocId,
          [id]: prunedSelection,
        },
      };
    });

    get().persistDoc(id, { immediate: Boolean(options.immediatePersist) });
  },

  splitCue(docId, cueId) {
    const state = get();
    if (state.isTranslating) return null;
    const current = state.documents[docId];
    if (!current) return null;

    const result = splitCueInList(current.cues, cueId);
    if (!result) return null;

    flushCoalesceWindow();
    const snapshotBefore = cloneDocDeep(current);
    const nextDoc: SubtitleDocument = {
      ...current,
      cues: result.cues,
    };

    set((prev) => {
      const prevUndo = prev.undoStack[docId] ?? [];
      return {
        documents: {
          ...prev.documents,
          [docId]: nextDoc,
        },
        undoStack: {
          ...prev.undoStack,
          [docId]: [...prevUndo.slice(-(MAX_UNDO_SNAPSHOTS - 1)), snapshotBefore],
        },
        redoStack: {
          ...prev.redoStack,
          [docId]: [],
        },
        selectedCueIdsByDocId: {
          ...prev.selectedCueIdsByDocId,
          [docId]: pruneSelectionForDoc(
            nextDoc,
            prev.selectedCueIdsByDocId[docId]
          ),
        },
      };
    });

    get().persistDoc(docId, { immediate: true });
    return result;
  },

  mergeCueWithNext(docId, cueId) {
    const state = get();
    if (state.isTranslating) return null;
    const current = state.documents[docId];
    if (!current) return null;

    const result = mergeCueWithNextPure(current.cues, cueId);
    if (!result) return null;

    flushCoalesceWindow();
    const snapshotBefore = cloneDocDeep(current);
    const nextDoc: SubtitleDocument = {
      ...current,
      cues: result.cues,
    };

    set((prev) => {
      const prevUndo = prev.undoStack[docId] ?? [];
      return {
        documents: {
          ...prev.documents,
          [docId]: nextDoc,
        },
        undoStack: {
          ...prev.undoStack,
          [docId]: [...prevUndo.slice(-(MAX_UNDO_SNAPSHOTS - 1)), snapshotBefore],
        },
        redoStack: {
          ...prev.redoStack,
          [docId]: [],
        },
        selectedCueIdsByDocId: {
          ...prev.selectedCueIdsByDocId,
          [docId]: pruneSelectionForDoc(
            nextDoc,
            prev.selectedCueIdsByDocId[docId]
          ),
        },
      };
    });

    get().persistDoc(docId, { immediate: true });
    return result;
  },

  mergeSelectedCues(docId, cueIds) {
    const state = get();
    if (state.isTranslating) return null;
    const current = state.documents[docId];
    if (!current) return null;

    const idsToMerge = cueIds ?? state.selectedCueIdsByDocId[docId] ?? [];
    const result = mergeCueGroup(current.cues, idsToMerge);
    if (!result) return null;

    flushCoalesceWindow();
    const snapshotBefore = cloneDocDeep(current);
    const nextDoc: SubtitleDocument = {
      ...current,
      cues: result.cues,
    };

    set((prev) => {
      const prevUndo = prev.undoStack[docId] ?? [];
      return {
        documents: {
          ...prev.documents,
          [docId]: nextDoc,
        },
        undoStack: {
          ...prev.undoStack,
          [docId]: [...prevUndo.slice(-(MAX_UNDO_SNAPSHOTS - 1)), snapshotBefore],
        },
        redoStack: {
          ...prev.redoStack,
          [docId]: [],
        },
        selectedCueIdsByDocId: {
          ...prev.selectedCueIdsByDocId,
          [docId]: [result.mergedId],
        },
      };
    });

    get().persistDoc(docId, { immediate: true });
    return result;
  },

  toggleSelectCue(docId, cueId) {
    set((state) => {
      const current = state.selectedCueIdsByDocId[docId] ?? [];
      const exists = current.includes(cueId);
      const next = exists
        ? current.filter((id) => id !== cueId)
        : [...current, cueId];
      return {
        selectedCueIdsByDocId: {
          ...state.selectedCueIdsByDocId,
          [docId]: next,
        },
      };
    });
  },

  setSelectedCueIds(docId, cueIds) {
    const doc = get().documents[docId];
    const cleanIds = doc ? pruneSelectionForDoc(doc, cueIds) : cueIds;
    set((state) => ({
      selectedCueIdsByDocId: {
        ...state.selectedCueIdsByDocId,
        [docId]: Array.from(new Set(cleanIds)),
      },
    }));
  },

  clearSelectedCues(docId) {
    set((state) => ({
      selectedCueIdsByDocId: {
        ...state.selectedCueIdsByDocId,
        [docId]: [],
      },
    }));
  },

  setIsTranslating(running) {
    if (running) {
      flushCoalesceWindow();
    }
    set({ isTranslating: running });
  },

  undo(id) {
    const state = get();
    if (state.isTranslating) return;
    const current = state.documents[id];
    const stack = state.undoStack[id];
    if (!current || !stack || stack.length === 0) return;

    flushCoalesceWindow();

    const previous = cloneDocDeep(stack[stack.length - 1]);
    const nextUndo = stack.slice(0, -1);
    const prevRedo = state.redoStack[id] ?? [];
    const nextRedo = [
      ...prevRedo.slice(-(MAX_UNDO_SNAPSHOTS - 1)),
      cloneDocDeep(current),
    ];

    set({
      documents: {
        ...state.documents,
        [id]: previous,
      },
      undoStack: {
        ...state.undoStack,
        [id]: nextUndo,
      },
      redoStack: {
        ...state.redoStack,
        [id]: nextRedo,
      },
      selectedCueIdsByDocId: {
        ...state.selectedCueIdsByDocId,
        [id]: pruneSelectionForDoc(previous, state.selectedCueIdsByDocId[id]),
      },
    });

    get().persistDoc(id, { immediate: true });
  },

  redo(id) {
    const state = get();
    if (state.isTranslating) return;
    const current = state.documents[id];
    const stack = state.redoStack[id];
    if (!current || !stack || stack.length === 0) return;

    flushCoalesceWindow();

    const restored = cloneDocDeep(stack[stack.length - 1]);
    const nextRedo = stack.slice(0, -1);
    const prevUndo = state.undoStack[id] ?? [];
    const nextUndo = [
      ...prevUndo.slice(-(MAX_UNDO_SNAPSHOTS - 1)),
      cloneDocDeep(current),
    ];

    set({
      documents: {
        ...state.documents,
        [id]: restored,
      },
      undoStack: {
        ...state.undoStack,
        [id]: nextUndo,
      },
      redoStack: {
        ...state.redoStack,
        [id]: nextRedo,
      },
      selectedCueIdsByDocId: {
        ...state.selectedCueIdsByDocId,
        [id]: pruneSelectionForDoc(restored, state.selectedCueIdsByDocId[id]),
      },
    });

    get().persistDoc(id, { immediate: true });
  },

  setGlossary(id, glossary) {
    if (!get().documents[id]) return;
    set((state) => ({
      glossariesByDocId: {
        ...state.glossariesByDocId,
        [id]: glossary,
      },
    }));
    get().persistDoc(id);
  },

  saveSnapshot(docId, name) {
    const doc = get().documents[docId];
    if (!doc) return null;

    const cleanName = name.trim() || `Snapshot ${new Date().toLocaleTimeString()}`;
    const snapshot: DocumentSnapshot = {
      id: createSnapshotId(),
      name: cleanName.slice(0, 80),
      createdAt: Date.now(),
      doc: cloneDocDeep(doc),
    };

    set((state) => {
      const existing = state.snapshotsByDocId[docId] ?? [];
      const updated = [snapshot, ...existing].slice(0, MAX_NAMED_SNAPSHOTS);
      return {
        snapshotsByDocId: {
          ...state.snapshotsByDocId,
          [docId]: updated,
        },
      };
    });

    return snapshot;
  },

  restoreSnapshot(docId, snapshotId) {
    const state = get();
    if (state.isTranslating) return false;
    const current = state.documents[docId];
    const list = state.snapshotsByDocId[docId] ?? [];
    const target = list.find((s) => s.id === snapshotId);
    if (!current || !target) return false;

    const restoredDoc = cloneDocDeep(target.doc);
    get().updateDoc(docId, () => restoredDoc, {
      recordUndo: true,
      immediatePersist: true,
    });
    return true;
  },

  deleteSnapshot(docId, snapshotId) {
    set((state) => {
      const list = state.snapshotsByDocId[docId] ?? [];
      return {
        snapshotsByDocId: {
          ...state.snapshotsByDocId,
          [docId]: list.filter((s) => s.id !== snapshotId),
        },
      };
    });
  },

  importWorkspaceBackup(backup) {
    if (backup.documents.length === 0) return 0;

    flushCoalesceWindow();

    set((state) => {
      const nextDocs = { ...state.documents };
      const nextGlossaries = { ...state.glossariesByDocId };
      for (const doc of backup.documents) {
        nextDocs[doc.id] = cloneDocDeep(doc);
      }
      for (const [docId, glossary] of Object.entries(backup.glossaries)) {
        if (nextDocs[docId]) {
          nextGlossaries[docId] = glossary;
        }
      }
      return {
        documents: nextDocs,
        glossariesByDocId: nextGlossaries,
        activeDocId: backup.documents[0].id,
        undoStack: {},
        redoStack: {},
        selectedCueIdsByDocId: {},
      };
    });

    for (const doc of backup.documents) {
      get().persistDoc(doc.id, { immediate: true });
    }

    return backup.documents.length;
  },

  clearStorageError() {
    set({ storageError: null });
  },

  async clearAllDrafts() {
    flushCoalesceWindow();
    for (const [docId, entry] of persistTimers.entries()) {
      clearTimeout(entry.timer);
      nextWriteRevision(docId);
    }
    persistTimers.clear();

    const docIds = Object.keys(get().documents);
    for (const id of docIds) {
      nextWriteRevision(id);
    }

    if (persistenceAdapter.isAvailable()) {
      try {
        const stored = await persistenceAdapter.listProjects();
        const allIds = Array.from(
          new Set([...docIds, ...stored.map((r) => r.id)])
        );
        await persistenceAdapter.deleteProjects(allIds);
      } catch {
        // Ignore cleanup errors
      }
    }

    set({
      documents: {},
      activeDocId: null,
      rawBytesByDocId: {},
      glossariesByDocId: {},
      snapshotsByDocId: {},
      undoStack: {},
      redoStack: {},
      selectedCueIdsByDocId: {},
      isTranslating: false,
      pendingPersistCount: 0,
      storageError: null,
    });
  },

  async hydrateFromIndexedDb() {
    if (get().hydrated || !persistenceAdapter.isAvailable()) {
      if (!get().hydrated) {
        set({ hydrated: true });
      }
      return;
    }

    try {
      const records = await persistenceAdapter.listProjects();
      set((state) => {
        const mergedDocs = { ...state.documents };
        const mergedGlossaries = { ...state.glossariesByDocId };
        let firstValidId: string | null = null;

        for (const rec of records) {
          if (
            !rec ||
            typeof rec.id !== "string" ||
            !rec.doc ||
            typeof rec.doc !== "object" ||
            !Array.isArray(rec.doc.cues)
          ) {
            continue;
          }
          if (!firstValidId) {
            firstValidId = rec.id;
          }
          if (typeof rec.revision === "number") {
            const currentRev = writeRevisionByDocId.get(rec.id) ?? 0;
            if (rec.revision > currentRev) {
              writeRevisionByDocId.set(rec.id, rec.revision);
            }
          }
          if (!mergedDocs[rec.id]) {
            mergedDocs[rec.id] = {
              ...rec.doc,
              warnings: Array.isArray(rec.doc.warnings) ? rec.doc.warnings : [],
              rawMetadata:
                rec.doc.rawMetadata && typeof rec.doc.rawMetadata === "object"
                  ? rec.doc.rawMetadata
                  : {},
            };
          }
          if (
            rec.glossary &&
            typeof rec.glossary === "object" &&
            !mergedGlossaries[rec.id]
          ) {
            mergedGlossaries[rec.id] = rec.glossary;
          }
        }

        const nextActive =
          (state.activeDocId && mergedDocs[state.activeDocId]
            ? state.activeDocId
            : null) ??
          firstValidId ??
          Object.keys(mergedDocs)[0] ??
          null;

        return {
          documents: mergedDocs,
          glossariesByDocId: mergedGlossaries,
          activeDocId: nextActive,
          hydrated: true,
        };
      });
    } catch {
      set({ hydrated: true });
    }
  },

  persistDoc(id, options) {
    schedulePersist(id, get, set, options);
  },
}));

export const selectUndoCount = (docId: string) => (state: StudioState): number =>
  docId ? (state.undoStack[docId]?.length ?? 0) : 0;

export const selectRedoCount = (docId: string) => (state: StudioState): number =>
  docId ? (state.redoStack[docId]?.length ?? 0) : 0;

export const selectCanUndo = (docId: string) => (state: StudioState): boolean =>
  !state.isTranslating && selectUndoCount(docId)(state) > 0;

export const selectCanRedo = (docId: string) => (state: StudioState): boolean =>
  !state.isTranslating && selectRedoCount(docId)(state) > 0;
