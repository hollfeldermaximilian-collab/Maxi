"use client";
/** Halbkreis-Anzeige (z. B. Angst-/Gier-Index, Score). Wert immer auch als Zahl und Bandname. */
import { arc as d3arc } from "d3-shape";

import { useChartTheme, type ChartTheme } from "./lib/theme";

export interface GaugeBand {
  from: number;
  to: number;
  label: string;
  tone?: "negative" | "warning" | "neutral" | "positive";
}
export interface GaugeProps {
  value: number | null;
  min?: number;
  max?: number;
  label: string;
  bands?: GaugeBand[];
  valueFormat?: (v: number) => string;
  size?: number;
}

function toneColor(theme: ChartTheme, tone?: GaugeBand["tone"]): string {
  switch (tone) {
    case "negative":
      return theme.down;
    case "positive":
      return theme.up;
    case "warning":
      return theme.warn;
    default:
      return theme.primarySoft;
  }
}

export function Gauge({ value, min = 0, max = 100, label, bands = [], valueFormat, size = 200 }: GaugeProps) {
  const theme = useChartTheme();
  const w = size;
  const h = size * 0.62;
  const r = size / 2 - 8;
  const cx = w / 2;
  const cy = size / 2;
  const thick = 10;
  const ang = (v: number) => -Math.PI / 2 + ((Math.min(max, Math.max(min, v)) - min) / (max - min || 1)) * Math.PI;
  const arc = d3arc<{ a0: number; a1: number; r0: number; r1: number }>()
    .startAngle((d) => d.a0)
    .endAngle((d) => d.a1)
    .innerRadius((d) => d.r0)
    .outerRadius((d) => d.r1)
    .cornerRadius(2);
  const ok = typeof value === "number" && Number.isFinite(value);
  const band = ok ? bands.find((b) => (value as number) >= b.from && (value as number) <= b.to) : undefined;
  const fill = band ? toneColor(theme, band.tone) : theme.primary;
  const fmt = valueFormat ?? ((v: number) => new Intl.NumberFormat("de-DE", { maximumFractionDigits: 0 }).format(v));

  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={ok ? (value as number) : undefined}
      aria-valuetext={ok ? `${fmt(value as number)}${band ? " – " + band.label : ""}` : "keine Daten"}
      className="inline-flex flex-col items-center"
      style={{ width: w }}
    >
      <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{ fontFamily: theme.fontFamily }}>
        <g transform={`translate(${cx},${cy})`}>
          <path d={arc({ a0: -Math.PI / 2, a1: Math.PI / 2, r0: r - thick, r1: r }) ?? undefined} fill={theme.line} />
          {bands.map((b, i) => (
            <path
              key={i}
              d={arc({ a0: ang(b.from) + 0.01, a1: ang(b.to) - 0.01, r0: r + 3, r1: r + 5 }) ?? undefined}
              fill={toneColor(theme, b.tone)}
              opacity={0.55}
            >
              <title>{`${b.label}: ${fmt(b.from)}–${fmt(b.to)}`}</title>
            </path>
          ))}
          {ok && <path d={arc({ a0: -Math.PI / 2, a1: ang(value as number), r0: r - thick, r1: r }) ?? undefined} fill={fill} />}
          {ok && (
            <circle
              cx={Math.sin(ang(value as number)) * (r - thick / 2)}
              cy={-Math.cos(ang(value as number)) * (r - thick / 2)}
              r={6}
              fill={fill}
              stroke={theme.bg}
              strokeWidth={2}
            />
          )}
          <text y={-r * 0.28} textAnchor="middle" fontSize={size * 0.16} fontWeight={600} fill={theme.fg}>
            {ok ? fmt(value as number) : "–"}
          </text>
          <text y={-r * 0.28 + size * 0.1} textAnchor="middle" fontSize={12} fill={theme.muted}>
            {ok ? band?.label ?? "" : "keine Daten"}
          </text>
          <text x={-r + thick / 2} y={14} textAnchor="middle" fontSize={10} fill={theme.faint}>
            {fmt(min)}
          </text>
          <text x={r - thick / 2} y={14} textAnchor="middle" fontSize={10} fill={theme.faint}>
            {fmt(max)}
          </text>
        </g>
      </svg>
      <div className="-mt-1 text-xs text-muted">{label}</div>
    </div>
  );
}
