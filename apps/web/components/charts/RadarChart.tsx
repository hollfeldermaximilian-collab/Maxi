"use client";
/**
 * Netzdiagramm (z. B. Score-Faktoren im Unternehmensvergleich). Fehlende Werte erzeugen Lücken
 * (keine Ersatz-Null). Legende ab 2 Serien; Hervorheben per Legende; Tooltip je Achse.
 */
import { useMemo, useState, type PointerEvent } from "react";

import { ChartFrame } from "./lib/ChartFrame";
import { withAlpha } from "./lib/color";
import { fmtNum } from "./lib/format";
import { ChartLegend } from "./lib/Legend";
import { textWidth } from "./lib/scale";
import { useChartTheme } from "./lib/theme";
import { ChartTooltip, TooltipRow, TooltipTitle } from "./lib/Tooltip";
import { useElementSize } from "./lib/useSize";

export interface RadarAxis {
  key: string;
  label: string;
}
export interface RadarSeries {
  label: string;
  values: Record<string, number | null | undefined>;
}
export interface RadarChartProps {
  axes: RadarAxis[];
  series: RadarSeries[];
  max?: number;
  height?: number;
  ariaLabel?: string;
  valueFormat?: (v: number) => string;
}

export function RadarChart({ axes, series, max = 100, height = 320, ariaLabel = "Netzdiagramm", valueFormat }: RadarChartProps) {
  const theme = useChartTheme();
  const [ref, { width }] = useElementSize<HTMLDivElement>();
  const [hl, setHl] = useState<string | null>(null);
  const [hover, setHover] = useState<{ a: number; x: number; y: number } | null>(null);
  const fmt = valueFormat ?? ((v: number) => fmtNum(v, 0));
  const colors = series.map((_, i) => (series.length === 1 ? theme.primary : theme.categorical[i] ?? theme.faint));

  const labelPad = useMemo(() => Math.min(120, Math.max(40, ...axes.map((a) => textWidth(a.label, 11) + 12))), [axes]);
  const cx = width / 2;
  const cy = height / 2;
  const R = Math.max(20, Math.min(width / 2 - labelPad, height / 2 - 24));
  const n = Math.max(3, axes.length);
  const angle = (i: number) => -Math.PI / 2 + (i / n) * 2 * Math.PI;
  const pt = (i: number, v: number) => [cx + Math.cos(angle(i)) * (v / max) * R, cy + Math.sin(angle(i)) * (v / max) * R] as const;

  const segments = (s: RadarSeries) => {
    // Pfadsegmente nur zwischen benachbarten vorhandenen Werten (geschlossen, wenn alle vorhanden)
    const vals = axes.map((a) => {
      const v = s.values[a.key];
      return typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(max, v)) : null;
    });
    const complete = vals.every((v) => v !== null);
    if (complete) return { d: vals.map((v, i) => `${i ? "L" : "M"}${pt(i, v as number).join(",")}`).join("") + "Z", complete, vals };
    let d = "";
    for (let i = 0; i < vals.length; i++) {
      const j = (i + 1) % vals.length;
      if (vals[i] !== null && vals[j] !== null) d += `M${pt(i, vals[i] as number).join(",")}L${pt(j, vals[j] as number).join(",")}`;
    }
    return { d, complete, vals };
  };

  const onMove = (e: PointerEvent<SVGRectElement>) => {
    const r = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    let a = Math.atan2(y - cy, x - cx) + Math.PI / 2;
    if (a < 0) a += 2 * Math.PI;
    const idx = Math.round((a / (2 * Math.PI)) * n) % n;
    setHover({ a: idx, x, y });
  };

  const legend =
    series.length >= 2 ? (
      <ChartLegend items={series.map((s, i) => ({ id: s.label, label: s.label, color: colors[i], kind: "line" as const }))} onHover={setHl} />
    ) : null;
  const table = {
    columns: ["Faktor", ...series.map((s) => s.label)],
    rows: axes.map((a) => [a.label, ...series.map((s) => (typeof s.values[a.key] === "number" ? fmt(s.values[a.key] as number) : "k. A."))]),
  };

  return (
    <ChartFrame label={ariaLabel} summary={`${axes.length} Achsen, ${series.length} Serie(n), Skala 0 bis ${fmt(max)}`} legend={legend} table={table}>
      <div ref={ref} className="relative w-full" style={{ height }}>
        {width > 0 && (
          <svg width={width} height={height} className="block" style={{ fontFamily: theme.fontFamily }}>
            {[0.25, 0.5, 0.75, 1].map((f) => (
              <polygon key={f} points={axes.map((_, i) => pt(i, max * f).join(",")).join(" ")} fill="none" stroke={theme.grid} strokeWidth={1} />
            ))}
            {axes.map((a, i) => {
              const [x2, y2] = pt(i, max);
              const [lx, ly] = pt(i, max * 1.1);
              const cos = Math.cos(angle(i));
              const anchor = Math.abs(cos) < 0.2 ? "middle" : cos > 0 ? "start" : "end";
              const missing = series.some((s) => typeof s.values[a.key] !== "number");
              return (
                <g key={a.key}>
                  <line x1={cx} y1={cy} x2={x2} y2={y2} stroke={hover?.a === i ? theme.faint : theme.grid} strokeWidth={1} />
                  <text x={lx} y={ly} dy="0.32em" textAnchor={anchor} fontSize={11} fill={hover?.a === i ? theme.fg : theme.muted}>
                    {a.label}
                    {missing && series.length === 1 ? " (k. A.)" : ""}
                  </text>
                </g>
              );
            })}
            <text x={cx + 4} y={cy - R + 12} fontSize={9} fill={theme.faint}>
              {fmt(max)}
            </text>
            {series.map((s, si) => {
              const seg = segments(s);
              const dim = hl !== null && hl !== s.label;
              return (
                <g key={s.label} opacity={dim ? 0.2 : 1} className="motion-safe:transition-opacity motion-safe:duration-150">
                  {seg.complete && series.length <= 3 && <path d={seg.d} fill={withAlpha(colors[si], 0.1)} />}
                  <path d={seg.d} fill="none" stroke={colors[si]} strokeWidth={2} strokeLinejoin="round" />
                  {seg.vals.map((v, i) =>
                    v === null ? null : <circle key={i} cx={pt(i, v)[0]} cy={pt(i, v)[1]} r={hover?.a === i ? 4 : 2.5} fill={colors[si]} stroke={theme.bg} strokeWidth={hover?.a === i ? 2 : 1} />,
                  )}
                </g>
              );
            })}
            <rect x={0} y={0} width={width} height={height} fill="transparent" onPointerMove={onMove} onPointerLeave={() => setHover(null)} />
          </svg>
        )}
        {hover && axes[hover.a] && (
          <ChartTooltip x={hover.x} y={hover.y} width={width} height={height}>
            <TooltipTitle>{axes[hover.a].label}</TooltipTitle>
            {series.map((s, si) => {
              const v = s.values[axes[hover.a].key];
              return <TooltipRow key={si} color={colors[si]} value={typeof v === "number" ? fmt(v) : "k. A."} label={s.label} />;
            })}
          </ChartTooltip>
        )}
      </div>
    </ChartFrame>
  );
}
