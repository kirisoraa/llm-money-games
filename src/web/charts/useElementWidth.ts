import { useEffect, useState, type RefObject } from "react";

/**
 * The width charts fall back to while the real width is unknown, for example in jsdom
 * where ResizeObserver does not exist. It keeps the first paint and the tests sane.
 */
export const FALLBACK_WIDTH = 640;

/**
 * Returns the content width in pixels of the element referenced by ref, measured with a
 * ResizeObserver. The fallback width is returned until the observer reports a width, and
 * always when ResizeObserver is unavailable, so callers get a usable number in every
 * environment. The observer is disconnected when the component unmounts.
 */
export function useElementWidth<T extends HTMLElement>(ref: RefObject<T | null>): number {
  const [width, setWidth] = useState<number | null>(null);

  useEffect(() => {
    const element = ref.current;
    if (element === null || typeof ResizeObserver === "undefined") {
      return;
    }
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry !== undefined) {
        setWidth(entry.contentRect.width);
      }
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [ref]);

  return width ?? FALLBACK_WIDTH;
}
