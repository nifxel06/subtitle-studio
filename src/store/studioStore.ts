import { produce } from "immer";
import { create } from "zustand";
import type { Glossary } from "@/lib/ai/pipeline/glossary";
import type { ParsedWorkspaceBackup } from "@/lib/storage/backup";
import {
  deleteProject,
  listProjects,
  saveProject,
} from "@/lib/storage/db";
import { parseSubtitleBytes } from "@/lib/subtitles/parsers";
import type { SubtitleDocument } from "@/lib/subtitles/types";
import { parseBatchInWorker } from "@/lib/workers";

const MAX_UNDO_SNAPSHOTS = 30;
const MAX_NAMED_SNAPSHOTS = 15;
const PERSIST_DEBOUNCE_MS = 450;

const persistTimers = new Map<string, ReturnType<typeof setTimeout>>();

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
}

export interface StudioState {
  documents: Record<string, SubtitleDocument>;
  activeDocId: string | null;
  rawBytesByDocId: Record<string, Uint8Array>;
  glossariesByDocId: Record<string, Glossary>;
  snapshotsByDocId: Record<string, DocumentSnapshot[]>;
  undoStack: Record<string, SubtitleDocument[]>;
  redoStack: Record<string, SubtitleDocument[]>;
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
  persistDoc: (id: string) => void;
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

function schedulePersist(
  id: string,
  getState: () => StudioState,
  setState: (
    updater:
      | Partial<StudioState>
      | ((state: StudioState) => Partial<StudioState>)
  ) => void
): void {
  if (typeof indexedDB === "undefined") return;

  const existingTimer = persistTimers.get(id);
  if (existingTimer) {
    clearTimeout(existingTimer);
  } else {
    setState((state) => ({
      pendingPersistCount: state.pendingPersistCount + 1,
    }));
  }

  const timer = setTimeout(() => {
    persistTimers.delete(id);
    const state = getState();
    const doc = state.documents[id];
    if (!doc) {
      setState((s) => ({
        pendingPersistCount: Math.max(0, s.pendingPersistCount - 1),
      }));
      return;
    }
    const glossary = state.glossariesByDocId[id];
    void saveProject({
      id: doc.id,
      fileName: doc.fileName,
      updatedAt: Date.now(),
      doc,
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
  }, PERSIST_DEBOUNCE_MS);

  persistTimers.set(id, timer);
}

export const useStudioStore = create<StudioState>((set, get) => ({
  documents: {},
  activeDocId: null,
  rawBytesByDocId: {},
  glossariesByDocId: {},
  snapshotsByDocId: {},
  undoStack: {},
  redoStack: {},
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

    set((state) => ({
      documents: { ...state.documents, ...nextDocs },
      rawBytesByDocId: { ...state.rawBytesByDocId, ...nextBytes },
      activeDocId: parsedDocs[0].id,
    }));

    for (const doc of parsedDocs) {
      get().persistDoc(doc.id);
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

    set((state) => ({
      documents: { ...state.documents, ...nextDocs },
      rawBytesByDocId: { ...state.rawBytesByDocId, ...nextBytes },
      activeDocId: parsedDocs[0].id,
    }));

    for (const doc of parsedDocs) {
      get().persistDoc(doc.id);
    }

    return parsedDocs;
  },

  addParsedDocument(doc, rawBytes) {
    set((state) => ({
      documents: { ...state.documents, [doc.id]: doc },
      rawBytesByDocId: rawBytes
        ? { ...state.rawBytesByDocId, [doc.id]: rawBytes }
        : state.rawBytesByDocId,
      activeDocId: doc.id,
    }));
    get().persistDoc(doc.id);
    return doc;
  },

  setActiveDoc(id) {
    set((state) => ({
      activeDocId:
        id && state.documents[id]
          ? id
          : id === null
            ? null
            : state.activeDocId,
    }));
  },

  removeDoc(id) {
    const pendingTimer = persistTimers.get(id);
    let hadPendingTimer = false;
    if (pendingTimer) {
      clearTimeout(pendingTimer);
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

      delete nextDocs[id];
      delete nextBytes[id];
      delete nextGlossaries[id];
      delete nextSnapshots[id];
      delete nextUndo[id];
      delete nextRedo[id];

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
        activeDocId: nextActive,
        ...(hadPendingTimer
          ? {
              pendingPersistCount: Math.max(0, state.pendingPersistCount - 1),
            }
          : {}),
      };
    });

    if (typeof indexedDB !== "undefined") {
      void deleteProject(id).catch(() => {
        // Ignore IndexedDB errors
      });
    }
  },

  redecodeDoc(id, encoding) {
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

    get().updateDoc(id, () => mergedDoc, { recordUndo: true });
  },

  updateDoc(id, updater, options = { recordUndo: true }) {
    const current = get().documents[id];
    if (!current) return;

    const recordUndo = options.recordUndo ?? true;
    const nextDoc = produce(current, (draft) => updater(draft));

    if (nextDoc === current) return;

    set((state) => {
      const prevStack = state.undoStack[id] ?? [];
      const nextUndoStack = recordUndo
        ? [...prevStack.slice(-(MAX_UNDO_SNAPSHOTS - 1)), current]
        : prevStack;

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
      };
    });

    get().persistDoc(id);
  },

  undo(id) {
    const state = get();
    const current = state.documents[id];
    const stack = state.undoStack[id];
    if (!current || !stack || stack.length === 0) return;

    const previous = stack[stack.length - 1];
    const nextUndo = stack.slice(0, -1);
    const prevRedo = state.redoStack[id] ?? [];
    const nextRedo = [...prevRedo.slice(-(MAX_UNDO_SNAPSHOTS - 1)), current];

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
    });

    get().persistDoc(id);
  },

  redo(id) {
    const state = get();
    const current = state.documents[id];
    const stack = state.redoStack[id];
    if (!current || !stack || stack.length === 0) return;

    const restored = stack[stack.length - 1];
    const nextRedo = stack.slice(0, -1);
    const prevUndo = state.undoStack[id] ?? [];
    const nextUndo = [...prevUndo.slice(-(MAX_UNDO_SNAPSHOTS - 1)), current];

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
    });

    get().persistDoc(id);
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
    const current = state.documents[docId];
    const list = state.snapshotsByDocId[docId] ?? [];
    const target = list.find((s) => s.id === snapshotId);
    if (!current || !target) return false;

    const restoredDoc = cloneDocDeep(target.doc);
    get().updateDoc(docId, () => restoredDoc, { recordUndo: true });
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
      };
    });

    for (const doc of backup.documents) {
      get().persistDoc(doc.id);
    }

    return backup.documents.length;
  },

  clearStorageError() {
    set({ storageError: null });
  },

  async clearAllDrafts() {
    for (const timer of persistTimers.values()) {
      clearTimeout(timer);
    }
    persistTimers.clear();

    const docIds = Object.keys(get().documents);
    if (typeof indexedDB !== "undefined") {
      try {
        const stored = await listProjects();
        const allIds = new Set([...docIds, ...stored.map((r) => r.id)]);
        await Promise.all(
          Array.from(allIds).map((id) => deleteProject(id).catch(() => undefined))
        );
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
      pendingPersistCount: 0,
      storageError: null,
    });
  },

  async hydrateFromIndexedDb() {
    if (get().hydrated || typeof indexedDB === "undefined") {
      if (!get().hydrated) {
        set({ hydrated: true });
      }
      return;
    }

    try {
      const records = await listProjects();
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
          if (rec.glossary && typeof rec.glossary === "object" && !mergedGlossaries[rec.id]) {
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

  persistDoc(id) {
    schedulePersist(id, get, set);
  },
}));
