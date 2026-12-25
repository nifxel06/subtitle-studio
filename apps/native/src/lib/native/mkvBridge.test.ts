import { describe, expect, it, vi } from "vitest";
import {
  canInspectMkvSource,
  extractMkvTrack,
  inspectMkvTracks,
  resolveMkvInvokeSource,
  type MkvExtractedSubtitle,
  type MkvSubtitleTrack,
} from "./mkvBridge";

describe("mkvBridge — source eligibility & IPC invocation", () => {
  it("detects inspectable MKV/WebM/MKA sources across desktop, Windows, and Android SAF", () => {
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

    // Android SAF opaque content:// URI whose display name ends with .webm
    expect(
      canInspectMkvSource(
        {
          rawPath: "content://media/picker/0/12345",
          uri: "content://media/picker/0/12345",
          name: "sample.webm",
        },
        tauriDeps
      )
    ).toBe(true);

    // Non-MKV formats, HTTP streams, Object URLs, and non-Tauri browser preview must return false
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
