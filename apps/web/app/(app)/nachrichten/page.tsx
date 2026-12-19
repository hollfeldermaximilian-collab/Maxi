import type { Metadata } from "next";
import { Suspense } from "react";

import { NewsView } from "@/components/news/NewsView";
import { Loading } from "@/components/ui/States";

export const metadata: Metadata = { title: "Nachrichten" };

export default function NachrichtenPage() {
  return (
    <Suspense fallback={<Loading rows={8} />}>
      <NewsView />
    </Suspense>
  );
}
