"use client";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";

import { cn } from "@/lib/cn";

import { Empty, Loading } from "./States";

export type Column<T> = {
  key: string;
  header: ReactNode;
  cell: (row: T) => ReactNode;
  sortValue?: (row: T) => number | string | null | undefined;
  align?: "left" | "right" | "center";
  width?: string | number;
  hideBelow?: "sm" | "md" | "lg";
  /** Spaltenkopf nur für Screenreader-Text, falls header ein Symbol ist */
  srHeader?: string;
};

export type SortState = { key: string; dir: "asc" | "desc" };

const HIDE: Record<string, string> = { sm: "hidden sm:table-cell", md: "hidden md:table-cell", lg: "hidden lg:table-cell" };

function compare(a: number | string | null | undefined, b: number | string | null | undefined): number {
  const an = a === null || a === undefined || (typeof a === "number" && Number.isNaN(a));
  const bn = b === null || b === undefined || (typeof b === "number" && Number.isNaN(b));
  if (an && bn) return 0;
  if (an) return 1; // fehlende Werte immer ans Ende
  if (bn) return -1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b), "de", { numeric: true, sensitivity: "base" });
}

export function sortRows<T>(rows: T[], columns: Column<T>[], sort: SortState | null): T[] {
  if (!sort) return rows;
  const col = columns.find((c) => c.key === sort.key);
  if (!col?.sortValue) return rows;
  const sv = col.sortValue;
  const out = rows.map((r, i) => ({ r, i }));
  out.sort((x, y) => {
    const va = sv(x.r);
    const vb = sv(y.r);
    const nullA = va === null || va === undefined;
    const nullB = vb === null || vb === undefined;
    if (nullA !== nullB) return nullA ? 1 : -1;
    const c = compare(va, vb);
    return (sort.dir === "asc" ? c : -c) || x.i - y.i;
  });
  return out.map((o) => o.r);
}

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  onRowClick,
  initialSort,
  dense = false,
  empty,
  loading = false,
  caption,
  stickyHeader = true,
  className,
  rowClassName,
}: {
  columns: Column<T>[];
  rows: T[];
  rowKey: keyof T | ((row: T) => string | number);
  onRowClick?: (row: T) => void;
  initialSort?: SortState;
  dense?: boolean;
  empty?: ReactNode;
  loading?: boolean;
  caption: string;
  stickyHeader?: boolean;
  className?: string;
  rowClassName?: (row: T) => string | undefined;
}) {
  const [sort, setSort] = useState<SortState | null>(initialSort ?? null);
  const sorted = useMemo(() => sortRows(rows ?? [], columns, sort), [rows, columns, sort]);
  const keyOf = (r: T) => (typeof rowKey === "function" ? rowKey(r) : (r[rowKey] as unknown as string | number));

  const toggle = (key: string) => {
    setSort((s) => (s?.key === key ? (s.dir === "desc" ? { key, dir: "asc" } : null) : { key, dir: "desc" }));
  };

  const cellPad = dense ? "px-2 py-1" : "px-2.5 py-2";

  return (
    <div className={cn("relative w-full overflow-x-auto", className)}>
      <table className="w-full border-collapse text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className={cn(stickyHeader && "sticky top-0 z-10 bg-bg")}>
          <tr className="border-b border-line">
            {columns.map((c) => {
              const active = sort?.key === c.key;
              const ariaSort = active ? (sort!.dir === "asc" ? "ascending" : "descending") : c.sortValue ? "none" : undefined;
              return (
                <th
                  key={c.key}
                  scope="col"
                  aria-sort={ariaSort}
                  style={c.width !== undefined ? { width: c.width } : undefined}
                  className={cn(
                    "whitespace-nowrap text-xs font-medium text-muted",
                    dense ? "px-2 py-1.5" : "px-2.5 py-2",
                    c.align === "right" ? "text-right" : c.align === "center" ? "text-center" : "text-left",
                    c.hideBelow && HIDE[c.hideBelow],
                  )}
                >
                  {c.sortValue ? (
                    <button
                      type="button"
                      onClick={() => toggle(c.key)}
                      className={cn(
                        "inline-flex items-center gap-1 rounded-sm hover:text-fg",
                        c.align === "right" && "flex-row-reverse",
                        active && "text-fg",
                      )}
                    >
                      {c.header}
                      {c.srHeader ? <span className="sr-only">{c.srHeader}</span> : null}
                      {active ? (
                        sort!.dir === "asc" ? (
                          <ArrowUp className="size-3" aria-hidden />
                        ) : (
                          <ArrowDown className="size-3" aria-hidden />
                        )
                      ) : (
                        <ArrowUpDown className="size-3 opacity-40" aria-hidden />
                      )}
                    </button>
                  ) : (
                    <>
                      {c.header}
                      {c.srHeader ? <span className="sr-only">{c.srHeader}</span> : null}
                    </>
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {loading && !rows?.length ? (
            <tr>
              <td colSpan={columns.length} className="px-2.5">
                <Loading rows={5} />
              </td>
            </tr>
          ) : sorted.length === 0 ? (
            <tr>
              <td colSpan={columns.length} className="px-2.5">
                {empty ?? <Empty title="Keine Einträge" />}
              </td>
            </tr>
          ) : (
            sorted.map((r) => (
              <tr
                key={keyOf(r)}
                onClick={onRowClick ? () => onRowClick(r) : undefined}
                onKeyDown={
                  onRowClick
                    ? (e) => {
                        if (e.key === "Enter" && e.target === e.currentTarget) onRowClick(r);
                      }
                    : undefined
                }
                tabIndex={onRowClick ? 0 : undefined}
                className={cn(
                  "transition-colors duration-150",
                  onRowClick && "cursor-pointer hover:bg-surface focus-visible:bg-surface",
                  rowClassName?.(r),
                )}
              >
                {columns.map((c) => (
                  <td
                    key={c.key}
                    className={cn(
                      cellPad,
                      "align-middle",
                      c.align === "right" ? "num text-right" : c.align === "center" ? "text-center" : "text-left",
                      c.hideBelow && HIDE[c.hideBelow],
                    )}
                  >
                    {c.cell(r)}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
      {loading && rows?.length ? (
        <div className="pointer-events-none absolute inset-x-0 top-0 h-0.5 overflow-hidden" aria-hidden>
          <div className="h-full w-1/3 bg-accent motion-safe:animate-pulse-soft" />
        </div>
      ) : null}
    </div>
  );
}
