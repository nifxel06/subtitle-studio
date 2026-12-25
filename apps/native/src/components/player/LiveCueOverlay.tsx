import {
  stripSubtitleFormatting,
  type BilingualLineOrder,
  type SubtitleCue,
} from "@subtitle-studio/core/subtitles";

export type SubtitleOverlayMode = "off" | "target" | "source" | "bilingual";

export interface LiveCueOverlayProps {
  activeCues: SubtitleCue[];
  overlayMode: SubtitleOverlayMode;
  bilingualOrder?: BilingualLineOrder;
  compact?: boolean;
}

export function LiveCueOverlay({
  activeCues,
  overlayMode,
  bilingualOrder = "target-top",
  compact = false,
}: LiveCueOverlayProps) {
  if (overlayMode === "off" || activeCues.length === 0) {
    return null;
  }

  return (
    <div
      data-air-video-controls="true"
      aria-live="polite"
      className={`pointer-events-none flex w-full flex-col items-center gap-1 px-3 text-center ${
        compact ? "pb-2" : "pb-4 sm:pb-6"
      }`}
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
          if (bilingualOrder === "source-top") {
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
            className="inline-flex max-w-3xl flex-col gap-0.5 rounded-lg bg-black/80 px-3.5 py-1.5 shadow-lg backdrop-blur-xs"
          >
            {primaryLine && (
              <p
                dir="auto"
                className={`whitespace-pre-line font-semibold leading-snug text-white ${
                  compact ? "text-xs sm:text-sm" : "text-sm sm:text-base md:text-lg"
                }`}
              >
                {primaryLine}
              </p>
            )}
            {secondaryLine && (
              <p
                dir="auto"
                className={`whitespace-pre-line leading-snug text-sky-200/95 ${
                  compact ? "text-[11px] sm:text-xs" : "text-xs sm:text-sm"
                }`}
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
