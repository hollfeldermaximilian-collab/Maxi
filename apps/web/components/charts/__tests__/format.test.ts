import { describe, expect, it } from "vitest";

import { DASH, fmtCompact, fmtNum, fmtPct, fmtPrice, fmtRatio, resolveFormat } from "../lib/format";
import { isIntraday, normalizeToPct, sortUnique, toUnix } from "../lib/time";

describe("Formatierung de-DE", () => {
  it("Zahlen, Preise, Prozent", () => {
    expect(fmtNum(1234.5)).toBe("1.234,50");
    expect(fmtPrice(25464.884)).toBe("25.464,88");
    expect(fmtPrice(0.012345)).toBe("0,0123");
    expect(fmtPct(1.234)).toBe("1,23 %");
    expect(fmtPct(1.234, 2, true)).toBe("+1,23 %");
    expect(fmtPct(-0.5, 1, true)).toBe("-0,5 %");
    expect(fmtPct(0, 2, true)).toBe("0,00 %");
    expect(fmtRatio(0.0123)).toBe("1,23 %");
  });
  it("kompakt mit deutschen Einheiten", () => {
    expect(fmtCompact(1_234_567)).toBe("1,23 Mio.");
    expect(fmtCompact(2_500_000_000)).toBe("2,5 Mrd.");
    expect(fmtCompact(950)).toBe("950");
  });
  it("fehlende Werte → Gedankenstrich, nie 0", () => {
    for (const f of [fmtNum, fmtPrice, fmtPct, fmtRatio, fmtCompact]) {
      expect(f(null)).toBe(DASH);
      expect(f(undefined)).toBe(DASH);
      expect(f(Number.NaN)).toBe(DASH);
    }
    expect(resolveFormat((v) => `${v}!`)(null)).toBe(DASH);
  });
  it("resolveFormat kennt Voreinstellungen", () => {
    expect(resolveFormat("pctSigned")(2)).toBe("+2,00 %");
    expect(resolveFormat("integer")(1234.6)).toBe("1.235");
    expect(resolveFormat("ratio")(0.5)).toBe("50,00 %");
    expect(resolveFormat(undefined, "compact")(5_000)).toBe("5 Tsd.");
  });
});

describe("Zeit", () => {
  it("toUnix: Datum, ISO (mit/ohne Zone), Sekunden, Millisekunden", () => {
    expect(toUnix("2025-01-02")).toBe(Date.UTC(2025, 0, 2) / 1000);
    expect(toUnix("2025-01-02T10:00:00Z")).toBe(Date.UTC(2025, 0, 2, 10) / 1000);
    expect(toUnix("2025-01-02T10:00:00")).toBe(Date.UTC(2025, 0, 2, 10) / 1000);
    expect(toUnix("2025-01-02T11:00:00+01:00")).toBe(Date.UTC(2025, 0, 2, 10) / 1000);
    expect(toUnix(1_735_812_000)).toBe(1_735_812_000);
    expect(toUnix(1_735_812_000_000)).toBe(1_735_812_000);
    expect(Number.isNaN(toUnix("unsinn"))).toBe(true);
  });
  it("sortUnique sortiert, entfernt Ungültiges und Duplikate (letzter gewinnt)", () => {
    const out = sortUnique(
      [
        { time: "2025-01-03", v: 3 },
        { time: "2025-01-01", v: 1 },
        { time: "kaputt", v: 9 },
        { time: "2025-01-03", v: 4 },
      ],
      (r) => r.time,
    );
    expect(out.map((o) => o.row.v)).toEqual([1, 4]);
  });
  it("isIntraday", () => {
    expect(isIntraday([0, 86_400, 172_800])).toBe(false);
    expect(isIntraday([0, 3_600, 7_200])).toBe(true);
    expect(isIntraday([0])).toBe(false);
  });
  it("normalizeToPct: gemeinsamer Start, Lücken bleiben null", () => {
    const a = [
      { t: 1, v: 100 },
      { t: 2, v: 110 },
      { t: 3, v: null },
      { t: 4, v: 121 },
    ];
    const b = [
      { t: 2, v: 50 },
      { t: 3, v: 55 },
      { t: 4, v: 45 },
    ];
    const [na, nb] = normalizeToPct([a, b]);
    expect(na[0]).toEqual({ t: 2, v: 0 });
    expect(na[1]).toEqual({ t: 3, v: null });
    expect(na[2].v).toBeCloseTo(10, 10);
    expect(nb.map((p) => p.v)).toEqual([0, expect.closeTo(10, 10), expect.closeTo(-10, 10)]);
    expect(normalizeToPct([a, [{ t: 1, v: null }]])).toEqual([[], []]);
  });
});
