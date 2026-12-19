/**
 * Synthetische Beispieldaten für die Diagramm-Galerie. Deterministisch (fester Seed, festes Startdatum),
 * damit Server- und Client-Rendering übereinstimmen. KEINE Marktdaten, keine echten Instrumente.
 */
import type { OHLCV, Overlay, OverlayPoint, Pane } from "@/components/charts/PriceChart";

export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function normal(r: () => number) {
  const u = Math.max(1e-12, r());
  const v = r();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/** Werktage ab einem festen Datum als ISO-Strings (YYYY-MM-DD). */
export function weekdays(start: string, n: number): string[] {
  const out: string[] = [];
  const d = new Date(`${start}T00:00:00Z`);
  while (out.length < n) {
    const wd = d.getUTCDay();
    if (wd !== 0 && wd !== 6) out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

export function ohlcv(seed: number, n = 320, start = 100): OHLCV[] {
  const r = rng(seed);
  const days = weekdays("2025-01-02", n);
  let close = start;
  return days.map((time, i) => {
    // sichtbare Datenlücke (fehlende Kurse werden NICHT als 0 erfunden)
    if (i >= 140 && i < 143) return { time, open: null, high: null, low: null, close: null, volume: null };
    const drift = 0.0004 + (i > 200 ? 0.0008 : 0);
    const ret = drift + 0.016 * normal(r);
    const open = close * (1 + 0.004 * normal(r));
    close = Math.max(1, close * (1 + ret));
    const high = Math.max(open, close) * (1 + Math.abs(0.007 * normal(r)));
    const low = Math.min(open, close) * (1 - Math.abs(0.007 * normal(r)));
    const volume = Math.round(1_200_000 * (1 + 0.5 * Math.abs(normal(r))) * (Math.abs(ret) > 0.03 ? 2 : 1));
    return { time, open, high, low, close, volume };
  });
}

function sma(values: (number | null)[], n: number): (number | null)[] {
  return values.map((_, i) => {
    if (i < n - 1) return null;
    const w = values.slice(i - n + 1, i + 1);
    if (w.some((v) => v === null)) return null;
    return (w as number[]).reduce((s, v) => s + v, 0) / n;
  });
}
function ema(values: (number | null)[], n: number): (number | null)[] {
  const k = 2 / (n + 1);
  let prev: number | null = null;
  return values.map((v) => {
    if (v === null) return prev;
    prev = prev === null ? v : v * k + prev * (1 - k);
    return prev;
  });
}

export function indicators(data: OHLCV[]): { overlays: Overlay[]; panes: Pane[] } {
  const closes = data.map((d) => d.close);
  const t = data.map((d) => d.time);
  const s20 = sma(closes, 20);
  const s50 = sma(closes, 50);
  const bb: OverlayPoint[] = closes.map((_, i) => {
    const m = s20[i];
    if (m === null) return { time: t[i], upper: null, lower: null, middle: null };
    const w = closes.slice(i - 19, i + 1) as number[];
    const sd = Math.sqrt(w.reduce((s, v) => s + (v - m) ** 2, 0) / 20);
    return { time: t[i], upper: m + 2 * sd, lower: m - 2 * sd, middle: m };
  });
  // RSI 14 (Wilder)
  let ag = 0;
  let al = 0;
  const rsi: OverlayPoint[] = closes.map((c, i) => {
    const p = closes[i - 1];
    if (i === 0 || c === null || p === null || p === undefined) return { time: t[i], value: null };
    const ch = c - p;
    ag = (ag * 13 + Math.max(0, ch)) / 14;
    al = (al * 13 + Math.max(0, -ch)) / 14;
    return { time: t[i], value: i < 15 ? null : al === 0 ? 100 : 100 - 100 / (1 + ag / al) };
  });
  const e12 = ema(closes, 12);
  const e26 = ema(closes, 26);
  const macd = closes.map((c, i) => (c === null || e12[i] === null || e26[i] === null || i < 26 ? null : (e12[i] as number) - (e26[i] as number)));
  const sig = ema(macd, 9);
  return {
    overlays: [
      { id: "sma20", label: "SMA 20", kind: "line", data: s20.map((v, i) => ({ time: t[i], value: v })) },
      { id: "sma50", label: "SMA 50", kind: "line", data: s50.map((v, i) => ({ time: t[i], value: v })) },
      { id: "bb", label: "Bollinger 20/2", kind: "band", data: bb, visible: false },
    ],
    panes: [
      { id: "rsi", label: "RSI 14", height: 110, range: [0, 100], levels: [{ price: 70, label: "70" }, { price: 30, label: "30" }], series: [{ id: "rsi", label: "RSI 14", kind: "line", data: rsi }] },
      {
        id: "macd",
        label: "MACD 12/26/9",
        height: 120,
        levels: [{ price: 0 }],
        series: [
          { id: "hist", label: "Histogramm", kind: "histogram", data: macd.map((v, i) => ({ time: t[i], value: v === null || sig[i] === null ? null : v - (sig[i] as number) })) },
          { id: "macd", label: "MACD", kind: "line", data: macd.map((v, i) => ({ time: t[i], value: v })) },
          { id: "signal", label: "Signal", kind: "line", data: sig.map((v, i) => ({ time: t[i], value: i < 34 ? null : v })) },
        ],
      },
    ],
  };
}

export function walk(seed: number, n: number, start = 100, vol = 0.012, drift = 0.0003): number[] {
  const r = rng(seed);
  let v = start;
  return Array.from({ length: n }, () => (v = v * (1 + drift + vol * normal(r))));
}
