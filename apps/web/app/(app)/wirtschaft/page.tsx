import type { Metadata } from "next";

import { EconomyView } from "@/components/macro/EconomyView";

export const metadata: Metadata = { title: "Wirtschaft" };

export default function EconomyPage() {
  return <EconomyView />;
}
