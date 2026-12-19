import type { Metadata } from "next";

import { StocksView } from "@/components/instrument/StocksView";

export const metadata: Metadata = { title: "Aktien" };

export default function AktienPage() {
  return <StocksView />;
}
