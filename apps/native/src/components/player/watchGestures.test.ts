import { describe, expect, it } from "vitest";
import {
  DOUBLE_TAP_SEEK_STEP_MS,
  DOUBLE_TAP_WINDOW_MS,
  MULTI_TAP_STREAK_WINDOW_MS,
  VERTICAL_SWIPE_DEADZONE_PX,
  WatchGestureTapMachine,
  classifyTapZone,
  classifyVerticalSwipeKind,
  computeSwipeLevel,
  computeSwipeVolume,
  isInteractiveGestureTarget,
  shouldEngageVerticalSwipe,
  shouldEngageVolumeSwipe,
  type SwipeSession,
} from "./watchGestures";

describe("watchGestures pure helpers", () => {
  it("classifies horizontal tap coordinates into left, center, and right thirds", () => {
    expect(classifyTapZone(0, 900)).toBe("left");
    expect(classifyTapZone(299, 900)).toBe("left");
    expect(classifyTapZone(300, 900)).toBe("center");
    expect(classifyTapZone(599, 900)).toBe("center");
    expect(classifyTapZone(600, 900)).toBe("right");
    expect(classifyTapZone(900, 900)).toBe("right");

    // Out-of-bounds & invalid width fallbacks
    expect(classifyTapZone(-50, 900)).toBe("left");
    expect(classifyTapZone(1200, 900)).toBe("right");
    expect(classifyTapZone(100, 0)).toBe("center");
  });

  it("classifies vertical swipe side into left-half brightness and right-half volume", () => {
    expect(classifyVerticalSwipeKind(0, 800)).toBe("brightness");
    expect(classifyVerticalSwipeKind(399, 800)).toBe("brightness");
    expect(classifyVerticalSwipeKind(400, 800)).toBe("volume");
    expect(classifyVerticalSwipeKind(799, 800)).toBe("volume");
    expect(classifyVerticalSwipeKind(50, 0)).toBe("volume");
  });

  it("ignores interactive controls and gesture-ignored HUD bars", () => {
    const buttonLike = {
      closest: (selector: string) =>
        selector.includes("button") ? ({} as Element) : null,
    };
    const stageLike = {
      closest: () => null,
    };

    expect(isInteractiveGestureTarget(buttonLike as unknown as EventTarget)).toBe(
      true
    );
    expect(isInteractiveGestureTarget(stageLike as unknown as EventTarget)).toBe(
      false
    );
    expect(isInteractiveGestureTarget(null)).toBe(false);
  });

  it("handles single tap, center double-tap play/pause, and rapid multi-tap seek accumulation", () => {
    const machine = new WatchGestureTapMachine();

    // Single tap defers HUD toggle
    const tap1 = machine.registerTap("center", 1000);
    expect(tap1).toEqual({
      type: "pending-single",
      zone: "center",
      delayMs: DOUBLE_TAP_WINDOW_MS,
    });
    expect(machine.consumePendingSingleTap(1000)).toBe(true);
    expect(machine.consumePendingSingleTap(1000)).toBe(false);

    // Double tap center toggles Play/Pause and cancels pending single tap
    expect(machine.registerTap("center", 2000).type).toBe("pending-single");
    const centerDouble = machine.registerTap("center", 2150);
    expect(centerDouble).toEqual({ type: "toggle-play", zone: "center" });
    expect(machine.consumePendingSingleTap(2000)).toBe(false);

    // Double tap right seeks +10s, 3rd & 4th taps within 650ms accumulate +20s, +30s
    expect(machine.registerTap("right", 3000).type).toBe("pending-single");
    expect(machine.registerTap("right", 3180)).toEqual({
      type: "seek",
      zone: "right",
      stepMs: DOUBLE_TAP_SEEK_STEP_MS,
      totalMs: 10_000,
    });
    expect(machine.registerTap("right", 3500)).toEqual({
      type: "seek",
      zone: "right",
      stepMs: DOUBLE_TAP_SEEK_STEP_MS,
      totalMs: 20_000,
    });
    expect(machine.registerTap("right", 4000)).toEqual({
      type: "seek",
      zone: "right",
      stepMs: DOUBLE_TAP_SEEK_STEP_MS,
      totalMs: 30_000,
    });

    // After > MULTI_TAP_STREAK_WINDOW_MS, streak resets
    expect(
      machine.registerTap("right", 4000 + MULTI_TAP_STREAK_WINDOW_MS + 10).type
    ).toBe("pending-single");

    // Left third double tap accumulates negative seek (-10s -> -20s)
    expect(machine.registerTap("left", 6000).type).toBe("pending-single");
    expect(machine.registerTap("left", 6120)).toEqual({
      type: "seek",
      zone: "left",
      stepMs: -DOUBLE_TAP_SEEK_STEP_MS,
      totalMs: -10_000,
    });
    expect(machine.registerTap("left", 6400)).toEqual({
      type: "seek",
      zone: "left",
      stepMs: -DOUBLE_TAP_SEEK_STEP_MS,
      totalMs: -20_000,
    });
  });

  it("enforces vertical swipe deadzone and horizontal-drag rejection for both left and right halves", () => {
    const rightSession: SwipeSession = {
      pointerId: 1,
      startX: 500,
      startY: 300,
      startVolume: 0.5,
      containerHeight: 400,
      inRightHalf: true,
      engaged: false,
    };
    const leftSession: SwipeSession = {
      ...rightSession,
      startX: 150,
      inRightHalf: false,
      kind: "brightness",
    };

    // Inside deadzone -> not engaged
    expect(
      shouldEngageVolumeSwipe(
        rightSession,
        500,
        300 - (VERTICAL_SWIPE_DEADZONE_PX - 2)
      )
    ).toBe(false);

    // Primarily horizontal drag -> not engaged
    expect(shouldEngageVolumeSwipe(rightSession, 540, 320)).toBe(false);
    expect(shouldEngageVerticalSwipe(leftSession, 190, 320)).toBe(false);

    // Left half vertical drag -> rejected by legacy volume-only helper, accepted by generalized helper
    expect(shouldEngageVolumeSwipe(leftSession, 150, 260)).toBe(false);
    expect(shouldEngageVerticalSwipe(leftSession, 152, 260)).toBe(true);

    // Clean vertical drag on right half past deadzone -> engaged
    expect(shouldEngageVolumeSwipe(rightSession, 504, 270)).toBe(true);
  });

  it("computes clamped volume (0..1) and brightness (0.05..1) smoothly for vertical swipes", () => {
    // Dragging up (negative deltaY) raises volume
    const higher = computeSwipeVolume(0.5, -130, 400);
    expect(higher).toBeGreaterThan(0.5);
    expect(higher).toBeLessThanOrEqual(1);

    // Dragging down (positive deltaY) lowers volume
    const lower = computeSwipeVolume(0.5, 130, 400);
    expect(lower).toBeLessThan(0.5);
    expect(lower).toBeGreaterThanOrEqual(0);

    // Extreme drags clamp cleanly to [0, 1] for volume and [0.05, 1] for brightness
    expect(computeSwipeVolume(0.8, -1000, 400)).toBe(1);
    expect(computeSwipeVolume(0.2, 1000, 400)).toBe(0);
    expect(computeSwipeLevel(0.2, 1000, 400, 0.05)).toBe(0.05);
    expect(computeSwipeLevel(0.8, -1000, 400, 0.05)).toBe(1);
  });
});
