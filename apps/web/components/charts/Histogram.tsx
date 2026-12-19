"use client";
/** Histogramm (z. B. Renditeverteilung) mit Referenzmarken (z. B. VaR/CVaR). */
import { bin } from "d3-array";
import { useMemo, useState } from "react";

import { edgeLabel, ReferenceLine, YGrid } from "./lib/axis";
import { barPath } from "./lib/bars";
import { ChartEmpty, ChartFrame } from "./lib/ChartFrame";
import { resolveFormat, type FormatSpec } from "./lib/format";
import { extent, finite, niceLinear, textWidth } from "./lib/scale";
import { useChartTheme } from "./lib/theme";
import { ChartTooltip, TooltipRow, TooltipTitle } from "./lib/Tooltip";
import { useElementSize } from "./lib/useSize";

export interface HistogramProps {
  values: (number | null)[];
  bins?: number;
  xFormat?: FormatSpec;
  markers?: { x: number; label: string }[];
  height?: number;
  ariaLabel?: string;
}

export function computeBins(values: number[], bins: number) {
  const ext = extent(values);
  if (!ext) return [];
  const scale = niceLinear(ext, [0, 1], bins);
  const [lo, hi] = scale.domain();
  // nur innere Schwellen – sonst entsteht an der Domänengrenze eine leere Null-Breite-Klasse
  const thresholds = scale.ticks(bins).filter((t) => t > lo && t < hi);
  return bin()
    .domain([lo, hi])
    .thresholds(thresholds)(finite(values))
    .map((b) => ({ x0: b.x0 as number, x1: b.x1 as number, count: b.length }));
}

export function Histogram({ values, bins = 30, xFormat, markers = [], height = 220, ariaLabel = "Häufigkeitsverteilung" }: HistogramProps) {
  const theme = useChartTheme();
  const [ref, { width }] = useElementSize<HTMLDivElement>();
  const [hover, setHover] = useState<{ i: number; x: number; y: number } | null>(null);
  const fx = resolveFormat(xFormat, "number");
  const clean = useMemo(() => finite(values), [values]);
  const data = useMemo(() => (clean.length ? computeBins(clean, bins) : []), [clean, bins]);

  if (!data.length) {
    return (
      <div ref={ref}>
        <ChartEmpty height={height} />
      </div>
    );
  }
  const M = { top: 10 + 13 * Math.max(1, Math.min(3, markers.length)), right: 10, bottom: 26 };
  const plotH = height - M.top - M.bottom;
  const maxC = Math.max(...data.map((d) => d.count));
  const y = niceLinear([0, maxC], [M.top + plotH, M.top]);
  const ticks = y.ticks(Math.max(2, Math.floor(plotH / 45))).filter((t) => Number.isInteger(t));
  const left = Math.max(24, ...ticks.map((t) => textWidth(String(t), 11))) + 10;
  const plotW = Math.max(20, width - left - M.right);
  const xlo = Math.min(data[0].x0, ...markers.map((m) => m.x));
  const xhi = Math.max(data[data.length - 1].x1, ...markers.map((m) => m.x));
  const x = niceLinear([xlo, xhi], [left, left + plotW]);
  const xt = x.ticks(Math.max(2, Math.floor(plotW / 80)));

  return (
    <ChartFrame
      label={ariaLabel}
      summary={`${clean.length} Werte in ${data.length} Klassen${markers.length ? "; Marken: " + markers.map((m) => `${m.label} ${fx(m.x)}`).join(", ") : ""}`}
      table={{ columns: ["Von", "Bis", "Anzahl"], rows: data.map((d) => [fx(d.x0), fx(d.x1), d.count]) }}
    >
      <div ref={ref} className="relative w-full" style={{ height }}>
        {width > 0 && (
          <svg width={width} height={height} className="block" style={{ fontFamily: theme.fontFamily }}>
            <YGrid ticks={ticks} y={y} x0={left} x1={left + plotW} theme={theme} format={(v) => String(v)} />
            <line x1={left} x2={left + plotW} y1={M.top + plotH + 0.5} y2={M.top + plotH + 0.5} stroke={theme.axis} />
            {xt.map((t) => {
              const e = edgeLabel(x(t), fx(t), width);
              return (
                <text key={t} x={e.x} y={M.top + plotH + 16} textAnchor={e.anchor} fontSize={11} fill={theme.muted} className="tabular-nums">
                  {fx(t)}
                </text>
              );
            })}
            {data.map((d, i) => {
              const x0 = x(d.x0) + 1;
              const x1 = x(d.x1) - 1;
              return (
                <g
                  key={i}
                  onPointerMove={(e) => {
                    const r = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
                    setHover({ i, x: e.clientX - r.left, y: e.clientY - r.top });
                  }}
                  onPointerLeave={() => setHover(null)}
                >
                  <rect x={x(d.x0)} y={M.top} width={Math.max(1, x(d.x1) - x(d.x0))} height={plotH} fill={hover?.i === i ? theme.surface2 : "transparent"} />
                  {d.count > 0 && <path d={barPath(x0, Math.max(x0 + 1, x1), y(0), y(d.count), "top")} fill={theme.primarySoft} />}
                </g>
              );
            })}
            {markers.map((m, i) => (
              <ReferenceLine
                key={i}
                x1={x(m.x)}
                x2={x(m.x)}
                y1={M.top + plotH}
                y2={4 + 13 * (i % 3)}
                theme={theme}
                label={`${m.label}: ${fx(m.x)}`}
                labelAnchor={x(m.x) > left + plotW * 0.6 ? "end" : "start"}
                labelPos={{ x: x(m.x) + (x(m.x) > left + plotW * 0.6 ? -4 : 4), y: 12 + 13 * (i % 3) }}
              />
            ))}
          </svg>
        )}
        {hover && data[hover.i] && (
          <ChartTooltip x={hover.x} y={hover.y} width={width} height={height}>
            <TooltipTitle>
              {fx(data[hover.i].x0)} bis {fx(data[hover.i].x1)}
            </TooltipTitle>
            <TooltipRow kind="rect" color={theme.primarySoft} value={data[hover.i].count} label="Anzahl" />
          </ChartTooltip>
        )}
      </div>
    </ChartFrame>
  );
}
