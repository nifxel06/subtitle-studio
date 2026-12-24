"use client";

import {
  forwardRef,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
} from "react";
import { cn } from "@/lib/cn";

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

export interface AutoResizeTextareaProps
  extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  /** Minimum height in pixels so short 1-2 line cues stay visually balanced. */
  minHeight?: number;
  /** Called whenever the computed border-box height changes. */
  onHeightChange?: (heightPx: number) => void;
}

export const AutoResizeTextarea = forwardRef<
  HTMLTextAreaElement,
  AutoResizeTextareaProps
>(function AutoResizeTextarea(
  { minHeight = 58, onHeightChange, className, style, value, defaultValue, ...rest },
  forwardedRef
) {
  const internalRef = useRef<HTMLTextAreaElement | null>(null);
  const lastHeightRef = useRef<number>(0);
  const lastWidthRef = useRef<number>(0);
  const onHeightChangeRef = useRef(onHeightChange);

  useEffect(() => {
    onHeightChangeRef.current = onHeightChange;
  }, [onHeightChange]);

  const setRefs = useCallback(
    (node: HTMLTextAreaElement | null) => {
      internalRef.current = node;
      if (typeof forwardedRef === "function") {
        forwardedRef(node);
      } else if (forwardedRef) {
        forwardedRef.current = node;
      }
    },
    [forwardedRef]
  );

  const adjustHeight = useCallback(() => {
    const el = internalRef.current;
    if (!el || typeof window === "undefined") return;
    if (el.clientWidth === 0) return;

    // Collapse briefly so shrinking text measures its exact wrapped scrollHeight.
    el.style.height = "0px";

    // Include vertical borders because box-sizing is border-box while scrollHeight
    // measures only the padding-box; avoids 2px clipping or scrollbar appearance.
    const computed = window.getComputedStyle(el);
    const borderTop = parseFloat(computed.borderTopWidth) || 0;
    const borderBottom = parseFloat(computed.borderBottomWidth) || 0;
    const borderY = Math.ceil(borderTop + borderBottom);

    const nextHeight = Math.max(
      minHeight,
      Math.ceil(el.scrollHeight + borderY)
    );
    el.style.height = `${nextHeight}px`;

    if (lastHeightRef.current !== nextHeight) {
      lastHeightRef.current = nextHeight;
      onHeightChangeRef.current?.(nextHeight);
    }
  }, [minHeight]);

  // Synchronously resize before paint whenever text value or minHeight changes.
  useIsomorphicLayoutEffect(() => {
    adjustHeight();
  }, [value, defaultValue, minHeight, adjustHeight]);

  // Re-measure whenever textarea width changes (drawer toggle, window resize, rotation).
  useEffect(() => {
    const el = internalRef.current;
    if (!el) return;

    lastWidthRef.current = el.clientWidth;

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver((entries) => {
        const entry = entries[0];
        if (!entry) return;
        const nextWidth = entry.contentRect.width;
        if (nextWidth > 0 && Math.abs(nextWidth - lastWidthRef.current) > 0.5) {
          lastWidthRef.current = nextWidth;
          adjustHeight();
        }
      });
      observer.observe(el);
    }

    // Re-measure once web fonts finish loading in case glyph metrics changed wrapping.
    let cancelled = false;
    const fontSet = typeof document !== "undefined" ? document.fonts : undefined;
    if (fontSet && fontSet.status !== "loaded") {
      fontSet.ready
        .then(() => {
          if (!cancelled) {
            adjustHeight();
          }
        })
        .catch(() => {});
    }

    return () => {
      cancelled = true;
      observer?.disconnect();
    };
  }, [adjustHeight]);

  return (
    <textarea
      {...rest}
      ref={setRefs}
      value={value}
      defaultValue={defaultValue}
      rows={1}
      style={{ ...style, minHeight: `${minHeight}px` }}
      className={cn("resize-none overflow-hidden", className)}
    />
  );
});
