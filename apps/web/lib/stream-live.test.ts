import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { quotesUrl, StreamManager } from "./stream-core";
import type { QuoteView } from "./types/core";

// Synthetische Testdaten – keine Marktdaten.
class FakeES {
  static last: FakeES | null = null;
  static count = 0;
  url: string;
  readyState = 0;
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  listeners: Record<string, ((e: { data: string }) => void)[]> = {};
  closed = false;
  constructor(url: string) {
    this.url = url;
    FakeES.last = this;
    FakeES.count++;
  }
  addEventListener(name: string, cb: (e: { data: string }) => void) {
    (this.listeners[name] ??= []).push(cb);
  }
  close() {
    this.closed = true;
  }
  emit(name: string, data: unknown) {
    this.listeners[name]?.forEach((cb) => cb({ data: JSON.stringify(data) }));
  }
}

function q(id: number, seq: number, price: number): QuoteView {
  return { instrument_id: id, seq, price, freshness: { status: "live", event_time: "2026-12-16T10:30:00Z" } } as unknown as QuoteView;
}

describe("StreamManager – Live-Erweiterungen", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("EventSource", FakeES);
    FakeES.count = 0;
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("pausiert verborgene Tabs nach 30 s und holt beim Zurückkehren mit since nach", () => {
    const m = new StreamManager((u) => new FakeES(u) as unknown as EventSource, async () => ({}));
    m.subscribe(["quotes"], [7], () => {});
    vi.advanceTimersByTime(200);
    const es = FakeES.last as FakeES;
    es.onopen?.();
    es.emit("snapshot", { seq: 40, quotes: {} });
    m.setVisible(false);
    vi.advanceTimersByTime(29_000);
    expect(es.closed).toBe(false);
    vi.advanceTimersByTime(1_500);
    expect(es.closed).toBe(true);
    expect(m.getStatus()).toBe("pausiert");
    vi.advanceTimersByTime(60_000);
    expect(m.isDegraded()).toBe(false); // Pause ist keine Störung
    expect(FakeES.count).toBe(1);
    m.setVisible(true);
    expect(FakeES.count).toBe(2);
    expect((FakeES.last as FakeES).url).toContain("since=40");
  });

  it("kurzes Verbergen pausiert nicht", () => {
    const m = new StreamManager((u) => new FakeES(u) as unknown as EventSource, async () => ({}));
    m.subscribe(["quotes"], [], () => {});
    vi.advanceTimersByTime(200);
    m.setVisible(false);
    vi.advanceTimersByTime(10_000);
    m.setVisible(true);
    vi.advanceTimersByTime(60_000);
    expect((FakeES.last as FakeES).closed).toBe(false);
    expect(FakeES.count).toBe(1);
  });

  it("Datenstatus aus Snapshot und System-Ereignis", () => {
    const m = new StreamManager((u) => new FakeES(u) as unknown as EventSource, async () => ({}));
    const seen: string[] = [];
    m.onDataStatus(() => seen.push(m.getDataStatus()?.status ?? ""));
    m.subscribe(["system"], [], () => {});
    vi.advanceTimersByTime(200);
    const es = FakeES.last as FakeES;
    es.emit("snapshot", { seq: 1, data_status: { status: "ok", message: "", checked_at: null, groups: [] } });
    es.onmessage?.({ data: JSON.stringify({ seq: 2, channel: "system", ts: "", data: { type: "daten_status", status: "gestoert", message: "x", checked_at: null, groups: [], affected: ["Xetra"] } }) });
    es.onmessage?.({ data: JSON.stringify({ seq: 3, channel: "system", ts: "", data: { type: "bericht" } }) });
    expect(seen).toEqual(["ok", "gestoert"]);
    expect(m.getDataStatus()?.affected).toEqual(["Xetra"]);
  });

  it("gleicht Kurse alle 60 s per REST ab (neuere Sequenz gewinnt)", async () => {
    const urls: string[] = [];
    const m = new StreamManager(
      (u) => new FakeES(u) as unknown as EventSource,
      async (u) => {
        urls.push(u);
        return { quotes: { "3": q(3, 20, 55), "9": q(9, 1, 1) } };
      },
    );
    m.subscribe(["quotes"], [9, 3], () => {});
    vi.advanceTimersByTime(200);
    const es = FakeES.last as FakeES;
    es.onopen?.();
    es.emit("snapshot", { seq: 30, quotes: { "9": q(9, 5, 2) } });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(urls).toEqual([quotesUrl([3, 9])]);
    expect(m.getQuotes()[3].price).toBe(55);
    expect(m.getQuotes()[9].price).toBe(2); // ältere Sequenz aus REST verdrängt nicht
  });
});

describe("StreamManager – REST-Rückfall ohne Stream", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("EventSource", FakeES);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("abgelehnte Verbindung (429/503): Kurse alle 10 s per REST", async () => {
    let calls = 0;
    const m = new StreamManager(
      (u) => new FakeES(u) as unknown as EventSource,
      async () => {
        calls += 1;
        return { quotes: { "4": q(4, calls, 10 + calls) } };
      },
    );
    m.subscribe(["quotes"], [4], () => {});
    vi.advanceTimersByTime(200);
    const es = FakeES.last as FakeES;
    es.readyState = 2; // Server lehnt ab → EventSource geschlossen
    es.onerror?.();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(calls).toBe(3);
    expect(m.getQuotes()[4].price).toBe(13);
  });
});
