"use client";
import { Key } from "./Tooltip";

export interface LegendItem {
  id: string;
  label: string;
  color: string;
  kind?: "line" | "rect" | "dot";
  dashed?: boolean;
  /** Umschaltbar (Ein-/Ausblenden) */
  active?: boolean;
  value?: string;
  /** nicht umschaltbar, auch wenn onToggle gesetzt ist (z. B. Hauptserie) */
  fixed?: boolean;
}

/** Legende über dem Diagramm; mit onToggle als Schaltflächen (aria-pressed). */
export function ChartLegend({
  items,
  onToggle,
  onHover,
  className = "",
}: {
  items: LegendItem[];
  onToggle?: (id: string) => void;
  onHover?: (id: string | null) => void;
  className?: string;
}) {
  if (!items.length) return null;
  return (
    <ul className={`flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted ${className}`} aria-label="Legende">
      {items.map((it) => {
        const content = (
          <>
            <Key color={it.color} kind={it.kind} dashed={it.dashed} />
            <span className={it.active === false ? "line-through opacity-60" : ""}>{it.label}</span>
            {it.value !== undefined && <span className="tabular-nums text-fg">{it.value}</span>}
          </>
        );
        return (
          <li key={it.id}>
            {onToggle && !it.fixed ? (
              <button
                type="button"
                aria-pressed={it.active !== false}
                onClick={() => onToggle(it.id)}
                onMouseEnter={() => onHover?.(it.id)}
                onMouseLeave={() => onHover?.(null)}
                onFocus={() => onHover?.(it.id)}
                onBlur={() => onHover?.(null)}
                className="inline-flex items-center gap-1.5 rounded px-1 py-0.5 hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
              >
                {content}
              </button>
            ) : (
              <span
                className="inline-flex items-center gap-1.5"
                onMouseEnter={() => onHover?.(it.id)}
                onMouseLeave={() => onHover?.(null)}
              >
                {content}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
