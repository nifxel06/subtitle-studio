import { describe, expect, it, vi } from "vitest";
import {
  FALLBACK_NATIVE_APP_VERSION,
  THIRD_PARTY_NOTICES,
  buildDiagnosticsSummary,
  classifyLaunchFiles,
  getAppVersion,
  isSupportedSubtitlePath,
  isSupportedVideoPath,
  takeLaunchFiles,
} from "./index";

describe("Release readiness: aboutNotices & diagnostics", () => {
  it("includes mandatory LGPL and Media3 third-party notices", () => {
    const byId = new Map(THIRD_PARTY_NOTICES.map((entry) => [entry.id, entry]));

    const libvlc = byId.get("libvlc");
    expect(libvlc).toBeDefined();
    expect(libvlc?.license).toBe("LGPL-2.1-or-later");
    expect(libvlc?.lgplDynamicLinkNotice).toContain("Dynamically linked");

    const gstreamer = byId.get("gstreamer");
    expect(gstreamer).toBeDefined();
    expect(gstreamer?.license).toBe("LGPL-2.1-or-later");
    expect(gstreamer?.lgplDynamicLinkNotice).toContain("Dynamically linked");

    const media3 = byId.get("media3");
    expect(media3).toBeDefined();
    expect(media3?.license).toBe("Apache-2.0");

    for (const notice of THIRD_PARTY_NOTICES) {
      expect(notice.url).toMatch(/^https:\/\//);
      expect(notice.summary.trim().length).toBeGreaterThan(10);
    }
  });

  it("builds a clean, privacy-safe diagnostics summary", () => {
    const summary = buildDiagnosticsSummary({
      appVersion: "2.0.1",
      platform: "android",
      videoEngine: "libvlc",
      supportsFullscreen: true,
    });

    expect(summary).toContain("Subtitle Studio Native v2.0.1");
    expect(summary).toContain("Platform: android");
    expect(summary).toContain("Video Engine: libvlc");
    expect(summary).toContain("Fullscreen: supported");
    expect(summary).toContain("Local-first");
  });

  it("falls back to 2.0.1 in browser preview and reads Tauri app version when native", async () => {
    expect(FALLBACK_NATIVE_APP_VERSION).toBe("2.0.1");

    const browserVer = await getAppVersion({ isTauri: () => false });
    expect(browserVer).toBe("2.0.1");

    const nativeVer = await getAppVersion({
      isTauri: () => true,
      getTauriVersion: async () => "2.0.1",
    });
    expect(nativeVer).toBe("2.0.1");

    const failedNativeVer = await getAppVersion({
      isTauri: () => true,
      getTauriVersion: async () => {
        throw new Error("IPC error");
      },
    });
    expect(failedNativeVer).toBe("2.0.1");
  });
});

describe("Release readiness: desktop file association & launch-file classification", () => {
  it("classifies mixed-case video and subtitle paths with spaces and ignores unknown extensions", () => {
    expect(isSupportedVideoPath("/media/My Anime [1080p]/Ep 01.MKV")).toBe(true);
    expect(isSupportedVideoPath("C:\\Videos\\Trailer 4K.mp4")).toBe(true);
    expect(isSupportedVideoPath("/tmp/readme.txt")).toBe(false);
    expect(isSupportedVideoPath("")).toBe(false);

    expect(isSupportedSubtitlePath("/subs/Episode 01 (EN).SRT")).toBe(true);
    expect(isSupportedSubtitlePath("C:\\Subs\\Movie.ass")).toBe(true);
    expect(isSupportedSubtitlePath("/subs/caption.vtt")).toBe(true);
    expect(isSupportedSubtitlePath("/subs/lyrics.lrc")).toBe(true);
    expect(isSupportedSubtitlePath("/subs/archive.zip")).toBe(false);

    const classified = classifyLaunchFiles([
      "/media/My Movie 2026.MKV",
      "/subs/My Movie 2026.srt",
      "/subs/My Movie 2026.srt", // duplicate
      "/subs/extra.vtt",
      "/notes/readme.md",
      "   ",
    ]);

    expect(classified.videoPaths).toEqual(["/media/My Movie 2026.MKV"]);
    expect(classified.subtitlePaths).toEqual([
      "/subs/My Movie 2026.srt",
      "/subs/extra.vtt",
    ]);
  });

  it("drains launch files via Tauri invoke and returns [] safely in browser preview", async () => {
    expect(await takeLaunchFiles({ isTauri: () => false })).toEqual([]);

    const invokeMock = vi.fn(async () => [
      "/videos/demo.mkv",
      "/subs/demo.srt",
      "",
    ]);
    const files = await takeLaunchFiles({
      isTauri: () => true,
      invokeCommand: invokeMock as unknown as <T>(cmd: string) => Promise<T>,
    });

    expect(invokeMock).toHaveBeenCalledWith("take_launch_files");
    expect(files).toEqual(["/videos/demo.mkv", "/subs/demo.srt"]);
  });
});
