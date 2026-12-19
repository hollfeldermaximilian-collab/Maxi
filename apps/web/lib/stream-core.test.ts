import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { mergeQuote, mergeSnapshot, StreamManager, streamUrl } from "./stream-core";
import type { QuoteView } from "./types/core";

// Synthetische Testdaten – keine Marktdaten.
function q(id: number, seq: number, price: number, eventTime = "2026-12-18T10:00:00Z"): QuoteView {
  return {
    instrument_id: id,
    seq,
    price,
    freshness: { status: "live", event_time: eventTime },
  } as unknown as QuoteView;
}

describe("mergeQuote", () => {
  it("übernimmt neuere und ignoriert ältere Sequenzen", () => {
    let s = mergeQuote({}, q(1, 5, 10));
    s = mergeQuote(s, q(1, 6, 11));
    expect(s[1].price).toBe(11);
    const same = mergeQuote(s, q(1, 4, 9));
    expect(same).toBe(s);
  });
  it("ignoriert verspätete Ticks mit älterem Zeitstempel", () => {
    const s = mergeQuote({}, q(1, 0, 10, "2026-12-18T10:00:05Z"));
    expect(mergeQuote(s, { ...q(1, 0, 9, "2026-12-18T10:00:01Z"), seq: undefined } as unknown as QuoteView)).toBe(s);
  });
  it("mergeSnapshot führt alle Kurse zusammen", () => {
    const s = mergeSnapshot({ 1: q(1, 10, 1) }, { "1": q(1, 9, 0.5), "2": q(2, 3, 2) });
    expect(s[1].price).toBe(1);
    expect(s[2].price).toBe(2);
  });
});

describe("streamUrl", () => {
  it("sortiert, dedupliziert und hängt since an", () => {
    expect(streamUrl(["quotes", "alerts", "quotes"], [3, 1, 3], 42)).toBe("/api/v1/stream?channels=alerts%2Cquotes&ids=1%2C3&since=42");
    expect(streamUrl(["quotes"], [], null)).toBe("/api/v1/stream?channels=quotes");
  });
});

class FakeES {
  static last: FakeES | null = null;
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

describe("StreamManager", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("EventSource", FakeES);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("Snapshot, Deduplizierung und Wiederaufnahme mit since", () => {
    const m = new StreamManager((u) => new FakeES(u) as unknown as EventSource);
    const events: string[] = [];
    m.subscribe(["quotes"], [], (ev) => events.push(`${ev.channel}:${ev.seq}`));
    vi.advanceTimersByTime(200);
    const es = FakeES.last as FakeES;
    expect(es.url).toBe("/api/v1/stream?channels=quotes");
    es.onopen?.();
    expect(m.getStatus()).toBe("verbunden");
    es.emit("snapshot", { seq: 10, quotes: { "1": q(1, 10, 100) } });
    expect(m.getQuotes()[1].price).toBe(100);
    es.onmessage?.({ data: JSON.stringify({ seq: 11, channel: "quotes", ts: "", data: q(1, 11, 101) }) });
    es.onmessage?.({ data: JSON.stringify({ seq: 11, channel: "quotes", ts: "", data: q(1, 11, 999) }) }); // Duplikat
    expect(m.getQuotes()[1].price).toBe(101);
    expect(events).toEqual(["_snapshot:10", "quotes:11"]);
    // Verbindungsabbruch → Wiederverbindung mit since=11
    es.readyState = 2;
    es.onerror?.();
    expect(m.getStatus()).toBe("getrennt");
    vi.advanceTimersByTime(1000);
    expect((FakeES.last as FakeES).url).toContain("since=11");
  });

  it("Resync verbindet ohne since neu", () => {
    const m = new StreamManager((u) => new FakeES(u) as unknown as EventSource);
    m.subscribe(["alerts"], [], () => {});
    vi.advanceTimersByTime(200);
    const es = FakeES.last as FakeES;
    es.onmessage?.({ data: JSON.stringify({ seq: 5, channel: "alerts", ts: "", data: {} }) });
    es.emit("resync", {});
    expect(es.closed).toBe(true);
    expect((FakeES.last as FakeES).url).not.toContain("since");
  });

  it("meldet eine Störung erst nach 15 s Trennung", () => {
    const m = new StreamManager((u) => new FakeES(u) as unknown as EventSource);
    m.subscribe(["quotes"], [], () => {});
    vi.advanceTimersByTime(200);
    const es = FakeES.last as FakeES;
    es.onopen?.();
    es.readyState = 2;
    es.onerror?.();
    vi.advanceTimersByTime(14_000);
    expect(m.isDegraded()).toBe(false);
    vi.advanceTimersByTime(1_100);
    expect(m.isDegraded()).toBe(true);
    (FakeES.last as FakeES).onopen?.();
    expect(m.isDegraded()).toBe(false);
  });
});
