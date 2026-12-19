/** Skalen- und Statistikhilfen (rein). */
import { scaleLinear } from "d3-scale";

export function finite(values: (number | null | undefined)[]): number[] {
  return values.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
}

export function extent(values: (number | null | undefined)[]): [number, number] | null {
  const f = finite(values);
  if (!f.length) return null;
  let lo = f[0];
  let hi = f[0];
  for (const v of f) {
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  return [lo, hi];
}

/** Lineare Skala mit „schönen“ Grenzen; flache Domäne wird gespreizt. */
export function niceLinear(domain: [number, number], range: [number, number], ticks = 5) {
  let [lo, hi] = domain;
  if (lo === hi) {
    const pad = Math.abs(lo) * 0.05 || 1;
    lo -= pad;
    hi += pad;
  }
  return scaleLinear().domain([lo, hi]).range(range).nice(ticks);
}

export function quantile(sorted: number[], q: number): number {
  if (!sorted.length) return NaN;
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  return sorted[base + 1] !== undefined ? sorted[base] + rest * (sorted[base + 1] - sorted[base]) : sorted[base];
}

/**
 * Symmetrische Schranke für divergierende Farben: 95-%-Quantil der Beträge,
 * mindestens `min` (damit Rauschen um 0 nicht kräftig eingefärbt wird).
 */
export function symmetricBound(values: (number | null | undefined)[], min = 0.5, q = 0.95): number {
  const abs = finite(values).map(Math.abs).sort((a, b) => a - b);
  if (!abs.length) return min;
  return Math.max(min, quantile(abs, q));
}

/** Index des nächstgelegenen Werts in einer aufsteigend sortierten Liste. */
export function nearestIndex(sorted: number[], x: number): number {
  if (!sorted.length) return -1;
  let lo = 0;
  let hi = sorted.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] < x) lo = mid + 1;
    else hi = mid;
  }
  if (lo > 0 && Math.abs(sorted[lo - 1] - x) <= Math.abs(sorted[lo] - x)) return lo - 1;
  return lo;
}

/** Grobe Textbreite (px) für Beschriftungsentscheidungen ohne DOM-Messung. */
export function textWidth(text: string, fontSize = 12): number {
  let w = 0;
  for (const ch of text) w += /[\s.,:;|il1'!]/.test(ch) ? 0.3 : /[MWmw@%]/.test(ch) ? 0.85 : /[A-ZÄÖÜ0-9]/.test(ch) ? 0.64 : 0.55;
  return w * fontSize;
}

/** Teile kleiner als die Top-N werden zu „Sonstige“ zusammengefasst (feste Reihenfolge nach Wert). */
export function foldTail<T extends { label: string; value: number }>(items: T[], max: number, otherLabel = "Sonstige"): { label: string; value: number; folded?: T[] }[] {
  const valid = items.filter((i) => Number.isFinite(i.value) && i.value > 0).sort((a, b) => b.value - a.value);
  if (valid.length <= max) return valid;
  const head = valid.slice(0, max - 1);
  const tail = valid.slice(max - 1);
  return [...head, { label: otherLabel, value: tail.reduce((s, i) => s + i.value, 0), folded: tail }];
}
