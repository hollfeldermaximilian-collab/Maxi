"use client";
import { useCallback, useState, useSyncExternalStore } from "react";

/**
 * Größe eines Elements über ResizeObserver (0×0 bis zur ersten Messung → SSR-sicher).
 * Callback-Ref: folgt auch einem Elementwechsel (z. B. Leerzustand → Diagramm).
 */
export function useElementSize<T extends HTMLElement = HTMLDivElement>() {
  const [size, setSize] = useState({ width: 0, height: 0 });
  const ref = useCallback((el: T | null) => {
    if (!el) return;
    const update = () => {
      const r = el.getBoundingClientRect();
      setSize((s) => (Math.abs(s.width - r.width) < 0.5 && Math.abs(s.height - r.height) < 0.5 ? s : { width: r.width, height: r.height }));
    };
    update();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size] as const;
}

/** prefers-reduced-motion */
const RM = "(prefers-reduced-motion: reduce)";
function subscribeRM(cb: () => void): () => void {
  const m = typeof window !== "undefined" ? window.matchMedia?.(RM) : undefined;
  m?.addEventListener("change", cb);
  return () => m?.removeEventListener("change", cb);
}
export function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeRM,
    () => window.matchMedia?.(RM).matches ?? false,
    () => false,
  );
}
