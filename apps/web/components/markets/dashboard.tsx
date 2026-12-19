"use client";
/** Übersicht-Module des Bereichs Märkte (Vertrag §6). Die Übersicht rahmt jedes Modul mit Titel. */
import Link from "next/link";

import type { DashboardModule } from "@/components/dashboard/types";
import { ErrorState } from "@/components/ui/States";

import { BreadthPanel } from "./BreadthPanel";
import { IndexTable } from "./IndexTable";
import { MarketAnalysisPanel } from "./MarketAnalysisPanel";
import { MarketHeatmap } from "./MarketHeatmap";
import { MarketHours } from "./MarketHours";
import { MoversPanel } from "./MoversPanel";
import { SectorRotation } from "./SectorRotation";
import { useOverview } from "./hooks";
import { useLiveRows } from "./live";

function More({ href = "/maerkte", label = "Alle Märkte" }: { href?: string; label?: string }) {
  return (
    <div className="pt-2 text-right">
      <Link href={href} className="text-xs text-accent hover:underline">
        {label} →
      </Link>
    </div>
  );
}

function IndicesModule() {
  const q = useOverview();
  const rows = useLiveRows(q.data?.headline);
  if (q.error) return <ErrorState error={q.error} retry={() => q.refetch()} />;
  return (
    <div>
      <IndexTable rows={rows} loading={q.isLoading} dense />
      <More />
    </div>
  );
}

function HeatmapModule() {
  return (
    <div>
      <MarketHeatmap compact height={300} />
      <More label="Heatmap öffnen" />
    </div>
  );
}

function MoversModule() {
  return <MoversPanel compact />;
}

function BreadthModule() {
  return <BreadthPanel compact />;
}

function RotationModule() {
  return <SectorRotation compact />;
}

function AnalysisModule() {
  return (
    <div>
      <MarketAnalysisPanel compact />
      <More href="/maerkte" label="Ganze Marktanalyse mit allen Quellen" />
    </div>
  );
}

function HoursModule() {
  return <MarketHours compact />;
}

export const modules: DashboardModule[] = [
  {
    id: "markets.analysis",
    title: "Marktanalyse",
    description: "Regelbasierte Gesamtmarkt-Lage (Aktien, ETFs, Zinsen, Inflation, Devisen, Krypto, Nachrichten) – jede Aussage mit Quelle.",
    size: "l",
    defaultEnabled: true,
    Component: AnalysisModule,
  },
  {
    id: "markets.indices",
    title: "Leitindizes",
    description: "DAX, S&P 500, NASDAQ 100 u. a. mit Veränderung zum Referenzschluss, Marktstatus und Datenaktualität.",
    size: "l",
    defaultEnabled: true,
    Component: IndicesModule,
  },
  {
    id: "markets.heatmap",
    title: "Heatmap",
    description: "Indexwerte nach Marktkapitalisierung, eingefärbt nach Rendite (1T/1W/1M/YTD).",
    size: "l",
    defaultEnabled: true,
    Component: HeatmapModule,
  },
  {
    id: "markets.movers",
    title: "Top-Bewegungen",
    description: "Größte Gewinner und Verlierer mit Mindestliquidität; nur aktuelle Kurse.",
    size: "m",
    defaultEnabled: true,
    Component: MoversModule,
  },
  {
    id: "markets.breadth",
    title: "Marktbreite",
    description: "Steiger/Fallende, Anteil über SMA 50/200, neue Hochs und Tiefs.",
    size: "m",
    defaultEnabled: true,
    Component: BreadthModule,
  },
  {
    id: "markets.rotation",
    title: "Sektorrotation",
    description: "Relative Stärke und Momentum der Sektoren gegenüber dem Gesamtmarkt.",
    size: "m",
    defaultEnabled: false,
    Component: RotationModule,
  },
  {
    id: "markets.hours",
    title: "Handelszeiten",
    description: "Status der Börsenplätze, nächste Öffnung/Schließung und Feiertage.",
    size: "m",
    defaultEnabled: false,
    Component: HoursModule,
  },
];
