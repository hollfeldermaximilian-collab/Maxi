/** Zeitumrechnung für Diagramme. Zeiten: ISO-String (UTC, "Z" optional), Datum "YYYY-MM-DD" oder Unix-Zeit. */

export type TimeInput = string | number | Date;

/** → Unix-Sekunden (UTC). Zahlen > 1e11 gelten als Millisekunden. NaN bei ungültiger Eingabe. */
export function toUnix(t: TimeInput): number {
  if (t instanceof Date) return Math.floor(t.getTime() / 1000);
  if (typeof t === "number") return t > 1e11 ? Math.floor(t / 1000) : Math.floor(t);
  const s = t.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const [y, m, d] = s.split("-").map(Number);
    return Date.UTC(y, m - 1, d) / 1000;
  }
  // ISO ohne Zeitzone → als UTC interpretieren (API liefert UTC)
  const iso = /[zZ]|[+-]\d{2}:?\d{2}$/.test(s) ? s : `${s}Z`;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : NaN;
}

/** Sortiert nach Zeit, entfernt ungültige Zeiten und Duplikate (letzter Wert gewinnt). */
export function sortUnique<T>(rows: T[], timeOf: (r: T) => TimeInput): { t: number; row: T }[] {
  const map = new Map<number, T>();
  for (const r of rows) {
    const t = toUnix(timeOf(r));
    if (Number.isFinite(t)) map.set(t, r);
  }
  return [...map.entries()].sort((a, b) => a[0] - b[0]).map(([t, row]) => ({ t, row }));
}

/** Intraday, wenn der kleinste Abstand unter einem Tag liegt. */
export function isIntraday(times: number[]): boolean {
  let min = Infinity;
  for (let i = 1; i < times.length; i++) min = Math.min(min, times[i] - times[i - 1]);
  return Number.isFinite(min) && min < 86_400;
}

/**
 * Normiert Serien auf prozentuale Veränderung ab gemeinsamem Start (spätester erster gültiger Wert
 * aller Serien). Werte vor dem Start entfallen, fehlende bleiben null (Lücke).
 */
export function normalizeToPct(series: { t: number; v: number | null }[][]): { t: number; v: number | null }[][] {
  const firsts = series.map((s) => s.find((p) => p.v !== null && Number.isFinite(p.v as number) && (p.v as number) !== 0)?.t);
  if (firsts.some((f) => f === undefined)) return series.map(() => []);
  const start = Math.max(...(firsts as number[]));
  return series.map((s) => {
    const base = s.find((p) => p.t >= start && p.v !== null && (p.v as number) !== 0)?.v as number | undefined;
    if (base === undefined) return [];
    return s.filter((p) => p.t >= start).map((p) => ({ t: p.t, v: p.v === null ? null : ((p.v as number) / base - 1) * 100 }));
  });
}
