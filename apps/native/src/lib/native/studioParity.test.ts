import { describe, expect, it, vi } from "vitest";
import {
  analyzeFindMatches,
  createDocumentSnapshot,
  parseSubtitles,
  pruneSnapshots,
  replaceAllInDocument,
  replaceInCue,
  summarizeSnapshotDiff,
  type SubtitleDocument,
} from "@subtitle-studio/core/subtitles";
import {
  NativeProfileStorageAdapter,
  appendOpenedTabs,
  appendTranslationLogEntry,
  closeStudioTab,
  createEmptyStudioTab,
  createTranslationLogEntry,
  filterTranslationLogEntries,
  formatTranslationLogForCopy,
  getBatchTranslationQueue,
  openSubtitleFiles,
  truncateLogSnippet,
  type LiveTranslationLogEntry,
  type TauriStorageBridge,
} from "./index";

function makeSampleDoc(fileName = "ep01.srt"): SubtitleDocument {
  const srt = [
    "1",
    "00:00:01,000 --> 00:00:03,000",
    "Hello World, hello again!",
    "",
    "2",
    "00:00:04,000 --> 00:00:06,500",
    "World peace starts here.",
    "",
    "3",
    "00:00:07,000 --> 00:00:09,000",
    "Final line with HELLO.",
    "",
  ].join("\n");
  const parsed = parseSubtitles(new TextEncoder().encode(srt), fileName);
  parsed.cues[0].translatedText = "Helo Dunia, helo lagi!";
  parsed.cues[1].translatedText = "Keamanan Dunia bermula di sini.";
  parsed.cues[1].userEdited = true; // Locked cue
  parsed.cues[2].translatedText = "Baris akhir dengan HELO.";
  return parsed;
}

function createInMemoryBridge(): TauriStorageBridge {
  const store = new Map<string, string>();
  const keyOf = (ns: string, k: string) => `${ns}::${k}`;
  return {
    async readJson(ns, key) {
      return store.get(keyOf(ns, key)) ?? null;
    },
    async writeJson(ns, key, payload) {
      JSON.parse(payload);
      store.set(keyOf(ns, key), payload);
      return 1;
    },
    async deleteJson(ns, key) {
      return store.delete(keyOf(ns, key));
    },
    async listKeys(ns) {
      const prefix = `${ns}::`;
      return Array.from(store.keys())
        .filter((k) => k.startsWith(prefix))
        .map((k) => k.slice(prefix.length))
        .sort();
    },
  };
}

describe("Live Translation Log helper", () => {
  it("appends, caps at max entries, filters warnings/errors, and formats plain-text copy", () => {
    let entries: LiveTranslationLogEntry[] = [];
    for (let i = 0; i < 6; i += 1) {
      entries = appendTranslationLogEntry(
        entries,
        createTranslationLogEntry({
          level: i === 2 ? "warn" : i === 4 ? "error" : "info",
          message: `Batch ${i + 1}`,
          batchLabel: `${i + 1}/6`,
          latencyMs: 120 + i,
          tabName: "ep01.srt",
          detail: i === 4 ? "429 rate limit" : undefined,
          timestamp: Date.UTC(2026, 0, 1, 10, 0, i),
        }),
        4
      );
    }

    expect(entries).toHaveLength(4);
    expect(entries[0].message).toBe("Batch 3");
    expect(entries[3].message).toBe("Batch 6");

    const issues = filterTranslationLogEntries(entries, "issues");
    expect(issues.map((e) => e.level)).toEqual(["warn", "error"]);

    const copied = formatTranslationLogForCopy(issues);
    expect(copied).toContain("WARN");
    expect(copied).toContain("ERROR");
    expect(copied).toContain("[ep01.srt]");
    expect(copied).toContain("429 rate limit");

    expect(truncateLogSnippet("Line one\n  line two  ", 12)).toBe("Line one li…");

    const multiLineEntry = createTranslationLogEntry({
      level: "info",
      message: "Batch 1/1 translated (#1–#3)",
      lines: ["#1 Helo dunia", "#2 Apa khabar?", "#3 Selamat tinggal"],
      timestamp: Date.UTC(2026, 0, 1, 10, 5, 0),
    });
    const multiLineCopied = formatTranslationLogForCopy([multiLineEntry]);
    expect(multiLineCopied).toContain("#1 Helo dunia");
    expect(multiLineCopied).toContain("#2 Apa khabar?");
    expect(multiLineCopied).toContain("#3 Selamat tinggal");
  });
});

describe("Find & Replace engine (plain, case, regex, scope, lock protection)", () => {
  it("analyzes matches across scopes, handles case sensitivity and invalid regex safely", () => {
    const doc = makeSampleDoc();

    const ciSource = analyzeFindMatches(doc, {
      query: "hello",
      scope: "source",
      caseSensitive: false,
      useRegex: false,
    });
    expect(ciSource.error).toBeNull();
    expect(ciSource.totalMatches).toBe(3); // 2 in cue 1, 1 in cue 3
    expect(ciSource.matchedCueCount).toBe(2);

    const csSource = analyzeFindMatches(doc, {
      query: "HELLO",
      scope: "source",
      caseSensitive: true,
      useRegex: false,
    });
    expect(csSource.totalMatches).toBe(1);
    expect(csSource.matchedCueIds).toEqual([doc.cues[2].id]);

    const regexTarget = analyzeFindMatches(doc, {
      query: "helo|dunia",
      scope: "target",
      caseSensitive: false,
      useRegex: true,
    });
    expect(regexTarget.error).toBeNull();
    expect(regexTarget.totalMatches).toBe(5); // Helo, Dunia, helo (cue 1), Dunia (cue 2), HELO (cue 3)

    const badRegex = analyzeFindMatches(doc, {
      query: "[unclosed",
      scope: "both",
      caseSensitive: false,
      useRegex: true,
    });
    expect(badRegex.error).toBeTruthy();
    expect(badRegex.totalMatches).toBe(0);
  });

  it("respects locked cues on Replace Current and Replace All without mutating input doc", () => {
    const doc = makeSampleDoc();
    const originalCue2Target = doc.cues[1].translatedText;

    // Replace Current skips locked cue #2 when respectLocked is true
    const skippedSingle = replaceInCue(doc, doc.cues[1].id, {
      query: "Dunia",
      replaceWith: "Alam",
      scope: "target",
      caseSensitive: false,
      useRegex: false,
      respectLocked: true,
    });
    expect(skippedSingle.replacedCount).toBe(0);
    expect(skippedSingle.skippedLockedCues).toBe(1);

    // Replace All skips locked cue #2 and updates unlocked cue #1
    const allRes = replaceAllInDocument(doc, {
      query: "Dunia",
      replaceWith: "Alam",
      scope: "target",
      caseSensitive: false,
      useRegex: false,
      respectLocked: true,
    });
    expect(allRes.replacedCount).toBe(1);
    expect(allRes.affectedCues).toBe(1);
    expect(allRes.skippedLockedCues).toBe(1);
    expect(allRes.doc.cues[0].translatedText).toBe("Helo Alam, helo lagi!");
    expect(allRes.doc.cues[1].translatedText).toBe(originalCue2Target);
    // Original doc remains immutable for Undo safety
    expect(doc.cues[0].translatedText).toBe("Helo Dunia, helo lagi!");
  });
});

describe("Snapshots manager & atomic persistence", () => {
  it("creates manual/auto snapshots, caps retention, computes accurate diffs, and persists via adapter", async () => {
    const doc = makeSampleDoc();
    const snap = createDocumentSnapshot(doc, {
      label: "Before Translate",
      kind: "auto",
      createdAt: 1000,
    });

    // Mutate current copy (modify cue 1, remove cue 3)
    const modified: SubtitleDocument = {
      ...doc,
      cues: [
        { ...doc.cues[0], translatedText: "Hai Dunia!" },
        { ...doc.cues[1] },
      ],
    };

    // Snapshot copy must be deeply isolated from mutations
    expect(snap.doc.cues).toHaveLength(3);
    expect(snap.doc.cues[0].translatedText).toBe("Helo Dunia, helo lagi!");

    const diff = summarizeSnapshotDiff(snap.doc, modified);
    expect(diff.totalChanged).toBe(2);
    expect(diff.modifiedCount).toBe(1);
    expect(diff.removedCount).toBe(1);
    expect(diff.addedCount).toBe(0);

    // Retention cap keeps only the newest 20 snapshots
    const many = Array.from({ length: 25 }, (_, i) =>
      createDocumentSnapshot(doc, {
        label: `Snap ${i + 1}`,
        kind: i % 2 === 0 ? "auto" : "manual",
        createdAt: 2000 + i * 10,
      })
    );
    const pruned = pruneSnapshots(many, 20);
    expect(pruned).toHaveLength(20);
    expect(pruned[0].label).toBe("Snap 25");
    expect(pruned[19].label).toBe("Snap 6");

    // Atomic persistence round-trip via NativeProfileStorageAdapter
    const adapter = new NativeProfileStorageAdapter(createInMemoryBridge());
    await adapter.saveSnapshots(doc.id, many, 20);
    const reloaded = await adapter.listSnapshots(doc.id);
    expect(reloaded).toHaveLength(20);
    expect(reloaded[0].label).toBe("Snap 25");

    await adapter.deleteSnapshotsForDoc(doc.id);
    expect(await adapter.listSnapshots(doc.id)).toEqual([]);
  });
});

describe("Multi-File Studio Tabs & sequential batch queue", () => {
  it("replaces untouched empty placeholder on add, switches/closes cleanly, and builds sequential queue", async () => {
    const empty = createEmptyStudioTab();
    const docA = makeSampleDoc("ep01.srt");
    const docB = makeSampleDoc("ep02.srt");

    const added = appendOpenedTabs([empty], empty.id, [
      { doc: docA, filePath: "/videos/ep01.srt" },
      { doc: docB, filePath: "/videos/ep02.srt" },
    ]);

    expect(added.tabs).toHaveLength(2);
    expect(added.activeTabId).toBe(added.tabs[0].id);
    expect(added.tabs[0].doc.fileName).toBe("ep01.srt");
    expect(added.tabs[1].doc.fileName).toBe("ep02.srt");

    // Single-tab queue vs multi-tab sequential queue
    expect(
      getBatchTranslationQueue(added.tabs, added.activeTabId, false).map(
        (t) => t.doc.fileName
      )
    ).toEqual(["ep01.srt"]);
    expect(
      getBatchTranslationQueue(added.tabs, added.activeTabId, true).map(
        (t) => t.doc.fileName
      )
    ).toEqual(["ep01.srt", "ep02.srt"]);

    // Closing active first tab activates second tab
    const afterCloseFirst = closeStudioTab(
      added.tabs,
      added.activeTabId,
      added.tabs[0].id
    );
    expect(afterCloseFirst.tabs).toHaveLength(1);
    expect(afterCloseFirst.activeTabId).toBe(added.tabs[1].id);

    // Closing the last remaining tab creates a fresh empty placeholder tab safely
    const afterCloseLast = closeStudioTab(
      afterCloseFirst.tabs,
      afterCloseFirst.activeTabId,
      afterCloseFirst.activeTabId
    );
    expect(afterCloseLast.tabs).toHaveLength(1);
    expect(afterCloseLast.tabs[0].isEmptyPlaceholder).toBe(true);
    expect(afterCloseLast.tabs[0].doc.cues).toHaveLength(0);

    // Multi-file openSubtitleFiles native dialog test
    const bytes1 = new TextEncoder().encode("1\n00:00:01,000 --> 00:00:02,000\nOne\n");
    const bytes2 = new TextEncoder().encode("1\n00:00:01,000 --> 00:00:02,000\nTwo\n");
    const multi = await openSubtitleFiles({
      isTauri: () => true,
      openDialog: vi.fn(async () => ["/tmp/a.srt", "/tmp/b.srt"]) as never,
      readFile: vi.fn(async (p: string) =>
        p.endsWith("a.srt") ? bytes1 : bytes2
      ) as never,
    });
    expect(multi.cancelled).toBe(false);
    if (!multi.cancelled) {
      expect(multi.files.map((f) => f.fileName)).toEqual(["a.srt", "b.srt"]);
    }
  });
});
