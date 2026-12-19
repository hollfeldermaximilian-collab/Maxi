import type { Metadata } from "next";
import { Suspense } from "react";

import { ReportsView } from "@/components/macro/ReportsView";
import { Loading } from "@/components/ui/States";

export const metadata: Metadata = { title: "Berichte" };

export default function ReportsPage() {
  return (
    <Suspense fallback={<Loading rows={6} />}>
      <ReportsView />
    </Suspense>
  );
}
