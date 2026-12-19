"use client";
/** Sparkline: kompakter Verlauf ohne Achsen; Lücken bei fehlenden Werten. */
import { line } from "d3-shape";
import { useMemo } from "react";

import { extent } from "./lib/scale";
import { useChartTheme } from "./lib/theme";

export interface SparklineProps {
  values: (number | null | undefined)[];
  ariaLabel: string;
  width?: number;
  height?: number;
  /** auto = Farbe nach Richtung (letzter vs. erster Wert); neutral = Primärtinte */
  tone?: "auto" | "neutral" | "up" | "down";
  className?: string;
}

export function Sparkline({ values, ariaLabel, width, height = 28, tone = "auto", className = "" }: SparklineProps) {
  const theme = useChartTheme();
  const W = 100; // viewBox-Breite; skaliert auf Containerbreite
  const pad = 2.5;
  const model = useMemo(() => {
    const pts = values.map((v, i) => ({ i, v: typeof v === "number" && Number.isFinite(v) ? v : null }));
    const ext = extent(pts.map((p) => p.v));
    const defined = pts.filter((p) => p.v !== null);
    if (!ext || defined.length < 2) return null;
    const [lo, hi] = ext[0] === ext[1] ? [ext[0] - 1, ext[1] + 1] : ext;
    const n = Math.max(1, values.length - 1);
    const x = (i: number) => (i / n) * W;
    const y = (v: number) => pad + (1 - (v - lo) / (hi - lo)) * (height - 2 * pad);
    const d = line<{ i: number; v: number | null }>()
      .defined((p) => p.v !== null)
      .x((p) => x(p.i))
      .y((p) => y(p.v as number))(pts);
    const first = defined[0].v as number;
    const last = defined[defined.length - 1];
    return { d, end: { x: x(last.i), y: y(last.v as number) }, dir: (last.v as number) >= first ? 1 : -1 };
  }, [values, height]);

  if (!model) {
    return (
      <svg role="img" aria-label={`${ariaLabel}: keine Daten`} width={width ?? "100%"} height={height} className={className}>
        <line x1="0" x2="100%" y1={height / 2} y2={height / 2} stroke={theme.line} strokeDasharray="2 3" />
      </svg>
    );
  }
  const color =
    tone === "neutral" ? theme.primarySoft : tone === "up" ? theme.up : tone === "down" ? theme.down : model.dir > 0 ? theme.up : theme.down;
  return (
    <svg
      role="img"
      aria-label={ariaLabel}
      width={width ?? "100%"}
      height={height}
      viewBox={`0 0 ${W} ${height}`}
      preserveAspectRatio="none"
      className={`block overflow-visible ${className}`}
    >
      <path d={model.d ?? undefined} fill="none" stroke={color} strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
