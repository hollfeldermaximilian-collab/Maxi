"use client";
/** Übersicht-Module des KI-Bereichs (Vertrag §6): KI-Marktanalyse und neueste Instrumentanalysen. */
import Link from "next/link";

import type { DashboardModule } from "@/components/dashboard/types";
import { Badge } from "@/components/ui/Badge";
import { CredibilityBadge } from "@/components/ui/CredibilityBadge";
import { Empty, ErrorState, Loading } from "@/components/ui/States";
import { useApi } from "@/lib/api";
import { fmtDateTime, fmtPct } from "@/lib/format";
import type { AnalysisList, MarketAnalysis } from "@/lib/types/ai";

import { ModeBadge, StanceText } from "./AnalysisDetail";

function More({ href, label }: { href: string; label: string }) {
  return (
    <div className="pt-2 text-right">
      <Link href={href} className="text-xs text-accent hover:underline">
        {label} →
      </Link>
    </div>
  );
}

function MarketAnalysisModule() {
  const q = useApi<MarketAnalysis>("/v1/analyses/market", { refetchInterval: 120_000 });
  if (q.isLoading) return <Loading rows={4} />;
  if (q.error) return <ErrorState error={q.error} retry={() => q.refetch()} />;
  const a = q.data?.analysis;
  if (!a) return <Empty title="Noch keine KI-Marktanalyse" hint={q.data?.note ?? "Sie wird alle 15 Minuten erstellt."} />;
  const news = a.evidence.filter((e) => e.kind === "news");
  const serious = news.filter((e) => e.credibility_label === "hoch").length;
  return (
    <div className="space-y-2 text-sm">
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
        <ModeBadge mode={a.mode} />
        <span className="num">Stand {fmtDateTime(a.as_of)}</span>
        {a.stance ? (
          <span>
            Tendenz <StanceText stance={a.stance} />
          </span>
        ) : null}
        <span>Konfidenz {a.confidence === null ? "–" : fmtPct(a.confidence * 100, 0, false)}</span>
      </div>
      <p className="line-clamp-6 leading-relaxed text-fg">{a.thesis}</p>
      {a.conflicts.length ? (
        <ul className="space-y-0.5 text-xs text-warn">
          {a.conflicts.slice(0, 3).map((c, i) => (
            <li key={i}>⚠ {c.text}</li>
          ))}
        </ul>
      ) : null}
      {news.length ? (
        <p className="flex flex-wrap items-center gap-2 text-xs text-muted">
          {news.length} Meldungen ausgewertet
          {serious ? <CredibilityBadge score={null} label="hoch" /> : null}
          {serious ? <span className="num">×{serious}</span> : null}
        </p>
      ) : null}
      {!q.data?.llm.available ? <p className="text-xs text-faint">KI inaktiv – regelbasierte Fassung.</p> : null}
      <More href="/ki-analysen" label="Alle KI-Analysen" />
    </div>
  );
}

function LatestAnalysesModule() {
  const q = useApi<AnalysisList>("/v1/analyses", { query: { component: "chief", status: "veroeffentlicht", limit: 8 }, refetchInterval: 120_000 });
  if (q.isLoading) return <Loading rows={5} />;
  if (q.error) return <ErrorState error={q.error} retry={() => q.refetch()} />;
  const items = (q.data?.items ?? []).filter((a) => a.instrument);
  if (!items.length) return <Empty title="Noch keine Instrumentanalysen" hint="Sie entstehen stündlich für Top-Ranglisten und Watchlists." />;
  return (
    <div>
      <ul className="divide-y divide-line text-sm">
        {items.map((a) => (
          <li key={a.id} className="flex items-center justify-between gap-2 py-1.5">
            <Link href={`/ki-analysen?id=${a.id}`} className="min-w-0 truncate text-fg hover:underline">
              {a.instrument?.ticker} <span className="text-xs text-muted">{a.instrument?.name}</span>
            </Link>
            <span className="flex shrink-0 items-center gap-2 text-xs">
              <StanceText stance={a.stance} />
              {a.conflict_count ? <Badge tone="warning">{a.conflict_count} ⚠</Badge> : null}
              <ModeBadge mode={a.mode} />
            </span>
          </li>
        ))}
      </ul>
      <More href="/ki-analysen" label="Alle KI-Analysen" />
    </div>
  );
}

export const modules: DashboardModule[] = [
  {
    id: "ai.market",
    title: "KI-Marktanalyse",
    description: "Chefanalyst über Makro, Nachrichten, Stimmung und Trends – Widersprüche sichtbar, Zahlen belegt.",
    size: "l",
    defaultEnabled: true,
    Component: MarketAnalysisModule,
  },
  {
    id: "ai.latest",
    title: "Neueste KI-Analysen",
    description: "Neueste Chefanalysen für Instrumente aus Ranglisten und Watchlists.",
    size: "m",
    defaultEnabled: false,
    Component: LatestAnalysesModule,
  },
];
