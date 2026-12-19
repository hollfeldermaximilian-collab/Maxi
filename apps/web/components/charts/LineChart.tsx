"use client";
/**
 * Liniendiagramm: eine Achse, mehrere Serien (Legende ab 2, Direktbeschriftung bei ≤4 gut getrennten Enden),
 * Crosshair mit Tooltip aller Serien, optionale Fläche (10 %) und Referenzlinie (baseline).
 */
import { scalePoint } from "d3-scale";
import { area as d3area, line as d3line } from "d3-shape";
import { useMemo, useState, type KeyboardEvent, type PointerEvent } from "react";

import { edgeLabel, ReferenceLine, YGrid } from "./lib/axis";
import { ChartEmpty, ChartFrame } from "./lib/ChartFrame";
import { withAlpha } from "./lib/color";
import { fmtDateSec, fmtDateTimeSec, resolveFormat, type FormatSpec } from "./lib/format";
import { ChartLegend } from "./lib/Legend";
import { extent, finite, nearestIndex, niceLinear, textWidth } from "./lib/scale";
import { useChartTheme } from "./lib/theme";
import { isIntraday, toUnix } from "./lib/time";
import { timeScale, timeTicks } from "./lib/timeAxis";
import { ChartTooltip, TooltipRow, TooltipTitle } from "./lib/Tooltip";
import { useElementSize } from "./lib/useSize";

export interface LinePoint {
  x: string | number | Date;
  y: number | null;
}
export interface LineSeriesSpec {
  label: string;
  data: LinePoint[];
  id?: string;
}
export interface LineChartProps {
  series: LineSeriesSpec[];
  xType?: "time" | "category";
  yFormat?: FormatSpec;
  xFormat?: (x: string | number) => string;
  height?: number;
  area?: boolean;
  /** Referenzlinie, z. B. 0 oder 100 */
  baseline?: number;
  baselineLabel?: string;
  ariaLabel?: string;
}

const M = { top: 10, right: 12, bottom: 24 };

export function LineChart({
  series,
  xType = "time",
  yFormat,
  xFormat,
  height = 240,
  area = false,
  baseline,
  baselineLabel,
  ariaLabel = "Liniendiagramm",
}: LineChartProps) {
  const theme = useChartTheme();
  const [ref, { width }] = useElementSize<HTMLDivElement>();
  const [hover, setHover] = useState<{ i: number; px: number; py: number } | null>(null);
  const [focusSeries, setFocusSeries] = useState<string | null>(null);
  const fy = resolveFormat(yFormat, "number");

  const model = useMemo(() => {
    const keys: (string | number)[] = [];
    const seen = new Set<string | number>();
    const rows = series.map((s) => {
      const m = new Map<string | number, number | null>();
      for (const p of s.data) {
        const k = xType === "time" ? toUnix(p.x) : String(p.x);
        if (xType === "time" && !Number.isFinite(k as number)) continue;
        m.set(k, typeof p.y === "number" && Number.isFinite(p.y) ? p.y : null);
        if (!seen.has(k)) {
          seen.add(k);
          keys.push(k);
        }
      }
      return m;
    });
    if (xType === "time") keys.sort((a, b) => (a as number) - (b as number));
    const values = rows.flatMap((m) => [...m.values()]);
    if (baseline !== undefined) values.push(baseline);
    const ext = extent(values);
    return { keys, rows, ext, intraday: xType === "time" && isIntraday(keys as number[]) };
  }, [series, xType, baseline]);

  const colors = series.map((_, i) => (series.length === 1 ? theme.primary : theme.categorical[i] ?? theme.faint));
  const empty = !model.ext || model.keys.length === 0;

  const fmtX = (k: string | number) =>
    xFormat ? xFormat(k) : xType === "time" ? (model.intraday ? fmtDateTimeSec(k as number) : fmtDateSec(k as number)) : String(k);

  // Layout
  const plotH = height - M.top - M.bottom;
  const y = model.ext ? niceLinear(model.ext, [M.top + plotH, M.top]) : null;
  const yTicks = y ? y.ticks(Math.max(3, Math.floor(plotH / 50))) : [];
  const left = Math.max(28, ...yTicks.map((t) => textWidth(fy(t), 11))) + 10;

  // Direktbeschriftung der Enden (2–4 Serien, gut getrennt) bzw. Endwert bei einer Serie
  const ends = (() => {
    if (!y) return [];
    return series
      .map((s, si) => {
        const m = model.rows[si];
        for (let k = model.keys.length - 1; k >= 0; k--) {
          const v = m.get(model.keys[k]);
          if (v !== null && v !== undefined) return { si, key: model.keys[k], v, py: y(v) };
        }
        return null;
      })
      .filter((e): e is NonNullable<typeof e> => e !== null);
  })();
  const endLabels =
    series.length === 1
      ? ends.map((e) => ({ ...e, text: fy(e.v) }))
      : series.length <= 4 && ends.length === series.length && [...ends].sort((a, b) => a.py - b.py).every((e, i, arr) => i === 0 || e.py - arr[i - 1].py >= 14)
        ? ends.map((e) => ({ ...e, text: series[e.si].label }))
        : [];
  const right = M.right + (endLabels.length ? Math.min(140, Math.max(...endLabels.map((e) => textWidth(e.text, 11)))) + 10 : 0);
  const plotW = Math.max(10, width - left - right);

  const xPos = (() => {
    if (xType === "time") {
      const keys = model.keys as number[];
      const s = timeScale([keys[0] ?? 0, keys[keys.length - 1] ?? 1], [left, left + plotW]);
      return (k: string | number) => s(new Date((k as number) * 1000));
    }
    const s = scalePoint<string>().domain(model.keys as string[]).range([left, left + plotW]).padding(0.3);
    return (k: string | number) => s(String(k)) ?? left;
  })();

  if (empty || !y) {
    return (
      <div ref={ref}>
        <ChartEmpty height={height} />
      </div>
    );
  }

  const keyX = model.keys.map((k) => xPos(k));
  const paths = series.map((_, si) => {
    const pts = model.keys.map((k) => ({ k, v: model.rows[si].get(k) ?? null }));
    const ln = d3line<{ k: string | number; v: number | null }>()
      .defined((p) => p.v !== null)
      .x((p) => xPos(p.k))
      .y((p) => y(p.v as number));
    const ar = d3area<{ k: string | number; v: number | null }>()
      .defined((p) => p.v !== null)
      .x((p) => xPos(p.k))
      .y0(M.top + plotH)
      .y1((p) => y(p.v as number));
    return { line: ln(pts), area: area ? ar(pts) : null };
  });

  let xTicks: { pos: number; label: string }[] = [];
  if (xType === "time" && plotW > 0) {
    const keys = model.keys as number[];
    const tt = timeTicks([keys[0], keys[keys.length - 1]], plotW);
    const s = timeScale([keys[0], keys[keys.length - 1]], [left, left + plotW]);
    xTicks = tt.ticks.map((d) => ({ pos: s(d), label: tt.format(d) }));
  } else {
    const maxW = Math.max(...model.keys.map((k) => textWidth(fmtX(k), 11))) + 12;
    const step = Math.max(1, Math.ceil((maxW * model.keys.length) / Math.max(plotW, 1)));
    xTicks = model.keys.filter((_, i) => i % step === 0).map((k) => ({ pos: xPos(k), label: fmtX(k) }));
  }

  const onMove = (e: PointerEvent<SVGRectElement>) => {
    const r = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
    const px = e.clientX - r.left;
    const i = nearestIndex(keyX, px);
    if (i >= 0) setHover({ i, px: keyX[i], py: e.clientY - r.top });
  };
  const onKey = (e: KeyboardEvent<SVGSVGElement>) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight" && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    const n = model.keys.length;
    const cur = hover?.i ?? n - 1;
    const i = e.key === "Home" ? 0 : e.key === "End" ? n - 1 : Math.min(n - 1, Math.max(0, cur + (e.key === "ArrowLeft" ? -1 : 1)));
    setHover({ i, px: keyX[i], py: M.top + 20 });
  };

  const legend =
    series.length >= 2 ? (
      <ChartLegend
        items={series.map((s, i) => ({ id: s.id ?? s.label, label: s.label, color: colors[i], kind: "line" as const }))}
        onHover={setFocusSeries}
      />
    ) : null;

  const tableRows = model.keys.slice(-500).map((k) => [fmtX(k), ...series.map((_, si) => fy(model.rows[si].get(k) ?? null))]);
  const allVals = finite(model.rows.flatMap((m) => [...m.values()]));
  const summary = `${series.length} Serie(n), ${model.keys.length} Punkte, Spanne ${fy(Math.min(...allVals))} bis ${fy(Math.max(...allVals))}`;
  const hk = hover ? model.keys[hover.i] : null;

  return (
    <ChartFrame
      label={ariaLabel}
      summary={summary}
      legend={legend}
      table={{
        columns: [xType === "time" ? "Zeit" : "Kategorie", ...series.map((s) => s.label)],
        rows: tableRows,
        note: model.keys.length > 500 ? `Letzte 500 von ${model.keys.length} Zeilen` : undefined,
      }}
    >
      <div ref={ref} className="relative w-full" style={{ height }}>
        {width > 0 && (
          <svg width={width} height={height} tabIndex={0} onKeyDown={onKey} onBlur={() => setHover(null)} className="block focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent" style={{ fontFamily: theme.fontFamily }}>
            <YGrid ticks={yTicks} y={y} x0={left} x1={left + plotW} theme={theme} format={fy} />
            <g aria-hidden>
              <line x1={left} x2={left + plotW} y1={M.top + plotH + 0.5} y2={M.top + plotH + 0.5} stroke={theme.axis} />
              {xTicks.map((t, i) => {
                const e = edgeLabel(t.pos, t.label, width);
                return (
                  <text key={i} x={e.x} y={M.top + plotH + 16} textAnchor={e.anchor} fontSize={11} fill={theme.muted}>
                    {t.label}
                  </text>
                );
              })}
            </g>
            {baseline !== undefined && (
              <ReferenceLine x1={left} x2={left + plotW} y1={y(baseline)} y2={y(baseline)} theme={theme} label={`${baselineLabel ? baselineLabel + " " : ""}${fy(baseline)}`} labelPos={{ x: left + 4, y: y(baseline) - 5 }} labelAnchor="start" />
            )}
            {paths.map((p, si) => (
              <g key={si} opacity={focusSeries && focusSeries !== (series[si].id ?? series[si].label) ? 0.25 : 1} className="motion-safe:transition-opacity motion-safe:duration-150">
                {p.area && <path d={p.area} fill={withAlpha(colors[si], 0.1)} />}
                <path d={p.line ?? undefined} fill="none" stroke={colors[si]} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
              </g>
            ))}
            {endLabels.map((e) => (
              <text key={e.si} x={xPos(e.key) + 6} y={e.py} dy="0.32em" fontSize={11} fill={theme.fg} className="tabular-nums">
                {e.text}
              </text>
            ))}
            {hover && hk !== null && (
              <g pointerEvents="none">
                <line x1={hover.px} x2={hover.px} y1={M.top} y2={M.top + plotH} stroke={theme.faint} strokeWidth={1} />
                {series.map((_, si) => {
                  const v = model.rows[si].get(hk);
                  return v === null || v === undefined ? null : (
                    <circle key={si} cx={hover.px} cy={y(v)} r={4} fill={colors[si]} stroke={theme.bg} strokeWidth={2} />
                  );
                })}
              </g>
            )}
            <rect x={left} y={M.top} width={plotW} height={plotH} fill="transparent" onPointerMove={onMove} onPointerLeave={() => setHover(null)} />
          </svg>
        )}
        {hover && hk !== null && (
          <ChartTooltip x={hover.px} y={hover.py} width={width} height={height}>
            <TooltipTitle>{fmtX(hk)}</TooltipTitle>
            {series.map((s, si) => (
              <TooltipRow key={si} color={colors[si]} value={fy(model.rows[si].get(hk) ?? null)} label={s.label} />
            ))}
          </ChartTooltip>
        )}
      </div>
    </ChartFrame>
  );
}
