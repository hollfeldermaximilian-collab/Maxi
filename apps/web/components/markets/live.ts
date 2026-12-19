"use client";
import { useMemo } from "react";

import { isRestricted } from "@/lib/live";
import { useLiveQuotes } from "@/lib/stream";
import type { QuoteView } from "@/lib/types/core";

type Row = {
  instrument_id?: number | null;
  price?: number | null;
  change?: number | null;
  change_pct?: number | null;
  reference_close?: number | null;
  seq?: number | null;
  freshness?: QuoteView["freshness"];
};

/** Übernimmt Live-Kurse aus dem Stream, wenn sie neuer sind; Veränderung bleibt auf den Referenzschluss bezogen. */
export function mergeLive<T extends Row>(row: T, live: QuoteView | undefined): T {
  if (live && isRestricted(live)) {
    // Keine Anzeigelizenz für diesen Betrachter: Werte entfernen, Status erklären (nie ersetzen)
    return { ...row, price: null, change: null, change_pct: null, freshness: live.freshness };
  }
  if (!live || live.price === null || live.price === undefined) return row;
  if ((row.seq ?? 0) > (live.seq ?? 0)) return row;
  const ref = row.reference_close ?? live.reference_close ?? null;
  const change = ref ? live.price - ref : live.change;
  const changePct = ref ? (live.price / ref - 1) * 100 : live.change_pct;
  return { ...row, price: live.price, change, change_pct: changePct, seq: live.seq, freshness: live.freshness };
}

/** Zeilen mit Live-Kursen anreichern (Snapshot + SSE, reconnect-sicher über die Shell). */
export function useLiveRows<T extends Row>(rows: T[] | undefined): T[] {
  const ids = useMemo(
    () => (rows ?? []).map((r) => r.instrument_id).filter((x): x is number => typeof x === "number"),
    [rows],
  );
  const live = useLiveQuotes(ids);
  return useMemo(
    () => (rows ?? []).map((r) => (typeof r.instrument_id === "number" ? mergeLive(r, live[r.instrument_id]) : r)),
    [rows, live],
  );
}
