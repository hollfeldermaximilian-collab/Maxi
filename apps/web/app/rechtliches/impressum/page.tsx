import type { Metadata } from "next";

import { ImpressumView } from "@/components/platform/ImpressumView";

export const metadata: Metadata = { title: "Impressum" };

export default function ImpressumPage() {
  return <ImpressumView />;
}
