import type { Metadata } from "next";

import { IdeasView } from "@/components/ranking/IdeasView";

export const metadata: Metadata = { title: "Investmentideen" };

export default function IdeasPage() {
  return <IdeasView />;
}
