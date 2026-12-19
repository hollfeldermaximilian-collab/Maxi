import { describe, expect, it } from "vitest";

import { applyLiveTick, inferIntervalSeconds, intervalSeconds, type LiveBar } from "../lib/live";

// Synthetische Testdaten – keine Marktdaten.
const t = (iso: string) => Date.parse(iso) / 1000;
const bar = (iso: string, c = 100): LiveBar => ({ t: t(iso), o: 99, h: 101, l: 98, c, v: 1000 });

describe("applyLiveTick", () => {
  it("aktualisiert die laufende Minutenkerze und beginnt die nächste", () => {
    const last = bar("2026-12-16T10:30:00Z");
    const up = applyLiveTick(last, 60, { t: t("2026-12-16T10:30:42Z"), price: 102 });
    expect(up.op).toBe("update");
    expect(up.bar).toMatchObject({ t: last.t, o: 99, h: 102, l: 98, c: 102, v: 1000 });
    const nx = applyLiveTick(up.bar, 60, { t: t("2026-12-16T10:31:03Z"), price: 101.5 });
    expect(nx.op).toBe("append");
    expect(nx.bar).toMatchObject({ t: t("2026-12-16T10:31:00Z"), o: 101.5, h: 101.5, l: 101.5, c: 101.5, v: null });
  });
  it("ignoriert ältere Ticks", () => {
    const last = bar("2026-12-16T10:30:00Z");
    expect(applyLiveTick(last, 60, { t: t("2026-12-16T10:29:59Z"), price: 1 }).op).toBe("none");
    expect(applyLiveTick(null, 60, { t: t("2026-12-16T10:31:00Z"), price: 1 }).op).toBe("none");
    expect(applyLiveTick(last, 60, { t: t("2026-12-16T10:31:00Z"), price: -1 }).op).toBe("none");
  });
  it("Tageskerze übernimmt Eröffnung/Hoch/Tief des Tages vom Anbieter", () => {
    const last = bar("2026-12-15T00:00:00Z");
    const r = applyLiveTick(last, 86400, { t: t("2026-12-16T10:30:00Z"), price: 103, dayOpen: 100.5, dayHigh: 104, dayLow: 100 });
    expect(r.op).toBe("append");
    expect(r.bar).toMatchObject({ t: t("2026-12-16T00:00:00Z"), o: 100.5, h: 104, l: 100, c: 103 });
    const same = applyLiveTick(r.bar, 86400, { t: t("2026-12-16T11:00:00Z"), price: 99.5, dayHigh: 104, dayLow: 99.5 });
    expect(same.op).toBe("update");
    expect(same.bar).toMatchObject({ o: 100.5, h: 104, l: 99.5, c: 99.5 });
  });
  it("richtet Perioden am Versatz der Kerzen aus (z. B. Stundenkerzen um :30)", () => {
    const last = bar("2026-12-16T09:30:00Z");
    expect(applyLiveTick(last, 3600, { t: t("2026-12-16T10:15:00Z"), price: 100 }).op).toBe("update");
    const r = applyLiveTick(last, 3600, { t: t("2026-12-16T10:31:00Z"), price: 100 });
    expect(r.op).toBe("append");
    expect(r.bar?.t).toBe(t("2026-12-16T10:30:00Z"));
  });
  it("Wochen-/Monatskerzen werden nur fortgeschrieben", () => {
    const last = bar("2026-12-14T00:00:00Z");
    expect(applyLiveTick(last, 604800, { t: t("2026-12-16T10:00:00Z"), price: 105 }).bar?.h).toBe(105);
    expect(applyLiveTick(last, 604800, { t: t("2026-12-22T10:00:00Z"), price: 105 }).op).toBe("none");
    expect(applyLiveTick(last, null, { t: t("2026-12-30T10:00:00Z"), price: 97 }).bar?.l).toBe(97);
  });
});

describe("Intervall", () => {
  it("aus Bezeichnung oder geschätzt", () => {
    expect(intervalSeconds("5m")).toBe(300);
    expect(intervalSeconds("1mo")).toBeNull();
    const days = [0, 1, 2, 3, 4, 7, 8, 9, 10, 11].map((d) => t("2026-12-01T00:00:00Z") + d * 86400);
    expect(inferIntervalSeconds(days)).toBe(86400);
    expect(inferIntervalSeconds([1, 2])).toBeNull();
  });
});
