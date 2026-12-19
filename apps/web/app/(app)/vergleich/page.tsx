import type { Metadata } from "next";
import { Suspense } from "react";

import { CompareView } from "@/components/instrument/CompareView";
import { Loading } from "@/components/ui/States";

export const metadata: Metadata = { title: "Vergleich" };

export default function VergleichPage() {
  return (
    <Suspense fallback={<Loading rows={6} />}>
      <CompareView />
    </Suspense>
  );
}
