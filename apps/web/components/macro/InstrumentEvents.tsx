"use client";
/** Slot der Instrumentseite (F-MACRO): Termine des Instruments (30 Tage zurück bis 120 Tage voraus). */
import { Badge } from "@/components/ui/Badge";
import { Empty, ErrorState, Loading } from "@/components/ui/States";
import { useApi } from "@/lib/api";
import { DASH, fmtDate, fmtNumber } from "@/lib/format";
import type { CalendarResponse } from "@/lib/types/macro";

import { EventBadges } from "./CalendarView";
import { addDays, localDateISO } from "./shared";

export function InstrumentEvents({ instrumentId }: { instrumentId: number }) {
  const today = localDateISO();
  const q = useApi<CalendarResponse>("/v1/calendar", {
    query: { instrument_id: instrumentId, from: addDays(today, -30), to: addDays(today, 120), limit: 50 },
  });
  if (q.error) return <ErrorState error={q.error} retry={() => q.refetch()} />;
  if (q.isLoading) return <Loading rows={3} />;
  const items = q.data?.items ?? [];
  if (!items.length) return <Empty title="Keine Termine bekannt" hint="Quartalszahlen, Dividenden und Hauptversammlungen erscheinen, sobald eine Quelle sie liefert." />;
  return (
    <ul className="space-y-2 text-sm" aria-label="Termine des Instruments">
      {items.map((e) => (
        <li key={e.id} className={`flex flex-wrap items-start justify-between gap-2 ${e.local_date < today ? "opacity-75" : ""}`}>
          <span className="min-w-0">
            <span className="num text-xs text-muted">
              {fmtDate(e.local_date)} {e.local_time ?? ""} ({q.data?.timezone})
            </span>
            <span className="ml-2">
              <Badge tone="neutral">{e.kind_label}</Badge> {e.title}
            </span>
            {e.actual !== null || e.consensus !== null ? (
              <span className="num block text-xs text-muted">
                Ist {e.actual === null ? DASH : fmtNumber(e.actual, 2)} · Konsens {e.consensus === null ? DASH : fmtNumber(e.consensus, 2)} · Vorher{" "}
                {e.previous === null ? DASH : fmtNumber(e.previous, 2)}
              </span>
            ) : null}
          </span>
          <EventBadges e={e} />
        </li>
      ))}
    </ul>
  );
}
