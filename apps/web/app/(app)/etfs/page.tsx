import type { Metadata } from "next";

import { AssetClassView, AssetSection } from "@/components/markets/AssetClassView";
import { MarketAnalysisPanel } from "@/components/markets/MarketAnalysisPanel";

export const metadata: Metadata = { title: "ETFs & Fonds" };

export default function EtfPage() {
  return (
    <AssetClassView title="ETFs & Fonds" subtitle="Börsengehandelte Indexfonds und Fonds mit Kurs, Veränderung gegenüber dem Referenzschluss und Renditen. ETF-Kurse ersetzen keine Indexstände.">
      <MarketAnalysisPanel focus="etf" title="Marktanalyse: ETFs, Zinsen, Konjunktur" />
      <AssetSection assetClass="etf" title="ETFs" />
      <AssetSection assetClass="fund" title="Fonds" />
    </AssetClassView>
  );
}
