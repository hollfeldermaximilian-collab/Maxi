"use client";
/** SVG-Achsen und Gitter (Haarlinien, durchgezogen, zurückhaltend). */
import type { ChartTheme } from "./theme";
import { textWidth } from "./scale";

export function YGrid({
  ticks,
  y,
  x0,
  x1,
  theme,
  format,
  labelX,
}: {
  ticks: number[];
  y: (v: number) => number;
  x0: number;
  x1: number;
  theme: ChartTheme;
  format: (v: number) => string;
  labelX?: number;
}) {
  return (
    <g aria-hidden>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={x0} x2={x1} y1={Math.round(y(t)) + 0.5} y2={Math.round(y(t)) + 0.5} stroke={theme.grid} strokeWidth={1} />
          <text x={labelX ?? x0 - 6} y={y(t)} dy="0.32em" textAnchor="end" fontSize={11} fill={theme.muted} className="tabular-nums">
            {format(t)}
          </text>
        </g>
      ))}
    </g>
  );
}

export function XAxis({
  ticks,
  x,
  y0,
  theme,
  format,
  baseline = true,
  x0,
  x1,
}: {
  ticks: (number | Date | string)[];
  x: (v: never) => number;
  y0: number;
  theme: ChartTheme;
  format: (v: never) => string;
  baseline?: boolean;
  x0: number;
  x1: number;
}) {
  return (
    <g aria-hidden>
      {baseline && <line x1={x0} x2={x1} y1={Math.round(y0) + 0.5} y2={Math.round(y0) + 0.5} stroke={theme.axis} strokeWidth={1} />}
      {ticks.map((t, i) => {
        const text = format(t as never);
        const e = edgeLabel(x(t as never), text, x1 + 40);
        return (
          <text key={i} x={e.x} y={y0 + 16} textAnchor={e.anchor} fontSize={11} fill={theme.muted} className="tabular-nums">
            {text}
          </text>
        );
      })}
    </g>
  );
}

/** Achsenbeschriftung am Rand: Anker so wählen, dass der Text vollständig sichtbar bleibt. */
export function edgeLabel(x: number, text: string, svgWidth: number, fontSize = 11, pad = 2): { x: number; anchor: "start" | "middle" | "end" } {
  const half = textWidth(text, fontSize) / 2;
  if (x + half > svgWidth - pad) return { x: Math.min(x, svgWidth - pad), anchor: "end" };
  if (x - half < pad) return { x: Math.max(x, pad), anchor: "start" };
  return { x, anchor: "middle" };
}

/** Referenzlinie: 1,5 px gestrichelt in Sekundärtinte, mit Name und Zahl am Ende. */
export function ReferenceLine({
  x1,
  x2,
  y1,
  y2,
  theme,
  label,
  labelAnchor = "end",
  labelPos,
}: {
  x1: number;
  x2: number;
  y1: number;
  y2: number;
  theme: ChartTheme;
  label?: string;
  labelAnchor?: "start" | "end" | "middle";
  labelPos?: { x: number; y: number };
}) {
  return (
    <g>
      <line x1={x1} x2={x2} y1={y1} y2={y2} stroke={theme.muted} strokeWidth={1.5} strokeDasharray="6 4" />
      {label && (
        <text
          x={labelPos?.x ?? x2}
          y={labelPos?.y ?? y1 - 5}
          textAnchor={labelAnchor}
          fontSize={11}
          fill={theme.muted}
          className="tabular-nums"
          paintOrder="stroke"
          stroke={theme.bg}
          strokeWidth={3}
        >
          {label}
        </text>
      )}
    </g>
  );
}
