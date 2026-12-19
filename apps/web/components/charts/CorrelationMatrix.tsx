"use client";
/** Korrelationsmatrix: −1 (Orange) … 0 (Grau) … +1 (Blau); Zahl im Feld, wenn Platz. */
import { useState } from "react";

import { ChartEmpty, ChartFrame } from "./lib/ChartFrame";
import { divergingColor, textOn } from "./lib/color";
import { fmtNum } from "./lib/format";
import { textWidth } from "./lib/scale";
import { useChartTheme } from "./lib/theme";
import { ChartTooltip, TooltipRow, TooltipTitle } from "./lib/Tooltip";
import { useElementSize } from "./lib/useSize";

export interface CorrelationMatrixProps {
  labels: string[];
  matrix: (number | null)[][];
  ariaLabel?: string;
}

export function CorrelationMatrix({ labels, matrix, ariaLabel = "Korrelationsmatrix" }: CorrelationMatrixProps) {
  const theme = useChartTheme();
  const [ref, { width }] = useElementSize<HTMLDivElement>();
  const [hover, setHover] = useState<{ r: number; c: number; x: number; y: number } | null>(null);
  const n = labels.length;
  if (!n) {
    return (
      <div ref={ref}>
        <ChartEmpty height={160} />
      </div>
    );
  }
  const fmt = (v: number | null | undefined) => (typeof v === "number" && Number.isFinite(v) ? fmtNum(v, 2).replace(/^(\d)/, "+$1").replace("+0,00", "0,00") : "–");
  const color = (v: number | null | undefined) => divergingColor(v ?? null, 1, theme.corrNeg, theme.neutral, theme.corrPos) ?? theme.surface2;
  const labelW = Math.min(140, Math.max(...labels.map((l) => textWidth(l, 11))) + 10);
  const cell = Math.max(14, Math.min(48, (width - labelW - 8) / n));
  const top = Math.min(110, Math.max(...labels.map((l) => textWidth(l, 11))) * 0.72 + 12);
  const H = top + cell * n + 4;
  const showNums = cell >= 34;

  return (
    <ChartFrame
      label={ariaLabel}
      summary={`${n}×${n} Korrelationen von −1 bis +1`}
      legend={
        <div className="flex items-center gap-2 text-[11px] text-muted" aria-hidden>
          <span>−1 gegenläufig</span>
          <span className="h-2 w-28 rounded-sm" style={{ background: `linear-gradient(90deg, ${color(-1)}, ${color(-0.5)}, ${theme.neutral}, ${color(0.5)}, ${color(1)})` }} />
          <span>+1 gleichläufig</span>
        </div>
      }
      footer="Korrelation beschreibt gemeinsame Bewegung, keine Ursache."
      table={{ columns: ["", ...labels], rows: labels.map((l, r) => [l, ...labels.map((_, c) => fmt(matrix[r]?.[c]))]) }}
    >
      <div ref={ref} className="relative w-full" style={{ height: H }}>
        {width > 0 && (
          <svg width={width} height={H} className="block" style={{ fontFamily: theme.fontFamily }}>
            {labels.map((l, c) => (
              <text key={`c${c}`} transform={`translate(${labelW + c * cell + cell / 2},${top - 6}) rotate(-45)`} fontSize={11} fill={theme.muted}>
                {l.length > 16 ? l.slice(0, 15) + "…" : l}
              </text>
            ))}
            {labels.map((l, r) => (
              <g key={`r${r}`}>
                <text x={labelW - 6} y={top + r * cell + cell / 2} dy="0.32em" textAnchor="end" fontSize={11} fill={theme.muted}>
                  {l.length > 18 ? l.slice(0, 17) + "…" : l}
                </text>
                {labels.map((_, c) => {
                  const v = matrix[r]?.[c];
                  const f = r === c ? theme.surface2 : color(v);
                  return (
                    <g
                      key={c}
                      onPointerMove={(e) => {
                        const rr = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
                        setHover({ r, c, x: e.clientX - rr.left, y: e.clientY - rr.top });
                      }}
                      onPointerLeave={() => setHover(null)}
                    >
                      <rect x={labelW + c * cell + 1} y={top + r * cell + 1} width={cell - 2} height={cell - 2} rx={2} fill={f} stroke={hover && (hover.r === r || hover.c === c) ? theme.faint : "none"} strokeWidth={hover && hover.r === r && hover.c === c ? 1.5 : 0.5} />
                      {showNums && r !== c && (
                        <text x={labelW + c * cell + cell / 2} y={top + r * cell + cell / 2} dy="0.32em" textAnchor="middle" fontSize={10} fill={textOn(f)} className="tabular-nums" pointerEvents="none">
                          {fmt(v)}
                        </text>
                      )}
                    </g>
                  );
                })}
              </g>
            ))}
          </svg>
        )}
        {hover && (
          <ChartTooltip x={hover.x} y={hover.y} width={width} height={H}>
            <TooltipTitle>
              {labels[hover.r]} × {labels[hover.c]}
            </TooltipTitle>
            <TooltipRow kind="rect" color={color(matrix[hover.r]?.[hover.c])} value={hover.r === hover.c ? "1" : fmt(matrix[hover.r]?.[hover.c])} label="Korrelation" />
          </ChartTooltip>
        )}
      </div>
    </ChartFrame>
  );
}
