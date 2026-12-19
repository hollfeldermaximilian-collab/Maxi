import type { Metadata } from "next";
import { Suspense } from "react";

import { AnalysesView } from "@/components/ai/AnalysesView";
import { Loading } from "@/components/ui/States";

export const metadata: Metadata = { title: "KI-Analysen" };

export default function KiAnalysenPage() {
  return (
    <Suspense fallback={<Loading rows={8} />}>
      <AnalysesView />
    </Suspense>
  );
}
