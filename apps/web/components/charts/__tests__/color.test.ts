import { describe, expect, it } from "vitest";

import { contrast, divergingColor, mix, parseColor, relLuminance, textOn, toHex, withAlpha } from "../lib/color";
import { CATEGORICAL, CORRELATION, SCATTER_GROUPS, seriesColor } from "../lib/palette";

describe("Farbhilfen", () => {
  it("parst Hex, Kurz-Hex und rgb()", () => {
    expect(parseColor("#ff0000")).toEqual([255, 0, 0]);
    expect(parseColor("#0f0")).toEqual([0, 255, 0]);
    expect(parseColor("rgb(1, 2, 3)")).toEqual([1, 2, 3]);
    expect(parseColor("rgba(10,20,30,0.5)")).toEqual([10, 20, 30]);
    expect(parseColor("kein-farbwert")).toBeNull();
    expect(toHex([255, 128, 0])).toBe("#ff8000");
  });

  it("mischt linear und setzt Transparenz", () => {
    expect(mix("#000000", "#ffffff", 0.5)).toBe("#808080");
    expect(withAlpha("#22c55e", 0.4)).toBe("rgba(34, 197, 94, 0.4)");
  });

  it("berechnet WCAG-Kontrast", () => {
    expect(relLuminance("#ffffff")).toBeCloseTo(1, 5);
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 1);
    expect(contrast("#f5f5f5", "#090909")).toBeGreaterThan(15);
  });

  it("wählt Beschriftung mit höherem Kontrast in Flächen", () => {
    expect(textOn("#111111")).toBe("#ffffff");
    expect(textOn("#f2a600")).toBe("#0b0b0b");
    expect(textOn("#ffffff")).toBe("#0b0b0b");
  });
});

describe("divergingColor (symmetrische Domäne)", () => {
  const NEG = "#ef4444";
  const MID = "#3a3a3a";
  const POS = "#22c55e";
  it("0 → Mittelton, ±Schranke → Enden, gekappt außerhalb", () => {
    expect(divergingColor(0, 2, NEG, MID, POS)).toBe(MID);
    expect(divergingColor(2, 2, NEG, MID, POS)).toBe(POS);
    expect(divergingColor(-2, 2, NEG, MID, POS)).toBe(NEG);
    expect(divergingColor(50, 2, NEG, MID, POS)).toBe(POS);
    expect(divergingColor(-50, 2, NEG, MID, POS)).toBe(NEG);
  });
  it("fehlende Werte ergeben keine Farbe (Lücke statt erfundener 0)", () => {
    expect(divergingColor(null, 2, NEG, MID, POS)).toBeNull();
    expect(divergingColor(undefined, 2, NEG, MID, POS)).toBeNull();
    expect(divergingColor(Number.NaN, 2, NEG, MID, POS)).toBeNull();
  });
  it("ist symmetrisch: gleicher Betrag → gleicher Abstand zum Mittelton", () => {
    const up = divergingColor(1, 2, NEG, MID, POS)!;
    const down = divergingColor(-1, 2, NEG, MID, POS)!;
    const dist = (a: string, b: string) => {
      const [r1, g1, b1] = parseColor(a)!;
      const [r2, g2, b2] = parseColor(b)!;
      return Math.hypot(r1 - r2, g1 - g2, b1 - b2);
    };
    // gleiche Mischstärke zum jeweiligen Ende
    expect(dist(up, MID) / dist(POS, MID)).toBeCloseTo(dist(down, MID) / dist(NEG, MID), 1);
  });
  it("Schranke ≤ 0 fällt auf 1 zurück", () => {
    expect(divergingColor(1, 0, NEG, MID, POS)).toBe(POS);
  });
});

describe("Palette", () => {
  it("hat feste Reihenfolge ohne Grün/Rot (reserviert für Auf/Ab)", () => {
    expect(CATEGORICAL.dark).toHaveLength(6);
    expect(CATEGORICAL.light).toHaveLength(6);
    expect(CATEGORICAL.dark[0]).toBe("#338ced");
    for (const hex of [...CATEGORICAL.dark, ...CATEGORICAL.light]) {
      expect(hex).not.toMatch(/^(#22c55e|#ef4444|#15803d|#b91c1c)$/i);
    }
    expect(SCATTER_GROUPS.dark).toHaveLength(3);
    expect(CORRELATION.dark.neg).not.toBe(CORRELATION.dark.pos);
  });
  it("seriesColor faltet Überlauf auf eine neutrale Farbe", () => {
    expect(seriesColor(0, "dark", "#777")).toBe(CATEGORICAL.dark[0]);
    expect(seriesColor(6, "dark", "#777")).toBe("#777");
  });
});
