"use client";
/** Slot Detailseite: Investmentideen zu diesem Wert (offen und historisch). */
import { Panel } from "@/components/ui/Panel";

import { IdeasList } from "./IdeasList";

export function InstrumentIdeas({ instrumentId }: { instrumentId: number }) {
  return (
    <Panel title="Investmentideen" footer={<p className="text-xs text-faint">Regelbasierte Ideen – keine Anlageberatung. Historische Versionen bleiben unverändert.</p>}>
      <IdeasList instrumentId={instrumentId} />
    </Panel>
  );
}
