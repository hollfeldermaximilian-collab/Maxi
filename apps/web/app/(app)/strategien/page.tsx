import type { Metadata } from "next";
import { Suspense } from "react";

import { StrategyView } from "@/components/strategy/StrategyView";
import { Loading } from "@/components/ui/States";

export const metadata: Metadata = { title: "Strategien" };

export default function StrategiesPage() {
  return (
    <Suspense fallback={<Loading rows={8} />}>
      <StrategyView />
    </Suspense>
  );
}
