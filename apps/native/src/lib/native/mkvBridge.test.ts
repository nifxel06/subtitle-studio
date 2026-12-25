import { describe, expect, it, vi } from "vitest";
import {
  canInspectMkvSource,
  extractMkvTrack,
  inspectMkvTracks,
  resolveMkvInvokeSource,
  selectPreferredMkvTrack,
  type MkvExtractedSubtitle,
  type MkvSubtitleTrack,
} from "./mkvBridge";
import type { MediaTrackItem } from "./playerAdapter";

describe("mkvBridge — source eligibility & IPC invocation", () => {
  it("detects inspectable MKV/WebM/MKA sources across desktop, Windows, and opaque Android SAF content:// URIs", () => {
    const tauriDeps = { isTauri: () => true };
    const browserDeps = { isTauri: () => false };

    // Local POSIX and file:// MKV
    expect(canInspectMkvSource("/home/user/anime/ep01.mkv", tauriDeps)).toBe(true);
    expect(
      canInspectMkvSource(
        { uri: "file:///home/user/My%20Episode.MKV", name: "My Episode.MKV" },
        tauriDeps
      )
    ).toBe(true);

    // Windows local paths
    expect(
      canInspectMkvSource(
        {
          rawPath: "C:\\Videos\\Movie (2026).mkv",
          uri: "file:///C:/Videos/Movie%20(2026).mkv",
          name: "Movie (2026).mkv",
        },
        tauriDeps
      )
    ).toBe(true);

    // Android SAF content:// URI with .mkv display name
    expect(
      canInspectMkvSource(
        {
          rawPath: "content://com.android.externalstorage.documents/document/primary%3AMovies%2Fep01.mkv",
          uri: "content://com.android.externalstorage.documents/document/primary%3AMovies%2Fep01.mkv",
          name: "ep01.mkv",
        },
        tauriDeps
      )
    ).toBe(true);

    // Android SAF opaque content:// URI with NO file extension in name or URI
    expect(
      canInspectMkvSource(
        {
          rawPath: "content://com.android.providers.media.documents/document/video%3A1000048219",
          uri: "content://com.android.providers.media.documents/document/video%3A1000048219",
          name: "1000048219",
        },
        tauriDeps
      )
    ).toBe(true);

    // Non-MKV desktop paths, HTTP streams, Object URLs, and non-Tauri browser preview must return false
    expect(canInspectMkvSource("/videos/movie.mp4", tauriDeps)).toBe(false);
    expect(
      canInspectMkvSource("https://cdn.example.com/movie.mkv", tauriDeps)
    ).toBe(false);
    expect(
      canInspectMkvSource(
        { uri: "blob:http://localhost:1420/abc", name: "ep01.mkv", isObjectUrl: true },
        tauriDeps
      )
    ).toBe(false);
    expect(canInspectMkvSource("/home/user/ep01.mkv", browserDeps)).toBe(false);
    expect(
      canInspectMkvSource("content://media/picker/0/12345", browserDeps)
    ).toBe(false);
  });

  it("prefers rawPath over uri when resolving IPC source arguments", () => {
    expect(
      resolveMkvInvokeSource({
        rawPath: "C:\\Videos\\clip.mkv",
        uri: "file:///C:/Videos/clip.mkv",
      })
    ).toBe("C:\\Videos\\clip.mkv");

    expect(
      resolveMkvInvokeSource({
        uri: "content://media/picker/0/999",
      })
    ).toBe("content://media/picker/0/999");

    expect(resolveMkvInvokeSource(null)).toBeNull();
  });

  it("selectPreferredMkvTrack matches active player track, prefers default non-forced, and skips bitmap tracks", () => {
    const bitmapPgs: MkvSubtitleTrack = {
      trackNumber: 2,
      codecId: "S_HDMV/PGS",
      format: "bitmap",
      extractable: false,
      unsupportedReason: "Bitmap subtitle track (PGS/VobSub) requires OCR.",
      language: "jpn",
      name: "Japanese PGS",
      isDefault: true,
      isForced: false,
    };
    const forcedSigns: MkvSubtitleTrack = {
      trackNumber: 3,
      codecId: "S_TEXT/ASS",
      format: "ass",
      extractable: true,
      unsupportedReason: null,
      language: "eng",
      name: "Signs & Songs",
      isDefault: true,
      isForced: true,
    };
    const englishFull: MkvSubtitleTrack = {
      trackNumber: 4,
      codecId: "S_TEXT/ASS",
      format: "ass",
      extractable: true,
      unsupportedReason: null,
      language: "eng",
      name: "English Full",
      isDefault: true,
      isForced: false,
    };
    const malaySrt: MkvSubtitleTrack = {
      trackNumber: 5,
      codecId: "S_TEXT/UTF8",
      format: "srt",
      extractable: true,
      unsupportedReason: null,
      language: "msa",
      name: "Bahasa Melayu",
      isDefault: false,
      isForced: false,
    };

    const tracks = [bitmapPgs, forcedSigns, englishFull, malaySrt];

    // 1. Matches active player track by ISO-639-1 ("ms") <-> ISO-639-2 ("msa") + title
    const activeMalay: MediaTrackItem = {
      id: "sub-ms-0",
      kind: "subtitle",
      label: "Bahasa Melayu [ms]",
      language: "ms",
      selected: true,
      default: false,
      forced: false,
    };
    expect(selectPreferredMkvTrack(tracks, activeMalay, [activeMalay])).toEqual(
      malaySrt
    );

    // 2. Without active track, prefers default non-forced over forced default & skips PGS
    expect(selectPreferredMkvTrack(tracks, null, [])).toEqual(englishFull);

    // 3. When active track points at a non-extractable bitmap track, falls back to best extractable track
    const activeBitmap: MediaTrackItem = {
      id: "sub-2",
      kind: "subtitle",
      label: "Japanese PGS [ja]",
      language: "ja",
      selected: true,
      default: true,
      forced: false,
    };
    expect(selectPreferredMkvTrack(tracks, activeBitmap, [activeBitmap])).toEqual(
      englishFull
    );

    // 4. Returns null when only bitmap tracks exist
    expect(selectPreferredMkvTrack([bitmapPgs], null, [])).toBeNull();
  });

  it("invokes mkv_inspect_tracks and mkv_extract_track with exact IPC payloads", async () => {
    const sampleTracks: MkvSubtitleTrack[] = [
      {
        trackNumber: 3,
        codecId: "S_TEXT/ASS",
        format: "ass",
        extractable: true,
        unsupportedReason: null,
        language: "en",
        name: "English Signs & Songs",
        isDefault: true,
        isForced: false,
      },
      {
        trackNumber: 4,
        codecId: "S_HDMV/PGS",
        format: "bitmap",
        extractable: false,
        unsupportedReason: "Bitmap subtitle track (PGS/VobSub) requires OCR.",
        language: "ja",
        name: null,
        isDefault: false,
        isForced: false,
      },
    ];

    const sampleExtracted: MkvExtractedSubtitle = {
      trackNumber: 3,
      codecId: "S_TEXT/ASS",
      format: "ass",
      suggestedFilename: "ep01.en.ass",
      cueCount: 2,
      content: "[Script Info]\n[Events]\nDialogue: 0,0:00:01.00,0:00:03.00,Default,,0,0,0,,Hello\n",
    };

    const invokeFn = vi
      .fn()
      .mockResolvedValueOnce(sampleTracks)
      .mockResolvedValueOnce(sampleExtracted);

    const tracks = await inspectMkvTracks(
      { rawPath: "/videos/ep01.mkv", uri: "file:///videos/ep01.mkv", name: "ep01.mkv" },
      { isTauri: () => true, invokeFn }
    );
    expect(tracks).toEqual(sampleTracks);
    expect(invokeFn).toHaveBeenNthCalledWith(1, "mkv_inspect_tracks", {
      source: "/videos/ep01.mkv",
    });

    const extracted = await extractMkvTrack(
      { rawPath: "/videos/ep01.mkv", uri: "file:///videos/ep01.mkv", name: "ep01.mkv" },
      3,
      { isTauri: () => true, invokeFn }
    );
    expect(extracted).toEqual(sampleExtracted);
    expect(invokeFn).toHaveBeenNthCalledWith(2, "mkv_extract_track", {
      source: "/videos/ep01.mkv",
      trackNumber: 3,
    });
  });

  it("propagates IPC errors and throws clean messages in browser preview mode", async () => {
    await expect(
      inspectMkvTracks("/videos/ep01.mkv", { isTauri: () => false })
    ).rejects.toThrow(/native desktop or Android app/i);

    await expect(
      extractMkvTrack("/videos/ep01.mkv", 2, { isTauri: () => false })
    ).rejects.toThrow(/native desktop or Android app/i);

    const failingInvoke = vi
      .fn()
      .mockRejectedValue(new Error("Bitmap subtitle track (PGS/VobSub) requires OCR."));
    await expect(
      extractMkvTrack("/videos/ep01.mkv", 4, {
        isTauri: () => true,
        invokeFn: failingInvoke,
      })
    ).rejects.toThrow(/OCR/i);
  });
});
