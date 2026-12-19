"use client";
/** Übersicht-Module des Bereichs Alerts/Watchlists: Watchlist (Live-Kurse) und letzte Alarme. */
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useMemo } from "react";

import type { DashboardModule } from "@/components/dashboard/types";
import { Change } from "@/components/ui/Change";
import { FreshnessBadge } from "@/components/ui/FreshnessBadge";
import { InstrumentLink } from "@/components/ui/InstrumentLink";
import { Empty, ErrorState, Loading } from "@/components/ui/States";
import { keyMatches, useApi } from "@/lib/api";
import { cn } from "@/lib/cn";
import { fmtDateTime, fmtPrice, fmtRelative } from "@/lib/format";
import { useLiveQuotes, useStream } from "@/lib/stream";
import type { AlertView, WatchlistDetail, WatchlistSummary } from "@/lib/types/alerts";
import type { Page } from "@/lib/types/core";

import { CategoryBadge, PriorityBadge } from "./shared";

function WatchlistModule() {
  const lists = useApi<{ items: WatchlistSummary[] }>("/v1/watchlists");
  const first = lists.data?.items[0]?.id ?? null;
  const detail = useApi<WatchlistDetail>(first ? `/v1/watchlists/${first}` : null, { refetchInterval: 120_000 });
  const ids = useMemo(() => (detail.data?.items ?? []).map((i) => i.instrument_id), [detail.data]);
  const live = useLiveQuotes(ids);

  if (lists.isLoading || (first && detail.isLoading)) return <Loading rows={5} />;
  if (lists.isError) return <ErrorState error={lists.error} retry={() => void lists.refetch()} />;
  if (!first) {
    return <Empty title="Keine Watchlist" hint="Werte beobachten, Kursziele setzen." action={<Link href="/watchlists" className="text-sm underline-offset-2 hover:underline">Watchlist anlegen</Link>} />;
  }
  if (detail.isError || !detail.data) return <ErrorState error={detail.error} retry={() => void detail.refetch()} />;
  const items = detail.data.items.slice(0, 10);
  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between gap-2 text-xs text-muted">
        <span className="truncate">{detail.data.name}</span>
        <Link href={`/watchlists?id=${first}`} className="shrink-0 hover:text-fg hover:underline">
          Alle {detail.data.items.length} Werte
        </Link>
      </div>
      {items.length === 0 ? (
        <Empty title="Liste ist leer" action={<Link href={`/watchlists?id=${first}`} className="text-sm underline-offset-2 hover:underline">Werte hinzufügen</Link>} />
      ) : (
        <ul className="divide-y divide-line">
          {items.map((it) => {
            const q = live[it.instrument_id] ?? it.quote;
            return (
              <li key={it.id} className="flex items-center justify-between gap-3 py-1.5 text-sm">
                <span className="min-w-0 flex-1">
                  <InstrumentLink id={it.instrument_id} ticker={q?.ticker ?? `#${it.instrument_id}`} name={q?.name} />
                </span>
                <span className="num shrink-0 text-right">{fmtPrice(q?.price, q?.currency)}</span>
                <Change value={q?.change_pct} kind="pct" className="w-16 shrink-0 text-right" />
                <FreshnessBadge freshness={q?.freshness} compact className="hidden shrink-0 sm:inline-flex" />
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function LatestAlertsModule() {
  const qc = useQueryClient();
  const q = useApi<Page<AlertView>>("/v1/alerts", { query: { limit: 6 } });
  useStream(["alerts"], () => {
    void qc.invalidateQueries({ predicate: (x) => keyMatches(x.queryKey, ["/v1/alerts"]) });
  });
  if (q.isLoading) return <Loading rows={4} />;
  if (q.isError) return <ErrorState error={q.error} retry={() => void q.refetch()} />;
  const items = q.data?.items ?? [];
  if (!items.length) {
    return <Empty title="Keine Alarme" hint="Regeln anlegen unter Alerts." action={<Link href="/alerts?neu=regel" className="text-sm underline-offset-2 hover:underline">Regel anlegen</Link>} />;
  }
  return (
    <div>
      <ul className="divide-y divide-line">
        {items.map((a) => (
          <li key={a.id}>
            <Link href={`/alerts?id=${a.id}`} className="flex items-start gap-2 py-2 text-sm hover:bg-surface-2">
              <span aria-hidden className={cn("mt-1.5 size-1.5 shrink-0 rounded-full", a.read_at ? "bg-transparent" : "bg-accent")} />
              <span className="min-w-0 flex-1">
                <span className={cn("block truncate", !a.read_at && "font-medium")}>{a.title}</span>
                <span className="flex flex-wrap items-center gap-1.5 text-xs text-muted">
                  <PriorityBadge priority={a.priority} />
                  {a.category !== "markt" ? <CategoryBadge category={a.category} /> : null}
                  <span title={fmtDateTime(a.created_at)}>{fmtRelative(a.created_at)}</span>
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <Link href="/alerts" className="mt-2 inline-block text-xs text-muted hover:text-fg hover:underline">
        Alle Alarme
      </Link>
    </div>
  );
}

export const modules: DashboardModule[] = [
  {
    id: "alerts.watchlist",
    title: "Watchlist",
    description: "Erste Watchlist mit Live-Kursen und Datenstand.",
    size: "m",
    defaultEnabled: true,
    Component: WatchlistModule,
  },
  {
    id: "alerts.latest",
    title: "Letzte Alarme",
    description: "Die jüngsten Markt-, Daten- und Systemalarme.",
    size: "m",
    defaultEnabled: true,
    Component: LatestAlertsModule,
  },
];
