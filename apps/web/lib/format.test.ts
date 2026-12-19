import { describe, expect, it } from "vitest";

import { DASH, fmtAge, fmtCompact, fmtDate, fmtMoney, fmtNumber, fmtPct, fmtPrice, fmtRelative, fmtSigned, toneOf } from "./format";

const nb = (s: string) => s.replace(/\u00a0|\u202f/g, " ");

describe("format", () => {
  it("gibt für fehlende Werte einen Strich zurück", () => {
    for (const f of [fmtNumber, fmtPrice, fmtPct, fmtSigned, fmtCompact, fmtAge]) {
      expect(f(null)).toBe(DASH);
      expect(f(undefined)).toBe(DASH);
      expect(f(Number.NaN)).toBe(DASH);
    }
    expect(fmtMoney(null)).toBe(DASH);
    expect(fmtMoney("abc")).toBe(DASH);
    expect(fmtDate(null)).toBe(DASH);
  });

  it("formatiert Zahlen deutsch", () => {
    expect(fmtNumber(1234.5, 2)).toBe("1.234,50");
    expect(nb(fmtPrice(187.2, "EUR"))).toBe("187,20 €");
    expect(fmtPrice(0.5)).toBe("0,5000");
    expect(fmtPrice(0.001234)).toBe("0,001234");
    expect(nb(fmtPrice(12, "XYZ1"))).toBe("12,00 XYZ1");
  });

  it("Prozent in Prozentpunkten mit Vorzeichen", () => {
    expect(nb(fmtPct(1.5))).toBe("+1,50 %");
    expect(nb(fmtPct(-0.25, 1))).toMatch(/^[-−]0,3 %$/);
    expect(nb(fmtPct(0))).toBe("0,00 %");
    expect(nb(fmtPct(2, 0, false))).toBe("2 %");
  });

  it("Geld aus Dezimal-String ohne Gleitkommaverlust", () => {
    expect(nb(fmtMoney("1234.56"))).toBe("1.234,56 €");
    expect(nb(fmtMoney(-5, "USD"))).toMatch(/5,00 \$/);
  });

  it("Datum ohne Zeitzonenverschiebung", () => {
    expect(fmtDate("2026-12-18")).toBe("18.12.2026");
  });

  it("relative Zeit und Alter", () => {
    const now = new Date("2026-12-18T12:00:00Z");
    expect(fmtRelative("2026-12-18T11:59:50Z", now)).toBe("gerade eben");
    expect(fmtRelative("2026-12-18T11:55:00Z", now)).toMatch(/vor 5 Min/);
    expect(fmtAge(30)).toBe("30 s");
    expect(fmtAge(180)).toBe("3 Min.");
  });

  it("toneOf", () => {
    expect(toneOf(1)).toBe("up");
    expect(toneOf(-1)).toBe("down");
    expect(toneOf(0)).toBe("flat");
    expect(toneOf(null)).toBe("none");
  });
});
