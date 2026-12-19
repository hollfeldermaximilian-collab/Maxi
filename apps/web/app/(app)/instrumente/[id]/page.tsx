import type { Metadata } from "next";

import { InstrumentView } from "@/components/instrument/InstrumentView";

export const metadata: Metadata = { title: "Instrument" };

export default async function InstrumentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <InstrumentView id={Number(id)} />;
}
