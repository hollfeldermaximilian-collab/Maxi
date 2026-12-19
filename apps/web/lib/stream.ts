"use client";
/**
 * Live-Stream (SSE /api/v1/stream) – Vertrag §6:
 *   useStream(channels, onEvent, { ids })   useLiveQuotes(ids)   useLiveQuote(id)   useStreamStatus()
 *   useDataStatus()   useNow(ms)   useFlash(value)
 * Reconnect mit since=<letzte Sequenz>; Snapshot wird mit späteren Updates zusammengeführt.
 * Verborgene Tabs pausieren nach 30 s und holen beim Zurückkehren nach.
 */
import { useEffect, useEffectEvent, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { flashOf } from "./live";
import { StreamManager, type StreamStatus } from "./stream-core";
import type { DataStatus, QuoteView, StreamEvent } from "./types/core";

export type { StreamStatus } from "./stream-core";

let manager: StreamManager | null = null;
export function getStreamManager(): StreamManager {
  if (!manager) {
    manager = new StreamManager();
    if (typeof document !== "undefined") {
      const m = manager;
      document.addEventListener("visibilitychange", () => m.setVisible(document.visibilityState !== "hidden"));
    }
  }
  return manager;
}

export function useStream(channels: string[], onEvent: (ev: StreamEvent) => void, opts?: { ids?: number[] }): void {
  const handle = useEffectEvent(onEvent);
  const chKey = [...channels].sort().join(",");
  const idKey = (opts?.ids ?? []).slice().sort((a, b) => a - b).join(",");
  useEffect(() => {
    if (!chKey) return;
    const ids = idKey ? idKey.split(",").map(Number) : [];
    return getStreamManager().subscribe(chKey.split(","), ids, (ev) => handle(ev));
  }, [chKey, idKey]);
}

const EMPTY: Record<number, QuoteView> = {};

export function useLiveQuotes(ids: number[]): Record<number, QuoteView> {
  const m = getStreamManager();
  useStream(ids.length ? ["quotes"] : [], () => {}, { ids });
  const all = useSyncExternalStore(
    (cb) => m.onQuotes(cb),
    () => m.getQuotes(),
    () => EMPTY,
  );
  const idKey = ids.join(",");
  return useMemo(() => {
    const out: Record<number, QuoteView> = {};
    for (const id of ids) if (all[id]) out[id] = all[id];
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, idKey]);
}

/** Stream nach bestehender Verbindung länger als 15 s getrennt. */
export function useStreamDegraded(): boolean {
  const m = getStreamManager();
  return useSyncExternalStore(
    (cb) => m.onStatus(cb),
    () => m.isDegraded(),
    () => false,
  );
}

export function useStreamStatus(): StreamStatus {
  const m = getStreamManager();
  return useSyncExternalStore(
    (cb) => m.onStatus(cb),
    () => m.getStatus(),
    () => "getrennt" as StreamStatus,
  );
}

/** Einzelner Live-Kurs (oder undefined, solange keiner vorliegt). */
export function useLiveQuote(id: number | null | undefined): QuoteView | undefined {
  const ids = useMemo(() => (typeof id === "number" && Number.isFinite(id) ? [id] : []), [id]);
  const all = useLiveQuotes(ids);
  return typeof id === "number" ? all[id] : undefined;
}

/** Datenstatus des Veraltet-Wächters (aus Snapshot und System-Ereignissen). */
export function useDataStatus(): DataStatus | null {
  const m = getStreamManager();
  useStream(["system"], () => {});
  return useSyncExternalStore(
    (cb) => m.onDataStatus(cb),
    () => m.getDataStatus(),
    () => null,
  );
}

// ---------------------------------------------------------------- gemeinsame Uhr (ein Intervall je Takt)
type ClockStore = { subscribe: (cb: () => void) => () => void; getSnapshot: () => number };
const clocks = new Map<number, ClockStore>();

function clockStore(ms: number): ClockStore {
  const hit = clocks.get(ms);
  if (hit) return hit;
  let now = Date.now();
  let timer: ReturnType<typeof setInterval> | null = null;
  const listeners = new Set<() => void>();
  const store: ClockStore = {
    subscribe(cb) {
      listeners.add(cb);
      if (!timer) {
        now = Date.now();
        timer = setInterval(() => {
          now = Date.now();
          listeners.forEach((l) => l());
        }, ms);
      }
      return () => {
        listeners.delete(cb);
        if (!listeners.size && timer) {
          clearInterval(timer);
          timer = null;
        }
      };
    },
    getSnapshot: () => now,
  };
  clocks.set(ms, store);
  return store;
}

const serverNow = () => 0;

/** Aktuelle Zeit (ms), aktualisiert alle `ms` Millisekunden – für „vor X s“ und Alterung (Server: 0). */
export function useNow(ms = 1000): number {
  const c = clockStore(ms);
  return useSyncExternalStore(c.subscribe, c.getSnapshot, serverNow);
}

/** Kurzes Aufleuchten bei Kursänderung ("up"/"down" für ~0,9 s). */
export function useFlash(value: number | null | undefined, ms = 900): "up" | "down" | null {
  const prev = useRef<number | null | undefined>(value);
  const [flash, setFlash] = useState<{ dir: "up" | "down"; key: number } | null>(null);
  useEffect(() => {
    const dir = flashOf(prev.current, value);
    prev.current = value;
    if (!dir) return;
    const key = Date.now();
    setFlash({ dir, key });
    const t = setTimeout(() => setFlash((f) => (f && f.key === key ? null : f)), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return flash?.dir ?? null;
}
