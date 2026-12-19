"use client";
/**
 * Segmentierter Balken (Teil vom Ganzen, z. B. Allokation): 28 px hoch, 2-px-Abstand,
 * Anteil im Block, wenn er passt; Legende in Blockreihenfolge; ab 7 Teilen „Sonstige“.
 */
import { useMemo, useState } from "react";

import { ChartEmpty, ChartFrame } from "./lib/ChartFrame";
import { textOn } from "./lib/color";
import { fmtRatio, resolveFormat, type FormatSpec } from "./lib/format";
import { foldTail, textWidth } from "./lib/scale";
import { useChartTheme } from "./lib/theme";
import { ChartTooltip, TooltipRow, TooltipTitle } from "./lib/Tooltip";
import { useElementSize } from "./lib/useSize";

export interface StackedBarProps {
  items: { label: string; value: number | null }[];
  valueFormat?: FormatSpec;
  ariaLabel?: string;
  /** maximale Teile inkl. „Sonstige“ (≤ 6 Farben) */
  maxParts?: number;
}

export function StackedBar({ items, valueFormat, ariaLabel = "Aufteilung", maxParts = 6 }: StackedBarProps) {
  const theme = useChartTheme();
  const [ref, { width }] = useElementSize<HTMLDivElement>();
  const [hover, setHover] = useState<{ i: number; x: number } | null>(null);
  const fv = resolveFormat(valueFormat, "number");
  const parts = useMemo(
    () => foldTail(items.filter((i): i is { label: string; value: number } => typeof i.value === "number"), Math.min(maxParts, theme.categorical.length)),
    [items, maxParts, theme.categorical.length],
  );
  const total = parts.reduce((s, p) => s + p.value, 0);
  const skipped = items.filter((i) => typeof i.value !== "number" || i.value <= 0).length;
  if (!parts.length || total <= 0) {
    return (
      <div ref={ref}>
        <ChartEmpty height={60} />
      </div>
    );
  }
  const colors = parts.map((p, i) => (p.label === "Sonstige" && "folded" in p ? theme.faint : theme.categorical[i]));
  const gap = 2;
  const H = 28;
  const usable = Math.max(0, width - gap * (parts.length - 1));
  const blocks: { x: number; w: number; p: (typeof parts)[number]; i: number }[] = [];
  for (let i = 0, acc = 0; i < parts.length; i++) {
    const w = (parts[i].value / total) * usable;
    blocks.push({ x: acc, w, p: parts[i], i });
    acc += w + gap;
  }

  return (
    <ChartFrame
      label={ariaLabel}
      summary={parts.map((p) => `${p.label} ${fmtRatio(p.value / total, 1)}`).join(", ")}
      legend={
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted" aria-label="Legende">
          {parts.map((p, i) => (
            <li key={p.label} className="inline-flex items-center gap-1.5">
              <span aria-hidden className="inline-block h-2.5 w-2.5 rounded-[2px]" style={{ background: colors[i] }} />
              <span>{p.label}</span>
            </li>
          ))}
        </ul>
      }
      footer={skipped ? `${skipped} Einträge ohne positiven Wert nicht dargestellt` : undefined}
      table={{
        columns: ["Teil", "Wert", "Anteil"],
        rows: [...parts.flatMap((p) => ("folded" in p && p.folded ? [[p.label, fv(p.value), fmtRatio(p.value / total, 1)], ...p.folded.map((f) => [`  · ${f.label}`, fv(f.value), fmtRatio(f.value / total, 1)])] : [[p.label, fv(p.value), fmtRatio(p.value / total, 1)]]))],
      }}
    >
      <div ref={ref} className="relative w-full" style={{ height: H }}>
        {width > 0 && (
          <svg width={width} height={H} className="block" style={{ fontFamily: theme.fontFamily }}>
            {blocks.map((b) => {
              if (b.w <= 0) return null;
              const share = fmtRatio(b.p.value / total, 0);
              const fits = textWidth(share, 11) + 12 <= b.w;
              return (
                <g
                  key={b.p.label}
                  tabIndex={0}
                  aria-label={`${b.p.label}: ${fv(b.p.value)}, ${fmtRatio(b.p.value / total, 1)}`}
                  onPointerMove={(e) => {
                    const r = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
                    setHover({ i: b.i, x: e.clientX - r.left });
                  }}
                  onPointerLeave={() => setHover(null)}
                  onFocus={() => setHover({ i: b.i, x: b.x + b.w / 2 })}
                  onBlur={() => setHover(null)}
                  className="outline-none"
                >
                  <rect x={b.x} y={0} width={b.w} height={H} rx={Math.min(4, b.w / 2)} fill={colors[b.i]} opacity={hover && hover.i !== b.i ? 0.7 : 1} />
                  {fits && (
                    <text x={b.x + 6} y={H / 2} dy="0.32em" fontSize={11} fontWeight={600} fill={textOn(colors[b.i])} className="tabular-nums" pointerEvents="none">
                      {share}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
        )}
        {hover && parts[hover.i] && (
          <ChartTooltip x={hover.x} y={H} width={width} height={H + 120}>
            <TooltipTitle>{parts[hover.i].label}</TooltipTitle>
            <TooltipRow kind="rect" color={colors[hover.i]} value={fv(parts[hover.i].value)} label={fmtRatio(parts[hover.i].value / total, 1)} />
          </ChartTooltip>
        )}
      </div>
    </ChartFrame>
  );
}
