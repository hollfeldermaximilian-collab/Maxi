"use client";
import { Badge } from "@/components/ui/Badge";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Panel } from "@/components/ui/Panel";
import { ErrorState, Loading } from "@/components/ui/States";
import { fmtDate, fmtDateTime, fmtRelative, fmtTime } from "@/lib/format";
import type { Venue } from "@/lib/types/markets";

import { MarketStateBadge } from "./MarketStateBadge";
import { useHours } from "./hooks";

function localTime(iso: string | null, tz: string | null): string {
  if (!iso || !tz) return "";
  try {
    return new Intl.DateTimeFormat("de-DE", { timeZone: tz, hour: "2-digit", minute: "2-digit" }).format(new Date(iso)) + " Ortszeit";
  } catch {
    return "";
  }
}

function NextEvent({ v }: { v: Venue }) {
  if (v.state === "always") return <span className="text-muted">durchgehend (24/7)</span>;
  const iso = v.is_open ? v.next_close_utc : v.next_open_utc;
  if (!iso) return <span className="text-faint">–</span>;
  return (
    <div className="flex flex-col">
      <span className="num text-fg">
        {v.is_open ? "Schließt " : "Öffnet "}
        {fmtRelative(iso)}
      </span>
      <span className="num text-xs text-faint">
        {fmtDateTime(iso)} {localTime(iso, v.timezone) ? `· ${localTime(iso, v.timezone)}` : ""}
      </span>
    </div>
  );
}

function Holidays({ v }: { v: Venue }) {
  if (!v.holidays.length) return <span className="text-faint">keine in den nächsten Wochen</span>;
  return (
    <div className="flex flex-wrap gap-1">
      {v.holidays.slice(0, 4).map((h) => (
        <Badge key={h.date} tone={h.kind === "geschlossen" ? "neutral" : "warning"} title={h.close_utc ? `Schluss ${fmtTime(h.close_utc)}` : undefined}>
          {fmtDate(h.date)} {h.kind === "verkuerzt" ? "verkürzt" : "geschlossen"}
        </Badge>
      ))}
    </div>
  );
}

const columns: Column<Venue>[] = [
  { key: "n", header: "Handelsplatz", cell: (v) => <div className="flex flex-col"><span className="text-fg">{v.name}</span><span className="text-xs text-faint">{v.mic} · {v.timezone ?? "–"}</span></div>, sortValue: (v) => v.name },
  { key: "s", header: "Status", cell: (v) => <MarketStateBadge market={v} />, sortValue: (v) => (v.is_open ? 0 : 1) },
  { key: "e", header: "Nächstes Ereignis", cell: (v) => <NextEvent v={v} />, sortValue: (v) => (v.is_open ? v.next_close_utc : v.next_open_utc) ?? "" },
  { key: "h", header: "Feiertage / verkürzt", hideBelow: "md", cell: (v) => <Holidays v={v} /> },
];

/** Handelszeitenübersicht: Status, nächste Öffnung/Schließung, kommende Feiertage. */
export function MarketHours({ compact = false }: { compact?: boolean }) {
  const q = useHours();
  const body = q.isLoading ? (
    <Loading rows={6} />
  ) : q.error ? (
    <ErrorState error={q.error} retry={() => q.refetch()} />
  ) : (
    <div className="space-y-2">
      <DataTable
        caption="Handelszeiten der Börsenplätze"
        columns={compact ? columns.slice(0, 3) : columns}
        rows={q.data?.venues ?? []}
        rowKey={(v) => v.mic}
        dense
      />
      {!compact && q.data?.venues[0]?.auctions_note ? <p className="text-xs text-faint">{q.data.venues[0].auctions_note}. Zeiten in Ihrer Zeitzone, sofern nicht anders angegeben.</p> : null}
    </div>
  );
  if (compact) return body;
  return <Panel title="Handelszeiten">{body}</Panel>;
}
