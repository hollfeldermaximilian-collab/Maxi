import type { Metadata } from "next";

import { AssetClassView, AssetSection } from "@/components/markets/AssetClassView";

export const metadata: Metadata = { title: "Rohstoffe" };

export default function CommoditiesPage() {
  return (
    <AssetClassView title="Rohstoffe" subtitle="Rohstoffpreise als Terminkontrakte (Futures) mit Kontrakt und Einheit – keine Kassakurse. Rollwechsel können Sprünge in der Historie erzeugen.">
      <AssetSection
        assetClass="commodity"
        title="Rohstoff-Futures"
        variant="commodity"
        footer={<p className="text-xs text-faint">Futures-Notierungen; Kontraktangabe laut Datenanbieter, sonst rollierender Front-Month-Kontrakt.</p>}
      />
    </AssetClassView>
  );
}
