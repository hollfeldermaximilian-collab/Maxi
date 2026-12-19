import { describe, expect, it } from "vitest";

import { mergeLive } from "./live";

const fr = (status: string) => ({ status, label: status }) as never;

describe("mergeLive", () => {
  it("bezieht die Veränderung auf den Referenzschluss", () => {
    const row = { instrument_id: 1, price: 100, change: 0, change_pct: 0, reference_close: 100, seq: 5, freshness: fr("schluss") };
    const live = { instrument_id: 1, price: 102, change: 9, change_pct: 9, reference_close: 93, seq: 6, freshness: fr("live") } as never;
    const out = mergeLive(row, live);
    expect(out.price).toBe(102);
    expect(out.change).toBeCloseTo(2);
    expect(out.change_pct).toBeCloseTo(2);
    expect(out.freshness).toEqual(fr("live"));
  });
  it("ignoriert ältere Stream-Ereignisse", () => {
    const row = { instrument_id: 1, price: 100, reference_close: 99, seq: 9, freshness: fr("live") };
    const live = { instrument_id: 1, price: 50, seq: 3, freshness: fr("live") } as never;
    expect(mergeLive(row, live).price).toBe(100);
  });
  it("entfernt Werte ohne Anzeigelizenz statt sie zu ersetzen", () => {
    const row = { instrument_id: 1, price: 100, change: 1, change_pct: 1, reference_close: 99, seq: 9, freshness: fr("schluss") };
    const live = { instrument_id: 1, price: null, restricted: true, seq: 10, freshness: fr("nicht_lizenziert") } as never;
    const out = mergeLive(row, live);
    expect(out.price).toBeNull();
    expect(out.change).toBeNull();
    expect(out.change_pct).toBeNull();
    expect(out.freshness).toEqual(fr("nicht_lizenziert"));
  });
  it("erkennt gesperrte Kurse auch nur am Status (zentrale Schwärzung ohne restricted-Flag)", () => {
    const row = { instrument_id: 1, price: 100, reference_close: 99, seq: 9, freshness: fr("schluss") };
    const live = { instrument_id: 1, freshness: fr("nicht_lizenziert") } as never;
    expect(mergeLive(row, live).price).toBeNull();
  });
});
