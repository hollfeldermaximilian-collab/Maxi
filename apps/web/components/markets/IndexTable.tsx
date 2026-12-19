"use client";
import { Change } from "@/components/ui/Change";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { FreshnessBadge } from "@/components/ui/FreshnessBadge";
import { InstrumentLink } from "@/components/ui/InstrumentLink";
import { fmtDate, fmtPrice, fmtTime } from "@/lib/format";
import type { HeadlineRow } from "@/lib/types/markets";

import { MarketStateBadge } from "./MarketStateBadge";

function DataTime({ row }: { row: HeadlineRow }) {
  const f = row.freshness;
  return (
    <div className="flex flex-col items-end gap-0.5">
      <FreshnessBadge freshness={f} compact showProvider />
      <span className="num text-xs text-faint">
        {f?.event_time ? fmtTime(f.event_time) : "–"}
        {f?.delay_minutes ? ` · +${f.delay_minutes} Min.` : ""}
      </span>
    </div>
  );
}

/** Leitindizes: Instrument (mit Handelsplatz), Währung, Kurs, Veränderung ggü. Referenzschluss, Marktstatus, Datenzeit.
 *  `dense` (Übersicht, halbe Breite): ohne Währung und absolute Veränderung. */
export function IndexTable({ rows, loading, dense = false }: { rows: HeadlineRow[]; loading?: boolean; dense?: boolean }) {
  const columns: Column<HeadlineRow>[] = [
    {
      key: "name",
      header: "Index",
      cell: (r) =>
        r.instrument_id ? (
          <InstrumentLink
            id={r.instrument_id}
            ticker={r.display_name ?? r.code}
            name={r.venue ?? undefined}
            nameClassName="hidden sm:inline"
          />
        ) : (
          <div>
            <div className="text-fg">{r.display_name ?? r.name ?? r.code}</div>
            <div className="text-xs text-faint">Nicht im Instrumentenstamm</div>
          </div>
        ),
      sortValue: (r) => r.display_name ?? r.code,
    },
    { key: "ccy", header: "Währung", cell: (r) => <span className="text-muted">{r.currency ?? "Punkte"}</span>, hideBelow: "lg" },
    {
      key: "price",
      header: "Stand",
      align: "right",
      cell: (r) => <span className="num text-fg">{fmtPrice(r.price ?? null, null)}</span>,
      sortValue: (r) => r.price ?? null,
    },
    {
      key: "chg",
      header: "Veränd.",
      align: "right",
      cell: (r) => <Change value={r.change ?? null} kind="abs" />,
      sortValue: (r) => r.change ?? null,
      hideBelow: "md",
    },
    {
      key: "pct",
      header: "in %",
      align: "right",
      cell: (r) => (
        <span title={r.reference_close ? `Referenz: ${fmtPrice(r.reference_close, null)} (${fmtDate(r.reference_date ?? null)}) – ${r.reference_definition ?? ""}` : "Kein Referenzschluss"}>
          <Change value={r.change_pct ?? null} />
        </span>
      ),
      sortValue: (r) => r.change_pct ?? null,
    },
    { key: "state", header: "Markt", cell: (r) => <MarketStateBadge market={r.market} />, hideBelow: dense ? "lg" : "sm" },
    { key: "time", header: "Daten", align: "right", cell: (r) => <DataTime row={r} /> },
  ];
  return (
    <DataTable
      caption="Leitindizes mit Veränderung gegenüber dem Referenzschluss"
      columns={dense ? columns.filter((c) => c.key !== "ccy" && c.key !== "chg") : columns}
      rows={rows}
      rowKey={(r) => r.code}
      loading={loading}
      dense={dense}
      empty="Keine Indizes im Instrumentenstamm"
    />
  );
}
