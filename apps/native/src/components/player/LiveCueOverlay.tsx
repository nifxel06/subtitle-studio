import type { RefObject } from "react";
import {
  stripSubtitleFormatting,
  type BilingualLineOrder,
  type SubtitleCue,
} from "@subtitle-studio/core/subtitles";
import {
  DEFAULT_SUBTITLE_STYLE,
  buildSubtitleOverlayStyles,
  type SubtitleOverlaySurface,
  type SubtitleStyleSettings,
} from "../../lib/native/subtitleStyle";

export type SubtitleOverlayMode = "off" | "target" | "source" | "bilingual";

export interface LiveCueOverlayProps {
  activeCues: SubtitleCue[];
  overlayMode: SubtitleOverlayMode;
  styleSettings?: SubtitleStyleSettings;
  surface?: SubtitleOverlaySurface;
  hudVisible?: boolean;
  bilingualOrder?: BilingualLineOrder;
  compact?: boolean;
  fullscreen?: boolean;
  overlayRef?: RefObject<HTMLDivElement | null>;
}

export function LiveCueOverlay({
  activeCues,
  overlayMode,
  styleSettings = DEFAULT_SUBTITLE_STYLE,
  surface,
  hudVisible = false,
  bilingualOrder,
  compact = false,
  fullscreen = false,
  overlayRef,
}: LiveCueOverlayProps) {
  if (overlayMode === "off" || activeCues.length === 0) {
    return null;
  }

  const resolvedSurface: SubtitleOverlaySurface =
    surface ?? (fullscreen ? "fullscreen" : compact ? "studio" : "watch");
  const resolvedOrder = bilingualOrder ?? styleSettings.bilingualOrder;
  const computed = buildSubtitleOverlayStyles(styleSettings, {
    surface: resolvedSurface,
    hudVisible,
  });

  return (
    <div
      ref={overlayRef}
      data-air-video-controls=""
      aria-live="polite"
      className="pointer-events-none absolute inset-x-0 z-20 flex w-full flex-col gap-1.5 transition-[bottom] duration-200"
      style={computed.containerStyle}
    >
      {activeCues.map((cue) => {
        const srcText = stripSubtitleFormatting(cue.rawText).trim();
        const trgText = stripSubtitleFormatting(cue.translatedText ?? "").trim();

        let primaryLine = "";
        let secondaryLine = "";

        if (overlayMode === "source") {
          primaryLine = srcText;
        } else if (overlayMode === "target") {
          primaryLine = trgText || srcText;
        } else {
          // Bilingual mode
          if (resolvedOrder === "source-top") {
            primaryLine = srcText;
            secondaryLine = trgText;
          } else {
            primaryLine = trgText || srcText;
            secondaryLine = trgText ? srcText : "";
          }
        }

        if (!primaryLine && !secondaryLine) return null;

        return (
          <div
            key={cue.id}
            className="inline-flex flex-col gap-0.5 transition-all duration-150"
            style={computed.boxStyle}
          >
            {primaryLine && (
              <p
                dir="auto"
                className="whitespace-pre-line break-words"
                style={computed.primaryTextStyle}
              >
                {primaryLine}
              </p>
            )}
            {secondaryLine && (
              <p
                dir="auto"
                className="whitespace-pre-line break-words"
                style={computed.secondaryTextStyle}
              >
                {secondaryLine}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}
