"use client";
/** Übersicht-Module des Bereichs Ranking & Ideen (Vertrag §6). */
import Link from "next/link";

import type { DashboardModule } from "@/components/dashboard/types";
import { ErrorState, Loading } from "@/components/ui/States";
import { useApi } from "@/lib/api";
import type { RankingView } from "@/lib/types/ranking";

import { OpportunityRadar } from "./OpportunityRadar";
import { RankingTable } from "./RankingTable";
import { TrackRecord } from "./TrackRecord";

function More({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} className="text-xs text-accent hover:underline">
      {label}
    </Link>
  );
}

function TopTenModule() {
  const q = useApi<RankingView>("/v1/rankings", { query: { kind: "top10" }, refetchInterval: 300_000 });
  if (q.isLoading) return <Loading rows={5} />;
  if (q.isError) return <ErrorState error={q.error} retry={() => q.refetch()} />;
  if (!q.data) return null;
  return (
    <div className="space-y-2">
      <RankingTable ranking={q.data} compact />
      <div className="flex items-center justify-between">
        <span className="text-xs text-faint">Score = Einordnung, keine Erfolgswahrscheinlichkeit.</span>
        <More href="/ideen?tab=top10" label="Alle Ranglisten" />
      </div>
    </div>
  );
}

function RadarModule() {
  return (
    <div className="space-y-2">
      <OpportunityRadar compact />
      <div className="text-right">
        <More href="/ideen?tab=radar" label="Zum Chancen-Radar" />
      </div>
    </div>
  );
}

function TrackModule() {
  return (
    <div className="space-y-2">
      <TrackRecord compact />
      <div className="text-right">
        <More href="/ideen?tab=bilanz" label="Zur Erfolgsbilanz" />
      </div>
    </div>
  );
}

export const modules: DashboardModule[] = [
  {
    id: "ranking.top10",
    title: "Top 10 heute",
    description: "Höchste Gesamtscores mit Rangänderung; gesperrt bei kritischer Datenveraltung.",
    size: "l",
    defaultEnabled: true,
    Component: TopTenModule,
  },
  {
    id: "ranking.radar",
    title: "Chancen-Radar",
    description: "Offene Ideen: Risiko gegen modelliertes Potenzial, Punktgröße = Liquidität.",
    size: "m",
    defaultEnabled: true,
    Component: RadarModule,
  },
  {
    id: "ranking.trackrecord",
    title: "Erfolgsbilanz",
    description: "Trefferquote archivierter Ideen und Ranglisten inklusive Fehlschlägen.",
    size: "s",
    defaultEnabled: true,
    Component: TrackModule,
  },
];
