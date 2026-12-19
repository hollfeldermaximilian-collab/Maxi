import type { Metadata } from "next";
import { Suspense } from "react";

import { Dashboard } from "@/components/dashboard/Dashboard";
import { Loading } from "@/components/ui/States";

export const metadata: Metadata = { title: "Übersicht" };

export default function OverviewPage() {
  return (
    <Suspense fallback={<Loading rows={6} />}>
      <Dashboard />
    </Suspense>
  );
}
