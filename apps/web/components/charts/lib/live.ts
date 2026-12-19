/**
 * Live-Kerze: einen Kurs-Tick auf die letzte Kerze anwenden (series.update statt Neuaufbau).
 *
 * - Gleiche Periode → Schluss = Tick, Hoch/Tief erweitert.
 * - Neue Periode → neue Kerze. Bei Tageskerzen werden Eröffnung/Hoch/Tief des Tages aus dem Kurs
 *   übernommen (Anbieterwerte), sonst beginnt die Kerze beim ersten Tick dieser Periode.
 * - Ältere Ticks ändern nichts (lightweight-charts erlaubt kein Aktualisieren älterer Punkte).
 * Perioden werden an der Zeitachse der vorhandenen Kerzen ausgerichtet (auch bei Versatz, z. B. +05:30).
 */
export interface LiveBar {
  t: number; // Unix-Sekunden (Kerzenbeginn)
  o: number | null;
  h: number | null;
  l: number | null;
  c: number | null;
  v: number | null;
}

export interface LiveTick {
  t: number; // Unix-Sekunden der Kurszeit
  price: number;
  dayOpen?: number | null;
  dayHigh?: number | null;
  dayLow?: number | null;
}

const SECONDS: Record<string, number> = {
  "1m": 60,
  "2m": 120,
  "5m": 300,
  "15m": 900,
  "30m": 1800,
  "60m": 3600,
  "90m": 5400,
  "1h": 3600,
  "4h": 14400,
  "1d": 86400,
  "1wk": 604800,
};

/** Periodenlänge in Sekunden (null = Kalendermonat o. Ä.). */
export function intervalSeconds(interval: string | null | undefined): number | null {
  if (!interval) return null;
  return SECONDS[interval] ?? null;
}

function num(v: number | null | undefined): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

function maxOf(...vals: (number | null | undefined)[]): number | null {
  const xs = vals.filter(num);
  return xs.length ? Math.max(...xs) : null;
}

function minOf(...vals: (number | null | undefined)[]): number | null {
  const xs = vals.filter(num);
  return xs.length ? Math.min(...xs) : null;
}

export function applyLiveTick(
  last: LiveBar | null | undefined,
  interval: number | null,
  tick: LiveTick,
): { op: "update" | "append" | "none"; bar: LiveBar | null } {
  if (!last || !num(last.c) || !num(tick.price) || tick.price <= 0 || !num(tick.t)) return { op: "none", bar: null };
  if (tick.t < last.t) return { op: "none", bar: null };
  const daily = interval === 86400;
  const sameBar = (): LiveBar => ({
    ...last,
    c: tick.price,
    h: maxOf(last.h, tick.price, daily ? tick.dayHigh : null),
    l: minOf(last.l, tick.price, daily ? tick.dayLow : null),
    o: last.o ?? (daily ? (tick.dayOpen ?? null) : null),
  });
  if (interval === null || interval >= 604800) {
    // Wochen/Monate: nur die laufende (letzte) Kerze fortschreiben
    if (interval !== null && tick.t >= last.t + interval) return { op: "none", bar: null };
    return { op: "update", bar: sameBar() };
  }
  const offset = ((last.t % interval) + interval) % interval;
  const bucket = Math.floor((tick.t - offset) / interval) * interval + offset;
  if (bucket < last.t) return { op: "none", bar: null };
  if (bucket === last.t) return { op: "update", bar: sameBar() };
  const open = daily && num(tick.dayOpen) ? tick.dayOpen : tick.price;
  return {
    op: "append",
    bar: {
      t: bucket,
      o: open,
      h: maxOf(open, tick.price, daily ? tick.dayHigh : null),
      l: minOf(open, tick.price, daily ? tick.dayLow : null),
      c: tick.price,
      v: null,
    },
  };
}

/** Kerzenabstand aus den Zeiten schätzen (Median der letzten Abstände; Wochenenden fallen heraus). */
export function inferIntervalSeconds(times: number[]): number | null {
  const n = times.length;
  if (n < 3) return null;
  const diffs: number[] = [];
  for (let i = Math.max(1, n - 30); i < n; i++) {
    const d = times[i] - times[i - 1];
    if (d > 0) diffs.push(d);
  }
  if (!diffs.length) return null;
  diffs.sort((a, b) => a - b);
  const med = diffs[Math.floor(diffs.length / 2)];
  if (med >= 27 * 86400) return null; // Monatskerzen: Kalendermonate
  return med;
}
