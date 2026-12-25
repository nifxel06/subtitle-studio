import { describe, expect, it } from "vitest";
import {
  FULLSCREEN_LAYERS,
  computeEffectiveHudVisible,
  isImmersiveWatchUi,
  shouldAutoHideHud,
} from "./fullscreenHud";

describe("fullscreenHud — overlay visibility & stacking invariants", () => {
  it("keeps fullscreen controls mounted regardless of Watch or Studio origin", () => {
    expect(isImmersiveWatchUi(true, "studio")).toBe(true);
    expect(isImmersiveWatchUi(true, "watch")).toBe(true);
    expect(isImmersiveWatchUi(false, "watch")).toBe(true);
    expect(isImmersiveWatchUi(false, "studio")).toBe(false);
  });

  it("keeps HUD visible on fullscreen entry, while paused/loading, or during scrubbing/menu interaction", () => {
    // Entering fullscreen from Studio Mode while playing -> visible when hudVisible is reset true
    expect(
      computeEffectiveHudVisible({
        isFullscreen: true,
        shellMode: "studio",
        hudVisible: true,
        status: "playing",
        streamPopoverOpen: false,
        hudInteracting: false,
      })
    ).toBe(true);

    // Even if hudVisible timed out, pausing, loading, scrubbing, or opening a popover forces HUD visible
    expect(
      computeEffectiveHudVisible({
        isFullscreen: true,
        shellMode: "studio",
        hudVisible: false,
        status: "paused",
        streamPopoverOpen: false,
        hudInteracting: false,
      })
    ).toBe(true);

    expect(
      computeEffectiveHudVisible({
        isFullscreen: true,
        shellMode: "watch",
        hudVisible: false,
        status: "playing",
        streamPopoverOpen: true,
        hudInteracting: false,
      })
    ).toBe(true);

    expect(
      computeEffectiveHudVisible({
        isFullscreen: true,
        shellMode: "watch",
        hudVisible: false,
        status: "playing",
        streamPopoverOpen: false,
        hudInteracting: true,
      })
    ).toBe(true);

    // Docked non-fullscreen Studio Mode uses TransportBar instead of floating HUD
    expect(
      computeEffectiveHudVisible({
        isFullscreen: false,
        shellMode: "studio",
        hudVisible: true,
        status: "paused",
        streamPopoverOpen: false,
        hudInteracting: false,
      })
    ).toBe(false);
  });

  it("only auto-hides HUD while actively playing with no popover or scrubbing interaction", () => {
    expect(
      shouldAutoHideHud({
        isFullscreen: true,
        shellMode: "studio",
        hudVisible: true,
        status: "playing",
        streamPopoverOpen: false,
        hudInteracting: false,
      })
    ).toBe(true);

    expect(
      shouldAutoHideHud({
        isFullscreen: true,
        shellMode: "studio",
        hudVisible: true,
        status: "paused",
        streamPopoverOpen: false,
        hudInteracting: false,
      })
    ).toBe(false);

    expect(
      shouldAutoHideHud({
        isFullscreen: true,
        shellMode: "watch",
        hudVisible: true,
        status: "playing",
        streamPopoverOpen: false,
        hudInteracting: true,
      })
    ).toBe(false);
  });

  it("enforces strict z-index layering with modals strictly above fullscreen shell", () => {
    expect(FULLSCREEN_LAYERS.video).toBeLessThan(FULLSCREEN_LAYERS.gestureLayer);
    expect(FULLSCREEN_LAYERS.gestureLayer).toBeLessThan(
      FULLSCREEN_LAYERS.liveSubtitles
    );
    expect(FULLSCREEN_LAYERS.liveSubtitles).toBeLessThan(
      FULLSCREEN_LAYERS.watchHud
    );
    expect(FULLSCREEN_LAYERS.watchHud).toBeLessThan(
      FULLSCREEN_LAYERS.fullscreenShell
    );
    expect(FULLSCREEN_LAYERS.fullscreenShell).toBeLessThan(
      FULLSCREEN_LAYERS.modal
    );
  });
});
