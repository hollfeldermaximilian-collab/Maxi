"use client";
/**
 * Fächerdiagramm für Prognosebereiche (Monte Carlo, Szenarien): Verlauf + Quantilbänder 5/25/50/75/95.
 * Bänder sind Spannweiten, keine Punktprognosen; der Median ist gestrichelt.
 */
import { area as d3area, line as d3line } from "d3-shape";
import { useMemo, useState, type PointerEvent } from "react";

import { edgeLabel, ReferenceLine, YGrid } from "./lib/axis";
import { ChartEmpty, ChartFrame } from "./lib/ChartFrame";
import { withAlpha } from "./lib/color";
import { fmtDateSec, resolveFormat, type FormatSpec } from "./lib/format";
import { ChartLegend } from "./lib/Legend";
import { extent, nearestIndex, niceLinear, textWidth } from "./lib/scale";
import { useChartTheme } from "./lib/theme";
import { toUnix, type TimeInput } from "./lib/time";
import { timeScale, timeTicks } from "./lib/timeAxis";
import { ChartTooltip, TooltipRow, TooltipTitle } from "./lib/Tooltip";
import { useElementSize } from "./lib/useSize";

export interface FanBand {
  time: TimeInput;
  p5: number | null;
  p25: number | null;
  p50: number | null;
  p75: number | null;
  p95: number | null;
}
export interface FanChartProps {
  history: { time: TimeInput; value: number | null }[];
  bands: FanBand[];
  yFormat?: FormatSpec;
  height?: number;
  ariaLabel?: string;
}

const M = { top: 12, right: 12, bottom: 24 };

export function FanChart({ history, bands, yFormat, height = 260, ariaLabel = "Prognosebereich" }: FanChartProps) {
  const theme = useChartTheme();
  const [ref, { width }] = useElementSize<HTMLDivElement>();
  const [hover, setHover] = useState<{ i: number; px: number; py: number } | null>(null);
  const fy = resolveFormat(yFormat, "number");

  const model = useMemo(() => {
    const h = history.map((p) => ({ t: toUnix(p.time), v: p.value })).filter((p) => Number.isFinite(p.t)).sort((a, b) => a.t - b.t);
    const b = bands.map((p) => ({ ...p, t: toUnix(p.time) })).filter((p) => Number.isFinite(p.t)).sort((a, c) => a.t - c.t);
    const times = [...new Set([...h.map((p) => p.t), ...b.map((p) => p.t)])].sort((a, c) => a - c);
    const ext = extent([...h.map((p) => p.v), ...b.flatMap((p) => [p.p5, p.p95, p.p50])]);
    return { h, b, times, ext };
  }, [history, bands]);

  if (!model.ext || !model.times.length) {
    return (
      <div ref={ref}>
        <ChartEmpty height={height} />
      </div>
    );
  }
  const plotH = height - M.top - M.bottom;
  const y = niceLinear(model.ext, [M.top + plotH, M.top]);
  const yt = y.ticks(Math.max(3, Math.floor(plotH / 50)));
  const left = Math.max(28, ...yt.map((t) => textWidth(fy(t), 11))) + 10;
  const plotW = Math.max(10, width - left - M.right);
  const dom: [number, number] = [model.times[0], model.times[model.times.length - 1]];
  const xs = timeScale(dom, [left, left + plotW]);
  const x = (t: number) => xs(new Date(t * 1000));
  const ok = (v: number | null): v is number => typeof v === "number" && Number.isFinite(v);

  const histLine = d3line<{ t: number; v: number | null }>().defined((p) => ok(p.v)).x((p) => x(p.t)).y((p) => y(p.v as number))(model.h);
  const band = (lo: keyof FanBand, hi: keyof FanBand) =>
    d3area<(typeof model.b)[number]>()
      .defined((p) => ok(p[lo] as number | null) && ok(p[hi] as number | null))
      .x((p) => x(p.t))
      .y0((p) => y(p[lo] as number))
      .y1((p) => y(p[hi] as number))(model.b);
  const median = d3line<(typeof model.b)[number]>().defined((p) => ok(p.p50)).x((p) => x(p.t)).y((p) => y(p.p50 as number))(model.b);
  const start = model.b[0]?.t;
  const tt = plotW > 0 ? timeTicks(dom, plotW) : { ticks: [], format: () => "" };
  const px = model.times.map(x);

  const onMove = (e: PointerEvent<SVGRectElement>) => {
    const r = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
    const i = nearestIndex(px, e.clientX - r.left);
    if (i >= 0) setHover({ i, px: px[i], py: e.clientY - r.top });
  };
  const ht = hover ? model.times[hover.i] : null;
  const hHist = ht !== null ? model.h.find((p) => p.t === ht) : undefined;
  const hBand = ht !== null ? model.b.find((p) => p.t === ht) : undefined;

  const legend = (
    <ChartLegend
      items={[
        { id: "h", label: "Verlauf", color: theme.primary, kind: "line" },
        { id: "m", label: "Median", color: theme.primary, kind: "line", dashed: true },
        { id: "50", label: "50-%-Bereich", color: withAlpha(theme.primary, 0.24), kind: "rect" },
        { id: "90", label: "90-%-Bereich", color: withAlpha(theme.primary, 0.12), kind: "rect" },
      ]}
    />
  );
  const last = model.b[model.b.length - 1];
  return (
    <ChartFrame
      label={ariaLabel}
      summary={last ? `Am Ende: Median ${fy(last.p50)}, 90-%-Bereich ${fy(last.p5)} bis ${fy(last.p95)}` : undefined}
      legend={legend}
      table={{
        columns: ["Datum", "Wert", "P5", "P25", "P50", "P75", "P95"],
        rows: model.times.slice(-400).map((t) => {
          const hv = model.h.find((p) => p.t === t);
          const bv = model.b.find((p) => p.t === t);
          return [fmtDateSec(t), fy(hv?.v ?? null), fy(bv?.p5 ?? null), fy(bv?.p25 ?? null), fy(bv?.p50 ?? null), fy(bv?.p75 ?? null), fy(bv?.p95 ?? null)];
        }),
      }}
    >
      <div ref={ref} className="relative w-full" style={{ height }}>
        {width > 0 && (
          <svg width={width} height={height} className="block" style={{ fontFamily: theme.fontFamily }}>
            <YGrid ticks={yt} y={y} x0={left} x1={left + plotW} theme={theme} format={fy} />
            <line x1={left} x2={left + plotW} y1={M.top + plotH + 0.5} y2={M.top + plotH + 0.5} stroke={theme.axis} />
            {tt.ticks.map((d, i) => {
              const e = edgeLabel(xs(d), tt.format(d), width);
              return (
                <text key={i} x={e.x} y={M.top + plotH + 16} textAnchor={e.anchor} fontSize={11} fill={theme.muted}>
                  {tt.format(d)}
                </text>
              );
            })}
            <path d={band("p5", "p95") ?? undefined} fill={withAlpha(theme.primary, 0.12)} />
            <path d={band("p25", "p75") ?? undefined} fill={withAlpha(theme.primary, 0.12)} />
            <path d={histLine ?? undefined} fill="none" stroke={theme.primary} strokeWidth={2} strokeLinejoin="round" />
            <path d={median ?? undefined} fill="none" stroke={theme.primary} strokeWidth={2} strokeDasharray="5 4" />
            {start !== undefined && (
              <ReferenceLine x1={x(start)} x2={x(start)} y1={M.top + plotH} y2={M.top} theme={theme} label="Prognosebeginn" labelPos={{ x: x(start) + 4, y: M.top + 10 }} labelAnchor="start" />
            )}
            {hover && (
              <line x1={hover.px} x2={hover.px} y1={M.top} y2={M.top + plotH} stroke={theme.faint} pointerEvents="none" />
            )}
            <rect x={left} y={M.top} width={plotW} height={plotH} fill="transparent" onPointerMove={onMove} onPointerLeave={() => setHover(null)} />
          </svg>
        )}
        {hover && ht !== null && (
          <ChartTooltip x={hover.px} y={hover.py} width={width} height={height}>
            <TooltipTitle>{fmtDateSec(ht)}</TooltipTitle>
            {hHist && <TooltipRow color={theme.primary} value={fy(hHist.v)} label="Verlauf" />}
            {hBand && (
              <>
                <TooltipRow kind="rect" color={withAlpha(theme.primary, 0.12)} value={`${fy(hBand.p5)} – ${fy(hBand.p95)}`} label="90 %" />
                <TooltipRow kind="rect" color={withAlpha(theme.primary, 0.24)} value={`${fy(hBand.p25)} – ${fy(hBand.p75)}`} label="50 %" />
                <TooltipRow dashed color={theme.primary} value={fy(hBand.p50)} label="Median" />
              </>
            )}
          </ChartTooltip>
        )}
      </div>
    </ChartFrame>
  );
}
