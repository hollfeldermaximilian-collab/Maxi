import type { Metadata } from "next";
import { Suspense } from "react";

import { WatchlistsView } from "@/components/alerts/WatchlistsView";
import { Loading } from "@/components/ui/States";

export const metadata: Metadata = { title: "Watchlists" };

export default function WatchlistsPage() {
  return (
    <Suspense fallback={<Loading rows={8} />}>
      <WatchlistsView />
    </Suspense>
  );
}
