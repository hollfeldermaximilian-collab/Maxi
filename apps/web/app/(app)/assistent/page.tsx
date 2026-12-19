import type { Metadata } from "next";
import { Suspense } from "react";

import { AssistantView } from "@/components/ai/AssistantView";
import { Loading } from "@/components/ui/States";

export const metadata: Metadata = { title: "Assistent" };

export default function AssistentPage() {
  return (
    <Suspense fallback={<Loading rows={8} />}>
      <AssistantView />
    </Suspense>
  );
}
