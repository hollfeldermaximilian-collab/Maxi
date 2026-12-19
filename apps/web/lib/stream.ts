"use client";
/**
 * Live-Stream (SSE /api/v1/stream) – Vertrag §6:
 *   useStream(channels, onEvent, { ids })   useLiveQuotes(ids)   useStreamStatus()
 * Reconnect mit since=<letzte Sequenz>; Snapshot wird mit späteren Updates zusammengeführt.
 */
import { useEffect, useEffectEvent, useMemo, useSyncExternalStore } from "react";

import { StreamManager, type StreamStatus } from "./stream-core";
import type { QuoteView, StreamEvent } from "./types/core";

export type { StreamStatus } from "./stream-core";

let manager: StreamManager | null = null;
export function getStreamManager(): StreamManager {
  if (!manager) manager = new StreamManager();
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
