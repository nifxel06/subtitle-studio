import {
  forwardRef,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
} from "react";

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

export interface AutoResizeTextareaProps
  extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  minHeight?: number;
  onHeightChange?: (heightPx: number) => void;
}

export const AutoResizeTextarea = forwardRef<
  HTMLTextAreaElement,
  AutoResizeTextareaProps
>(function AutoResizeTextarea(
  {
    minHeight = 52,
    onHeightChange,
    className = "",
    style,
    value,
    defaultValue,
    ...rest
  },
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

    el.style.height = "0px";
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

  useIsomorphicLayoutEffect(() => {
    adjustHeight();
  }, [value, defaultValue, minHeight, adjustHeight]);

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

    return () => {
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
      className={`resize-none overflow-hidden ${className}`.trim()}
    />
  );
});
