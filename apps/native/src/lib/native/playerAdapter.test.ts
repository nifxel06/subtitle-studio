import { describe, expect, it, vi } from "vitest";
import type { SubtitleCue } from "@subtitle-studio/core/subtitles";
import type { VideoClient, VideoController } from "@get-air/video-tauri";
import { normalizeVideoPathToUri, openVideoFile } from "./nativeFs";
import {
  HtmlVideoPlayerAdapter,
  TauriVideoPlayerAdapter,
  findActiveCuesAtTime,
  findNearestCueIndexAtTime,
  getAvailableEnginesForPlatform,
  shouldWrapLoop,
} from "./playerAdapter";

function makeCue(id: string, startMs: number, endMs: number, text = id): SubtitleCue {
  return {
    id,
    index: 1,
    startMs,
    endMs,
    rawText: text,
    plainText: text,
  };
}

function createFakeVideoElement(): HTMLVideoElement {
  const listeners = new Map<string, Set<EventListener>>();
  const fake = {
    src: "",
    volume: 1,
    muted: false,
    currentTime: 0,
    duration: 120,
    paused: true,
    error: null,
    load: vi.fn(),
    play: vi.fn(async () => {
      fake.paused = false;
      for (const fn of listeners.get("play") ?? []) fn(new Event("play"));
    }),
    pause: vi.fn(() => {
      fake.paused = true;
      for (const fn of listeners.get("pause") ?? []) fn(new Event("pause"));
    }),
    removeAttribute: vi.fn(() => {
      fake.src = "";
    }),
    addEventListener: vi.fn((type: string, fn: EventListener) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn);
    }),
    removeEventListener: vi.fn((type: string, fn: EventListener) => {
      listeners.get(type)?.delete(fn);
    }),
  };
  return fake as unknown as HTMLVideoElement;
}

describe("findActiveCuesAtTime & findNearestCueIndexAtTime", () => {
  const cues: SubtitleCue[] = [
    makeCue("c1", 1000, 3000, "First"),
    makeCue("c2", 2500, 4500, "Overlap"),
    makeCue("c3", 6000, 8000, "After gap"),
  ];

  it("handles empty list, exact start boundary, exclusive end boundary, gaps, and overlapping cues", () => {
    expect(findActiveCuesAtTime([], 1000)).toEqual([]);
    expect(findActiveCuesAtTime(cues, 999)).toEqual([]);
    // Exact start boundary is inclusive
    expect(findActiveCuesAtTime(cues, 1000).map((c) => c.id)).toEqual(["c1"]);
    // Overlapping window returns both cues in order
    expect(findActiveCuesAtTime(cues, 2500).map((c) => c.id)).toEqual([
      "c1",
      "c2",
    ]);
    // Exclusive end boundary drops c1 at 3000ms
    expect(findActiveCuesAtTime(cues, 3000).map((c) => c.id)).toEqual(["c2"]);
    // Silent gap between cues
    expect(findActiveCuesAtTime(cues, 5000)).toEqual([]);
    expect(findActiveCuesAtTime(cues, 6000).map((c) => c.id)).toEqual(["c3"]);
    expect(findActiveCuesAtTime(cues, 8000)).toEqual([]);
  });

  it("finds the nearest cue index even inside a gap", () => {
    expect(findNearestCueIndexAtTime([], 1000)).toBe(-1);
    expect(findNearestCueIndexAtTime(cues, 2600)).toBe(0);
    expect(findNearestCueIndexAtTime(cues, 4800)).toBe(1);
    expect(findNearestCueIndexAtTime(cues, 5900)).toBe(2);
  });
});

describe("shouldWrapLoop", () => {
  it("wraps at or within tolerance of endMs and ignores invalid/null ranges", () => {
    expect(shouldWrapLoop(3000, null)).toBe(false);
    expect(shouldWrapLoop(3000, { startMs: 3000, endMs: 3000 })).toBe(false);
    expect(shouldWrapLoop(2500, { startMs: 1000, endMs: 3000 })).toBe(false);
    expect(shouldWrapLoop(2960, { startMs: 1000, endMs: 3000 })).toBe(true);
    expect(shouldWrapLoop(3000, { startMs: 1000, endMs: 3000 })).toBe(true);
  });
});

describe("normalizeVideoPathToUri & openVideoFile", () => {
  it("normalizes POSIX, Windows drive, Windows UNC, and preserves Android content:// URIs", () => {
    expect(normalizeVideoPathToUri("/home/user/My Anime #1.mkv")).toBe(
      "file:///home/user/My%20Anime%20%231.mkv"
    );
    expect(normalizeVideoPathToUri("C:\\Users\\Demo User\\Episode 01.mkv")).toBe(
      "file:///C:/Users/Demo%20User/Episode%2001.mkv"
    );
    expect(normalizeVideoPathToUri("\\\\nas\\media\\My Film.mp4")).toBe(
      "file://nas/media/My%20Film.mp4"
    );
    const androidUri =
      "content://com.android.providers.media.documents/document/video%3A1234";
    expect(normalizeVideoPathToUri(androidUri)).toBe(androidUri);
    expect(normalizeVideoPathToUri("https://cdn.example.com/movie.m3u8")).toBe(
      "https://cdn.example.com/movie.m3u8"
    );
  });

  it("opens video files via native dialog retaining rawPath and normalized URI", async () => {
    const res = await openVideoFile({
      isTauri: () => true,
      openDialog: vi.fn(async () => "/videos/Episode 02.mkv") as never,
    });
    expect(res.cancelled).toBe(false);
    if (!res.cancelled) {
      expect(res.name).toBe("Episode 02.mkv");
      expect(res.rawPath).toBe("/videos/Episode 02.mkv");
      expect(res.uri).toBe("file:///videos/Episode%2002.mkv");
    }
  });
});

describe("PlayerAdapter (TauriVideoPlayerAdapter & HtmlVideoPlayerAdapter)", () => {
  it("omits engine option when set to auto, switches tracks, and cleanly detaches old controller on source switch", async () => {
    const destroySpies: Array<ReturnType<typeof vi.fn>> = [];
    const attachCalls: unknown[] = [];

    const mockClient: VideoClient = {
      attach: vi.fn(async (_el, opts) => {
        attachCalls.push(opts);
        const destroy = vi.fn(async () => {});
        destroySpies.push(destroy);

        const handlers = new Map<string, Set<(ev: unknown) => void>>();
        const controller = {
          element: _el,
          sessionId: `sess-${destroySpies.length}`,
          capabilities: {
            backend: "tauri",
            containers: "platform",
            codecs: "platform",
            drm: false,
            hdr: false,
            playbackRate: false,
            volume: true,
            videoFit: true,
            videoZoom: false,
            audioTrackSelection: true,
            subtitleTrackSelection: true,
            customHeaders: true,
            frameAccurateSeeking: false,
          },
          media: {
            durationSeconds: 180,
            seekable: true,
            live: false,
            tracks: [],
            chapters: [],
          },
          tracks: [
            {
              id: "aud-1",
              kind: "audio" as const,
              streamIndex: 0,
              codec: "aac",
              caps: "",
              label: "Japanese",
              language: "ja",
              selected: true,
              default: true,
              forced: false,
            },
            {
              id: "sub-1",
              kind: "subtitle" as const,
              streamIndex: 1,
              codec: "ass",
              caps: "",
              label: "English ASS",
              language: "en",
              selected: false,
              default: false,
              forced: false,
            },
          ],
          play: vi.fn(async () => {}),
          pause: vi.fn(),
          seek: vi.fn(async () => {}),
          selectTrack: vi.fn(async () => {}),
          setVolume: vi.fn(async () => {}),
          setPlaybackRate: vi.fn(async () => {}),
          setVideoFit: vi.fn(async () => {}),
          setVideoZoom: vi.fn(async () => {}),
          stats: vi.fn(),
          bufferedAhead: vi.fn(() => 0),
          playbackQuality: vi.fn(),
          refreshLayout: vi.fn(),
          registerControls: vi.fn(() => () => {}),
          destroy,
          on: vi.fn((type: string, cb: (ev: unknown) => void) => {
            if (!handlers.has(type)) handlers.set(type, new Set());
            handlers.get(type)!.add(cb);
            return () => handlers.get(type)?.delete(cb);
          }),
        } as unknown as VideoController;

        return controller;
      }),
    };

    const adapter = new TauriVideoPlayerAdapter({
      platform: "android",
      initialEngine: "auto",
      createClient: () => mockClient,
    });
    expect(getAvailableEnginesForPlatform("android")).toEqual([
      "auto",
      "media3",
      "libvlc",
    ]);

    adapter.attachElement(createFakeVideoElement());
    await adapter.load({ name: "ep01.mkv", uri: "content://media/video/1" });

    // Engine omitted when auto
    expect(
      (attachCalls[0] as { backendOptions?: unknown }).backendOptions
    ).toBeUndefined();
    expect(adapter.getSnapshot().status).toBe("ready");
    expect(adapter.getSnapshot().durationMs).toBe(180_000);
    expect(adapter.getSnapshot().audioTracks).toHaveLength(1);
    expect(adapter.getSnapshot().subtitleTracks).toHaveLength(1);
    expect(adapter.getSnapshot().capabilities.supportsPlaybackRate).toBe(false);

    await adapter.selectSubtitleTrack("sub-1");
    expect(adapter.getSnapshot().activeSubtitleTrackId).toBe("sub-1");

    // Switching engine to libvlc destroys old controller and passes explicit engine
    await adapter.setEnginePreference("libvlc");
    expect(destroySpies[0]).toHaveBeenCalledTimes(1);
    expect(
      (
        attachCalls[1] as {
          backendOptions?: { tauri?: { engine?: string } };
        }
      ).backendOptions?.tauri?.engine
    ).toBe("libvlc");

    await adapter.destroy();
    expect(destroySpies[1]).toHaveBeenCalledTimes(1);
    expect(adapter.getSnapshot().status).toBe("idle");
  });

  it("handles playback transitions, seek, mute, and cleanup in HtmlVideoPlayerAdapter fallback", async () => {
    const adapter = new HtmlVideoPlayerAdapter();
    const fakeVideo = createFakeVideoElement();
    adapter.attachElement(fakeVideo);

    await adapter.load({ name: "clip.mp4", uri: "https://example.com/clip.mp4" });
    expect(adapter.getSnapshot().status).toBe("ready");

    await adapter.play();
    expect(adapter.getSnapshot().status).toBe("playing");

    await adapter.seek(12_500);
    expect(adapter.getSnapshot().currentTimeMs).toBe(12_500);

    await adapter.setMuted(true);
    expect(adapter.getSnapshot().muted).toBe(true);

    adapter.pause();
    expect(adapter.getSnapshot().status).toBe("paused");

    await adapter.destroy();
    expect(adapter.getSnapshot().status).toBe("idle");
  });
});
