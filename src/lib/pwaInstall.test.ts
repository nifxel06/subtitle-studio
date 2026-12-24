import { describe, expect, it, vi } from "vitest";
import {
  type BeforeInstallPromptEvent,
  PWA_INSTALL_DISMISSED_KEY,
  canShowInstallButton,
  dismissInstallPrompt,
  isInstallPromptDismissed,
  isStandaloneDisplayMode,
  runInstallPrompt,
} from "@/lib/pwaInstall";

describe("pwaInstall helpers", () => {
  it("hides cleanly when beforeinstallprompt has not fired or when standalone/dismissed", () => {
    expect(
      canShowInstallButton({
        hasDeferredPrompt: false,
        isStandalone: false,
        isDismissed: false,
      })
    ).toBe(false);

    expect(
      canShowInstallButton({
        hasDeferredPrompt: true,
        isStandalone: true,
        isDismissed: false,
      })
    ).toBe(false);

    expect(
      canShowInstallButton({
        hasDeferredPrompt: true,
        isStandalone: false,
        isDismissed: true,
      })
    ).toBe(false);

    expect(
      canShowInstallButton({
        hasDeferredPrompt: true,
        isStandalone: false,
        isDismissed: false,
      })
    ).toBe(true);
  });

  it("handles missing or throwing sessionStorage without crashing", () => {
    expect(isInstallPromptDismissed(null)).toBe(false);
    expect(() => dismissInstallPrompt(null)).not.toThrow();

    const throwingStorage = {
      getItem: () => {
        throw new Error("SecurityError: sessionStorage blocked");
      },
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
    };

    expect(isInstallPromptDismissed(throwingStorage)).toBe(false);
    expect(() => dismissInstallPrompt(throwingStorage)).not.toThrow();

    const memory = new Map<string, string>();
    const workingStorage = {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => {
        memory.set(key, value);
      },
    };
    expect(isInstallPromptDismissed(workingStorage)).toBe(false);
    dismissInstallPrompt(workingStorage);
    expect(memory.get(PWA_INSTALL_DISMISSED_KEY)).toBe("1");
    expect(isInstallPromptDismissed(workingStorage)).toBe(true);
  });

  it("detects standalone display mode safely including throwing matchMedia", () => {
    expect(isStandaloneDisplayMode({ navigatorStandalone: true })).toBe(true);
    expect(
      isStandaloneDisplayMode({
        matchMedia: (q) => ({ matches: q === "(display-mode: standalone)" }),
      })
    ).toBe(true);
    expect(
      isStandaloneDisplayMode({
        matchMedia: () => ({ matches: false }),
      })
    ).toBe(false);
    expect(
      isStandaloneDisplayMode({
        matchMedia: () => {
          throw new Error("matchMedia failed");
        },
      })
    ).toBe(false);
  });

  it("runs install prompt safely when absent, accepted, or rejected", async () => {
    expect(await runInstallPrompt(null)).toBe("unavailable");

    const acceptedEvent = {
      prompt: vi.fn().mockResolvedValue(undefined),
      userChoice: Promise.resolve({ outcome: "accepted" as const, platform: "web" }),
    } as unknown as BeforeInstallPromptEvent;
    expect(await runInstallPrompt(acceptedEvent)).toBe("accepted");
    expect(acceptedEvent.prompt).toHaveBeenCalledOnce();

    const failingEvent = {
      prompt: vi.fn().mockRejectedValue(new Error("User canceled")),
      userChoice: Promise.resolve({ outcome: "dismissed" as const, platform: "web" }),
    } as unknown as BeforeInstallPromptEvent;
    expect(await runInstallPrompt(failingEvent)).toBe("dismissed");
  });
});
