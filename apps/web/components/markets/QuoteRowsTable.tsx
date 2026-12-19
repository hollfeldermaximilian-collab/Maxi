"use client";
import { Change } from "@/components/ui/Change";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { FreshnessBadge } from "@/components/ui/FreshnessBadge";
import { InstrumentLink } from "@/components/ui/InstrumentLink";
import { fmtPrice, fmtTime } from "@/lib/format";
import type { MarketRow } from "@/lib/types/markets";

import { useLiveRows } from "./live";

const columns: Column<MarketRow>[] = [
  { key: "n", header: "Instrument", cell: (r) => <InstrumentLink id={r.instrument_id} ticker={r.ticker} name={r.name} />, sortValue: (r) => r.name },
  { key: "v", header: "Handelsplatz", hideBelow: "lg", cell: (r) => <span className="text-muted">{r.venue ?? r.mic ?? "–"}</span> },
  { key: "p", header: "Stand", align: "right", cell: (r) => <span className="num">{fmtPrice(r.price, null)}</span>, sortValue: (r) => r.price },
  { key: "c", header: "in %", align: "right", cell: (r) => <Change value={r.change_pct} />, sortValue: (r) => r.change_pct },
  {
    key: "f",
    header: "Daten",
    align: "right",
    cell: (r) => (
      <div className="flex flex-col items-end gap-0.5">
        <FreshnessBadge freshness={r.freshness} compact showProvider />
        <span className="num text-xs text-faint">{r.freshness?.event_time ? fmtTime(r.freshness.event_time) : "–"}</span>
      </div>
    ),
  },
];

/** Einfache Kursliste (weitere Indizes, Volatilität) mit Live-Aktualisierung. */
export function QuoteRowsTable({ rows, caption, empty }: { rows: MarketRow[]; caption: string; empty?: string }) {
  const live = useLiveRows(rows);
  return <DataTable caption={caption} columns={columns} rows={live} rowKey={(r) => r.instrument_id} dense empty={empty} />;
}
