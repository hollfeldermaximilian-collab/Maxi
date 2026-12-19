"use client";
import { useId, useState, type ReactNode } from "react";

export interface TableSpec {
  columns: string[];
  rows: (string | number | null)[][];
  /** Hinweis, z. B. „letzte 200 von 5.000 Zeilen“ */
  note?: string;
  /** Spalten ab Index rechtsbündig (Zahlen) */
  numericFrom?: number;
}

/**
 * Rahmen jedes Diagramms: zugängliche Beschreibung, optionale Legende, Umschalter
 * „Daten als Tabelle“ (Tabellen-Zwilling, WCAG) und Fußzeile.
 */
export function ChartFrame({
  label,
  summary,
  legend,
  table,
  toolbar,
  children,
  className = "",
  footer,
}: {
  label: string;
  summary?: string;
  legend?: ReactNode;
  table?: TableSpec;
  toolbar?: ReactNode;
  children: ReactNode;
  className?: string;
  footer?: ReactNode;
}) {
  const [showTable, setShowTable] = useState(false);
  const id = useId();
  return (
    <figure className={`m-0 w-full ${className}`} aria-label={label}>
      {(legend || toolbar) && (
        <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 flex-[1_1_18rem]">{legend}</div>
          {toolbar && <div className="flex shrink-0 items-center gap-1">{toolbar}</div>}
        </div>
      )}
      <div role="img" aria-label={summary ? `${label}. ${summary}` : label} className="relative">
        {children}
      </div>
      {(table || footer) && (
        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-faint">
          <div>{footer}</div>
          {table && (
            <button
              type="button"
              aria-expanded={showTable}
              aria-controls={id}
              onClick={() => setShowTable((v) => !v)}
              className="rounded px-1 py-0.5 text-muted underline-offset-2 hover:text-fg hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
            >
              {showTable ? "Tabelle ausblenden" : "Daten als Tabelle"}
            </button>
          )}
        </div>
      )}
      {table && showTable && <DataTableView id={id} label={label} spec={table} />}
    </figure>
  );
}

export function DataTableView({ id, label, spec }: { id?: string; label: string; spec: TableSpec }) {
  const numFrom = spec.numericFrom ?? 1;
  return (
    <div id={id} className="mt-2 max-h-80 overflow-auto border-t border-line">
      <table className="w-full border-collapse text-xs">
        <caption className="sr-only">{label}</caption>
        <thead className="sticky top-0 bg-bg">
          <tr>
            {spec.columns.map((c, i) => (
              <th key={i} scope="col" className={`border-b border-line px-2 py-1.5 font-medium text-muted ${i >= numFrom ? "text-right" : "text-left"}`}>
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {spec.rows.map((r, ri) => (
            <tr key={ri} className="border-b border-line/60">
              {r.map((v, ci) => (
                <td key={ci} className={`px-2 py-1 tabular-nums ${ci >= numFrom ? "text-right" : "text-left"} ${ci === 0 ? "text-muted" : "text-fg"}`}>
                  {v === null || v === undefined || v === "" ? "–" : v}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {spec.note && <p className="px-2 py-1.5 text-[11px] text-faint">{spec.note}</p>}
    </div>
  );
}

/** Kleine Werkzeugschaltfläche (Zoom, Export …). */
export function ToolButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      className="inline-flex h-7 min-w-7 items-center justify-center rounded border border-line px-1.5 text-xs text-muted hover:bg-surface-2 hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
    >
      {children}
    </button>
  );
}

/** Platzhalter bei fehlenden Daten (keine erfundenen Werte). */
export function ChartEmpty({ height = 160, text = "Keine Daten verfügbar" }: { height?: number; text?: string }) {
  return (
    <div className="flex w-full items-center justify-center border border-dashed border-line text-xs text-faint" style={{ height }}>
      {text}
    </div>
  );
}
