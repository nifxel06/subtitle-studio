import { describe, expect, it, vi } from "vitest";
import {
  WakeLockController,
  applySafeAreaCssVars,
  exitNativeApp,
  getDisplayCapabilities,
  getNativeSafeAreaInsets,
  getNativeScreenBrightness,
  pickNativeVideoDocument,
  resolveAndroidBackAction,
  resolveNativeDisplayName,
  setNativeFullscreen,
  setNativeScreenBrightness,
  setNativeStatusBarStyle,
  setOrientationLock,
  type DisplayControlTransport,
  type DocumentVisibilityLike,
  type WakeLockSentinelLike,
  type WebWakeLockApiLike,
} from "./displayControl";

function createMockTransport(
  isTauri: boolean,
  invokeImpl?: (command: string, args?: Record<string, unknown>) => Promise<unknown>
): DisplayControlTransport & {
  invokeMock: ReturnType<typeof vi.fn>;
} {
  const invokeMock = vi.fn(
    invokeImpl ?? (async () => ({ applied: false, active: false }))
  );
  return {
    isTauri: () => isTauri,
    invoke: <T,>(command: string, args?: Record<string, unknown>) =>
      invokeMock(command, args) as Promise<T>,
    invokeMock,
  };
}

function createMockVisibilityDoc(initialState = "visible") {
  let state = initialState;
  const listeners = new Set<() => void>();
  const doc: DocumentVisibilityLike & {
    setVisibility: (next: string) => void;
    listenerCount: () => number;
  } = {
    get visibilityState() {
      return state;
    },
    addEventListener(_type, listener) {
      listeners.add(listener);
    },
    removeEventListener(_type, listener) {
      listeners.delete(listener);
    },
    setVisibility(next: string) {
      state = next;
      for (const listener of listeners) listener();
    },
    listenerCount: () => listeners.size,
  };
  return doc;
}

describe("displayControl bridge", () => {
  it("queries native display capabilities when inside Tauri", async () => {
    const transport = createMockTransport(true, async (cmd) => {
      expect(cmd).toBe("plugin:display-control|get_display_capabilities");
      return {
        supportsFullscreen: true,
        supportsKeepScreenOn: true,
        supportsOrientationLock: true,
        platform: "android",
      };
    });

    const caps = await getDisplayCapabilities(transport);
    expect(caps).toEqual({
      supportsFullscreen: true,
      supportsKeepScreenOn: true,
      supportsOrientationLock: true,
      platform: "android",
    });
  });

  it("falls back cleanly to browser capabilities when not in Tauri", async () => {
    const transport = createMockTransport(false);
    const caps = await getDisplayCapabilities(transport);
    expect(caps.platform).toBe("browser");
    expect(caps.supportsOrientationLock).toBe(false);
    expect(transport.invokeMock).not.toHaveBeenCalled();
  });

  it("invokes native fullscreen and orientation lock commands in Tauri", async () => {
    const transport = createMockTransport(true, async (cmd, args) => {
      if (cmd === "plugin:display-control|set_fullscreen") {
        return { applied: true, active: Boolean(args?.enabled) };
      }
      if (cmd === "plugin:display-control|set_orientation") {
        return { applied: true, active: args?.mode !== "auto" };
      }
      return { applied: false, active: false };
    });

    const fsOn = await setNativeFullscreen(true, transport);
    expect(fsOn).toEqual({ applied: true, active: true });
    expect(transport.invokeMock).toHaveBeenCalledWith(
      "plugin:display-control|set_fullscreen",
      { enabled: true }
    );

    const rot = await setOrientationLock("landscape", transport);
    expect(rot).toEqual({ applied: true, active: true });
    expect(transport.invokeMock).toHaveBeenCalledWith(
      "plugin:display-control|set_orientation",
      { mode: "landscape" }
    );
  });

  it("treats setOrientationLock as safe no-op in browser preview", async () => {
    const transport = createMockTransport(false);
    const res = await setOrientationLock("landscape", transport);
    expect(res).toEqual({ applied: false, active: false });
    expect(transport.invokeMock).not.toHaveBeenCalled();
  });

  it("holds and releases native keep-screen-on on Android without calling Web Wake Lock", async () => {
    const transport = createMockTransport(true, async (cmd, args) => {
      if (cmd === "plugin:display-control|set_keep_screen_on") {
        return { applied: true, active: Boolean(args?.enabled) };
      }
      return { applied: false, active: false };
    });

    const webRequest = vi.fn();
    const webWakeLock: WebWakeLockApiLike = { request: webRequest };
    const doc = createMockVisibilityDoc();

    const controller = new WakeLockController({
      transport,
      webWakeLock,
      documentRef: doc,
    });

    await controller.setActive(true);
    expect(controller.isHoldingWakeLock()).toBe(true);
    expect(transport.invokeMock).toHaveBeenCalledWith(
      "plugin:display-control|set_keep_screen_on",
      { enabled: true }
    );
    expect(webRequest).not.toHaveBeenCalled();

    await controller.setActive(false);
    expect(controller.isHoldingWakeLock()).toBe(false);
    expect(transport.invokeMock).toHaveBeenCalledWith(
      "plugin:display-control|set_keep_screen_on",
      { enabled: false }
    );
  });

  it("falls back to Web Screen Wake Lock on desktop/browser and re-acquires on visibilitychange", async () => {
    const transport = createMockTransport(true, async () => ({
      applied: false,
      active: false,
    }));

    const releaseListeners: Array<() => void> = [];
    const releaseMock = vi.fn(async () => {});
    const requestMock = vi.fn(async (): Promise<WakeLockSentinelLike> => ({
      release: releaseMock,
      addEventListener: (_type, listener) => {
        releaseListeners.push(listener);
      },
    }));

    const doc = createMockVisibilityDoc("visible");
    const controller = new WakeLockController({
      transport,
      webWakeLock: { request: requestMock },
      documentRef: doc,
    });

    await controller.setActive(true);
    expect(requestMock).toHaveBeenCalledTimes(1);
    expect(controller.isHoldingWakeLock()).toBe(true);
    expect(doc.listenerCount()).toBe(1);

    // Simulate OS/tab hiding releasing the sentinel automatically
    releaseListeners[0]?.();
    expect(controller.isHoldingWakeLock()).toBe(false);

    // Returning to visible while playback is still active re-acquires cleanly
    doc.setVisibility("visible");
    await Promise.resolve();
    expect(requestMock).toHaveBeenCalledTimes(2);
    expect(controller.isHoldingWakeLock()).toBe(true);

    // Pausing releases sentinel and detaches visibility listener
    await controller.setActive(false);
    expect(releaseMock).toHaveBeenCalledTimes(1);
    expect(controller.isHoldingWakeLock()).toBe(false);
    expect(doc.listenerCount()).toBe(0);
  });

  it("releases a late-resolving Web Wake Lock sentinel if deactivated mid-request", async () => {
    const transport = createMockTransport(false);
    let resolveRequest!: (sentinel: WakeLockSentinelLike) => void;
    const lateRelease = vi.fn(async () => {});

    const webWakeLock: WebWakeLockApiLike = {
      request: () =>
        new Promise<WakeLockSentinelLike>((resolve) => {
          resolveRequest = resolve;
        }),
    };

    const controller = new WakeLockController({
      transport,
      webWakeLock,
      documentRef: createMockVisibilityDoc("visible"),
    });

    const activatePromise = controller.setActive(true);
    await controller.setActive(false);

    resolveRequest({ release: lateRelease });
    await activatePromise;

    expect(lateRelease).toHaveBeenCalledTimes(1);
    expect(controller.isHoldingWakeLock()).toBe(false);
  });

  it("queries and sanitizes native safe-area insets in Tauri and returns zeros in browser preview", async () => {
    const tauriTransport = createMockTransport(true, async (cmd) => {
      expect(cmd).toBe("plugin:display-control|get_safe_area_insets");
      return { top: 28.4, bottom: 16.1, left: -5, right: Number.NaN };
    });

    const nativeInsets = await getNativeSafeAreaInsets(tauriTransport);
    expect(nativeInsets).toEqual({ top: 29, bottom: 17, left: 0, right: 0 });

    const browserTransport = createMockTransport(false);
    const browserInsets = await getNativeSafeAreaInsets(browserTransport);
    expect(browserInsets).toEqual({ top: 0, bottom: 0, left: 0, right: 0 });
    expect(browserTransport.invokeMock).not.toHaveBeenCalled();
  });

  it("writes --native-safe-* CSS variables cleanly via applySafeAreaCssVars", () => {
    const props = new Map<string, string>();
    const fakeRoot = {
      style: {
        setProperty: (k: string, v: string) => {
          props.set(k, v);
        },
      },
    };

    applySafeAreaCssVars({ top: 32, bottom: 20, left: 0, right: 12 }, fakeRoot);

    expect(props.get("--native-safe-top")).toBe("32px");
    expect(props.get("--native-safe-bottom")).toBe("20px");
    expect(props.get("--native-safe-left")).toBe("0px");
    expect(props.get("--native-safe-right")).toBe("12px");
  });

  it("resolves Android Back actions with fullscreen exit before app exit confirmation", () => {
    expect(
      resolveAndroidBackAction({
        exitConfirmOpen: true,
        hasOpenModal: true,
        hasOpenPopover: true,
        isFullscreen: true,
      })
    ).toBe("close-exit-confirm");

    expect(
      resolveAndroidBackAction({
        exitConfirmOpen: false,
        hasOpenModal: true,
        hasOpenPopover: true,
        isFullscreen: true,
      })
    ).toBe("close-modal");

    expect(
      resolveAndroidBackAction({
        exitConfirmOpen: false,
        hasOpenModal: false,
        hasOpenPopover: true,
        isFullscreen: true,
      })
    ).toBe("close-popover");

    expect(
      resolveAndroidBackAction({
        exitConfirmOpen: false,
        hasOpenModal: false,
        hasOpenPopover: false,
        isFullscreen: true,
      })
    ).toBe("exit-fullscreen");

    expect(
      resolveAndroidBackAction({
        exitConfirmOpen: false,
        hasOpenModal: false,
        hasOpenPopover: false,
        isFullscreen: false,
      })
    ).toBe("prompt-exit");
  });

  it("invokes plugin exit_app in Tauri and acts as no-op in browser preview", async () => {
    const tauriTransport = createMockTransport(true, async (cmd) => {
      expect(cmd).toBe("plugin:display-control|exit_app");
      return { applied: true, active: false };
    });

    const nativeRes = await exitNativeApp(tauriTransport);
    expect(nativeRes).toEqual({ applied: true, active: false });
    expect(tauriTransport.invokeMock).toHaveBeenCalledWith(
      "plugin:display-control|exit_app",
      undefined
    );

    const browserTransport = createMockTransport(false);
    const browserRes = await exitNativeApp(browserTransport);
    expect(browserRes).toEqual({ applied: false, active: false });
    expect(browserTransport.invokeMock).not.toHaveBeenCalled();
  });

  it("resolves Android content:// display names in Tauri and returns null in browser preview", async () => {
    const uri = "content://media/picker/0/com.android.providers.media.photopicker/media/1000077770";
    const tauriTransport = createMockTransport(true, async (cmd, args) => {
      expect(cmd).toBe("plugin:display-control|resolve_display_name");
      expect(args).toEqual({ uri });
      return { name: "I Became a Legend - S01E01.mkv" };
    });

    const resolved = await resolveNativeDisplayName(uri, tauriTransport);
    expect(resolved).toBe("I Became a Legend - S01E01.mkv");

    const browserTransport = createMockTransport(false);
    const browserResolved = await resolveNativeDisplayName(uri, browserTransport);
    expect(browserResolved).toBeNull();
    expect(browserTransport.invokeMock).not.toHaveBeenCalled();
  });

  it("updates native status bar icon style for light/dark themes in Tauri and acts as no-op in browser preview", async () => {
    const tauriTransport = createMockTransport(true, async (cmd, args) => {
      expect(cmd).toBe("plugin:display-control|set_status_bar_style");
      return { applied: true, active: Boolean(args?.light) };
    });

    const lightRes = await setNativeStatusBarStyle(true, tauriTransport);
    expect(lightRes).toEqual({ applied: true, active: true });
    expect(tauriTransport.invokeMock).toHaveBeenCalledWith(
      "plugin:display-control|set_status_bar_style",
      { light: true }
    );

    const browserTransport = createMockTransport(false);
    const browserRes = await setNativeStatusBarStyle(false, browserTransport);
    expect(browserRes).toEqual({ applied: false, active: false });
    expect(browserTransport.invokeMock).not.toHaveBeenCalled();
  });

  it("gets and sets native screen brightness with clamping in Tauri and falls back cleanly in browser preview", async () => {
    const tauriTransport = createMockTransport(true, async (cmd, args) => {
      if (cmd === "plugin:display-control|get_screen_brightness") {
        return { applied: true, brightness: 0.72 };
      }
      if (cmd === "plugin:display-control|set_screen_brightness") {
        return { applied: true, brightness: Number(args?.brightness ?? 1) };
      }
      return { applied: false, brightness: 1 };
    });

    const initial = await getNativeScreenBrightness(tauriTransport);
    expect(initial).toEqual({ applied: true, brightness: 0.72 });

    const dimmed = await setNativeScreenBrightness(0.01, tauriTransport);
    expect(dimmed).toEqual({ applied: true, brightness: 0.05 });
    expect(tauriTransport.invokeMock).toHaveBeenCalledWith(
      "plugin:display-control|set_screen_brightness",
      { brightness: 0.05 }
    );

    const browserTransport = createMockTransport(false);
    expect(await getNativeScreenBrightness(browserTransport)).toEqual({
      applied: false,
      brightness: 1,
    });
    expect(await setNativeScreenBrightness(1.4, browserTransport)).toEqual({
      applied: false,
      brightness: 1,
    });
    expect(browserTransport.invokeMock).not.toHaveBeenCalled();
  });

  it("picks Android SAF video documents with real filenames in Tauri and returns unsupported in browser preview", async () => {
    const uri =
      "content://com.android.externalstorage.documents/document/primary%3ADownload%2FMy%20Show%20-%20S01E01.mkv";
    const tauriTransport = createMockTransport(true, async (cmd) => {
      expect(cmd).toBe("plugin:display-control|pick_video_document");
      return {
        supported: true,
        cancelled: false,
        uri,
        name: "My Show - S01E01.mkv",
      };
    });

    const picked = await pickNativeVideoDocument(tauriTransport);
    expect(picked).toEqual({
      supported: true,
      cancelled: false,
      uri,
      name: "My Show - S01E01.mkv",
    });

    const browserTransport = createMockTransport(false);
    expect(await pickNativeVideoDocument(browserTransport)).toEqual({
      supported: false,
      cancelled: false,
      uri: null,
      name: null,
    });
    expect(browserTransport.invokeMock).not.toHaveBeenCalled();
  });
});
