"use client";
/** Übersicht-Module des Bereichs Nachrichten (Vertrag §6): „Wichtige Nachrichten“ und „Trend-Radar“. */
import { Sparkles } from "lucide-react";
import Link from "next/link";

import type { DashboardModule } from "@/components/dashboard/types";
import { Badge } from "@/components/ui/Badge";
import { Empty, ErrorState, Loading } from "@/components/ui/States";
import { useSourcePrefs } from "@/lib/prefs";

import { useNews, useTrends } from "./hooks";
import { NewsItemRow } from "./NewsItem";
import { GrowthText, STATUS_META } from "./TrendScout";

function More({ href, label }: { href: string; label: string }) {
  return (
    <div className="pt-2 text-right">
      <Link href={href} className="text-xs text-accent hover:underline">
        {label} →
      </Link>
    </div>
  );
}

function ImportantNewsModule() {
  const { minCredibility } = useSourcePrefs();
  const q = useNews({ hours: 48, collapse: true, min_relevance: 0.5, min_credibility: minCredibility || null, limit: 30 });
  if (q.isLoading) return <Loading rows={5} />;
  if (q.error) return <ErrorState error={q.error} retry={() => q.refetch()} />;
  const items = [...(q.data?.items ?? [])].sort((a, b) => (b.relevance ?? 0) - (a.relevance ?? 0)).slice(0, 6);
  if (!items.length) {
    return <Empty title="Keine wichtigen Meldungen" hint="In den letzten 48 Stunden gab es keine Meldung mit hoher Relevanz." />;
  }
  return (
    <div>
      <div className="divide-y divide-line">
        {items.map((n) => (
          <NewsItemRow key={n.id} n={n} dense />
        ))}
      </div>
      <More href="/nachrichten" label="Alle Nachrichten" />
    </div>
  );
}

function TrendRadarModule() {
  const q = useTrends();
  if (q.isLoading) return <Loading rows={5} />;
  if (q.error) return <ErrorState error={q.error} retry={() => q.refetch()} />;
  const items = [...(q.data?.items ?? [])]
    .filter((t) => t.article_count_7d > 0)
    .sort((a, b) => (b.growth ?? (b.article_count_7d ? 99 : 0)) - (a.growth ?? (a.article_count_7d ? 99 : 0)) || b.article_count_7d - a.article_count_7d)
    .slice(0, 8);
  if (!items.length) return <Empty title="Noch keine Trends" hint="Trends entstehen aus den Nachrichten der letzten Tage." />;
  return (
    <div>
      <ul className="divide-y divide-line text-sm">
        {items.map((t) => (
          <li key={t.id} className="flex items-center justify-between gap-2 py-1.5">
            <span className="flex min-w-0 items-center gap-1.5">
              {!t.seed ? <Sparkles className="size-3.5 shrink-0 text-accent" aria-label="automatisch erkannt" /> : null}
              <span className="truncate text-fg">{t.label}</span>
              <Badge tone={STATUS_META[t.status].tone}>{STATUS_META[t.status].label}</Badge>
            </span>
            <span className="flex shrink-0 items-center gap-3 text-xs">
              <span className="num text-muted">{t.article_count_7d}</span>
              <GrowthText t={t} />
            </span>
          </li>
        ))}
      </ul>
      <More href="/nachrichten?tab=trends" label="Trend Scout" />
    </div>
  );
}

export const modules: DashboardModule[] = [
  {
    id: "news.important",
    title: "Wichtige Nachrichten",
    description: "Relevanteste Meldungen der letzten 48 Stunden, je Ereignis eine, mit Seriositätseinordnung.",
    size: "l",
    defaultEnabled: true,
    Component: ImportantNewsModule,
  },
  {
    id: "news.trends",
    title: "Trend-Radar",
    description: "Themen mit dem stärksten Wachstum (7 Tage gegenüber Vorwoche), inklusive neu erkannter Themen.",
    size: "m",
    defaultEnabled: true,
    Component: TrendRadarModule,
  },
];
