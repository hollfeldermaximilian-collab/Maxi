"use client";
import { Badge } from "@/components/ui/Badge";
import { Disclaimer } from "@/components/ui/Disclaimer";
import { PageHeader } from "@/components/ui/PageHeader";
import { Panel } from "@/components/ui/Panel";
import { ErrorState } from "@/components/ui/States";
import { fmtDateTime } from "@/lib/format";
import type { HeadlineRow } from "@/lib/types/markets";

import { BreadthPanel } from "./BreadthPanel";
import { IndexTable } from "./IndexTable";
import { MarketAnalysisPanel } from "./MarketAnalysisPanel";
import { MarketHeatmap } from "./MarketHeatmap";
import { MarketHours } from "./MarketHours";
import { MoversPanel } from "./MoversPanel";
import { QuoteRowsTable } from "./QuoteRowsTable";
import { SectorRotation } from "./SectorRotation";
import { useOverview, useUniverses } from "./hooks";
import { useLiveRows } from "./live";

const STATUS_LABEL: Record<string, string> = {
  live: "live",
  verzoegert: "verzögert",
  schluss: "Schlusskurs",
  veraltet: "veraltet",
  keine_quelle: "ohne Quelle",
  demo: "Demo",
  nicht_lizenziert: "ohne Lizenz",
};

function FreshnessSummary({ summary }: { summary: Record<string, number> }) {
  const entries = Object.entries(summary).filter(([, n]) => n > 0);
  if (!entries.length) return null;
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      {entries.map(([k, n]) => (
        <Badge key={k} tone={k === "veraltet" || k === "keine_quelle" ? "warning" : "neutral"}>
          {n} {STATUS_LABEL[k] ?? k}
        </Badge>
      ))}
    </span>
  );
}

/** Seite „Märkte“: Leitindizes, Analyse, Heatmap, Marktbreite, Sektorrotation, Top-Bewegungen, Handelszeiten. */
export function MarketsView() {
  const q = useOverview();
  const uni = useUniverses();
  const headline = useLiveRows<HeadlineRow>(q.data?.headline);
  const defaultUniverse = uni.data?.default ?? "DAX";

  return (
    <div className="space-y-8">
      <PageHeader
        title="Märkte"
        subtitle="Leitindizes mit Veränderung gegenüber dem definierten Referenzschluss, Marktbreite, Sektorrotation und Handelszeiten."
        meta={
          q.data ? (
            <>
              <span>Stand {fmtDateTime(q.data.as_of)}</span>
              <FreshnessSummary summary={q.data.freshness_summary} />
            </>
          ) : null
        }
      />

      <div className="grid gap-8 xl:grid-cols-3">
        <Panel title="Leitindizes" className="xl:col-span-2" footer={q.data ? <p className="text-xs text-faint">{q.data.note}</p> : null}>
          {q.error ? <ErrorState error={q.error} retry={() => q.refetch()} /> : <IndexTable rows={headline} loading={q.isLoading} />}
        </Panel>
        <MarketAnalysisPanel />
      </div>

      {q.data && (q.data.other_indices.length || q.data.volatility.length) ? (
        <div className="grid gap-8 lg:grid-cols-2">
          {q.data.other_indices.length ? (
            <Panel title="Weitere Indizes">
              <QuoteRowsTable rows={q.data.other_indices} caption="Weitere Indizes" />
            </Panel>
          ) : null}
          {q.data.volatility.length ? (
            <Panel title="Volatilität">
              <QuoteRowsTable rows={q.data.volatility} caption="Volatilitätsindizes" />
            </Panel>
          ) : null}
        </div>
      ) : null}

      <MarketHeatmap key={`hm-${defaultUniverse}`} initialUniverse={defaultUniverse} />

      <div className="grid gap-8 lg:grid-cols-2">
        <BreadthPanel initialUniverse={defaultUniverse} />
        <SectorRotation initialUniverse={defaultUniverse} />
      </div>

      <div className="grid gap-8 lg:grid-cols-2">
        <MoversPanel />
        <MarketHours />
      </div>

      <Disclaimer />
    </div>
  );
}
