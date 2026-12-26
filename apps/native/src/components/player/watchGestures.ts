export type TapZone = "left" | "center" | "right";
export type VerticalSwipeKind = "brightness" | "volume";

export const DOUBLE_TAP_WINDOW_MS = 280;
export const MULTI_TAP_STREAK_WINDOW_MS = 650;
export const DOUBLE_TAP_SEEK_STEP_MS = 10_000;
export const VERTICAL_SWIPE_DEADZONE_PX = 14;

export type GestureTapResolution =
  | { type: "pending-single"; zone: TapZone; delayMs: number }
  | { type: "seek"; zone: "left" | "right"; stepMs: number; totalMs: number }
  | { type: "toggle-play"; zone: "center" };

export interface SwipeSession {
  pointerId: number;
  startX: number;
  startY: number;
  startVolume: number;
  startLevel?: number;
  kind?: VerticalSwipeKind;
  containerHeight: number;
  inRightHalf: boolean;
  engaged: boolean;
}

const INTERACTIVE_SELECTOR =
  'button, a, input, textarea, select, option, [role="button"], [role="slider"], [role="dialog"], [data-gesture-ignore="true"]';

/**
 * Classify a horizontal coordinate inside the video stage into left / center / right thirds.
 */
export function classifyTapZone(
  relativeX: number,
  containerWidth: number
): TapZone {
  if (!Number.isFinite(containerWidth) || containerWidth <= 0) {
    return "center";
  }
  const clamped = Math.max(0, Math.min(containerWidth, relativeX));
  const leftCutoff = containerWidth / 3;
  const rightCutoff = (containerWidth * 2) / 3;
  if (clamped < leftCutoff) return "left";
  if (clamped >= rightCutoff) return "right";
  return "center";
}

/**
 * Classify which vertical swipe control a touch owns:
 * left half -> screen brightness, right half -> audio volume.
 */
export function classifyVerticalSwipeKind(
  relativeX: number,
  containerWidth: number
): VerticalSwipeKind {
  if (!Number.isFinite(containerWidth) || containerWidth <= 0) {
    return "volume";
  }
  return relativeX < containerWidth / 2 ? "brightness" : "volume";
}

/**
 * Determine whether a pointer event originated on an interactive UI control
 * (buttons, sliders, dropdowns, modals, or explicitly marked HUD bars) so
 * gestures never hijack clicks/drags on player controls.
 */
export function isInteractiveGestureTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== "object") return false;
  const el = target as { closest?: (selector: string) => unknown };
  if (typeof el.closest !== "function") return false;
  return Boolean(el.closest(INTERACTIVE_SELECTOR));
}

/**
 * Compute clamped normalized level (`minLevel..1`) from a vertical drag.
 * Dragging up (`deltaY < 0`) increases level; dragging down (`deltaY > 0`) decreases level.
 */
export function computeSwipeLevel(
  startLevel: number,
  deltaY: number,
  containerHeight: number,
  minLevel = 0
): number {
  const safeMin = Math.max(0, Math.min(0.9, minLevel));
  const safeStart = Math.max(
    safeMin,
    Math.min(1, Number.isFinite(startLevel) ? startLevel : 1)
  );
  const effectiveTravel = Math.max(
    160,
    Math.min(320, Number.isFinite(containerHeight) ? containerHeight * 0.65 : 220)
  );
  const deltaRatio = -deltaY / effectiveTravel;
  const clamped = Math.max(safeMin, Math.min(1, safeStart + deltaRatio));
  return Math.round(clamped * 100) / 100;
}

/**
 * Compute clamped volume (`0..1`) from a vertical drag on the right half of the player.
 */
export function computeSwipeVolume(
  startVolume: number,
  deltaY: number,
  containerHeight: number
): number {
  return computeSwipeLevel(startVolume, deltaY, containerHeight, 0);
}

/**
 * Decide whether a pointer movement from `(startX, startY)` to `(x, y)` should engage
 * vertical swipe mode (brightness on left half, volume on right half) after passing
 * the deadzone and vertical dominance check.
 */
export function shouldEngageVerticalSwipe(
  session: Pick<SwipeSession, "startX" | "startY">,
  currentX: number,
  currentY: number
): boolean {
  const dx = Math.abs(currentX - session.startX);
  const dy = Math.abs(currentY - session.startY);
  return dy >= VERTICAL_SWIPE_DEADZONE_PX && dy > dx * 1.2;
}

/**
 * Decide whether a pointer movement from `(startX, startY)` to `(x, y)` should engage
 * vertical volume-swipe mode on the right half.
 */
export function shouldEngageVolumeSwipe(
  session: SwipeSession,
  currentX: number,
  currentY: number
): boolean {
  if (!session.inRightHalf) return false;
  return shouldEngageVerticalSwipe(session, currentX, currentY);
}

/**
 * Stateful, pure-logic tap & multi-tap seek accumulator for Watch Mode / Fullscreen.
 * Driven with explicit timestamps so unit tests are 100% deterministic.
 */
export class WatchGestureTapMachine {
  private pendingTap: { zone: TapZone; timestampMs: number } | null = null;
  private seekStreak: {
    zone: "left" | "right";
    totalMs: number;
    lastTapAtMs: number;
  } | null = null;

  registerTap(zone: TapZone, nowMs: number): GestureTapResolution {
    // 1. Continue an active multi-tap seek streak immediately (within 650ms)
    if (
      this.seekStreak &&
      (zone === "left" || zone === "right") &&
      this.seekStreak.zone === zone &&
      nowMs - this.seekStreak.lastTapAtMs <= MULTI_TAP_STREAK_WINDOW_MS
    ) {
      const stepMs =
        zone === "left" ? -DOUBLE_TAP_SEEK_STEP_MS : DOUBLE_TAP_SEEK_STEP_MS;
      const totalMs = this.seekStreak.totalMs + stepMs;
      this.seekStreak = { zone, totalMs, lastTapAtMs: nowMs };
      this.pendingTap = null;
      return { type: "seek", zone, stepMs, totalMs };
    }

    // Streak expired or user tapped a different zone
    this.seekStreak = null;

    // 2. Check whether this completes a double-tap in the same zone
    if (
      this.pendingTap &&
      this.pendingTap.zone === zone &&
      nowMs - this.pendingTap.timestampMs <= DOUBLE_TAP_WINDOW_MS
    ) {
      this.pendingTap = null;
      if (zone === "center") {
        return { type: "toggle-play", zone: "center" };
      }
      const stepMs =
        zone === "left" ? -DOUBLE_TAP_SEEK_STEP_MS : DOUBLE_TAP_SEEK_STEP_MS;
      this.seekStreak = { zone, totalMs: stepMs, lastTapAtMs: nowMs };
      return { type: "seek", zone, stepMs, totalMs: stepMs };
    }

    // 3. First tap in a zone -> defer single-tap HUD toggle briefly to detect double-tap
    this.pendingTap = { zone, timestampMs: nowMs };
    return {
      type: "pending-single",
      zone,
      delayMs: DOUBLE_TAP_WINDOW_MS,
    };
  }

  /**
   * Called when the single-tap deferral timer fires; returns true only if the pending
   * tap has not already been consumed by a double-tap or reset.
   */
  consumePendingSingleTap(expectedTimestampMs: number): boolean {
    if (
      this.pendingTap &&
      this.pendingTap.timestampMs === expectedTimestampMs
    ) {
      this.pendingTap = null;
      return true;
    }
    return false;
  }

  reset(): void {
    this.pendingTap = null;
    this.seekStreak = null;
  }
}
