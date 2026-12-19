import type { Metadata } from "next";

import { AssetClassView, AssetSection } from "@/components/markets/AssetClassView";
import { FxMatrixTable } from "@/components/markets/FxMatrixTable";

export const metadata: Metadata = { title: "Devisen & Anleihen" };

export default function FxBondsPage() {
  return (
    <AssetClassView title="Devisen & Anleihen" subtitle="Wechselkurse mit Kreuzmatrix sowie Anleiherenditen und Zinsen. Renditeveränderungen in Basispunkten.">
      <FxMatrixTable />
      <AssetSection assetClass="fx" title="Währungspaare" />
      <AssetSection
        assetClass="bond,rate"
        title="Anleihen & Zinsen"
        variant="rates"
        footer={<p className="text-xs text-faint">Renditen in Prozent; Veränderungen in Basispunkten (1 Prozentpunkt = 100 Bp.).</p>}
      />
    </AssetClassView>
  );
}
