import JSZip from "jszip";
import { beforeEach, describe, expect, it } from "vitest";
import type { Glossary } from "@/lib/ai/pipeline";
import {
  WORKSPACE_BACKUP_SCHEMA_VERSION,
  exportWorkspaceBackup,
  parseWorkspaceBackup,
  saveProviderConfig,
} from "@/lib/storage";
import { detectFormat, parseSubtitleBytes } from "@/lib/subtitles/parsers";
import { serializeSubtitle } from "@/lib/subtitles/serializers";
import type { SubtitleDocument } from "@/lib/subtitles/types";
import { buildZipInWorker, parseBatchInWorker } from "@/lib/workers";
import { useStudioStore } from "@/store";

const enc = new TextEncoder();

beforeEach(async () => {
  await useStudioStore.getState().clearAllDrafts();
});

describe("Step 10: SAMI (.smi) and Synchronized Lyrics (.lrc) Formats", () => {
  it("parses SAMI (.smi) with <SYNC Start=ms>, &nbsp; clear markers, <br>, and round-trips cleanly", () => {
    const smiContent = [
      "<SAMI>",
      "<HEAD>",
      "  <TITLE>Demo Movie</TITLE>",
      "</HEAD>",
      "<BODY>",
      "<SYNC Start=1000><P Class=ENCC><i>Hello</i><br>World!",
      "<SYNC Start=3200><P Class=ENCC>&nbsp;",
      "<SYNC Start=4500><P Class=ENCC>Second cue without clear marker",
      "<SYNC Start=7000><P Class=ENCC>Final cue defaults to +2500ms",
      "</BODY>",
      "</SAMI>",
    ].join("\n");

    expect(detectFormat(smiContent, "movie.smi")).toBe("smi");
    const doc = parseSubtitleBytes(enc.encode(smiContent), "movie.smi");

    expect(doc.sourceFormat).toBe("smi");
    expect(doc.rawMetadata.smiHeader).toContain("<TITLE>Demo Movie</TITLE>");
    expect(doc.cues).toHaveLength(3);

    expect(doc.cues[0].startMs).toBe(1000);
    expect(doc.cues[0].endMs).toBe(3200); // &nbsp; clear marker sets endMs
    expect(doc.cues[0].rawText).toBe("<i>Hello</i>\nWorld!");
    expect(doc.cues[0].plainText).toBe("Hello\nWorld!");

    expect(doc.cues[1].startMs).toBe(4500);
    expect(doc.cues[1].endMs).toBe(7000); // next sync sets endMs
    expect(doc.cues[1].plainText).toBe("Second cue without clear marker");

    expect(doc.cues[2].startMs).toBe(7000);
    expect(doc.cues[2].endMs).toBe(9500); // final defaults to +2500ms

    // Round-trip: parse -> serialize -> parse
    const exported = serializeSubtitle(doc, { format: "smi" });
    expect(exported.extension).toBe("smi");
    expect(exported.content).toContain("<SYNC Start=1000>");
    expect(exported.content).toContain("&nbsp;");
    expect(exported.content).toContain("<br>");

    const reparsed = parseSubtitleBytes(enc.encode(exported.content), "out.smi");
    expect(reparsed.cues).toHaveLength(3);
    expect(reparsed.cues[0].startMs).toBe(1000);
    expect(reparsed.cues[0].endMs).toBe(3200);
    expect(reparsed.cues[0].plainText).toBe("Hello\nWorld!");
    expect(reparsed.cues[2].startMs).toBe(7000);
    expect(reparsed.cues[2].endMs).toBe(9500);
  });

  it("parses LRC (.lrc) including multi-timestamp lines, metadata headers, chronological sorting, and round-trips", () => {
    const lrcContent = [
      "[ti:Midnight Echo]",
      "[ar:The Subtitlers]",
      "[al:Local First]",
      "[00:12.00][01:02.50]Chorus repeats twice",
      "[00:05.250]Opening verse line",
      "[00:20.00]Verse two follows",
    ].join("\n");

    expect(detectFormat(lrcContent, "track.lrc")).toBe("lrc");
    const doc = parseSubtitleBytes(enc.encode(lrcContent), "track.lrc");

    expect(doc.sourceFormat).toBe("lrc");
    expect(doc.rawMetadata.lrcMetadata).toEqual({
      ti: "Midnight Echo",
      ar: "The Subtitlers",
      al: "Local First",
    });

    // Sorted chronologically: 00:05.250 -> 00:12.00 -> 00:20.00 -> 01:02.50
    expect(doc.cues).toHaveLength(4);
    expect(doc.cues[0].startMs).toBe(5250);
    expect(doc.cues[0].endMs).toBe(12000);
    expect(doc.cues[0].plainText).toBe("Opening verse line");

    expect(doc.cues[1].startMs).toBe(12000);
    expect(doc.cues[1].endMs).toBe(20000);
    expect(doc.cues[1].plainText).toBe("Chorus repeats twice");

    expect(doc.cues[2].startMs).toBe(20000);
    expect(doc.cues[2].endMs).toBe(62500);

    expect(doc.cues[3].startMs).toBe(62500);
    expect(doc.cues[3].endMs).toBe(65500); // final line +3000ms
    expect(doc.cues[3].plainText).toBe("Chorus repeats twice");

    // Round-trip: parse -> serialize -> parse
    const exported = serializeSubtitle(doc, { format: "lrc" });
    expect(exported.extension).toBe("lrc");
    expect(exported.content).toContain("[ti:Midnight Echo]");
    expect(exported.content).toContain("[ar:The Subtitlers]");
    expect(exported.content).toContain("[00:12.00]Chorus repeats twice");

    const reparsed = parseSubtitleBytes(enc.encode(exported.content), "out.lrc");
    expect(reparsed.cues).toHaveLength(4);
    expect(reparsed.rawMetadata.lrcMetadata?.ti).toBe("Midnight Echo");
    expect(reparsed.cues[0].startMs).toBe(5250);
    expect(reparsed.cues[3].startMs).toBe(62500);
    expect(reparsed.cues[3].plainText).toBe("Chorus repeats twice");
  });
});

describe("Step 10: Portable .subproj.json Workspace Backup & Restore", () => {
  it("round-trips documents, glossaries, and qcProfile while excluding API keys and rejecting corrupt JSON", () => {
    // Store an API key in session/memory storage to prove backup never exports it
    const secretSentinel = "sk-SUPER-SECRET-DO-NOT-EXPORT-99999";
    saveProviderConfig({
      provider: "openai",
      apiKey: secretSentinel,
      model: "gpt-4o-mini",
      speedPreset: "balanced",
      maxSpendUsd: 1,
    });

    const doc = parseSubtitleBytes(
      enc.encode("1\n00:00:01,000 --> 00:00:03,000\nHello world.\n"),
      "ep01.srt"
    );
    doc.cues[0].translatedText = "Halo dunia.";
    doc.cues[0].userEdited = true;

    const glossary: Glossary = {
      summary: "Drama pilot",
      tone: "Natural",
      characters: [{ name: "Maya", translation: "Maya" }],
      terms: [{ source: "Signal", target: "Isyarat" }],
    };

    const json = exportWorkspaceBackup(
      [doc],
      { [doc.id]: glossary },
      "netflix-adult"
    );

    // Zero key leakage
    expect(json).not.toContain(secretSentinel);
    expect(json).not.toContain("apiKey");

    const rawObj = JSON.parse(json) as { schemaVersion: number };
    expect(rawObj.schemaVersion).toBe(WORKSPACE_BACKUP_SCHEMA_VERSION);

    const parsed = parseWorkspaceBackup(json);
    expect(parsed.qcProfile).toBe("netflix-adult");
    expect(parsed.documents).toHaveLength(1);
    expect(parsed.documents[0].cues[0].translatedText).toBe("Halo dunia.");
    expect(parsed.documents[0].cues[0].userEdited).toBe(true);
    expect(parsed.glossaries[doc.id].terms[0].target).toBe("Isyarat");

    // Rejects invalid / corrupted payloads cleanly
    expect(() => parseWorkspaceBackup("{bad json")).toThrow(/invalid JSON/i);
    expect(() =>
      parseWorkspaceBackup(JSON.stringify({ schemaVersion: 99, documents: [] }))
    ).toThrow(/schemaVersion/i);
    expect(() =>
      parseWorkspaceBackup(JSON.stringify({ schemaVersion: 1 }))
    ).toThrow(/documents/i);
  });
});

describe("Step 10: ASS Style Presets", () => {
  it("emits distinct valid [V4+ Styles] definitions for clean-netflix, anime-fansub, and high-contrast-dual", () => {
    const doc = parseSubtitleBytes(
      enc.encode("1\n00:00:01,000 --> 00:00:03,500\nLine one\n"),
      "sample.srt"
    );
    doc.cues[0].translatedText = "Baris satu";

    const netflix = serializeSubtitle(doc, {
      format: "ass",
      assStylePreset: "clean-netflix",
    });
    expect(netflix.content).toContain("[V4+ Styles]");
    expect(netflix.content).toContain("Style: Default,Arial,48,");

    const anime = serializeSubtitle(doc, {
      format: "ass",
      assStylePreset: "anime-fansub",
    });
    expect(anime.content).toContain("Style: Default,Trebuchet MS,56,");

    const highContrastDual = serializeSubtitle(doc, {
      format: "ass",
      bilingualMode: "ass-dual",
      assStylePreset: "high-contrast-dual",
    });
    expect(highContrastDual.content).toContain("Style: Default,Verdana,50,&H0000FFFF");
    expect(highContrastDual.content).toContain("Style: Secondary,Verdana,40,&H00FFFFFF");
    expect(highContrastDual.content).toContain(",Default,,0,0,0,,Baris satu");
    expect(highContrastDual.content).toContain(",Secondary,,0,0,0,,Line one");
  });
});

describe("Step 10: Web Worker Client Fallback (Node / Vitest)", () => {
  it("parses subtitle batches and builds a valid ZIP archive via automatic main-thread fallback", async () => {
    const docs = await parseBatchInWorker([
      {
        fileName: "a.srt",
        bytes: enc.encode("1\n00:00:01,000 --> 00:00:02,000\nAlpha\n"),
      },
      {
        fileName: "b.lrc",
        bytes: enc.encode("[00:01.00]Beta lyric\n"),
      },
    ]);

    expect(docs).toHaveLength(2);
    expect(docs[0].cues[0].plainText).toBe("Alpha");
    expect(docs[1].sourceFormat).toBe("lrc");
    expect(docs[1].cues[0].plainText).toBe("Beta lyric");

    const zipBytes = await buildZipInWorker([
      { fileName: "a.srt", content: "1\n00:00:01,000 --> 00:00:02,000\nAlpha\n" },
      { fileName: "b.txt", content: "Beta lyric\n" },
    ]);
    expect(zipBytes).toBeInstanceOf(Uint8Array);
    expect(zipBytes.byteLength).toBeGreaterThan(20);

    const loadedZip = await JSZip.loadAsync(zipBytes);
    expect(await loadedZip.file("a.srt")?.async("string")).toContain("Alpha");
    expect(await loadedZip.file("b.txt")?.async("string")).toContain("Beta lyric");
  });
});

describe("Step 10: Store Named Snapshots & Undo Safety", () => {
  it("saves named snapshots (capped at 15), restores cleanly, and preserves undo history", () => {
    const store = useStudioStore.getState();
    const [doc] = store.addDocuments([
      {
        fileName: "episode.srt",
        bytes: enc.encode("1\n00:00:01,000 --> 00:00:03,000\nOriginal text\n"),
      },
    ]);

    const snap = useStudioStore
      .getState()
      .saveSnapshot(doc.id, "Before Bulk Edit");
    expect(snap).not.toBeNull();
    expect(snap?.name).toBe("Before Bulk Edit");

    // Mutate document after snapshot
    useStudioStore.getState().updateDoc(doc.id, (draft) => {
      draft.cues[0].rawText = "Edited text";
      draft.cues[0].plainText = "Edited text";
    });
    expect(useStudioStore.getState().documents[doc.id].cues[0].plainText).toBe(
      "Edited text"
    );

    // Restore snapshot -> reverts to "Original text" AND records "Edited text" in undoStack
    const restored = useStudioStore
      .getState()
      .restoreSnapshot(doc.id, snap!.id);
    expect(restored).toBe(true);
    expect(useStudioStore.getState().documents[doc.id].cues[0].plainText).toBe(
      "Original text"
    );

    // Undo restores "Edited text"
    useStudioStore.getState().undo(doc.id);
    expect(useStudioStore.getState().documents[doc.id].cues[0].plainText).toBe(
      "Edited text"
    );

    // Verify snapshot cap at 15
    for (let i = 0; i < 20; i += 1) {
      useStudioStore.getState().saveSnapshot(doc.id, `Snap ${i}`);
    }
    expect(useStudioStore.getState().snapshotsByDocId[doc.id]).toHaveLength(15);

    // Verify backup import into store works cleanly
    const extraDoc: SubtitleDocument = {
      ...doc,
      id: "imported-doc-99",
      fileName: "restored.srt",
    };
    const backupJson = exportWorkspaceBackup([extraDoc], {});
    const count = useStudioStore
      .getState()
      .importWorkspaceBackup(parseWorkspaceBackup(backupJson));
    expect(count).toBe(1);
    expect(useStudioStore.getState().documents["imported-doc-99"]?.fileName).toBe(
      "restored.srt"
    );
  });
});
