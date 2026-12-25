import type { PlayerStatus } from "../../lib/native/playerAdapter";

export interface FullscreenHudStateInput {
  isFullscreen: boolean;
  shellMode: "watch" | "studio";
  hudVisible: boolean;
  status: PlayerStatus;
  streamPopoverOpen: boolean;
  hudInteracting: boolean;
}

/**
 * Unambiguous z-index contract for the immersive video viewport and dialogs.
 * Modals stay strictly above the fullscreen shell so dialogs opened from fullscreen remain visible.
 */
export const FULLSCREEN_LAYERS = {
  video: 0,
  gestureLayer: 10,
  liveSubtitles: 20,
  watchHud: 30,
  fullscreenShell: 40,
  modal: 50,
} as const;

export function isImmersiveWatchUi(
  isFullscreen: boolean,
  shellMode: "watch" | "studio"
): boolean {
  return isFullscreen || shellMode === "watch";
}

/**
 * Compute whether the floating Watch/Fullscreen HUD must be visible right now.
 * Guarantees controls remain visible while paused, loading, idle, error, scrubbing,
 * or while a stream/track menu is open, regardless of Watch vs. Studio origin.
 */
export function computeEffectiveHudVisible(
  input: FullscreenHudStateInput
): boolean {
  if (!isImmersiveWatchUi(input.isFullscreen, input.shellMode)) {
    return false;
  }
  return (
    input.hudVisible ||
    input.status !== "playing" ||
    input.streamPopoverOpen ||
    input.hudInteracting
  );
}

/**
 * Determine whether the HUD auto-hide timer should be active.
 */
export function shouldAutoHideHud(input: FullscreenHudStateInput): boolean {
  return (
    isImmersiveWatchUi(input.isFullscreen, input.shellMode) &&
    input.hudVisible &&
    input.status === "playing" &&
    !input.streamPopoverOpen &&
    !input.hudInteracting
  );
}
