/** Zeitachsen-Ticks (UTC) mit deutscher Beschriftung. */
import { scaleUtc } from "d3-scale";

import { fmtTickDate } from "./format";

export function timeScale(domainSec: [number, number], range: [number, number]) {
  const [a, b] = domainSec;
  return scaleUtc()
    .domain([new Date(a * 1000), new Date((b === a ? a + 86_400 : b) * 1000)])
    .range(range);
}

export function granularity(spanSec: number): "year" | "month" | "day" | "time" {
  if (spanSec > 3 * 365 * 86_400) return "year";
  if (spanSec > 75 * 86_400) return "month";
  if (spanSec > 2 * 86_400) return "day";
  return "time";
}

export function timeTicks(domainSec: [number, number], width: number): { ticks: Date[]; format: (d: Date) => string } {
  const s = timeScale(domainSec, [0, width]);
  const g = granularity(domainSec[1] - domainSec[0]);
  const count = Math.max(2, Math.floor(width / (g === "day" ? 80 : 90)));
  const ticks = s.ticks(count);
  const utc = g !== "time";
  return { ticks, format: (d: Date) => fmtTickDate(d, g, utc) };
}
