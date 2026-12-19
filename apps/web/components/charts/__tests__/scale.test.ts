import { describe, expect, it } from "vitest";

import { computeBins } from "../Histogram";
import { barPath } from "../lib/bars";
import { extent, finite, foldTail, nearestIndex, niceLinear, quantile, symmetricBound, textWidth } from "../lib/scale";
import { labelFit, layoutTreemap } from "../lib/treemapLayout";

describe("Skalen", () => {
  it("finite/extent ignorieren Lücken", () => {
    expect(finite([1, null, undefined, Number.NaN, 3])).toEqual([1, 3]);
    expect(extent([null, 5, -2, undefined])).toEqual([-2, 5]);
    expect(extent([null, undefined])).toBeNull();
  });
  it("niceLinear rundet Grenzen und spreizt flache Domänen", () => {
    const s = niceLinear([0.3, 9.7], [0, 100]);
    expect(s.domain()).toEqual([0, 10]);
    const flat = niceLinear([5, 5], [0, 100]);
    const [lo, hi] = flat.domain();
    expect(lo).toBeLessThan(5);
    expect(hi).toBeGreaterThan(5);
    const zero = niceLinear([0, 0], [0, 100]).domain();
    expect(zero[0]).toBeLessThan(0);
    expect(zero[1]).toBeGreaterThan(0);
  });
  it("quantile interpoliert linear", () => {
    expect(quantile([1, 2, 3, 4], 0.5)).toBe(2.5);
    expect(quantile([7], 0.9)).toBe(7);
    expect(Number.isNaN(quantile([], 0.5))).toBe(true);
  });
  it("symmetricBound: 95-%-Quantil der Beträge, mindestens min", () => {
    expect(symmetricBound([0.1, -0.2, 0.05])).toBe(0.5);
    const vals = Array.from({ length: 101 }, (_, i) => (i % 2 ? -i : i) / 10);
    const b = symmetricBound(vals);
    expect(b).toBeCloseTo(9.5, 5);
    // Ausreißer dominieren die Domäne nicht
    expect(symmetricBound([...vals, 1000])).toBeLessThan(20);
    expect(symmetricBound([null, undefined], 1)).toBe(1);
  });
  it("nearestIndex findet den nächsten Wert", () => {
    const xs = [0, 10, 20, 30];
    expect(nearestIndex(xs, 14)).toBe(1);
    expect(nearestIndex(xs, 16)).toBe(2);
    expect(nearestIndex(xs, -5)).toBe(0);
    expect(nearestIndex(xs, 99)).toBe(3);
    expect(nearestIndex([], 1)).toBe(-1);
  });
  it("textWidth wächst mit Länge und Schriftgröße", () => {
    expect(textWidth("ABCDEF", 12)).toBeGreaterThan(textWidth("ABC", 12));
    expect(textWidth("ABC", 14)).toBeGreaterThan(textWidth("ABC", 11));
  });
  it("foldTail fasst den Rest zu „Sonstige“ zusammen und verwirft Nicht-Positive", () => {
    const items = [5, 4, 3, 2, 1, 0, -1].map((value, i) => ({ label: `T${i}`, value }));
    const out = foldTail(items, 4);
    expect(out.map((o) => o.label)).toEqual(["T0", "T1", "T2", "Sonstige"]);
    expect(out[3].value).toBe(3);
    expect(out[3].folded?.map((f) => f.label)).toEqual(["T3", "T4"]);
    expect(foldTail(items.slice(0, 3), 4)).toHaveLength(3);
  });
});

describe("Balkenpfad", () => {
  it("rundet nur das Datenende", () => {
    const top = barPath(0, 20, 100, 10, "top");
    expect(top.startsWith("M0,100V14")).toBe(true);
    expect(top).toContain("Q0,10 4,10");
    const right = barPath(0, 50, 0, 16, "right");
    expect(right.startsWith("M0,0H46")).toBe(true);
    expect(barPath(0, 0, 0, 10, "top")).toBe("");
  });
  it("begrenzt den Radius bei schmalen Balken", () => {
    const p = barPath(0, 4, 100, 0, "top");
    expect(p).toContain("Q0,0 2,0");
  });
});

describe("Histogramm-Klassen", () => {
  it("zählt alle gültigen Werte genau einmal", () => {
    const values = Array.from({ length: 200 }, (_, i) => Math.sin(i) * 3);
    const bins = computeBins(values, 20);
    expect(bins.reduce((s, b) => s + b.count, 0)).toBe(200);
    for (const b of bins) expect(b.x1).toBeGreaterThan(b.x0);
  });
  it("liefert für leere Eingaben keine Klassen", () => {
    expect(computeBins([], 10)).toEqual([]);
  });
});

describe("Treemap-Layout", () => {
  const items = [
    { id: "a", label: "A", size: 50, value: 1.2, group: "G1" },
    { id: "b", label: "B", size: 30, value: -0.5, group: "G1" },
    { id: "c", label: "C", size: 20, value: null, group: "G2" },
    { id: "d", label: "D", size: 0, value: 3 },
    { id: "e", label: "E", size: null, value: 3 },
  ];
  it("Fläche proportional zum Gewicht; ungültige Gewichte ausgeschlossen", () => {
    const { cells, excluded } = layoutTreemap(items, 400, 300, 0, 0);
    expect(excluded).toBe(2);
    expect(cells).toHaveLength(3);
    const area = (c: (typeof cells)[number]) => (c.x1 - c.x0) * (c.y1 - c.y0);
    const total = cells.reduce((s, c) => s + area(c), 0);
    const a = cells.find((c) => c.id === "a")!;
    expect(area(a) / total).toBeCloseTo(0.5, 1);
    expect(a.share).toBeCloseTo(0.5, 5);
    for (const c of cells) {
      expect(c.x0).toBeGreaterThanOrEqual(0);
      expect(c.x1).toBeLessThanOrEqual(400);
      expect(c.y1).toBeLessThanOrEqual(300);
    }
  });
  it("gruppiert nach group", () => {
    const { groups } = layoutTreemap(items, 400, 300);
    expect(groups.map((g) => g.name).sort()).toEqual(["G1", "G2"]);
  });
  it("beschriftet nur, wenn Platz ist", () => {
    expect(labelFit(100, 60, 40, 40)).toBe("both");
    expect(labelFit(100, 20, 40, 40)).toBe("label");
    expect(labelFit(30, 60, 40, 40)).toBe("none");
  });
});
