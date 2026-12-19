import type { Metadata } from "next";
import { Suspense } from "react";

import { AlertsView } from "@/components/alerts/AlertsView";
import { Loading } from "@/components/ui/States";

export const metadata: Metadata = { title: "Alerts" };

export default function AlertsPage() {
  return (
    <Suspense fallback={<Loading rows={8} />}>
      <AlertsView />
    </Suspense>
  );
}
