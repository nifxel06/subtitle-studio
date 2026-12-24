export const PWA_INSTALL_DISMISSED_KEY = "subtitle-studio-install-dismissed";

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms?: string[];
  prompt: () => Promise<void>;
  readonly userChoice: Promise<{
    outcome: "accepted" | "dismissed";
    platform: string;
  }>;
}

export interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

export interface DisplayModeEnv {
  matchMedia?: (query: string) => { matches: boolean };
  navigatorStandalone?: boolean;
}

export function isStandaloneDisplayMode(env?: DisplayModeEnv): boolean {
  try {
    if (env) {
      if (env.navigatorStandalone === true) return true;
      if (env.matchMedia?.("(display-mode: standalone)")?.matches) return true;
      return false;
    }
    if (typeof window === "undefined") return false;
    const nav = window.navigator as Navigator & { standalone?: boolean };
    if (nav?.standalone === true) return true;
    if (
      typeof window.matchMedia === "function" &&
      window.matchMedia("(display-mode: standalone)").matches
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function isInstallPromptDismissed(storage?: StorageLike | null): boolean {
  try {
    const store =
      storage !== undefined
        ? storage
        : typeof window !== "undefined"
          ? window.sessionStorage
          : null;
    if (!store) return false;
    return store.getItem(PWA_INSTALL_DISMISSED_KEY) === "1";
  } catch {
    return false;
  }
}

export function dismissInstallPrompt(storage?: StorageLike | null): void {
  try {
    const store =
      storage !== undefined
        ? storage
        : typeof window !== "undefined"
          ? window.sessionStorage
          : null;
    store?.setItem(PWA_INSTALL_DISMISSED_KEY, "1");
  } catch {
    // Ignore restricted/unavailable sessionStorage cleanly
  }
}

export function canShowInstallButton(params: {
  hasDeferredPrompt: boolean;
  isStandalone: boolean;
  isDismissed: boolean;
}): boolean {
  return (
    params.hasDeferredPrompt && !params.isStandalone && !params.isDismissed
  );
}

export async function runInstallPrompt(
  promptEvent: BeforeInstallPromptEvent | null
): Promise<"accepted" | "dismissed" | "unavailable"> {
  if (!promptEvent) return "unavailable";
  try {
    await promptEvent.prompt();
    const choice = await promptEvent.userChoice;
    return choice?.outcome === "accepted" ? "accepted" : "dismissed";
  } catch {
    return "dismissed";
  }
}
