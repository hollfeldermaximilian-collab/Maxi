"use client";
/** Übersicht-Module des Bereichs Wirtschaft/Kalender/Berichte (Vertrag §6): Termine, Marktregime, Stimmungsradar, Neuester Bericht. */
import Link from "next/link";

import type { DashboardModule } from "@/components/dashboard/types";
import { Badge } from "@/components/ui/Badge";
import { Empty, ErrorState, Loading } from "@/components/ui/States";
import { useApi } from "@/lib/api";
import { fmtDate, fmtDateTime } from "@/lib/format";
import type { CalendarResponse, Regime, ReportSummary, Sentiment } from "@/lib/types/macro";

import { EventBadges } from "./CalendarView";
import { RegimePanel, SentimentGauge } from "./EconomyView";
import { addDays, localDateISO } from "./shared";

function More({ href, label }: { href: string; label: string }) {
  return (
    <div className="pt-2 text-right">
      <Link href={href} className="text-xs text-accent hover:underline">
        {label} →
      </Link>
    </div>
  );
}

function EventsModule() {
  const today = localDateISO();
  const q = useApi<CalendarResponse>("/v1/calendar", { query: { from: today, to: addDays(today, 7), min_relevance: 2, limit: 12 }, refetchInterval: 300_000 });
  if (q.error) return <ErrorState error={q.error} retry={() => q.refetch()} />;
  if (q.isLoading) return <Loading rows={4} />;
  const items = q.data?.items ?? [];
  return (
    <div>
      {items.length ? (
        <ul className="space-y-1.5 text-sm">
          {items.map((e) => (
            <li key={e.id} className="flex items-start justify-between gap-2">
              <span className="min-w-0">
                <span className="num text-xs text-muted">
                  {fmtDate(e.local_date)} {e.local_time ?? ""}
                </span>{" "}
                {e.instrument ? <strong>{e.instrument.ticker}</strong> : null} <span className="truncate">{e.title}</span>
              </span>
              <EventBadges e={e} />
            </li>
          ))}
        </ul>
      ) : (
        <Empty title="Keine wichtigen Termine" hint="In den nächsten 7 Tagen nichts Relevantes bekannt." />
      )}
      <More href="/kalender" label="Zum Kalender" />
    </div>
  );
}

function RegimeModule() {
  const q = useApi<Regime>("/v1/macro/regime", { refetchInterval: 600_000 });
  if (q.error) return <ErrorState error={q.error} retry={() => q.refetch()} />;
  if (q.isLoading || !q.data) return <Loading rows={4} />;
  return (
    <div>
      <RegimePanel regime={q.data} compact />
      <More href="/wirtschaft" label="Details" />
    </div>
  );
}

function SentimentModule() {
  const q = useApi<Sentiment>("/v1/sentiment", { refetchInterval: 300_000 });
  if (q.error) return <ErrorState error={q.error} retry={() => q.refetch()} />;
  if (q.isLoading || !q.data) return <Loading rows={4} />;
  const ra = q.data.risk_appetite;
  return (
    <div className="flex flex-col items-center gap-2">
      <SentimentGauge sentiment={q.data} size={180} />
      {ra?.state_text ? <span className="text-xs text-muted">Risikoappetit: {ra.state_text}</span> : null}
      <span className="text-[11px] text-faint">Eigenbau-Index; nicht verfügbare Komponenten werden nicht geschätzt.</span>
      <More href="/wirtschaft" label="Stimmungsradar" />
    </div>
  );
}

function LatestReportModule() {
  const q = useApi<{ item: ReportSummary | null }>("/v1/reports/latest", { refetchInterval: 300_000 });
  if (q.error) return <ErrorState error={q.error} retry={() => q.refetch()} />;
  if (q.isLoading) return <Loading rows={3} />;
  const r = q.data?.item;
  if (!r) return <Empty title="Noch kein Bericht" hint="Das Morgenbriefing erscheint werktags vor Börsenöffnung." />;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="info">{r.kind_label}</Badge>
        <span className="text-xs text-muted">{fmtDateTime(r.created_at)}</span>
      </div>
      <p className="text-sm font-medium">{r.title}</p>
      {r.summary ? <p className="line-clamp-6 text-sm text-muted">{r.summary}</p> : null}
      <More href={`/berichte?id=${r.id}`} label="Bericht öffnen" />
    </div>
  );
}

export const modules: DashboardModule[] = [
  { id: "macro-termine", title: "Termine", description: "Wichtige Termine der nächsten 7 Tage", size: "m", defaultEnabled: true, Component: EventsModule },
  { id: "macro-regime", title: "Marktregime", description: "Regelbasiertes Regime mit Wahrscheinlichkeiten und Unsicherheit", size: "m", defaultEnabled: true, Component: RegimeModule },
  { id: "macro-stimmung", title: "Stimmungsradar", description: "Eigenbau-Angst-Gier-Index", size: "s", defaultEnabled: true, Component: SentimentModule },
  { id: "macro-bericht", title: "Neuester Bericht", description: "Kurzfassung des jüngsten Berichts", size: "m", defaultEnabled: true, Component: LatestReportModule },
];
