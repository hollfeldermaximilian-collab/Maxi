import type { Metadata } from "next";
import { Suspense } from "react";

import { PortfolioView } from "@/components/portfolio/PortfolioView";
import { Loading } from "@/components/ui";

export const metadata: Metadata = { title: "Portfolio" };

export default function PortfolioPage() {
  return (
    <Suspense fallback={<Loading rows={8} />}>
      <PortfolioView />
    </Suspense>
  );
}
