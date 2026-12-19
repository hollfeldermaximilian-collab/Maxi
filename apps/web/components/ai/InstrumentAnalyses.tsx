"use client";
/** Slot der Instrument-Detailseite: neueste Chefanalyse mit Fakten, Belegen und Konflikten. */
import Link from "next/link";

import { Empty, ErrorState, Loading } from "@/components/ui/States";
import { useApi } from "@/lib/api";
import type { AnalysisDetail, AnalysisList, LlmStatus } from "@/lib/types/ai";

import { AnalysisDetailView } from "./AnalysisDetail";
import { LlmStatusNote, RunAnalysisButton } from "./AnalysesView";

export function InstrumentAnalyses({ instrumentId }: { instrumentId: number }) {
  const list = useApi<AnalysisList>("/v1/analyses", {
    query: { component: "chief", instrument_id: instrumentId, status: "veroeffentlicht", limit: 1 },
  });
  const latest = list.data?.items[0];
  const detail = useApi<AnalysisDetail>(latest ? `/v1/analyses/${latest.id}` : null);
  const status = useApi<LlmStatus>("/v1/analyses/status");

  if (list.isLoading) return <Loading rows={5} />;
  if (list.error) return <ErrorState error={list.error} retry={() => list.refetch()} />;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <LlmStatusNote status={status.data} />
        <RunAnalysisButton body={{ component: "chief", instrument_id: instrumentId }} label="Analyse erstellen" />
      </div>
      {!latest ? (
        <Empty title="Noch keine Analyse" hint="Eine Analyse kann hier angefordert werden; Ergebnisse erscheinen nach wenigen Sekunden." />
      ) : detail.isLoading ? (
        <Loading rows={6} />
      ) : detail.error ? (
        <ErrorState error={detail.error} retry={() => detail.refetch()} />
      ) : detail.data ? (
        <AnalysisDetailView a={detail.data} compact />
      ) : null}
      <div className="text-right">
        <Link href={`/ki-analysen?instrument_id=${instrumentId}`} className="text-xs text-accent hover:underline">
          Alle Analysen zu diesem Instrument →
        </Link>
      </div>
    </div>
  );
}
