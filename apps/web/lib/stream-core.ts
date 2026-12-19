/**
 * Reine Logik des Live-Streams (ohne React) – testbar.
 * Ein gemeinsamer EventSource-Kanal je Browser-Tab bündelt alle Abonnements.
 */
import type { QuoteView, StreamEvent } from "./types/core";

export type StreamStatus = "verbunden" | "verbinde" | "getrennt";

/** Neuere Kursdaten gewinnen; ältere/gleiche Sequenz oder älterer Zeitstempel werden ignoriert. */
export function mergeQuote(store: Record<number, QuoteView>, incoming: QuoteView): Record<number, QuoteView> {
  if (!incoming || typeof incoming.instrument_id !== "number") return store;
  const cur = store[incoming.instrument_id];
  if (cur) {
    if (cur.seq != null && incoming.seq != null && incoming.seq < cur.seq) return store;
    const ct = cur.freshness?.event_time ? Date.parse(cur.freshness.event_time) : NaN;
    const it = incoming.freshness?.event_time ? Date.parse(incoming.freshness.event_time) : NaN;
    if (!Number.isNaN(ct) && !Number.isNaN(it) && it < ct) return store; // verspäteter Tick
  }
  return { ...store, [incoming.instrument_id]: incoming };
}

export function mergeSnapshot(store: Record<number, QuoteView>, quotes: Record<string, QuoteView> | undefined): Record<number, QuoteView> {
  let out = store;
  if (!quotes) return out;
  for (const q of Object.values(quotes)) out = mergeQuote(out, q);
  return out;
}

export function streamUrl(channels: string[], ids: number[], since: number | null): string {
  const sp = new URLSearchParams();
  sp.set("channels", [...new Set(channels)].sort().join(","));
  if (ids.length) sp.set("ids", [...new Set(ids)].sort((a, b) => a - b).join(","));
  if (since !== null && since > 0) sp.set("since", String(since));
  return `/api/v1/stream?${sp.toString()}`;
}

type Sub = { channels: string[]; ids: number[]; onEvent: (ev: StreamEvent) => void };

/** Verwaltet einen EventSource-Kanal für alle Abonnenten. */
export class StreamManager {
  private subs = new Map<number, Sub>();
  private nextId = 1;
  private es: EventSource | null = null;
  private currentUrlKey = "";
  private lastSeq = 0;
  private status: StreamStatus = "getrennt";
  private statusListeners = new Set<() => void>();
  private quoteListeners = new Set<() => void>();
  private quotes: Record<number, QuoteView> = {};
  private retryMs = 1000;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private applyTimer: ReturnType<typeof setTimeout> | null = null;
  private everConnected = false;
  private degraded = false;
  private degradedTimer: ReturnType<typeof setTimeout> | null = null;
  /** Nach so langer Trennung (bei zuvor bestehender Verbindung) gilt der Stream als gestört. */
  static DEGRADED_AFTER_MS = 15_000;
  constructor(private factory: (url: string) => EventSource = (u) => new EventSource(u, { withCredentials: true })) {}

  getStatus = (): StreamStatus => this.status;
  getQuotes = (): Record<number, QuoteView> => this.quotes;
  getLastSeq = (): number => this.lastSeq;
  /** true, wenn eine bestehende Verbindung seit > 15 s abgerissen ist (für den globalen Hinweis). */
  isDegraded = (): boolean => this.degraded;

  onStatus(cb: () => void): () => void {
    this.statusListeners.add(cb);
    return () => this.statusListeners.delete(cb);
  }
  onQuotes(cb: () => void): () => void {
    this.quoteListeners.add(cb);
    return () => this.quoteListeners.delete(cb);
  }

  subscribe(channels: string[], ids: number[], onEvent: (ev: StreamEvent) => void): () => void {
    const id = this.nextId++;
    this.subs.set(id, { channels, ids, onEvent });
    this.scheduleApply();
    return () => {
      this.subs.delete(id);
      this.scheduleApply();
    };
  }

  private setStatus(s: StreamStatus) {
    if (this.status === s) return;
    this.status = s;
    if (s === "verbunden") {
      this.everConnected = true;
      this.degraded = false;
      if (this.degradedTimer) clearTimeout(this.degradedTimer);
      this.degradedTimer = null;
    } else if (this.everConnected && !this.degradedTimer && !this.degraded && this.subs.size > 0) {
      this.degradedTimer = setTimeout(() => {
        this.degradedTimer = null;
        if (this.status !== "verbunden" && this.subs.size > 0) {
          this.degraded = true;
          this.statusListeners.forEach((l) => l());
        }
      }, StreamManager.DEGRADED_AFTER_MS);
    }
    this.statusListeners.forEach((l) => l());
  }

  private wanted(): { channels: string[]; ids: number[] } {
    const ch = new Set<string>();
    const ids = new Set<number>();
    for (const s of this.subs.values()) {
      s.channels.forEach((c) => ch.add(c));
      s.ids.forEach((i) => ids.add(i));
    }
    return { channels: [...ch], ids: [...ids] };
  }

  private scheduleApply() {
    if (this.applyTimer) clearTimeout(this.applyTimer);
    this.applyTimer = setTimeout(() => this.apply(), 150);
  }

  private apply() {
    this.applyTimer = null;
    const { channels, ids } = this.wanted();
    if (!channels.length) {
      this.close();
      return;
    }
    const key = streamUrl(channels, ids, null);
    if (this.es && key === this.currentUrlKey) return;
    this.connect(channels, ids);
  }

  private close() {
    if (this.es) {
      this.es.close();
      this.es = null;
    }
    this.currentUrlKey = "";
    this.setStatus("getrennt");
  }

  /** Neu verbinden (z. B. nach Resync); ohne since → frischer Snapshot. */
  reconnect(fresh = false) {
    if (fresh) this.lastSeq = 0;
    const { channels, ids } = this.wanted();
    if (channels.length) this.connect(channels, ids);
  }

  private connect(channels: string[], ids: number[]) {
    if (typeof window === "undefined" || typeof EventSource === "undefined") return;
    if (this.es) this.es.close();
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    this.currentUrlKey = streamUrl(channels, ids, null);
    this.setStatus("verbinde");
    const es = this.factory(streamUrl(channels, ids, this.lastSeq || null));
    this.es = es;
    es.onopen = () => {
      this.retryMs = 1000;
      this.setStatus("verbunden");
    };
    es.addEventListener("snapshot", (e) => {
      try {
        const data = JSON.parse((e as MessageEvent).data);
        if (typeof data.seq === "number" && data.seq > this.lastSeq) this.lastSeq = data.seq;
        this.quotes = mergeSnapshot(this.quotes, data.quotes);
        this.quoteListeners.forEach((l) => l());
        this.dispatch({ seq: data.seq ?? this.lastSeq, channel: "_snapshot", ts: new Date().toISOString(), data });
      } catch {
        /* ungültiger Snapshot wird ignoriert */
      }
      this.setStatus("verbunden");
    });
    es.addEventListener("resync", () => {
      this.dispatch({ seq: this.lastSeq, channel: "_resync", ts: new Date().toISOString(), data: null });
      this.reconnect(true);
    });
    es.onmessage = (e) => {
      try {
        const ev = JSON.parse(e.data) as StreamEvent;
        if (typeof ev.seq === "number") {
          if (ev.seq <= this.lastSeq) return; // Duplikat nach Reconnect
          this.lastSeq = ev.seq;
        }
        if (ev.channel === "quotes" && ev.data) {
          const next = mergeQuote(this.quotes, ev.data as QuoteView);
          if (next !== this.quotes) {
            this.quotes = next;
            this.quoteListeners.forEach((l) => l());
          }
        }
        this.dispatch(ev);
      } catch {
        /* ignorieren */
      }
    };
    es.onerror = () => {
      if (es.readyState === 2 /* CLOSED */) {
        this.setStatus("getrennt");
        const delay = this.retryMs;
        this.retryMs = Math.min(this.retryMs * 2, 30000);
        this.retryTimer = setTimeout(() => {
          const w = this.wanted();
          if (w.channels.length) this.connect(w.channels, w.ids);
        }, delay);
      } else {
        this.setStatus("verbinde");
      }
    };
  }

  private dispatch(ev: StreamEvent) {
    for (const s of this.subs.values()) {
      if (ev.channel.startsWith("_") || s.channels.includes(ev.channel)) {
        if (ev.channel === "quotes" && s.ids.length && ev.data && !s.ids.includes(ev.data.instrument_id)) continue;
        try {
          s.onEvent(ev);
        } catch {
          /* Fehler eines Abonnenten stören die anderen nicht */
        }
      }
    }
  }
}
