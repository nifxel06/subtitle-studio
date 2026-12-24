import { invoke } from "@tauri-apps/api/core";

export interface AppRuntimeInfo {
  appVersion: string;
  platform: string;
  arch: string;
  mode: string;
}

const BROWSER_PREVIEW_RUNTIME: AppRuntimeInfo = {
  appVersion: "0.1.0",
  platform: "web-preview",
  arch: "browser",
  mode: "browser-preview",
};

/**
 * Detect whether the frontend is executing inside a Tauri v2 WebView runtime.
 */
export function isTauriRuntime(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  const tauriWindow = window as Window & {
    __TAURI_INTERNALS__?: unknown;
    __TAURI__?: unknown;
  };
  return Boolean(tauriWindow.__TAURI_INTERNALS__ || tauriWindow.__TAURI__);
}

/**
 * Query basic runtime health/metadata from the Rust shell over Tauri IPC,
 * falling back cleanly to browser preview metadata during plain `vite dev`.
 */
export async function getAppRuntimeInfo(): Promise<{
  info: AppRuntimeInfo;
  isTauri: boolean;
  ipcError?: string;
}> {
  if (!isTauriRuntime()) {
    return { info: BROWSER_PREVIEW_RUNTIME, isTauri: false };
  }

  try {
    const info = await invoke<AppRuntimeInfo>("get_app_runtime_info");
    return { info, isTauri: true };
  } catch (err) {
    return {
      info: BROWSER_PREVIEW_RUNTIME,
      isTauri: true,
      ipcError: err instanceof Error ? err.message : "IPC call failed",
    };
  }
}
