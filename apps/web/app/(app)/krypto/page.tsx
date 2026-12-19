import type { Metadata } from "next";

import { AssetClassView, AssetSection } from "@/components/markets/AssetClassView";
import { CryptoGlobalPanel } from "@/components/markets/CryptoGlobalPanel";

export const metadata: Metadata = { title: "Krypto" };

export default function CryptoPage() {
  return (
    <AssetClassView title="Krypto" subtitle="Kryptowerte nach Marktkapitalisierung, globale Kennzahlen und Dominanz. Handel rund um die Uhr; Veränderung gegenüber dem Tagesschluss (UTC) bzw. der Anbieter-Referenz.">
      <CryptoGlobalPanel />
      <AssetSection assetClass="crypto" title="Kryptowerte" variant="crypto" />
    </AssetClassView>
  );
}
