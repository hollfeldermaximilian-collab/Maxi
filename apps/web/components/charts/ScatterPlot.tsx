"use client";
/**
 * Streudiagramm / Chancen-Radar: x = Risiko, y = Potenzial, Punktgröße = Liquidität (o. Ä.).
 * Gruppenfarben max. 3 (für alle Paare validiert), weitere Gruppen → „Weitere“ (zurückgenommen).
 * Treffer per nächstem Punkt (≥ 24 px Radius), Tastatur über fokussierbare Punkte.
 */
import { scaleSqrt } from "d3-scale";
import { useMemo, useState, type PointerEvent } from "react";

import { edgeLabel, ReferenceLine, YGrid } from "./lib/axis";
import { ChartEmpty, ChartFrame } from "./lib/ChartFrame";
import { resolveFormat, type FormatSpec } from "./lib/format";
import { ChartLegend } from "./lib/Legend";
import { useNavigate } from "./lib/navigate";
import { extent, niceLinear, quantile, textWidth } from "./lib/scale";
import { useChartTheme } from "./lib/theme";
import { ChartTooltip, TooltipRow, TooltipTitle } from "./lib/Tooltip";
import { useElementSize } from "./lib/useSize";

export interface ScatterPoint {
  id: string | number;
  x: number | null;
  y: number | null;
  size?: number | null;
  label: string;
  href?: string;
  group?: string;
}
export interface ScatterPlotProps {
  points: ScatterPoint[];
  xLabel: string;
  yLabel: string;
  xFormat?: FormatSpec;
  yFormat?: FormatSpec;
  sizeLabel?: string;
  sizeFormat?: FormatSpec;
  /** [oben links, oben rechts, unten links, unten rechts] */
  quadrantLabels?: [string, string, string, string];
  /** Trennlinien der Quadranten; Standard: Mediane */
  quadrantSplit?: { x: number; y: number };
  height?: number;
  ariaLabel?: string;
  /** Anzahl direkt beschrifteter Punkte (größte zuerst) */
  labelTop?: number;
  onSelect?: (p: ScatterPoint) => void;
}

const M = { top: 14, right: 16, bottom: 40 };

export function ScatterPlot({
  points,
  xLabel,
  yLabel,
  xFormat,
  yFormat,
  sizeLabel,
  sizeFormat,
  quadrantLabels,
  quadrantSplit,
  height = 360,
  ariaLabel = "Streudiagramm",
  labelTop = 6,
  onSelect,
}: ScatterPlotProps) {
  const theme = useChartTheme();
  const nav = useNavigate();
  const [ref, { width }] = useElementSize<HTMLDivElement>();
  const [hover, setHover] = useState<{ i: number; x: number; y: number } | null>(null);
  const fx = resolveFormat(xFormat, "number");
  const fy = resolveFormat(yFormat, "number");
  const fs = resolveFormat(sizeFormat, "compact");

  const valid = useMemo(
    () => points.filter((p) => typeof p.x === "number" && Number.isFinite(p.x) && typeof p.y === "number" && Number.isFinite(p.y)),
    [points],
  );
  const missing = points.length - valid.length;
  const groups = useMemo(() => [...new Set(valid.map((p) => p.group).filter((g): g is string => !!g))], [valid]);
  const groupColor = (g?: string) => {
    if (!groups.length) return theme.primary;
    const i = g ? groups.indexOf(g) : -1;
    return i >= 0 && i < theme.scatter.length ? theme.scatter[i] : theme.faint;
  };

  if (!valid.length) {
    return (
      <div ref={ref}>
        <ChartEmpty height={height} text={missing ? "Keine Punkte mit vollständigen Werten" : "Keine Daten verfügbar"} />
      </div>
    );
  }

  const ex = extent(valid.map((p) => p.x)) as [number, number];
  const ey = extent(valid.map((p) => p.y)) as [number, number];
  const plotH = height - M.top - M.bottom;
  const y = niceLinear(ey, [M.top + plotH, M.top]);
  const yt = y.ticks(Math.max(3, Math.floor(plotH / 55)));
  const left = Math.max(30, ...yt.map((t) => textWidth(fy(t), 11))) + 22;
  const plotW = Math.max(20, width - left - M.right);
  const x = niceLinear(ex, [left, left + plotW]);
  const xt = x.ticks(Math.max(2, Math.floor(plotW / 80)));
  const sizes = valid.map((p) => (typeof p.size === "number" && p.size > 0 ? p.size : null));
  const smax = Math.max(0, ...sizes.map((s) => s ?? 0));
  const r = scaleSqrt().domain([0, smax || 1]).range([4, 16]);
  const rad = (p: ScatterPoint) => (typeof p.size === "number" && p.size > 0 ? r(p.size) : 5);
  const sx = [...valid.map((p) => p.x as number)].sort((a, b) => a - b);
  const sy = [...valid.map((p) => p.y as number)].sort((a, b) => a - b);
  const split = quadrantSplit ?? { x: quantile(sx, 0.5), y: quantile(sy, 0.5) };

  // Beschriftung: größte Punkte (bzw. höchstes y), ohne Überlappung
  const ranked = [...valid].sort((a, b) => (b.size ?? b.y ?? 0) - (a.size ?? a.y ?? 0)).slice(0, labelTop);
  const placed: { x0: number; x1: number; y0: number; y1: number }[] = [];
  const labels = ranked
    .map((p) => {
      const px = x(p.x as number) + rad(p) + 3;
      const py = y(p.y as number);
      const w = textWidth(p.label, 11);
      const box = { x0: px, x1: px + w, y0: py - 7, y1: py + 7 };
      if (box.x1 > left + plotW || placed.some((b) => !(box.x1 < b.x0 || box.x0 > b.x1 || box.y1 < b.y0 || box.y0 > b.y1))) return null;
      placed.push(box);
      return { id: p.id, px, py, text: p.label };
    })
    .filter((l): l is NonNullable<typeof l> => l !== null);

  const onMove = (e: PointerEvent<SVGRectElement>) => {
    const rr = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
    const mx = e.clientX - rr.left;
    const my = e.clientY - rr.top;
    let best = -1;
    let bd = Infinity;
    valid.forEach((p, i) => {
      const d = Math.hypot(x(p.x as number) - mx, y(p.y as number) - my) - rad(p);
      if (d < bd) {
        bd = d;
        best = i;
      }
    });
    setHover(best >= 0 && bd <= 24 ? { i: best, x: mx, y: my } : null);
  };
  const activate = (p: ScatterPoint) => {
    if (onSelect) onSelect(p);
    else if (p.href) nav(p.href);
  };

  const legendItems = groups.length >= 2 ? [
    ...groups.slice(0, theme.scatter.length).map((g, i) => ({ id: g, label: g, color: theme.scatter[i], kind: "dot" as const })),
    ...(groups.length > theme.scatter.length ? [{ id: "_w", label: "Weitere", color: theme.faint, kind: "dot" as const }] : []),
  ] : [];
  const hp = hover ? valid[hover.i] : null;
  const ql = quadrantLabels;
  // Quadrantentitel nur im Diagramm, wenn beide einer Zeile nebeneinander passen; sonst als Fußnote
  const qlInside =
    !!ql && Math.max(textWidth(ql[0], 11) + textWidth(ql[1], 11), textWidth(ql[2], 11) + textWidth(ql[3], 11)) + 28 <= plotW;
  const footerParts = [
    missing ? `${missing} Einträge ohne vollständige Werte nicht dargestellt` : "",
    ql && !qlInside ? `Quadranten: ↖ ${ql[0]} · ↗ ${ql[1]} · ↙ ${ql[2]} · ↘ ${ql[3]}` : "",
  ].filter(Boolean);

  return (
    <ChartFrame
      label={ariaLabel}
      summary={`${valid.length} Punkte; x: ${xLabel}, y: ${yLabel}${sizeLabel ? `, Größe: ${sizeLabel}` : ""}`}
      legend={legendItems.length || sizeLabel ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          {legendItems.length > 0 && <ChartLegend items={legendItems} />}
          {sizeLabel && <span className="text-xs text-muted">Punktgröße: {sizeLabel}</span>}
        </div>
      ) : undefined}
      footer={footerParts.length ? footerParts.join(" · ") : undefined}
      table={{
        columns: ["Name", xLabel, yLabel, ...(sizeLabel ? [sizeLabel] : []), ...(groups.length ? ["Gruppe"] : [])],
        rows: points.map((p) => [p.label, fx(p.x), fy(p.y), ...(sizeLabel ? [fs(p.size ?? null)] : []), ...(groups.length ? [p.group ?? "–"] : [])]),
      }}
    >
      <div ref={ref} className="relative w-full" style={{ height }}>
        {width > 0 && (
          <svg width={width} height={height} className="block" style={{ fontFamily: theme.fontFamily }}>
            <YGrid ticks={yt} y={y} x0={left} x1={left + plotW} theme={theme} format={fy} />
            {xt.map((t) => (
              <g key={t}>
                <line x1={x(t) + 0.5} x2={x(t) + 0.5} y1={M.top} y2={M.top + plotH} stroke={theme.grid} />
                <text x={edgeLabel(x(t), fx(t), width).x} y={M.top + plotH + 15} textAnchor={edgeLabel(x(t), fx(t), width).anchor} fontSize={11} fill={theme.muted} className="tabular-nums">
                  {fx(t)}
                </text>
              </g>
            ))}
            <line x1={left} x2={left + plotW} y1={M.top + plotH + 0.5} y2={M.top + plotH + 0.5} stroke={theme.axis} />
            <text x={left + plotW / 2} y={height - 6} textAnchor="middle" fontSize={11} fill={theme.muted}>
              {xLabel} →
            </text>
            <text transform={`translate(12,${M.top + plotH / 2}) rotate(-90)`} textAnchor="middle" fontSize={11} fill={theme.muted}>
              {yLabel} →
            </text>
            {ql && (
              <g>
                <ReferenceLine x1={x(split.x)} x2={x(split.x)} y1={M.top} y2={M.top + plotH} theme={theme} />
                <ReferenceLine x1={left} x2={left + plotW} y1={y(split.y)} y2={y(split.y)} theme={theme} />
                {qlInside && [
                  [left + 6, M.top + 12, "start", ql[0]],
                  [left + plotW - 6, M.top + 12, "end", ql[1]],
                  [left + 6, M.top + plotH - 6, "start", ql[2]],
                  [left + plotW - 6, M.top + plotH - 6, "end", ql[3]],
                ].map(([qx, qy, anchor, text], i) => (
                  <text key={i} x={qx as number} y={qy as number} textAnchor={anchor as "start" | "end"} fontSize={11} fill={theme.faint}>
                    {text as string}
                  </text>
                ))}
              </g>
            )}
            {valid.map((p, i) => {
              const interactive = !!(onSelect || p.href);
              return (
                <circle
                  key={p.id}
                  cx={x(p.x as number)}
                  cy={y(p.y as number)}
                  r={rad(p) + (hover?.i === i ? 1.5 : 0)}
                  fill={groupColor(p.group)}
                  fillOpacity={0.85}
                  stroke={theme.bg}
                  strokeWidth={2}
                  tabIndex={0}
                  role={interactive ? "link" : undefined}
                  aria-label={`${p.label}: ${xLabel} ${fx(p.x)}, ${yLabel} ${fy(p.y)}${sizeLabel ? `, ${sizeLabel} ${fs(p.size ?? null)}` : ""}`}
                  onFocus={() => setHover({ i, x: x(p.x as number), y: y(p.y as number) })}
                  onBlur={() => setHover(null)}
                  onKeyDown={(e) => {
                    if ((e.key === "Enter" || e.key === " ") && interactive) {
                      e.preventDefault();
                      activate(p);
                    }
                  }}
                  className="outline-none focus-visible:stroke-accent"
                />
              );
            })}
            {labels.map((l) => (
              <text key={l.id} x={l.px} y={l.py} dy="0.32em" fontSize={11} fill={theme.fg} paintOrder="stroke" stroke={theme.bg} strokeWidth={3} pointerEvents="none">
                {l.text}
              </text>
            ))}
            <rect
              x={left}
              y={M.top}
              width={plotW}
              height={plotH}
              fill="transparent"
              onPointerMove={onMove}
              onPointerLeave={() => setHover(null)}
              onClick={() => hp && activate(hp)}
              style={{ cursor: hp && (onSelect || hp.href) ? "pointer" : "default" }}
            />
          </svg>
        )}
        {hp && hover && (
          <ChartTooltip x={hover.x} y={hover.y} width={width} height={height}>
            <TooltipTitle>{hp.label}</TooltipTitle>
            <TooltipRow kind="none" value={fy(hp.y)} label={yLabel} />
            <TooltipRow kind="none" value={fx(hp.x)} label={xLabel} />
            {sizeLabel && <TooltipRow kind="none" value={fs(hp.size ?? null)} label={sizeLabel} />}
            {hp.group && <TooltipRow kind="dot" color={groupColor(hp.group)} value={hp.group} label="" />}
          </ChartTooltip>
        )}
      </div>
    </ChartFrame>
  );
}
