"use client";
/**
 * Browser-Zustände als externe Stores (useSyncExternalStore): hydrationssicher,
 * ohne setState in Effekten. Auf dem Server gelten neutrale Standardwerte.
 */
import { useSyncExternalStore } from "react";

const localListeners = new Set<() => void>();

function subscribeLocal(cb: () => void): () => void {
  localListeners.add(cb);
  window.addEventListener("storage", cb);
  return () => {
    localListeners.delete(cb);
    window.removeEventListener("storage", cb);
  };
}

export function readLocal(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null; // z. B. Speicher gesperrt
  }
}

/** Schreibt (oder löscht bei null) einen localStorage-Wert und benachrichtigt alle Hooks im Tab. */
export function writeLocal(key: string, value: string | null): void {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    /* Speicher nicht verfügbar – Einstellung gilt nur für diese Sitzung nicht */
  }
  localListeners.forEach((l) => l());
}

export function useLocalStorage(key: string): string | null {
  return useSyncExternalStore(
    subscribeLocal,
    () => readLocal(key),
    () => null,
  );
}

export function useMediaQuery(query: string, serverValue = false): boolean {
  return useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia(query);
      mq.addEventListener("change", cb);
      return () => mq.removeEventListener("change", cb);
    },
    () => window.matchMedia(query).matches,
    () => serverValue,
  );
}

export function useOnline(): boolean {
  return useSyncExternalStore(
    (cb) => {
      window.addEventListener("online", cb);
      window.addEventListener("offline", cb);
      return () => {
        window.removeEventListener("online", cb);
        window.removeEventListener("offline", cb);
      };
    },
    () => navigator.onLine,
    () => true,
  );
}

const noopSubscribe = () => () => {};

/** Apple-Gerät (für die Tastenkürzel-Anzeige ⌘ statt Strg). */
export function useIsMac(): boolean {
  return useSyncExternalStore(
    noopSubscribe,
    () => /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent),
    () => false,
  );
}
