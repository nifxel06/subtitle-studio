import type { SubtitleDocument } from "@subtitle-studio/core/subtitles";

export interface NativeStudioTab {
  id: string;
  doc: SubtitleDocument;
  filePath?: string;
  undoStack: SubtitleDocument[];
  redoStack: SubtitleDocument[];
  isDirty: boolean;
  /** True only for the initial blank placeholder tab so opening files replaces it cleanly. */
  isEmptyPlaceholder: boolean;
  linkedVideoUri?: string | null;
  revision: number;
  activeCueId: string | null;
}

let tabSeq = 0;

function nextTabId(prefix = "tab"): string {
  tabSeq += 1;
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${tabSeq}`;
}

export function createEmptySubtitleDocument(): SubtitleDocument {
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

export function createEmptyStudioTab(): NativeStudioTab {
  const doc = createEmptySubtitleDocument();
  return {
    id: doc.id,
    doc,
    filePath: undefined,
    undoStack: [],
    redoStack: [],
    isDirty: false,
    isEmptyPlaceholder: true,
    linkedVideoUri: null,
    revision: 1,
    activeCueId: null,
  };
}

export function createStudioTabFromDoc(
  doc: SubtitleDocument,
  options: {
    filePath?: string;
    isDirty?: boolean;
    linkedVideoUri?: string | null;
    revision?: number;
    existingIds?: ReadonlySet<string>;
  } = {}
): NativeStudioTab {
  const existing = options.existingIds;
  let uniqueDocId = doc.id;
  if (existing && existing.has(uniqueDocId)) {
    uniqueDocId = nextTabId("doc");
  }
  const normalizedDoc =
    uniqueDocId === doc.id ? doc : { ...doc, id: uniqueDocId };

  return {
    id: normalizedDoc.id,
    doc: normalizedDoc,
    filePath: options.filePath,
    undoStack: [],
    redoStack: [],
    isDirty: options.isDirty ?? false,
    isEmptyPlaceholder: false,
    linkedVideoUri: options.linkedVideoUri ?? null,
    revision: Math.max(1, options.revision ?? 1),
    activeCueId: normalizedDoc.cues[0]?.id ?? null,
  };
}

export interface OpenedTabInput {
  doc: SubtitleDocument;
  filePath?: string;
  linkedVideoUri?: string | null;
  revision?: number;
}

/**
 * Append one or more opened subtitle files as Studio tabs.
 * - Replaces an untouched empty placeholder tab cleanly.
 * - Activates the first newly added tab.
 * - Preserves all existing tabs untouched.
 */
export function appendOpenedTabs(
  currentTabs: readonly NativeStudioTab[],
  activeTabId: string,
  opened: readonly OpenedTabInput[]
): { tabs: NativeStudioTab[]; activeTabId: string; addedIds: string[] } {
  if (opened.length === 0) {
    return { tabs: [...currentTabs], activeTabId, addedIds: [] };
  }

  const baseTabs =
    currentTabs.length === 1 &&
    currentTabs[0].isEmptyPlaceholder &&
    !currentTabs[0].isDirty &&
    currentTabs[0].doc.cues.length === 0
      ? []
      : [...currentTabs];

  const existingIds = new Set(baseTabs.map((t) => t.id));
  const addedTabs: NativeStudioTab[] = [];

  for (const item of opened) {
    const tab = createStudioTabFromDoc(item.doc, {
      filePath: item.filePath,
      linkedVideoUri: item.linkedVideoUri,
      revision: item.revision,
      existingIds,
    });
    existingIds.add(tab.id);
    addedTabs.push(tab);
  }

  const nextTabs = [...baseTabs, ...addedTabs];
  return {
    tabs: nextTabs,
    activeTabId: addedTabs[0].id,
    addedIds: addedTabs.map((t) => t.id),
  };
}

/**
 * Close a tab cleanly, activating the adjacent tab (or creating a fresh empty tab if closing the last one).
 */
export function closeStudioTab(
  currentTabs: readonly NativeStudioTab[],
  activeTabId: string,
  targetTabId: string
): { tabs: NativeStudioTab[]; activeTabId: string; closedTab: NativeStudioTab | null } {
  const idx = currentTabs.findIndex((t) => t.id === targetTabId);
  if (idx < 0) {
    return { tabs: [...currentTabs], activeTabId, closedTab: null };
  }

  const closedTab = currentTabs[idx];
  const remaining = currentTabs.filter((t) => t.id !== targetTabId);

  if (remaining.length === 0) {
    const fallback = createEmptyStudioTab();
    return {
      tabs: [fallback],
      activeTabId: fallback.id,
      closedTab,
    };
  }

  let nextActiveId = activeTabId;
  if (activeTabId === targetTabId) {
    const fallbackIdx = Math.min(idx, remaining.length - 1);
    nextActiveId = remaining[fallbackIdx].id;
  }

  return {
    tabs: remaining,
    activeTabId: nextActiveId,
    closedTab,
  };
}

/**
 * Determine the ordered list of tabs to translate when single-tab or sequential multi-tab batch mode is selected.
 */
export function getBatchTranslationQueue(
  tabs: readonly NativeStudioTab[],
  activeTabId: string,
  batchAllTabs: boolean
): NativeStudioTab[] {
  if (!batchAllTabs) {
    const active = tabs.find((t) => t.id === activeTabId);
    return active && active.doc.cues.length > 0 ? [active] : [];
  }
  return tabs.filter((t) => t.doc.cues.length > 0);
}
