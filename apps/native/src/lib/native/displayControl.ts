import { invoke } from "@tauri-apps/api/core";
import { isTauriRuntime } from "../tauriRuntime";

export type OrientationMode = "auto" | "landscape" | "portrait";

export interface DisplayCapabilities {
  supportsFullscreen: boolean;
  supportsKeepScreenOn: boolean;
  supportsOrientationLock: boolean;
  platform: string;
}

export interface DisplayActionResult {
  applied: boolean;
  active: boolean;
}

export interface SafeAreaInsets {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export const ZERO_SAFE_AREA_INSETS: SafeAreaInsets = {
  top: 0,
  bottom: 0,
  left: 0,
  right: 0,
};

export interface CssStyleTarget {
  style: {
    setProperty: (property: string, value: string) => void;
  };
}

export interface DisplayControlTransport {
  invoke: <T>(command: string, args?: Record<string, unknown>) => Promise<T>;
  isTauri: () => boolean;
}

export interface WakeLockSentinelLike {
  released?: boolean;
  release: () => Promise<void>;
  addEventListener?: (type: "release", listener: () => void) => void;
  removeEventListener?: (type: "release", listener: () => void) => void;
}

export interface WebWakeLockApiLike {
  request: (type: "screen") => Promise<WakeLockSentinelLike>;
}

export interface DocumentVisibilityLike {
  visibilityState: string;
  addEventListener: (type: "visibilitychange", listener: () => void) => void;
  removeEventListener: (type: "visibilitychange", listener: () => void) => void;
}

const DEFAULT_TRANSPORT: DisplayControlTransport = {
  invoke: <T>(command: string, args?: Record<string, unknown>) =>
    invoke<T>(command, args),
  isTauri: () => isTauriRuntime(),
};

function getBrowserWebWakeLockApi(): WebWakeLockApiLike | null {
  if (typeof navigator === "undefined") return null;
  const nav = navigator as Navigator & { wakeLock?: WebWakeLockApiLike };
  if (nav.wakeLock && typeof nav.wakeLock.request === "function") {
    return nav.wakeLock;
  }
  return null;
}

export function getBrowserFallbackCapabilities(): DisplayCapabilities {
  const supportsFullscreen =
    typeof document !== "undefined" && Boolean(document.fullscreenEnabled);
  const supportsKeepScreenOn = Boolean(getBrowserWebWakeLockApi());
  return {
    supportsFullscreen,
    supportsKeepScreenOn,
    supportsOrientationLock: false,
    platform: "browser",
  };
}

export async function getDisplayCapabilities(
  transport: DisplayControlTransport = DEFAULT_TRANSPORT
): Promise<DisplayCapabilities> {
  if (!transport.isTauri()) {
    return getBrowserFallbackCapabilities();
  }

  try {
    const caps = await transport.invoke<DisplayCapabilities>(
      "plugin:display-control|get_display_capabilities"
    );
    if (caps && typeof caps === "object") {
      return {
        supportsFullscreen: Boolean(caps.supportsFullscreen),
        supportsKeepScreenOn: Boolean(caps.supportsKeepScreenOn),
        supportsOrientationLock: Boolean(caps.supportsOrientationLock),
        platform: typeof caps.platform === "string" ? caps.platform : "native",
      };
    }
  } catch {
    // Fall back gracefully if native plugin is unavailable
  }

  return {
    supportsFullscreen: true,
    supportsKeepScreenOn: Boolean(getBrowserWebWakeLockApi()),
    supportsOrientationLock: false,
    platform: "native",
  };
}

export async function setNativeFullscreen(
  enabled: boolean,
  transport: DisplayControlTransport = DEFAULT_TRANSPORT
): Promise<DisplayActionResult> {
  if (transport.isTauri()) {
    try {
      const res = await transport.invoke<DisplayActionResult>(
        "plugin:display-control|set_fullscreen",
        { enabled }
      );
      if (res && typeof res === "object") {
        return {
          applied: Boolean(res.applied),
          active: Boolean(res.active),
        };
      }
      return { applied: true, active: enabled };
    } catch {
      return { applied: false, active: false };
    }
  }

  if (typeof document === "undefined") {
    return { applied: false, active: false };
  }

  try {
    if (enabled) {
      if (
        !document.fullscreenElement &&
        typeof document.documentElement?.requestFullscreen === "function"
      ) {
        await document.documentElement.requestFullscreen();
      }
      return {
        applied: true,
        active: Boolean(document.fullscreenElement ?? true),
      };
    }

    if (
      document.fullscreenElement &&
      typeof document.exitFullscreen === "function"
    ) {
      await document.exitFullscreen();
    }
    return {
      applied: true,
      active: Boolean(document.fullscreenElement),
    };
  } catch {
    return {
      applied: false,
      active: Boolean(document.fullscreenElement),
    };
  }
}

export async function setNativeKeepScreenOn(
  enabled: boolean,
  transport: DisplayControlTransport = DEFAULT_TRANSPORT
): Promise<DisplayActionResult> {
  if (!transport.isTauri()) {
    return { applied: false, active: false };
  }

  try {
    const res = await transport.invoke<DisplayActionResult>(
      "plugin:display-control|set_keep_screen_on",
      { enabled }
    );
    if (res && typeof res === "object") {
      return {
        applied: Boolean(res.applied),
        active: Boolean(res.active),
      };
    }
  } catch {
    // Ignore native wake-lock errors so playback continues uninterrupted
  }

  return { applied: false, active: false };
}

export async function setOrientationLock(
  mode: OrientationMode,
  transport: DisplayControlTransport = DEFAULT_TRANSPORT
): Promise<DisplayActionResult> {
  if (!transport.isTauri()) {
    return { applied: false, active: false };
  }

  try {
    const res = await transport.invoke<DisplayActionResult>(
      "plugin:display-control|set_orientation",
      { mode }
    );
    if (res && typeof res === "object") {
      return {
        applied: Boolean(res.applied),
        active: Boolean(res.active),
      };
    }
  } catch {
    // Ignore orientation lock failures gracefully
  }

  return { applied: false, active: false };
}

function sanitizeInsetValue(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    return 0;
  }
  return Math.ceil(value);
}

export async function getNativeSafeAreaInsets(
  transport: DisplayControlTransport = DEFAULT_TRANSPORT
): Promise<SafeAreaInsets> {
  if (!transport.isTauri()) {
    return { ...ZERO_SAFE_AREA_INSETS };
  }

  try {
    const res = await transport.invoke<Partial<SafeAreaInsets>>(
      "plugin:display-control|get_safe_area_insets"
    );
    if (res && typeof res === "object") {
      return {
        top: sanitizeInsetValue(res.top),
        bottom: sanitizeInsetValue(res.bottom),
        left: sanitizeInsetValue(res.left),
        right: sanitizeInsetValue(res.right),
      };
    }
  } catch {
    // Fall back cleanly to zero insets if command is unavailable
  }

  return { ...ZERO_SAFE_AREA_INSETS };
}

export function applySafeAreaCssVars(
  insets: SafeAreaInsets,
  target?: CssStyleTarget | null
): void {
  const root =
    target !== undefined
      ? target
      : typeof document !== "undefined"
        ? document.documentElement
        : null;
  if (!root) return;

  root.style.setProperty("--native-safe-top", `${sanitizeInsetValue(insets.top)}px`);
  root.style.setProperty(
    "--native-safe-bottom",
    `${sanitizeInsetValue(insets.bottom)}px`
  );
  root.style.setProperty("--native-safe-left", `${sanitizeInsetValue(insets.left)}px`);
  root.style.setProperty(
    "--native-safe-right",
    `${sanitizeInsetValue(insets.right)}px`
  );
}

export const ANDROID_BACK_EVENT = "subtitle-studio:android-back";

export interface AndroidBackState {
  hasOpenPopover: boolean;
  hasOpenModal: boolean;
  exitConfirmOpen: boolean;
  isFullscreen: boolean;
}

export type AndroidBackAction =
  | "close-exit-confirm"
  | "close-modal"
  | "close-popover"
  | "exit-fullscreen"
  | "prompt-exit";

/**
 * Pure Android hardware/gesture Back priority resolver:
 * 1. Dismiss an already-open Exit confirmation dialog
 * 2. Dismiss any open modal (MKV Tracks, Export, Glossary, Stream URL)
 * 3. Dismiss any open dropdown popover (Open ▾, More ⋯)
 * 4. Exit fullscreen back to normal window (never quit from fullscreen!)
 * 5. Otherwise open the double-check "Exit Subtitle Studio?" confirmation
 */
export function resolveAndroidBackAction(
  state: AndroidBackState
): AndroidBackAction {
  if (state.exitConfirmOpen) return "close-exit-confirm";
  if (state.hasOpenModal) return "close-modal";
  if (state.hasOpenPopover) return "close-popover";
  if (state.isFullscreen) return "exit-fullscreen";
  return "prompt-exit";
}

export async function exitNativeApp(
  transport: DisplayControlTransport = DEFAULT_TRANSPORT
): Promise<DisplayActionResult> {
  if (!transport.isTauri()) {
    return { applied: false, active: false };
  }

  try {
    const res = await transport.invoke<DisplayActionResult>(
      "plugin:display-control|exit_app"
    );
    if (res && typeof res === "object") {
      return {
        applied: Boolean(res.applied),
        active: Boolean(res.active),
      };
    }
    return { applied: true, active: false };
  } catch {
    return { applied: false, active: false };
  }
}

export async function resolveNativeDisplayName(
  uri: string,
  transport: DisplayControlTransport = DEFAULT_TRANSPORT
): Promise<string | null> {
  const trimmed = uri.trim();
  if (!trimmed || !transport.isTauri()) {
    return null;
  }

  try {
    const res = await transport.invoke<{ name?: string | null }>(
      "plugin:display-control|resolve_display_name",
      { uri: trimmed }
    );
    const resolved = typeof res?.name === "string" ? res.name.trim() : "";
    return resolved.length > 0 ? resolved : null;
  } catch {
    return null;
  }
}

export async function setNativeStatusBarStyle(
  light: boolean,
  transport: DisplayControlTransport = DEFAULT_TRANSPORT
): Promise<DisplayActionResult> {
  if (!transport.isTauri()) {
    return { applied: false, active: false };
  }

  try {
    const res = await transport.invoke<DisplayActionResult>(
      "plugin:display-control|set_status_bar_style",
      { light }
    );
    if (res && typeof res === "object") {
      return {
        applied: Boolean(res.applied),
        active: Boolean(res.active),
      };
    }
    return { applied: true, active: light };
  } catch {
    return { applied: false, active: false };
  }
}

export interface ScreenBrightnessResult {
  applied: boolean;
  brightness: number;
}

function clampBrightness(value: unknown, fallback = 1): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(0.05, Math.min(1, Math.round(value * 100) / 100));
}

export async function getNativeScreenBrightness(
  transport: DisplayControlTransport = DEFAULT_TRANSPORT
): Promise<ScreenBrightnessResult> {
  if (!transport.isTauri()) {
    return { applied: false, brightness: 1 };
  }

  try {
    const res = await transport.invoke<Partial<ScreenBrightnessResult>>(
      "plugin:display-control|get_screen_brightness"
    );
    if (res && typeof res === "object") {
      return {
        applied: Boolean(res.applied),
        brightness: clampBrightness(res.brightness, 1),
      };
    }
  } catch {
    // Fall back cleanly when native brightness command is unavailable
  }

  return { applied: false, brightness: 1 };
}

export async function setNativeScreenBrightness(
  brightness: number,
  transport: DisplayControlTransport = DEFAULT_TRANSPORT
): Promise<ScreenBrightnessResult> {
  const clamped = clampBrightness(brightness, 1);
  if (!transport.isTauri()) {
    return { applied: false, brightness: clamped };
  }

  try {
    const res = await transport.invoke<Partial<ScreenBrightnessResult>>(
      "plugin:display-control|set_screen_brightness",
      { brightness: clamped }
    );
    if (res && typeof res === "object") {
      return {
        applied: Boolean(res.applied),
        brightness: clampBrightness(res.brightness, clamped),
      };
    }
    return { applied: true, brightness: clamped };
  } catch {
    return { applied: false, brightness: clamped };
  }
}

export interface PickVideoDocumentResult {
  supported: boolean;
  cancelled: boolean;
  uri: string | null;
  name: string | null;
}

export async function pickNativeVideoDocument(
  transport: DisplayControlTransport = DEFAULT_TRANSPORT
): Promise<PickVideoDocumentResult> {
  if (!transport.isTauri()) {
    return { supported: false, cancelled: false, uri: null, name: null };
  }

  try {
    const res = await transport.invoke<Partial<PickVideoDocumentResult>>(
      "plugin:display-control|pick_video_document"
    );
    if (res && typeof res === "object") {
      const uri =
        typeof res.uri === "string" && res.uri.trim() ? res.uri.trim() : null;
      const name =
        typeof res.name === "string" && res.name.trim()
          ? res.name.trim()
          : null;
      return {
        supported: Boolean(res.supported),
        cancelled: Boolean(res.cancelled),
        uri,
        name,
      };
    }
  } catch {
    // Fall back cleanly to @tauri-apps/plugin-dialog if unavailable
  }

  return { supported: false, cancelled: false, uri: null, name: null };
}

export interface WakeLockControllerOptions {
  transport?: DisplayControlTransport;
  webWakeLock?: WebWakeLockApiLike | null;
  documentRef?: DocumentVisibilityLike | null;
  supportsNativeKeepScreenOn?: boolean;
}

/**
 * Coordinates native Android FLAG_KEEP_SCREEN_ON with Web Screen Wake Lock fallback
 * on desktop WebViews / browser preview, automatically re-acquiring on visibility
 * restore and releasing cleanly on pause, end, error, or unmount.
 */
export class WakeLockController {
  private readonly transport: DisplayControlTransport;
  private readonly webWakeLock: WebWakeLockApiLike | null;
  private readonly documentRef: DocumentVisibilityLike | null;

  private supportsNative: boolean | null;
  private desiredActive = false;
  private nativeHeld = false;
  private webSentinel: WakeLockSentinelLike | null = null;
  private listeningVisibility = false;
  private destroyed = false;
  private opSeq = 0;

  private readonly onVisibilityChange = () => {
    if (
      this.destroyed ||
      !this.desiredActive ||
      this.nativeHeld ||
      this.webSentinel
    ) {
      return;
    }
    if (this.documentRef?.visibilityState === "visible") {
      void this.acquireWebLock(this.opSeq);
    }
  };

  constructor(options: WakeLockControllerOptions = {}) {
    this.transport = options.transport ?? DEFAULT_TRANSPORT;
    this.webWakeLock =
      options.webWakeLock !== undefined
        ? options.webWakeLock
        : getBrowserWebWakeLockApi();
    this.documentRef =
      options.documentRef !== undefined
        ? options.documentRef
        : typeof document !== "undefined"
          ? document
          : null;
    this.supportsNative =
      options.supportsNativeKeepScreenOn !== undefined
        ? options.supportsNativeKeepScreenOn
        : null;
  }

  isDesiredActive(): boolean {
    return this.desiredActive;
  }

  isHoldingWakeLock(): boolean {
    return this.nativeHeld || this.webSentinel !== null;
  }

  setSupportsNativeKeepScreenOn(supported: boolean): void {
    this.supportsNative = supported;
  }

  async setActive(active: boolean): Promise<void> {
    if (this.destroyed && active) return;

    const seq = ++this.opSeq;
    this.desiredActive = active;

    if (!active) {
      this.detachVisibilityListener();
      await this.releaseAll();
      return;
    }

    // 1. Prefer native keep-screen-on when running on Android / supported native host
    if (this.transport.isTauri() && this.supportsNative !== false) {
      const nativeRes = await setNativeKeepScreenOn(true, this.transport);
      if (this.destroyed || seq !== this.opSeq || !this.desiredActive) {
        if (nativeRes.applied && nativeRes.active) {
          await setNativeKeepScreenOn(false, this.transport);
        }
        return;
      }
      if (nativeRes.applied) {
        this.supportsNative = true;
        this.nativeHeld = nativeRes.active;
        if (this.nativeHeld) {
          return;
        }
      } else {
        this.supportsNative = false;
      }
    }

    // 2. Complement / fall back to Web Screen Wake Lock API (desktop WebView / browser)
    this.attachVisibilityListener();
    await this.acquireWebLock(seq);
  }

  async destroy(): Promise<void> {
    this.destroyed = true;
    this.opSeq += 1;
    this.desiredActive = false;
    this.detachVisibilityListener();
    await this.releaseAll();
  }

  private async acquireWebLock(seq: number): Promise<void> {
    if (!this.webWakeLock || this.webSentinel) return;
    try {
      const sentinel = await this.webWakeLock.request("screen");
      if (this.destroyed || seq !== this.opSeq || !this.desiredActive) {
        await this.safeReleaseSentinel(sentinel);
        return;
      }
      this.webSentinel = sentinel;
      sentinel.addEventListener?.("release", () => {
        if (this.webSentinel === sentinel) {
          this.webSentinel = null;
        }
      });
    } catch {
      // Browser/WebView may deny wake lock if hidden or unsupported; ignore cleanly
    }
  }

  private async releaseAll(): Promise<void> {
    const sentinel = this.webSentinel;
    this.webSentinel = null;
    if (sentinel) {
      await this.safeReleaseSentinel(sentinel);
    }

    if (this.nativeHeld) {
      this.nativeHeld = false;
      await setNativeKeepScreenOn(false, this.transport);
    }
  }

  private async safeReleaseSentinel(
    sentinel: WakeLockSentinelLike
  ): Promise<void> {
    try {
      await sentinel.release();
    } catch {
      // Ignore already-released sentinel errors
    }
  }

  private attachVisibilityListener(): void {
    if (this.listeningVisibility || !this.documentRef) return;
    this.documentRef.addEventListener("visibilitychange", this.onVisibilityChange);
    this.listeningVisibility = true;
  }

  private detachVisibilityListener(): void {
    if (!this.listeningVisibility || !this.documentRef) return;
    this.documentRef.removeEventListener(
      "visibilitychange",
      this.onVisibilityChange
    );
    this.listeningVisibility = false;
  }
}
