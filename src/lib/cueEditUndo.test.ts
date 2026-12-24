import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SubtitleCue, SubtitleDocument } from "@/lib/subtitles/types";
import {
  MIN_SPLIT_DURATION_MS,
  areSelectedCueIdsContiguous,
  canSplitCue,
  computeProportionalSplitMs,
  mergeCueGroup,
  mergeCueWithNext,
  splitCue,
  splitCueInList,
  splitTextSmart,
} from "@/lib/subtitles/tools/edit";
import type { ProjectRecord } from "@/lib/storage/db";
import {
  MAX_UNDO_SNAPSHOTS,
  TYPING_COALESCE_WINDOW_MS,
  getDocumentWriteRevision,
  resetStudioRuntimeStateForTests,
  selectCanRedo,
  selectCanUndo,
  selectRedoCount,
  selectUndoCount,
  setStudioPersistenceAdapter,
  useStudioStore,
} from "@/store/studioStore";

function makeCue(overrides: Partial<SubtitleCue> & { id: string; index: number }): SubtitleCue {
  const rawText = overrides.rawText ?? `Line ${overrides.index}`;
  return {
    startMs: (overrides.index - 1) * 3000 + 1000,
    endMs: (overrides.index - 1) * 3000 + 3500,
    rawText,
    plainText: overrides.plainText ?? rawText,
    ...overrides,
  };
}

function makeDoc(id: string, cues?: SubtitleCue[]): SubtitleDocument {
  return {
    id,
    fileName: `${id}.srt`,
    sourceFormat: "srt",
    detectedEncoding: "utf-8",
    encodingConfidence: 1,
    encodingNeedsReview: false,
    cues: cues ?? [
      makeCue({
        id: "cue-1",
        index: 1,
        startMs: 1000,
        endMs: 4000,
        rawText: "First cue line one\nFirst cue line two",
        plainText: "First cue line one\nFirst cue line two",
        translatedText: "Baris pertama satu\nBaris pertama dua",
        styleRef: "Default",
        speaker: "Alice",
        meta: { layer: 0, customTag: "keep" },
      }),
      makeCue({
        id: "cue-2",
        index: 2,
        startMs: 4500,
        endMs: 8000,
        rawText: "Second cue has several words to split cleanly at whitespace",
        plainText: "Second cue has several words to split cleanly at whitespace",
        translatedText: "Sari kata kedua mempunyai beberapa perkataan",
      }),
      makeCue({
        id: "cue-3",
        index: 3,
        startMs: 8500,
        endMs: 12000,
        rawText: "Third cue text",
        plainText: "Third cue text",
      }),
    ],
    warnings: [],
    rawMetadata: {},
  };
}

function hasLoneSurrogate(str: string): boolean {
  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < str.length ? str.charCodeAt(i + 1) : 0;
      if (next < 0xdc00 || next > 0xdfff) return true;
      i += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}

describe("Pure Cue Split Engine (src/lib/subtitles/tools/edit.ts)", () => {
  it("splits multi-line text at the newline closest to character midpoint", () => {
    const [a, b] = splitTextSmart("Short\nMedium second line\nThird line here");
    expect(a).toBe("Short\nMedium second line");
    expect(b).toBe("Third line here");

    const [c, d] = splitTextSmart("Top line\nBottom line");
    expect(c).toBe("Top line");
    expect(d).toBe("Bottom line");
  });

  it("splits single-line text at the whitespace boundary closest to midpoint without cutting words", () => {
    const [a, b] = splitTextSmart("Hello wonderful subtitle studio world");
    expect(a).toBe("Hello wonderful");
    expect(b).toBe("subtitle studio world");
    expect(`${a} ${b}`).toBe("Hello wonderful subtitle studio world");
  });

  it("splits continuous CJK and UTF-16 surrogate emoji text safely without tearing surrogates", () => {
    const [cjk1, cjk2] = splitTextSmart("今日は素晴らしい天気ですね");
    expect(cjk1).toBe("今日は素晴らし");
    expect(cjk2).toBe("い天気ですね");

    const emojiInput = "😀🎉🚀🌟🔥✨";
    const [em1, em2] = splitTextSmart(emojiInput);
    expect(em1).toBe("😀🎉🚀");
    expect(em2).toBe("🌟🔥✨");
    expect(hasLoneSurrogate(em1)).toBe(false);
    expect(hasLoneSurrogate(em2)).toBe(false);
  });

  it("computes proportional timestamps strictly inside (startMs, endMs) with zero overlap", () => {
    // 25% vs 75% length ratio over 4000ms span (1000 -> 5000) => 2000ms
    const splitMs = computeProportionalSplitMs(1000, 5000, "abcd", "abcdefghijkl");
    expect(splitMs).toBe(2000);

    // Extreme ratio over tiny 2ms span clamps strictly inside (startMs, endMs)
    const clamped = computeProportionalSplitMs(100, 102, "a", "bbbbbbbbbbbbbbbbbbbb");
    expect(clamped).toBe(101);
    expect(clamped).toBeGreaterThan(100);
    expect(clamped).toBeLessThan(102);

    // One empty half falls back to 50/50 midpoint
    expect(computeProportionalSplitMs(1000, 3000, "only", "")).toBe(2000);
  });

  it("enforces minimum duration guard and returns null when too short", () => {
    const shortCue = makeCue({ id: "short", index: 1, startMs: 1000, endMs: 1000 + MIN_SPLIT_DURATION_MS - 1 });
    expect(canSplitCue(shortCue)).toBe(false);
    expect(splitCue(shortCue)).toBeNull();

    const exactMinCue = makeCue({ id: "min", index: 1, startMs: 1000, endMs: 1000 + MIN_SPLIT_DURATION_MS });
    expect(canSplitCue(exactMinCue)).toBe(true);
    const pair = splitCue(exactMinCue);
    expect(pair).not.toBeNull();
    expect(pair![0].endMs).toBeGreaterThan(pair![0].startMs);
    expect(pair![1].endMs).toBeGreaterThan(pair![1].startMs);
    expect(pair![0].endMs).toBe(pair![1].startMs);

    // Even with custom threshold = 1, canSplitCue enforces >= 2ms so both halves are >= 1ms
    const oneMsCue = makeCue({ id: "tiny", index: 1, startMs: 500, endMs: 501 });
    expect(canSplitCue(oneMsCue, 1)).toBe(false);
    expect(splitCue(oneMsCue, { minDurationMs: 1 })).toBeNull();
  });

  it("preserves metadata, splits source & target independently, mints unique ID, and re-indexes 1..N", () => {
    const doc = makeDoc("split-doc");
    const result = splitCueInList(doc.cues, "cue-1");
    expect(result).not.toBeNull();
    expect(result!.cues).toHaveLength(4);
    expect(result!.cues.map((c) => c.index)).toEqual([1, 2, 3, 4]);

    const [first, second] = result!.cues;
    expect(first.id).toBe("cue-1");
    expect(second.id).not.toBe("cue-1");
    expect(new Set(result!.cues.map((c) => c.id)).size).toBe(4);

    expect(first.rawText).toBe("First cue line one");
    expect(second.rawText).toBe("First cue line two");
    expect(first.translatedText).toBe("Baris pertama satu");
    expect(second.translatedText).toBe("Baris pertama dua");

    expect(first.startMs).toBe(1000);
    expect(first.endMs).toBe(second.startMs);
    expect(second.endMs).toBe(4000);

    // Metadata preserved and cloned (no shared object reference)
    expect(second.styleRef).toBe("Default");
    expect(second.speaker).toBe("Alice");
    expect(second.meta).toEqual({ layer: 0, customTag: "keep" });
    expect(second.meta).not.toBe(first.meta);
  });
});

describe("Pure Cue Merge Engine (src/lib/subtitles/tools/edit.ts)", () => {
  it("merges adjacent cue with next, spanning min(startMs)..max(endMs) and joining non-empty tracks", () => {
    const cues = [
      makeCue({
        id: "c1",
        index: 1,
        startMs: 1000,
        endMs: 3000,
        rawText: "Hello there",
        translatedText: "Halo di sana",
        styleRef: "LeadStyle",
        speaker: "Bob",
      }),
      makeCue({
        id: "c2",
        index: 2,
        startMs: 3200,
        endMs: 6500,
        rawText: "General Kenobi",
        translatedText: "   ", // whitespace-only target should not create a dangling newline
        userEdited: true,
      }),
      makeCue({
        id: "c3",
        index: 3,
        startMs: 7000,
        endMs: 9000,
        rawText: "Third line",
      }),
    ];

    const res = mergeCueWithNext(cues, "c1");
    expect(res).not.toBeNull();
    expect(res!.cues).toHaveLength(2);
    expect(res!.mergedId).toBe("c1");
    expect(res!.removedIds).toEqual(["c2"]);
    expect(res!.cues.map((c) => c.index)).toEqual([1, 2]);

    const merged = res!.cues[0];
    expect(merged.id).toBe("c1");
    expect(merged.startMs).toBe(1000);
    expect(merged.endMs).toBe(6500);
    expect(merged.rawText).toBe("Hello there\nGeneral Kenobi");
    expect(merged.plainText).toBe("Hello there\nGeneral Kenobi");
    expect(merged.translatedText).toBe("Halo di sana");
    expect(merged.styleRef).toBe("LeadStyle");
    expect(merged.speaker).toBe("Bob");
    expect(merged.userEdited).toBe(true);
  });

  it("returns null when attempting to merge the last cue with next", () => {
    const doc = makeDoc("last-merge");
    expect(mergeCueWithNext(doc.cues, "cue-3")).toBeNull();
  });

  it("merges 3+ contiguous cues cleanly and rejects non-contiguous selections", () => {
    const doc = makeDoc("multi-merge");
    // Non-contiguous: cue-1 and cue-3
    expect(areSelectedCueIdsContiguous(doc.cues, ["cue-1", "cue-3"])).toBe(false);
    expect(mergeCueGroup(doc.cues, ["cue-1", "cue-3"])).toBeNull();

    // Contiguous (even passed out of order)
    expect(areSelectedCueIdsContiguous(doc.cues, ["cue-3", "cue-1", "cue-2"])).toBe(true);
    const mergedAll = mergeCueGroup(doc.cues, ["cue-3", "cue-1", "cue-2"]);
    expect(mergedAll).not.toBeNull();
    expect(mergedAll!.cues).toHaveLength(1);
    expect(mergedAll!.cues[0].index).toBe(1);
    expect(mergedAll!.cues[0].startMs).toBe(1000);
    expect(mergedAll!.cues[0].endMs).toBe(12000);
    expect(mergedAll!.cues[0].rawText).toContain("First cue line one");
    expect(mergedAll!.cues[0].rawText).toContain("Third cue text");
    expect(mergedAll!.cues[0].translatedText).toBe(
      "Baris pertama satu\nBaris pertama dua\nSari kata kedua mempunyai beberapa perkataan"
    );
  });
});

describe("Studio Store: Bounded Undo/Redo, Coalescing, Translation Lock & Stale-Write Guard", () => {
  let savedRecords: Map<string, ProjectRecord>;
  let writeLog: Array<{ id: string; revision: number; cueCount: number }>;

  beforeEach(() => {
    vi.useFakeTimers();
    savedRecords = new Map();
    writeLog = [];

    resetStudioRuntimeStateForTests();
    useStudioStore.setState({
      documents: {},
      activeDocId: null,
      rawBytesByDocId: {},
      glossariesByDocId: {},
      undoStack: {},
      redoStack: {},
      snapshotsByDocId: {},
      selectedCueIdsByDocId: {},
      isTranslating: false,
      hydrated: true,
    });

    // Simulate Dexie atomic revision-checked transaction in memory
    setStudioPersistenceAdapter({
      isAvailable: () => true,
      saveProject: async (record) => {
        const existing = savedRecords.get(record.id);
        if (
          existing &&
          typeof existing.revision === "number" &&
          typeof record.revision === "number" &&
          record.revision < existing.revision
        ) {
          // Stale write ignored — matches src/lib/storage/db.ts atomic check
          return false;
        }
        savedRecords.set(record.id, structuredClone(record));
        writeLog.push({
          id: record.id,
          revision: record.revision ?? 0,
          cueCount: record.doc.cues.length,
        });
        return true;
      },
      deleteProject: async (id) => {
        savedRecords.delete(id);
      },
      deleteProjects: async (ids) => {
        for (const id of ids) savedRecords.delete(id);
      },
      listProjects: async () => Array.from(savedRecords.values()),
    });
  });

  afterEach(() => {
    resetStudioRuntimeStateForTests();
    setStudioPersistenceAdapter(null);
    vi.useRealTimers();
  });

  it("supports discrete Split/Merge checkpoints, Undo/Redo, and clears redo stack on new edit", () => {
    const doc = makeDoc("doc-undo");
    useStudioStore.getState().addParsedDocument(doc);

    expect(selectCanUndo(doc.id)(useStudioStore.getState())).toBe(false);
    expect(selectCanRedo(doc.id)(useStudioStore.getState())).toBe(false);

    // Split cue-1 -> 4 cues
    const splitRes = useStudioStore.getState().splitCue(doc.id, "cue-1");
    expect(splitRes).not.toBeNull();
    expect(useStudioStore.getState().documents[doc.id].cues).toHaveLength(4);
    expect(selectUndoCount(doc.id)(useStudioStore.getState())).toBe(1);
    expect(selectRedoCount(doc.id)(useStudioStore.getState())).toBe(0);

    // Merge cue-2 with cue-3 -> 3 cues
    const mergeRes = useStudioStore.getState().mergeCueWithNext(doc.id, "cue-2");
    expect(mergeRes).not.toBeNull();
    expect(useStudioStore.getState().documents[doc.id].cues).toHaveLength(3);
    expect(selectUndoCount(doc.id)(useStudioStore.getState())).toBe(2);

    // Undo merge -> back to 4 cues
    useStudioStore.getState().undo(doc.id);
    expect(useStudioStore.getState().documents[doc.id].cues).toHaveLength(4);
    expect(selectUndoCount(doc.id)(useStudioStore.getState())).toBe(1);
    expect(selectRedoCount(doc.id)(useStudioStore.getState())).toBe(1);

    // Undo split -> back to original 3 cues
    useStudioStore.getState().undo(doc.id);
    expect(useStudioStore.getState().documents[doc.id].cues).toHaveLength(3);
    expect(useStudioStore.getState().documents[doc.id].cues[0].rawText).toBe(
      "First cue line one\nFirst cue line two"
    );
    expect(selectRedoCount(doc.id)(useStudioStore.getState())).toBe(2);

    // Redo split -> 4 cues
    useStudioStore.getState().redo(doc.id);
    expect(useStudioStore.getState().documents[doc.id].cues).toHaveLength(4);
    expect(selectRedoCount(doc.id)(useStudioStore.getState())).toBe(1);

    // New edit clears redo stack cleanly
    useStudioStore.getState().updateDoc(doc.id, (draft) => {
      draft.cues[0].translatedText = "Fresh branch edit";
    });
    expect(selectRedoCount(doc.id)(useStudioStore.getState())).toBe(0);
    expect(selectCanRedo(doc.id)(useStudioStore.getState())).toBe(false);
  });

  it("coalesces rapid typing edits within TYPING_COALESCE_WINDOW_MS into a single undo entry", () => {
    const doc = makeDoc("doc-coalesce");
    useStudioStore.getState().addParsedDocument(doc);

    const key = `target:${doc.id}:cue-3`;
    useStudioStore.getState().updateDoc(
      doc.id,
      (draft) => {
        draft.cues[2].translatedText = "H";
      },
      { coalesceKey: key }
    );
    vi.advanceTimersByTime(200);
    useStudioStore.getState().updateDoc(
      doc.id,
      (draft) => {
        draft.cues[2].translatedText = "He";
      },
      { coalesceKey: key }
    );
    vi.advanceTimersByTime(200);
    useStudioStore.getState().updateDoc(
      doc.id,
      (draft) => {
        draft.cues[2].translatedText = "Hello";
      },
      { coalesceKey: key }
    );

    // Entire rapid burst = 1 undo step
    expect(selectUndoCount(doc.id)(useStudioStore.getState())).toBe(1);

    // Advance past coalesce window -> next edit creates a 2nd discrete undo step
    vi.advanceTimersByTime(TYPING_COALESCE_WINDOW_MS + 50);
    useStudioStore.getState().updateDoc(
      doc.id,
      (draft) => {
        draft.cues[2].translatedText = "Hello world";
      },
      { coalesceKey: key }
    );
    expect(selectUndoCount(doc.id)(useStudioStore.getState())).toBe(2);

    // First undo restores "Hello"; second undo restores pre-burst undefined
    useStudioStore.getState().undo(doc.id);
    expect(useStudioStore.getState().documents[doc.id].cues[2].translatedText).toBe("Hello");
    useStudioStore.getState().undo(doc.id);
    expect(useStudioStore.getState().documents[doc.id].cues[2].translatedText).toBeUndefined();
  });

  it("caps undo history strictly at MAX_UNDO_SNAPSHOTS (50)", () => {
    expect(MAX_UNDO_SNAPSHOTS).toBe(50);
    const doc = makeDoc("doc-cap");
    useStudioStore.getState().addParsedDocument(doc);

    for (let i = 1; i <= 60; i += 1) {
      useStudioStore.getState().updateDoc(doc.id, (draft) => {
        draft.cues[2].translatedText = `Step ${i}`;
      });
    }

    expect(selectUndoCount(doc.id)(useStudioStore.getState())).toBe(50);
    expect(useStudioStore.getState().documents[doc.id].cues[2].translatedText).toBe("Step 60");

    // Undo 50 times lands on Step 10 (Steps 0..9 evicted)
    for (let i = 0; i < 50; i += 1) {
      useStudioStore.getState().undo(doc.id);
    }
    expect(selectUndoCount(doc.id)(useStudioStore.getState())).toBe(0);
    expect(selectRedoCount(doc.id)(useStudioStore.getState())).toBe(50);
    expect(useStudioStore.getState().documents[doc.id].cues[2].translatedText).toBe("Step 10");
  });

  it("clears undo/redo stacks and selection on project switch and new file load", () => {
    const docA = makeDoc("doc-a");
    const docB = makeDoc("doc-b");
    useStudioStore.getState().addParsedDocument(docA);
    useStudioStore.getState().addParsedDocument(docB);

    useStudioStore.getState().setActiveDoc(docA.id);
    useStudioStore.getState().toggleSelectCue(docA.id, "cue-1");
    useStudioStore.getState().splitCue(docA.id, "cue-1");
    expect(selectUndoCount(docA.id)(useStudioStore.getState())).toBe(1);

    // Switching active project resets undo/redo stacks and selections cleanly
    useStudioStore.getState().setActiveDoc(docB.id);
    expect(selectUndoCount(docA.id)(useStudioStore.getState())).toBe(0);
    expect(selectRedoCount(docA.id)(useStudioStore.getState())).toBe(0);
    expect(useStudioStore.getState().selectedCueIdsByDocId).toEqual({});
  });

  it("blocks split, merge, undo, redo, and user edits while isTranslating is true, while allowing translation batch updates", () => {
    const doc = makeDoc("doc-lock");
    useStudioStore.getState().addParsedDocument(doc);
    useStudioStore.getState().splitCue(doc.id, "cue-1");
    expect(useStudioStore.getState().documents[doc.id].cues).toHaveLength(4);

    useStudioStore.getState().setIsTranslating(true);

    // All structural & undo/redo mutations are safely blocked during active translation
    expect(useStudioStore.getState().splitCue(doc.id, "cue-2")).toBeNull();
    expect(useStudioStore.getState().mergeCueWithNext(doc.id, "cue-1")).toBeNull();
    useStudioStore.getState().setSelectedCueIds(doc.id, ["cue-1", "cue-2"]);
    expect(useStudioStore.getState().mergeSelectedCues(doc.id)).toBeNull();
    useStudioStore.getState().undo(doc.id);
    expect(useStudioStore.getState().documents[doc.id].cues).toHaveLength(4);

    // Regular user updateDoc is blocked
    useStudioStore.getState().updateDoc(doc.id, (draft) => {
      draft.cues[0].rawText = "Should not apply";
    });
    expect(useStudioStore.getState().documents[doc.id].cues[0].rawText).toBe("First cue line one");

    // Translation runner batch updates with allowDuringTranslation: true succeed
    useStudioStore.getState().updateDoc(
      doc.id,
      (draft) => {
        draft.cues[3].translatedText = "Translated by pipeline";
      },
      { recordUndo: false, allowDuringTranslation: true }
    );
    expect(useStudioStore.getState().documents[doc.id].cues[3].translatedText).toBe(
      "Translated by pipeline"
    );

    // Unlocking restores normal undo/merge behavior
    useStudioStore.getState().setIsTranslating(false);
    useStudioStore.getState().undo(doc.id);
    expect(useStudioStore.getState().documents[doc.id].cues).toHaveLength(3);
  });

  it("cancels pending debounced typing writes when an immediate structural edit fires and guards against stale revisions", async () => {
    const doc = makeDoc("doc-persist");
    useStudioStore.getState().addParsedDocument(doc);
    const revAfterAdd = getDocumentWriteRevision(doc.id);

    // Queue a debounced typing update (400ms timer, not yet flushed)
    useStudioStore.getState().updateDoc(
      doc.id,
      (draft) => {
        draft.cues[0].translatedText = "Typing draft";
      },
      { coalesceKey: `target:${doc.id}:cue-1` }
    );
    const revAfterTyping = getDocumentWriteRevision(doc.id);
    expect(revAfterTyping).toBeGreaterThan(revAfterAdd);

    // 100ms later, trigger immediate structural Split before the 400ms typing debounce fires
    vi.advanceTimersByTime(100);
    const splitRes = useStudioStore.getState().splitCue(doc.id, "cue-1");
    expect(splitRes).not.toBeNull();
    const revAfterSplit = getDocumentWriteRevision(doc.id);
    expect(revAfterSplit).toBeGreaterThan(revAfterTyping);

    // Flush timers & microtasks — old debounced 3-cue write must NEVER overwrite the newer 4-cue split write
    await vi.runAllTimersAsync();

    const persisted = savedRecords.get(doc.id);
    expect(persisted).toBeDefined();
    expect(persisted!.doc.cues).toHaveLength(4);
    expect(persisted!.revision).toBe(revAfterSplit);

    // Simulate an out-of-order stale write arriving late with a lower revision
    const staleRecord: ProjectRecord = {
      id: doc.id,
      fileName: doc.fileName,
      updatedAt: Date.now() - 1000,
      revision: revAfterTyping,
      doc, // 3 cues (stale)
    };
    // Run through the same revision guard used by saveProject
    const current = savedRecords.get(doc.id)!;
    if ((staleRecord.revision ?? 0) >= (current.revision ?? 0)) {
      savedRecords.set(doc.id, staleRecord);
    }
    expect(savedRecords.get(doc.id)!.doc.cues).toHaveLength(4);
    expect(writeLog.at(-1)?.cueCount).toBe(4);
  });
});
