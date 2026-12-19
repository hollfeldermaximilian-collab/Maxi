"use client";
/**
 * Heatmap/Treemap: Fläche = Gewicht (Marktkapitalisierung o. ä.), Farbe = Rendite divergierend
 * Rot – Grau – Grün mit symmetrischer Domäne. Wert immer mit Vorzeichen als Text (Farbe nie allein).
 * Drilldown per href oder onSelect; optional gruppiert (item.group, z. B. Sektor).
 */
import { useMemo, useState } from "react";

import { ChartEmpty, ChartFrame } from "./lib/ChartFrame";
import { divergingColor, textOn } from "./lib/color";
import { fmtRatio, resolveFormat, type FormatSpec } from "./lib/format";
import { useNavigate } from "./lib/navigate";
import { symmetricBound, textWidth } from "./lib/scale";
import { useChartTheme } from "./lib/theme";
import { ChartTooltip, TooltipRow, TooltipTitle } from "./lib/Tooltip";
import { labelFit, layoutTreemap, type TreemapInput } from "./lib/treemapLayout";
import { useElementSize } from "./lib/useSize";

export type TreemapItem = TreemapInput;

export interface TreemapProps {
  items: TreemapItem[];
  height?: number;
  /** Farbdomäne [min, max]; es wird symmetrisch um 0 mit max(|min|, |max|) gefärbt */
  valueDomain?: [number, number];
  /** Format des Farbwerts (Standard: Prozentpunkte mit Vorzeichen) */
  valueFormat?: FormatSpec;
  /** Bezeichnung der Größe im Tooltip, z. B. „Marktkap.“ */
  sizeLabel?: string;
  sizeFormat?: FormatSpec;
  ariaLabel?: string;
  onSelect?: (item: TreemapItem) => void;
}

export function Treemap({
  items,
  height = 420,
  valueDomain,
  valueFormat,
  sizeLabel = "Gewicht",
  sizeFormat,
  ariaLabel = "Heatmap",
  onSelect,
}: TreemapProps) {
  const theme = useChartTheme();
  const nav = useNavigate();
  const [ref, { width }] = useElementSize<HTMLDivElement>();
  const [hover, setHover] = useState<{ id: string | number; x: number; y: number } | null>(null);
  const fv = resolveFormat(valueFormat, "pctSigned");
  const fs = resolveFormat(sizeFormat, "compact");
  const bound = valueDomain ? Math.max(Math.abs(valueDomain[0]), Math.abs(valueDomain[1])) : symmetricBound(items.map((i) => i.value));
  const layout = useMemo(() => (width > 0 ? layoutTreemap(items, width, height) : null), [items, width, height]);

  if (!items.length) {
    return (
      <div ref={ref}>
        <ChartEmpty height={height} />
      </div>
    );
  }
  const fill = (v: number | null) => divergingColor(v, bound, theme.down, theme.neutral, theme.up) ?? theme.surface2;
  const activate = (it: TreemapItem) => {
    if (onSelect) onSelect(it);
    else if (it.href) nav(it.href);
  };
  const hc = hover && layout ? layout.cells.find((c) => c.id === hover.id) : null;

  const scale = (
    <div className="flex items-center gap-2 text-[11px] text-muted" aria-hidden>
      <span className="tabular-nums">{fv(-bound)}</span>
      <span
        className="h-2 w-28 rounded-sm"
        style={{
          background: `linear-gradient(90deg, ${fill(-bound)}, ${fill(-bound / 2)}, ${theme.neutral}, ${fill(bound / 2)}, ${fill(bound)})`,
        }}
      />
      <span className="tabular-nums">{fv(bound)}</span>
      <span className="text-faint">Fläche: {sizeLabel}</span>
    </div>
  );
  const sorted = [...items].sort((a, b) => (b.size ?? 0) - (a.size ?? 0));

  return (
    <ChartFrame
      label={ariaLabel}
      summary={`${items.length} Felder; Farbe: Veränderung, Fläche: ${sizeLabel}`}
      legend={scale}
      footer={layout?.excluded ? `${layout.excluded} Werte ohne ${sizeLabel} nicht dargestellt` : undefined}
      table={{
        columns: ["Name", ...(items.some((i) => i.group) ? ["Gruppe"] : []), "Veränderung", sizeLabel],
        rows: sorted.map((i) => [i.label + (i.sublabel ? ` (${i.sublabel})` : ""), ...(items.some((x) => x.group) ? [i.group ?? "–"] : []), fv(i.value), fs(i.size)]),
      }}
    >
      <div ref={ref} className="relative w-full" style={{ height }}>
        {layout && (
          <svg width={width} height={height} className="block" style={{ fontFamily: theme.fontFamily }}>
            {layout.groups.map((g) =>
              g.y1 - g.y0 > 40 && g.x1 - g.x0 > 40 && height > 160 ? (
                <text key={g.name} x={g.x0 + 3} y={g.y0 + 11} fontSize={10} fill={theme.muted} style={{ textTransform: "uppercase", letterSpacing: "0.04em" }}>
                  {g.name.length * 6.5 > g.x1 - g.x0 - 6 ? g.name.slice(0, Math.max(1, Math.floor((g.x1 - g.x0 - 10) / 6.5))) + "…" : g.name}
                </text>
              ) : null,
            )}
            {layout.cells.map((c) => {
              const w = c.x1 - c.x0;
              const h = c.y1 - c.y0;
              const f = fill(c.value);
              const ink = textOn(f);
              const big = w > 140 && h > 70;
              const fsLabel = big ? 14 : 12;
              const valText = c.value === null ? "k. A." : fv(c.value);
              const fit = labelFit(w, h, textWidth(c.label, fsLabel), textWidth(valText, 11));
              const interactive = !!(onSelect || c.href);
              return (
                <g
                  key={c.id}
                  tabIndex={0}
                  role={interactive ? "link" : undefined}
                  aria-label={`${c.label}: ${valText}, ${sizeLabel} ${fs(c.size)}, Anteil ${fmtRatio(c.share, 1)}`}
                  onPointerMove={(e) => {
                    const r = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
                    setHover({ id: c.id, x: e.clientX - r.left, y: e.clientY - r.top });
                  }}
                  onPointerLeave={() => setHover(null)}
                  onFocus={() => setHover({ id: c.id, x: c.x0 + w / 2, y: c.y0 + h / 2 })}
                  onBlur={() => setHover(null)}
                  onClick={() => interactive && activate(c)}
                  onKeyDown={(e) => {
                    if ((e.key === "Enter" || e.key === " ") && interactive) {
                      e.preventDefault();
                      activate(c);
                    }
                  }}
                  className={`${interactive ? "cursor-pointer" : ""} outline-none [&:focus-visible>rect]:stroke-[var(--color-accent,#3b82f6)] [&:focus-visible>rect]:[stroke-width:2]`}
                >
                  <rect x={c.x0} y={c.y0} width={w} height={h} rx={2} fill={f} opacity={hover?.id === c.id ? 0.85 : 1} className="motion-safe:transition-opacity motion-safe:duration-150" />
                  {fit !== "none" && (
                    <text x={c.x0 + w / 2} y={c.y0 + h / 2 + (fit === "both" ? -6 : 0)} dy="0.32em" textAnchor="middle" fontSize={fsLabel} fontWeight={600} fill={ink} pointerEvents="none">
                      {c.label}
                    </text>
                  )}
                  {fit === "both" && (
                    <text x={c.x0 + w / 2} y={c.y0 + h / 2 + 10} dy="0.32em" textAnchor="middle" fontSize={11} fill={ink} className="tabular-nums" pointerEvents="none">
                      {valText}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
        )}
        {hc && hover && (
          <ChartTooltip x={hover.x} y={hover.y} width={width} height={height}>
            <TooltipTitle>
              {hc.label}
              {hc.sublabel ? ` · ${hc.sublabel}` : ""}
              {hc.group ? ` · ${hc.group}` : ""}
            </TooltipTitle>
            <TooltipRow kind="rect" color={fill(hc.value)} value={hc.value === null ? "k. A." : `${hc.value >= 0 ? "▲" : "▼"} ${fv(hc.value)}`} label="Veränderung" />
            <TooltipRow kind="none" value={fs(hc.size)} label={sizeLabel} />
            <TooltipRow kind="none" value={fmtRatio(hc.share, 1)} label="Anteil" />
          </ChartTooltip>
        )}
      </div>
    </ChartFrame>
  );
}
