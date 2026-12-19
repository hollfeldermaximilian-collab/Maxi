"use client";
import type { ReactNode } from "react";

/** Schwebender Tooltip innerhalb eines relativ positionierten Diagrammcontainers. */
export function ChartTooltip({
  x,
  y,
  width,
  height,
  children,
  estWidth = 200,
  estHeight = 96,
}: {
  x: number;
  y: number;
  width: number;
  height: number;
  children: ReactNode;
  /** geschätzte Tooltipgröße für das Spiegeln an den Rändern */
  estWidth?: number;
  estHeight?: number;
}) {
  // Rechts/unten vom Zeiger, an Rändern gespiegelt (geschätzte Tooltipgröße)
  const W = estWidth;
  const H = estHeight;
  const left = x + 14 + W > width ? Math.max(4, x - 14 - W) : x + 14;
  const top = y + 12 + H > height ? Math.max(4, y - 12 - H) : y + 12;
  return (
    <div
      role="presentation"
      className="pointer-events-none absolute z-20 min-w-[9rem] max-w-[16rem] rounded-md border border-line bg-surface-2 px-2.5 py-2 text-xs text-fg shadow-sm motion-safe:transition-opacity motion-safe:duration-150"
      style={{ left, top }}
    >
      {children}
    </div>
  );
}

/** Kopfzeile (z. B. Datum oder Kategorie) – sekundär. */
export function TooltipTitle({ children }: { children: ReactNode }) {
  return <div className="mb-1 text-[11px] text-muted">{children}</div>;
}

/** Wert zuerst (stark), Serie danach (sekundär); Kennzeichen als kurze Linie/Fläche. */
export function TooltipRow({
  color,
  value,
  label,
  kind = "line",
  dashed,
}: {
  color?: string;
  value: ReactNode;
  label: ReactNode;
  kind?: "line" | "rect" | "dot" | "none";
  dashed?: boolean;
}) {
  return (
    <div className="flex items-center gap-2 leading-5">
      {kind !== "none" && <Key color={color} kind={kind} dashed={dashed} />}
      <span className="font-medium tabular-nums text-fg">{value}</span>
      <span className="truncate text-muted">{label}</span>
    </div>
  );
}

export function Key({ color, kind = "line", dashed }: { color?: string; kind?: "line" | "rect" | "dot"; dashed?: boolean }) {
  if (kind === "rect") return <span aria-hidden className="inline-block h-2.5 w-2.5 shrink-0 rounded-[2px]" style={{ background: color }} />;
  if (kind === "dot") return <span aria-hidden className="inline-block h-2 w-2 shrink-0 rounded-full" style={{ background: color }} />;
  return (
    <span
      aria-hidden
      className="inline-block w-3 shrink-0"
      style={{ borderTop: `2px ${dashed ? "dashed" : "solid"} ${color}`, height: 0 }}
    />
  );
}
