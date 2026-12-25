import {
  createTauriVideoClient,
  type MediaTrack,
  type NativeVideoBackend,
  type VideoClient,
  type VideoController,
} from "@get-air/video-tauri";
import type { SubtitleCue } from "@subtitle-studio/core/subtitles";
import { isTauriRuntime } from "../tauriRuntime";
import { revokeVideoObjectUrl } from "./nativeFs";

export type VideoEnginePreference =
  | "auto"
  | "gstreamer"
  | "mpv"
  | "media3"
  | "libvlc";

export type PlayerStatus =
  | "idle"
  | "loading"
  | "ready"
  | "playing"
  | "paused"
  | "ended"
  | "error";

export interface PlayerSource {
  uri: string;
  name: string;
  rawPath?: string;
  isObjectUrl?: boolean;
}

export interface MediaTrackItem {
  id: string;
  kind: "audio" | "subtitle";
  label: string;
  language?: string;
  codec?: string;
  selected: boolean;
  default: boolean;
  forced: boolean;
}

export interface PlayerCapabilitiesSnapshot {
  supportsPlaybackRate: boolean;
  supportsFrameStepping: boolean;
  availableEngines: VideoEnginePreference[];
}

export interface PlayerSnapshot {
  status: PlayerStatus;
  source: PlayerSource | null;
  currentTimeMs: number;
  durationMs: number;
  volume: number;
  muted: boolean;
  audioTracks: MediaTrackItem[];
  subtitleTracks: MediaTrackItem[];
  activeAudioTrackId: string | null;
  activeSubtitleTrackId: string | null;
  enginePreference: VideoEnginePreference;
  capabilities: PlayerCapabilitiesSnapshot;
  error: string | null;
}

export interface LoopRange {
  startMs: number;
  endMs: number;
}

export interface PlayerAdapter {
  getSnapshot(): PlayerSnapshot;
  subscribe(listener: (snapshot: PlayerSnapshot) => void): () => void;
  attachElement(
    element: HTMLVideoElement | null,
    controlRegions?: Element[]
  ): void;
  registerControlRegions(regions: Element[]): void;
  refreshLayout(): void;
  load(
    source: PlayerSource,
    options?: { autoplay?: boolean; startTimeMs?: number }
  ): Promise<void>;
  play(): Promise<void>;
  pause(): void;
  togglePlayPause(): Promise<void>;
  seek(timeMs: number): Promise<void>;
  stepBy(deltaMs: number): Promise<void>;
  setVolume(volume: number): Promise<void>;
  setMuted(muted: boolean): Promise<void>;
  selectAudioTrack(trackId: string | null): Promise<void>;
  selectSubtitleTrack(trackId: string | null): Promise<void>;
  setEnginePreference(engine: VideoEnginePreference): Promise<void>;
  destroy(): Promise<void>;
}

/**
 * Lightweight synchronous platform hint from navigator.userAgent for initial engine list.
 */
export function detectInitialPlatform(): string {
  if (typeof navigator === "undefined") return "linux";
  const ua = navigator.userAgent.toLowerCase();
  if (ua.includes("android")) return "android";
  if (ua.includes("windows")) return "windows";
  if (ua.includes("linux")) return "linux";
  return "web";
}

/**
 * Determine platform-appropriate selectable engines.
 */
export function getAvailableEnginesForPlatform(
  platform: string
): VideoEnginePreference[] {
  const lower = platform.toLowerCase();
  if (lower === "android") {
    return ["auto", "media3", "libvlc"];
  }
  if (lower === "linux") {
    return ["auto", "gstreamer", "mpv"];
  }
  if (lower === "windows") {
    return ["auto", "gstreamer"];
  }
  return ["auto"];
}

/**
 * Fast lookup of all cues active at `timeMs` (`startMs <= timeMs && timeMs < endMs`).
 * Uses binary search to locate the region on sorted subtitle lists while handling
 * overlapping cues accurately.
 */
export function findActiveCuesAtTime(
  cues: readonly SubtitleCue[],
  timeMs: number
): SubtitleCue[] {
  if (cues.length === 0 || !Number.isFinite(timeMs) || timeMs < 0) {
    return [];
  }

  // Binary search for the first cue whose startMs > timeMs
  let lo = 0;
  let hi = cues.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (cues[mid].startMs <= timeMs) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }

  // Scan backwards from `lo - 1` to collect all overlapping active cues
  const active: SubtitleCue[] = [];
  for (let i = lo - 1; i >= 0; i -= 1) {
    const cue = cues[i];
    if (cue.startMs <= timeMs && timeMs < cue.endMs) {
      active.push(cue);
    } else if (cue.endMs <= timeMs && timeMs - cue.startMs > 60_000) {
      // Safe early stop once we are > 60s before current playback time
      break;
    }
  }

  active.reverse();
  return active;
}

/**
 * Find the active cue index at `timeMs`, or the nearest cue index if `timeMs`
 * falls in a silent gap between cues. Returns -1 only when `cues` is empty.
 */
export function findNearestCueIndexAtTime(
  cues: readonly SubtitleCue[],
  timeMs: number
): number {
  if (cues.length === 0) return -1;
  const active = findActiveCuesAtTime(cues, timeMs);
  if (active.length > 0) {
    return cues.findIndex((c) => c.id === active[0].id);
  }

  let bestIdx = 0;
  let bestDist = Number.POSITIVE_INFINITY;
  for (let i = 0; i < cues.length; i += 1) {
    const cue = cues[i];
    const dist =
      timeMs < cue.startMs
        ? cue.startMs - timeMs
        : timeMs >= cue.endMs
          ? timeMs - cue.endMs
          : 0;
    if (dist < bestDist) {
      bestDist = dist;
      bestIdx = i;
    }
  }
  return bestIdx;
}

/**
 * Pure loop-boundary helper: returns true when `timeMs` has reached or passed
 * `loopRange.endMs` (minus a small tolerance window) and should wrap back to `startMs`.
 */
export function shouldWrapLoop(
  timeMs: number,
  loopRange: LoopRange | null,
  toleranceMs = 45
): boolean {
  if (!loopRange) return false;
  if (
    !Number.isFinite(timeMs) ||
    !Number.isFinite(loopRange.startMs) ||
    !Number.isFinite(loopRange.endMs)
  ) {
    return false;
  }
  if (loopRange.endMs <= loopRange.startMs) return false;
  return timeMs >= Math.max(loopRange.startMs, loopRange.endMs - toleranceMs);
}

function clampVolume(v: number): number {
  if (!Number.isFinite(v)) return 1;
  return Math.min(1, Math.max(0, v));
}

function formatTrackLabel(track: MediaTrack, index: number): string {
  const parts: string[] = [];
  if (track.label?.trim()) {
    parts.push(track.label.trim());
  } else {
    parts.push(
      track.kind === "audio" ? `Audio #${index + 1}` : `Subtitle #${index + 1}`
    );
  }
  if (track.language?.trim()) {
    parts.push(`[${track.language.trim()}]`);
  }
  if (track.codec?.trim()) {
    parts.push(`(${track.codec.trim()})`);
  }
  if (track.forced) {
    parts.push("Forced");
  }
  return parts.join(" ");
}

function mapMediaTracks(tracks: readonly MediaTrack[]): {
  audioTracks: MediaTrackItem[];
  subtitleTracks: MediaTrackItem[];
  activeAudioTrackId: string | null;
  activeSubtitleTrackId: string | null;
} {
  const audioTracks: MediaTrackItem[] = [];
  const subtitleTracks: MediaTrackItem[] = [];
  let activeAudioTrackId: string | null = null;
  let activeSubtitleTrackId: string | null = null;

  for (const track of tracks) {
    if (track.kind === "audio") {
      const item: MediaTrackItem = {
        id: track.id,
        kind: "audio",
        label: formatTrackLabel(track, audioTracks.length),
        language: track.language,
        codec: track.codec,
        selected: Boolean(track.selected),
        default: Boolean(track.default),
        forced: Boolean(track.forced),
      };
      audioTracks.push(item);
      if (item.selected && !activeAudioTrackId) {
        activeAudioTrackId = item.id;
      }
    } else if (track.kind === "subtitle") {
      const item: MediaTrackItem = {
        id: track.id,
        kind: "subtitle",
        label: formatTrackLabel(track, subtitleTracks.length),
        language: track.language,
        codec: track.codec,
        selected: Boolean(track.selected),
        default: Boolean(track.default),
        forced: Boolean(track.forced),
      };
      subtitleTracks.push(item);
      if (item.selected && !activeSubtitleTrackId) {
        activeSubtitleTrackId = item.id;
      }
    }
  }

  return {
    audioTracks,
    subtitleTracks,
    activeAudioTrackId,
    activeSubtitleTrackId,
  };
}

function createInitialSnapshot(
  enginePreference: VideoEnginePreference,
  availableEngines: VideoEnginePreference[],
  supportsPlaybackRate: boolean
): PlayerSnapshot {
  return {
    status: "idle",
    source: null,
    currentTimeMs: 0,
    durationMs: 0,
    volume: 1,
    muted: false,
    audioTracks: [],
    subtitleTracks: [],
    activeAudioTrackId: null,
    activeSubtitleTrackId: null,
    enginePreference,
    capabilities: {
      supportsPlaybackRate,
      supportsFrameStepping: false,
      availableEngines,
    },
    error: null,
  };
}

/**
 * Native Tauri v2 playback adapter backed by `@get-air/video-tauri` (`tauri-plugin-video`).
 * Omits `engine` when set to `"auto"` so Android defaults to Media3 and Desktop defaults to GStreamer.
 */
export class TauriVideoPlayerAdapter implements PlayerAdapter {
  private snapshot: PlayerSnapshot;
  private listeners = new Set<(snapshot: PlayerSnapshot) => void>();
  private element: HTMLVideoElement | null = null;
  private controlRegions: Element[] = [];
  private unregisterControls: (() => void) | null = null;
  private client: VideoClient | null = null;
  private controller: VideoController | null = null;
  private controllerUnsubs: Array<() => void> = [];
  private elementCleanup: (() => void) | null = null;
  private sessionToken = 0;
  private readonly createClient: () => VideoClient;

  constructor(options: {
    platform?: string;
    initialEngine?: VideoEnginePreference;
    createClient?: () => VideoClient;
  } = {}) {
    const availableEngines = getAvailableEnginesForPlatform(
      options.platform ?? detectInitialPlatform()
    );
    const initialEngine =
      options.initialEngine && availableEngines.includes(options.initialEngine)
        ? options.initialEngine
        : "auto";
    this.snapshot = createInitialSnapshot(initialEngine, availableEngines, false);
    this.createClient =
      options.createClient ??
      (() =>
        createTauriVideoClient({
          playback: {
            android: { decoderFallback: true },
          },
        }));
  }

  private emit(patch: Partial<PlayerSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const listener of this.listeners) {
      listener(this.snapshot);
    }
  }

  getSnapshot(): PlayerSnapshot {
    return this.snapshot;
  }

  subscribe(listener: (snapshot: PlayerSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  attachElement(
    element: HTMLVideoElement | null,
    controlRegions: Element[] = []
  ): void {
    this.element = element;
    this.controlRegions = controlRegions;
    if (this.controller && controlRegions.length > 0) {
      this.registerControlRegions(controlRegions);
    }
  }

  registerControlRegions(regions: Element[]): void {
    this.controlRegions = regions;
    this.unregisterControls?.();
    this.unregisterControls = null;
    if (this.controller && regions.length > 0) {
      this.unregisterControls = this.controller.registerControls(regions);
    }
  }

  refreshLayout(): void {
    this.controller?.refreshLayout();
  }

  private cleanupControllerListeners(): void {
    for (const unsub of this.controllerUnsubs) {
      unsub();
    }
    this.controllerUnsubs = [];
    this.elementCleanup?.();
    this.elementCleanup = null;
    this.unregisterControls?.();
    this.unregisterControls = null;
  }

  private async detachCurrentController(): Promise<void> {
    this.cleanupControllerListeners();
    const prev = this.controller;
    this.controller = null;
    if (prev) {
      try {
        await prev.destroy();
      } catch {
        // Ignore teardown errors during source switch
      }
    }
  }

  async load(
    source: PlayerSource,
    options: { autoplay?: boolean; startTimeMs?: number } = {}
  ): Promise<void> {
    const token = ++this.sessionToken;
    const prevSource = this.snapshot.source;

    if (!this.element) {
      this.emit({
        source,
        status: "error",
        error: "Video element is not mounted yet.",
      });
      return;
    }

    this.emit({
      source,
      status: "loading",
      currentTimeMs: options.startTimeMs ?? 0,
      durationMs: 0,
      audioTracks: [],
      subtitleTracks: [],
      activeAudioTrackId: null,
      activeSubtitleTrackId: null,
      error: null,
    });

    await this.detachCurrentController();
    if (prevSource?.isObjectUrl && prevSource.uri !== source.uri) {
      revokeVideoObjectUrl(prevSource.uri);
    }

    if (token !== this.sessionToken || !this.element) {
      return;
    }

    try {
      if (!this.client) {
        this.client = this.createClient();
      }

      const engine = this.snapshot.enginePreference;
      const tauriOptions =
        engine === "auto" ? undefined : { engine: engine as NativeVideoBackend };

      const controller = await this.client.attach(this.element, {
        source: {
          uri: source.uri,
          ...(options.startTimeMs && options.startTimeMs > 0
            ? { startPositionSeconds: options.startTimeMs / 1000 }
            : {}),
        },
        backend: "tauri",
        ...(tauriOptions ? { backendOptions: { tauri: tauriOptions } } : {}),
        ...(this.controlRegions.length > 0
          ? { controlRegions: this.controlRegions }
          : {}),
        autoplay: options.autoplay ?? false,
      });

      // Stale attach guard: another load() or destroy() superseded this session
      if (token !== this.sessionToken) {
        await controller.destroy().catch(() => {});
        return;
      }

      this.controller = controller;
      if (this.controlRegions.length > 0) {
        this.unregisterControls = controller.registerControls(
          this.controlRegions
        );
      }

      const mapped = mapMediaTracks(controller.tracks);
      const durationMs =
        typeof controller.media.durationSeconds === "number" &&
        Number.isFinite(controller.media.durationSeconds)
          ? Math.max(0, Math.round(controller.media.durationSeconds * 1000))
          : 0;

      this.emit({
        status: options.autoplay ? "playing" : "ready",
        durationMs,
        ...mapped,
        capabilities: {
          supportsPlaybackRate: Boolean(controller.capabilities.playbackRate),
          supportsFrameStepping: Boolean(
            controller.capabilities.frameAccurateSeeking
          ),
          availableEngines: this.snapshot.capabilities.availableEngines,
        },
      });

      // Subscribe to @get-air/video controller events
      this.controllerUnsubs.push(
        controller.on("timeupdate", (ev) => {
          if (token !== this.sessionToken) return;
          const secs = ev.detail?.currentTime;
          if (typeof secs === "number" && Number.isFinite(secs)) {
            const nextDuration =
              typeof controller.media.durationSeconds === "number" &&
              Number.isFinite(controller.media.durationSeconds)
                ? Math.max(
                    0,
                    Math.round(controller.media.durationSeconds * 1000)
                  )
                : this.snapshot.durationMs;
            this.emit({
              currentTimeMs: Math.max(0, Math.round(secs * 1000)),
              durationMs: nextDuration,
            });
          }
        }),
        controller.on("trackchange", () => {
          if (token !== this.sessionToken) return;
          this.emit(mapMediaTracks(controller.tracks));
        }),
        controller.on("error", (ev) => {
          if (token !== this.sessionToken) return;
          this.emit({
            status: "error",
            error: ev.detail?.message || "Native playback error.",
          });
        })
      );

      // Mirror DOM element playback lifecycle events when emitted by attached <video>
      const videoEl = this.element;
      const onPlay = () => {
        if (token === this.sessionToken) this.emit({ status: "playing" });
      };
      const onPause = () => {
        if (token === this.sessionToken && this.snapshot.status === "playing") {
          this.emit({ status: "paused" });
        }
      };
      const onEnded = () => {
        if (token === this.sessionToken) this.emit({ status: "ended" });
      };
      videoEl.addEventListener("play", onPlay);
      videoEl.addEventListener("pause", onPause);
      videoEl.addEventListener("ended", onEnded);
      this.elementCleanup = () => {
        videoEl.removeEventListener("play", onPlay);
        videoEl.removeEventListener("pause", onPause);
        videoEl.removeEventListener("ended", onEnded);
      };

      // Apply current volume/mute state
      const targetVol = this.snapshot.muted ? 0 : this.snapshot.volume;
      await controller.setVolume(targetVol).catch(() => {});

      if (options.autoplay) {
        await controller.play();
      }
    } catch (err) {
      if (token !== this.sessionToken) return;
      this.emit({
        status: "error",
        error:
          err instanceof Error
            ? err.message
            : "Failed to open video in native player.",
      });
    }
  }

  async play(): Promise<void> {
    if (!this.controller) return;
    try {
      await this.controller.play();
      this.emit({ status: "playing", error: null });
    } catch (err) {
      this.emit({
        status: "error",
        error: err instanceof Error ? err.message : "Failed to start playback.",
      });
    }
  }

  pause(): void {
    if (!this.controller) return;
    this.controller.pause();
    if (this.snapshot.status === "playing") {
      this.emit({ status: "paused" });
    }
  }

  async togglePlayPause(): Promise<void> {
    if (this.snapshot.status === "playing") {
      this.pause();
    } else {
      await this.play();
    }
  }

  async seek(timeMs: number): Promise<void> {
    if (!this.controller) return;
    const clamped =
      this.snapshot.durationMs > 0
        ? Math.min(this.snapshot.durationMs, Math.max(0, timeMs))
        : Math.max(0, timeMs);
    this.emit({ currentTimeMs: Math.round(clamped) });
    await this.controller.seek(clamped / 1000);
  }

  async stepBy(deltaMs: number): Promise<void> {
    await this.seek(this.snapshot.currentTimeMs + deltaMs);
  }

  async setVolume(volume: number): Promise<void> {
    const clamped = clampVolume(volume);
    const muted = clamped === 0 ? true : this.snapshot.muted && clamped === 0;
    this.emit({ volume: clamped, muted });
    if (this.controller) {
      await this.controller.setVolume(muted ? 0 : clamped).catch(() => {});
    }
  }

  async setMuted(muted: boolean): Promise<void> {
    this.emit({ muted });
    if (this.controller) {
      await this.controller
        .setVolume(muted ? 0 : this.snapshot.volume)
        .catch(() => {});
    }
  }

  async selectAudioTrack(trackId: string | null): Promise<void> {
    if (!this.controller) return;
    await this.controller.selectTrack("audio", trackId ?? undefined);
    this.emit({
      ...mapMediaTracks(this.controller.tracks),
      activeAudioTrackId: trackId,
    });
  }

  async selectSubtitleTrack(trackId: string | null): Promise<void> {
    if (!this.controller) return;
    await this.controller.selectTrack("subtitle", trackId ?? undefined);
    this.emit({
      ...mapMediaTracks(this.controller.tracks),
      activeSubtitleTrackId: trackId,
    });
  }

  async setEnginePreference(engine: VideoEnginePreference): Promise<void> {
    const allowed = this.snapshot.capabilities.availableEngines;
    const nextEngine = allowed.includes(engine) ? engine : "auto";
    if (nextEngine === this.snapshot.enginePreference) return;

    const currentSource = this.snapshot.source;
    const resumeTimeMs = this.snapshot.currentTimeMs;
    const wasPlaying = this.snapshot.status === "playing";

    this.emit({ enginePreference: nextEngine });
    if (currentSource) {
      await this.load(currentSource, {
        autoplay: wasPlaying,
        startTimeMs: resumeTimeMs,
      });
    }
  }

  async destroy(): Promise<void> {
    this.sessionToken += 1;
    const prevSource = this.snapshot.source;
    await this.detachCurrentController();
    if (prevSource?.isObjectUrl) {
      revokeVideoObjectUrl(prevSource.uri);
    }
    this.emit({
      status: "idle",
      source: null,
      currentTimeMs: 0,
      durationMs: 0,
      audioTracks: [],
      subtitleTracks: [],
      activeAudioTrackId: null,
      activeSubtitleTrackId: null,
      error: null,
    });
  }
}

/**
 * Clean HTML5 `<video>` fallback implementing the exact `PlayerAdapter` contract
 * for browser preview (`vite dev`) and Vitest unit tests.
 */
export class HtmlVideoPlayerAdapter implements PlayerAdapter {
  private snapshot: PlayerSnapshot;
  private listeners = new Set<(snapshot: PlayerSnapshot) => void>();
  private element: HTMLVideoElement | null = null;
  private detachListeners: (() => void) | null = null;

  constructor(options: { initialEngine?: VideoEnginePreference } = {}) {
    this.snapshot = createInitialSnapshot(
      options.initialEngine ?? "auto",
      ["auto"],
      true
    );
  }

  private emit(patch: Partial<PlayerSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const listener of this.listeners) {
      listener(this.snapshot);
    }
  }

  getSnapshot(): PlayerSnapshot {
    return this.snapshot;
  }

  subscribe(listener: (snapshot: PlayerSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  attachElement(element: HTMLVideoElement | null): void {
    this.detachListeners?.();
    this.detachListeners = null;
    this.element = element;
    if (!element) return;

    const onLoadedMetadata = () => {
      const durationMs =
        Number.isFinite(element.duration) && element.duration > 0
          ? Math.round(element.duration * 1000)
          : 0;
      this.emit({
        status: element.paused ? "ready" : "playing",
        durationMs,
        error: null,
      });
    };
    const onTimeUpdate = () => {
      const currentTimeMs = Number.isFinite(element.currentTime)
        ? Math.max(0, Math.round(element.currentTime * 1000))
        : 0;
      this.emit({ currentTimeMs });
    };
    const onPlay = () => this.emit({ status: "playing", error: null });
    const onPause = () => {
      if (this.snapshot.status === "playing") {
        this.emit({ status: "paused" });
      }
    };
    const onEnded = () => this.emit({ status: "ended" });
    const onError = () =>
      this.emit({
        status: "error",
        error:
          element.error?.message ||
          "Browser preview cannot decode this container/codec (MKV/HEVC requires Tauri native playback).",
      });

    element.addEventListener("loadedmetadata", onLoadedMetadata);
    element.addEventListener("timeupdate", onTimeUpdate);
    element.addEventListener("play", onPlay);
    element.addEventListener("pause", onPause);
    element.addEventListener("ended", onEnded);
    element.addEventListener("error", onError);

    this.detachListeners = () => {
      element.removeEventListener("loadedmetadata", onLoadedMetadata);
      element.removeEventListener("timeupdate", onTimeUpdate);
      element.removeEventListener("play", onPlay);
      element.removeEventListener("pause", onPause);
      element.removeEventListener("ended", onEnded);
      element.removeEventListener("error", onError);
    };
  }

  registerControlRegions(): void {
    // HTML5 <video> shares the browser DOM compositor directly.
  }

  refreshLayout(): void {
    // No native surface bounds to resync in HTML5 preview mode.
  }

  async load(
    source: PlayerSource,
    options: { autoplay?: boolean; startTimeMs?: number } = {}
  ): Promise<void> {
    const prevSource = this.snapshot.source;
    if (prevSource?.isObjectUrl && prevSource.uri !== source.uri) {
      revokeVideoObjectUrl(prevSource.uri);
    }

    this.emit({
      source,
      status: "loading",
      currentTimeMs: options.startTimeMs ?? 0,
      durationMs: 0,
      audioTracks: [],
      subtitleTracks: [],
      activeAudioTrackId: null,
      activeSubtitleTrackId: null,
      error: null,
    });

    if (!this.element) {
      this.emit({ status: "ready" });
      return;
    }

    this.element.src = source.uri;
    this.element.volume = this.snapshot.volume;
    this.element.muted = this.snapshot.muted;
    if (options.startTimeMs && options.startTimeMs > 0) {
      this.element.currentTime = options.startTimeMs / 1000;
    }
    this.element.load();

    if (options.autoplay) {
      await this.play();
    } else {
      this.emit({ status: "ready" });
    }
  }

  async play(): Promise<void> {
    if (!this.element) return;
    try {
      await this.element.play();
      this.emit({ status: "playing", error: null });
    } catch (err) {
      this.emit({
        status: "error",
        error: err instanceof Error ? err.message : "Failed to play video.",
      });
    }
  }

  pause(): void {
    if (!this.element) return;
    this.element.pause();
    if (this.snapshot.status === "playing") {
      this.emit({ status: "paused" });
    }
  }

  async togglePlayPause(): Promise<void> {
    if (this.snapshot.status === "playing") {
      this.pause();
    } else {
      await this.play();
    }
  }

  async seek(timeMs: number): Promise<void> {
    const clamped =
      this.snapshot.durationMs > 0
        ? Math.min(this.snapshot.durationMs, Math.max(0, timeMs))
        : Math.max(0, timeMs);
    this.emit({ currentTimeMs: Math.round(clamped) });
    if (this.element) {
      this.element.currentTime = clamped / 1000;
    }
  }

  async stepBy(deltaMs: number): Promise<void> {
    await this.seek(this.snapshot.currentTimeMs + deltaMs);
  }

  async setVolume(volume: number): Promise<void> {
    const clamped = clampVolume(volume);
    const muted = clamped === 0;
    this.emit({ volume: clamped, muted });
    if (this.element) {
      this.element.volume = clamped;
      this.element.muted = muted;
    }
  }

  async setMuted(muted: boolean): Promise<void> {
    this.emit({ muted });
    if (this.element) {
      this.element.muted = muted;
    }
  }

  async selectAudioTrack(trackId: string | null): Promise<void> {
    this.emit({ activeAudioTrackId: trackId });
  }

  async selectSubtitleTrack(trackId: string | null): Promise<void> {
    this.emit({ activeSubtitleTrackId: trackId });
  }

  async setEnginePreference(engine: VideoEnginePreference): Promise<void> {
    this.emit({
      enginePreference: engine === "auto" ? "auto" : "auto",
    });
  }

  async destroy(): Promise<void> {
    const prevSource = this.snapshot.source;
    this.detachListeners?.();
    this.detachListeners = null;
    if (this.element) {
      this.element.pause();
      this.element.removeAttribute("src");
      this.element.load();
    }
    if (prevSource?.isObjectUrl) {
      revokeVideoObjectUrl(prevSource.uri);
    }
    this.emit({
      status: "idle",
      source: null,
      currentTimeMs: 0,
      durationMs: 0,
      error: null,
    });
  }
}

export function createPlayerAdapter(options: {
  platform?: string;
  initialEngine?: VideoEnginePreference;
  isTauri?: () => boolean;
  createTauriClient?: () => VideoClient;
} = {}): PlayerAdapter {
  const inTauri = options.isTauri ? options.isTauri() : isTauriRuntime();
  if (inTauri) {
    return new TauriVideoPlayerAdapter({
      platform: options.platform,
      initialEngine: options.initialEngine,
      createClient: options.createTauriClient,
    });
  }
  return new HtmlVideoPlayerAdapter({ initialEngine: options.initialEngine });
}
