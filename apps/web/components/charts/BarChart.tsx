"use client";
/**
 * Balken-/Säulendiagramm. Eine Serie in Primärtinte; `diverging` färbt nach Vorzeichen (Auf/Ab)
 * und zeigt das Vorzeichen im Wert. Balken ≤ 24 px, 4-px-Rundung am Datenende, 2-px-Abstand.
 */
import { useMemo, useState, type KeyboardEvent } from "react";

import { YGrid } from "./lib/axis";
import { barPath } from "./lib/bars";
import { ChartEmpty, ChartFrame } from "./lib/ChartFrame";
import { resolveFormat, type FormatSpec } from "./lib/format";
import { useNavigate } from "./lib/navigate";
import { extent, niceLinear, textWidth } from "./lib/scale";
import { useChartTheme } from "./lib/theme";
import { ChartTooltip, TooltipRow, TooltipTitle } from "./lib/Tooltip";
import { useElementSize } from "./lib/useSize";

export interface BarDatum {
  label: string;
  value: number | null;
  href?: string;
  id?: string;
}

export interface BarChartProps {
  data: BarDatum[];
  horizontal?: boolean;
  valueFormat?: FormatSpec;
  diverging?: boolean;
  height?: number;
  ariaLabel?: string;
  onSelect?: (d: BarDatum) => void;
}

export function BarChart({ data, horizontal = false, valueFormat, diverging = false, height, ariaLabel = "Balkendiagramm", onSelect }: BarChartProps) {
  const theme = useChartTheme();
  const nav = useNavigate();
  const [ref, { width }] = useElementSize<HTMLDivElement>();
  const [hover, setHover] = useState<{ i: number; x: number; y: number } | null>(null);
  const fmt = resolveFormat(valueFormat, diverging ? "pctSigned" : "number");
  const ext = useMemo(() => extent([0, ...data.map((d) => d.value)]), [data]);

  const activate = (d: BarDatum) => {
    if (onSelect) onSelect(d);
    else if (d.href) nav(d.href);
  };
  const colorOf = (v: number | null) => (v === null ? theme.faint : diverging ? (v >= 0 ? theme.up : theme.down) : theme.primarySoft);

  const table = { columns: ["Kategorie", "Wert"], rows: data.map((d) => [d.label, fmt(d.value)]) };
  if (!data.length || !ext) {
    return (
      <div ref={ref}>
        <ChartEmpty height={height ?? 160} />
      </div>
    );
  }

  const onKey = (e: KeyboardEvent<SVGGElement>, i: number) => {
    if ((e.key === "Enter" || e.key === " ") && (onSelect || data[i].href)) {
      e.preventDefault();
      activate(data[i]);
    }
  };

  let body: React.ReactNode = null;
  let H = height ?? 240;
  if (width > 0 && horizontal) {
    const row = 28;
    const thick = 16;
    H = height ?? data.length * row + 8;
    const labelW = Math.min(width * 0.4, Math.max(...data.map((d) => textWidth(d.label, 12))) + 12);
    const valW = Math.max(...data.map((d) => textWidth(fmt(d.value), 11))) + 10;
    const x0 = labelW;
    const plotW = Math.max(20, width - labelW - valW * (diverging ? 2 : 1));
    const [lo, hi] = ext;
    const span = hi - lo || 1;
    const sx = (v: number) => x0 + (diverging ? valW : 0) + ((v - lo) / span) * plotW;
    const zero = sx(0);
    body = (
      <svg width={width} height={H} style={{ fontFamily: theme.fontFamily }} className="block">
        <line x1={zero + 0.5} x2={zero + 0.5} y1={0} y2={H} stroke={theme.axis} />
        {data.map((d, i) => {
          const cy = 4 + i * row + row / 2;
          const v = d.value;
          const interactive = !!(onSelect || d.href);
          const end = v !== null && v < 0 ? "left" : "right";
          const xe = v === null ? zero : sx(v);
          const lifted = hover?.i === i;
          return (
            <g
              key={d.id ?? d.label + i}
              tabIndex={0}
              role={interactive ? "link" : undefined}
              aria-label={`${d.label}: ${fmt(v)}`}
              onPointerMove={(e) => {
                const r = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
                setHover({ i, x: e.clientX - r.left, y: e.clientY - r.top });
              }}
              onPointerLeave={() => setHover(null)}
              onFocus={() => setHover({ i, x: Math.max(xe, zero), y: cy })}
              onBlur={() => setHover(null)}
              onClick={() => interactive && activate(d)}
              onKeyDown={(e) => onKey(e, i)}
              className={`${interactive ? "cursor-pointer" : ""} outline-none focus-visible:[&>rect]:stroke-accent`}
            >
              <rect x={0} y={cy - row / 2} width={width} height={row} fill={lifted ? theme.surface2 : "transparent"} stroke="transparent" />
              <text x={labelW - 8} y={cy} dy="0.32em" textAnchor="end" fontSize={12} fill={theme.fg}>
                {d.label.length > 40 ? d.label.slice(0, 38) + "…" : d.label}
              </text>
              {v !== null && <path d={barPath(zero, xe, cy - thick / 2, cy + thick / 2, end)} fill={colorOf(v)} opacity={lifted ? 0.85 : 1} />}
              <text
                x={v === null ? zero + 6 : end === "right" ? xe + 6 : xe - 6}
                y={cy}
                dy="0.32em"
                textAnchor={v !== null && end === "left" ? "end" : "start"}
                fontSize={11}
                fill={v === null ? theme.faint : theme.fg}
                className="tabular-nums"
              >
                {v === null ? "k. A." : fmt(v)}
              </text>
            </g>
          );
        })}
      </svg>
    );
  } else if (width > 0) {
    const M = { top: 16, bottom: 28, right: 8 };
    const plotH = H - M.top - M.bottom;
    const y = niceLinear(ext, [M.top + plotH, M.top]);
    const ticks = y.ticks(Math.max(3, Math.floor(plotH / 50)));
    const left = Math.max(28, ...ticks.map((t) => textWidth(fmt(t), 11))) + 10;
    const plotW = Math.max(20, width - left - M.right);
    const band = plotW / data.length;
    const thick = Math.min(24, Math.max(2, band - 2));
    const zero = y(0);
    const labelEvery = Math.max(1, Math.ceil((Math.max(...data.map((d) => textWidth(d.label, 11))) + 8) / band));
    body = (
      <svg width={width} height={H} style={{ fontFamily: theme.fontFamily }} className="block">
        <YGrid ticks={ticks} y={y} x0={left} x1={left + plotW} theme={theme} format={fmt} />
        <line x1={left} x2={left + plotW} y1={zero + 0.5} y2={zero + 0.5} stroke={theme.axis} />
        {data.map((d, i) => {
          const cx = left + band * i + band / 2;
          const v = d.value;
          const interactive = !!(onSelect || d.href);
          const ye = v === null ? zero : y(v);
          const end = v !== null && v < 0 ? "bottom" : "top";
          const lifted = hover?.i === i;
          const label = fmt(v);
          const fits = textWidth(label, 10) <= band + 4;
          return (
            <g
              key={d.id ?? d.label + i}
              tabIndex={0}
              role={interactive ? "link" : undefined}
              aria-label={`${d.label}: ${label}`}
              onPointerMove={(e) => {
                const r = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
                setHover({ i, x: e.clientX - r.left, y: e.clientY - r.top });
              }}
              onPointerLeave={() => setHover(null)}
              onFocus={() => setHover({ i, x: cx, y: Math.min(ye, zero) })}
              onBlur={() => setHover(null)}
              onClick={() => interactive && activate(d)}
              onKeyDown={(e) => onKey(e, i)}
              className={`${interactive ? "cursor-pointer" : ""} outline-none`}
            >
              <rect x={cx - band / 2} y={M.top} width={band} height={plotH} fill={lifted ? theme.surface2 : "transparent"} />
              {v !== null && <path d={barPath(cx - thick / 2, cx + thick / 2, zero, ye, end)} fill={colorOf(v)} opacity={lifted ? 0.85 : 1} />}
              {fits && data.length <= 24 && (
                <text x={cx} y={end === "top" ? ye - 4 : ye + 12} textAnchor="middle" fontSize={10} fill={v === null ? theme.faint : theme.fg} className="tabular-nums">
                  {v === null ? "k. A." : label}
                </text>
              )}
              {i % labelEvery === 0 && (
                <text x={cx} y={M.top + plotH + 16} textAnchor="middle" fontSize={11} fill={theme.muted}>
                  {d.label.length > 14 ? d.label.slice(0, 13) + "…" : d.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    );
  }

  const h = hover ? data[hover.i] : null;
  return (
    <ChartFrame label={ariaLabel} summary={`${data.length} Kategorien`} table={table}>
      <div ref={ref} className="relative w-full" style={{ minHeight: H }}>
        {body}
        {hover && h && (
          <ChartTooltip x={hover.x} y={hover.y} width={width} height={H}>
            <TooltipTitle>{h.label}</TooltipTitle>
            <TooltipRow kind="rect" color={colorOf(h.value)} value={fmt(h.value)} label={diverging ? (h.value !== null && h.value >= 0 ? "▲" : "▼") : ""} />
          </ChartTooltip>
        )}
      </div>
    </ChartFrame>
  );
}
