"use client";
/** Übersicht-Module des Strategie-Bereichs (Vertrag §6): Musterdepot und letzte Backtests. */
import Link from "next/link";

import type { DashboardModule } from "@/components/dashboard/types";
import { Empty, ErrorState, Loading } from "@/components/ui";
import { useApi } from "@/lib/api";
import { fmtDateTime, fmtMoney, fmtPct } from "@/lib/format";
import type { BacktestRun, Paged, PaperAccountSummary } from "@/lib/types/strategy";

function PaperModule() {
  const q = useApi<Paged<PaperAccountSummary>>("/v1/paper/portfolios", { refetchInterval: 60_000 });
  if (q.isLoading) return <Loading rows={2} />;
  if (q.error) return <ErrorState error={q.error} retry={() => q.refetch()} />;
  const items = q.data?.items ?? [];
  if (!items.length) return <Empty title="Kein Musterdepot" action={<Link className="text-sm underline" href="/strategien?tab=paper">Anlegen</Link>} />;
  return (
    <ul className="space-y-2 text-sm">
      {items.slice(0, 4).map((a) => (
        <li key={a.id} className="flex items-baseline justify-between gap-2">
          <Link href="/strategien?tab=paper" className="truncate hover:underline">{a.name}{a.follow_ideas ? " · folgt Ideen" : ""}</Link>
          <span className="num shrink-0">
            {fmtMoney(a.equity, a.base_currency)} <span className={(a.return_pct ?? 0) < 0 ? "text-down" : "text-up"}>{fmtPct(a.return_pct)}</span>
          </span>
        </li>
      ))}
      <li className="text-xs text-faint">Virtuell – keine echten Orders.</li>
    </ul>
  );
}

function BacktestsModule() {
  const q = useApi<Paged<BacktestRun>>("/v1/backtests", { query: { limit: 5 } });
  if (q.isLoading) return <Loading rows={2} />;
  if (q.error) return <ErrorState error={q.error} retry={() => q.refetch()} />;
  const items = q.data?.items ?? [];
  if (!items.length) return <Empty title="Noch keine Backtests" action={<Link className="text-sm underline" href="/strategien">Strategie testen</Link>} />;
  return (
    <ul className="space-y-1.5 text-sm">
      {items.map((r) => (
        <li key={r.id} className="flex items-baseline justify-between gap-2">
          <Link href="/strategien" className="truncate hover:underline">#{r.id} · {fmtDateTime(r.created_at)}</Link>
          <span className={`num ${(r.metrics.total_return_pct ?? 0) < 0 ? "text-down" : "text-up"}`}>
            {r.status === "done" ? fmtPct(r.metrics.total_return_pct) : r.status}
          </span>
        </li>
      ))}
    </ul>
  );
}

export const modules: DashboardModule[] = [
  { id: "strategy.paper", title: "Musterdepot", description: "Virtuelle Depots und ihre Entwicklung", size: "s", defaultEnabled: true, Component: PaperModule },
  { id: "strategy.backtests", title: "Letzte Backtests", description: "Ergebnisse der letzten Strategie-Läufe (auch negative)", size: "s", defaultEnabled: false, Component: BacktestsModule },
];
