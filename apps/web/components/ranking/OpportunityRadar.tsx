"use client";
import { useState } from "react";

import { ScatterPlot } from "@/components/charts/ScatterPlot";
import { Select } from "@/components/ui/Select";
import { Empty, ErrorState, Loading } from "@/components/ui/States";
import { Toggle } from "@/components/ui/Toggle";
import { useApi } from "@/lib/api";
import { fmtCompact } from "@/lib/format";
import type { RadarResponse } from "@/lib/types/ranking";

import { HORIZON_OPTIONS, LIST_LABELS } from "./shared";

const CONF_OPTS = [
  { value: "", label: "jede Konfidenz" },
  { value: "0.3", label: "Konfidenz ≥ 30 %" },
  { value: "0.5", label: "Konfidenz ≥ 50 %" },
  { value: "0.7", label: "Konfidenz ≥ 70 %" },
];

/** Chancen-Radar: x = Risiko, y = modelliertes Potenzial, Größe = Liquidität. */
export function OpportunityRadar({ compact = false, onSelect }: { compact?: boolean; onSelect?: (ideaId: number) => void }) {
  const [horizon, setHorizon] = useState("");
  const [minConf, setMinConf] = useState("");
  const [review, setReview] = useState(false);
  const q = useApi<RadarResponse>("/v1/ideas/radar", {
    query: { horizon: horizon || undefined, min_confidence: minConf || undefined, include_review: review || undefined },
    refetchInterval: 300_000,
  });
  const points = (q.data?.items ?? []).map((p) => ({
    id: p.idea_id,
    x: p.x,
    y: p.y,
    size: p.size,
    label: p.ticker ?? String(p.instrument_id),
    group: LIST_LABELS[p.list_kind] ?? p.list_kind,
    href: onSelect ? undefined : `/ideen?idee=${p.idea_id}`,
  }));
  return (
    <div className="space-y-3">
      {!compact ? (
        <div className="flex flex-wrap items-center gap-3">
          <Select aria-label="Horizont" className="w-36" value={horizon} onChange={(e) => setHorizon(e.target.value)} options={[{ value: "", label: "alle Horizonte" }, ...HORIZON_OPTIONS]} />
          <Select aria-label="Mindestkonfidenz" className="w-44" value={minConf} onChange={(e) => setMinConf(e.target.value)} options={CONF_OPTS} />
          <Toggle checked={review} onChange={setReview} label="auch Ideen in Prüfung" />
        </div>
      ) : null}
      {q.isLoading ? (
        <Loading rows={6} />
      ) : q.isError ? (
        <ErrorState error={q.error} retry={() => q.refetch()} />
      ) : points.length === 0 ? (
        <Empty title="Keine offenen Ideen" hint="Das Radar zeigt nur veröffentlichte Ideen mit Zielspanne und Risikomaß." />
      ) : (
        <ScatterPlot
          points={points}
          xLabel="Risiko (0–100)"
          yLabel="Potenzial (%)"
          xFormat="number"
          yFormat="pctSigned"
          sizeLabel="Ø Tagesumsatz (EUR)"
          sizeFormat={(v) => fmtCompact(v)}
          quadrantLabels={["Hohes Potenzial, geringes Risiko", "Hohes Potenzial, hohes Risiko", "Geringes Potenzial, geringes Risiko", "Geringes Potenzial, hohes Risiko"]}
          quadrantSplit={{ x: 50, y: 0 }}
          height={compact ? 240 : 380}
          ariaLabel="Chancen-Radar: Risiko gegen modelliertes Potenzial"
          onSelect={onSelect ? (p) => onSelect(Number(p.id)) : undefined}
        />
      )}
      {!compact ? (
        <p className="text-xs text-faint">
          Potenzial = Mitte der modellierten Zielspanne relativ zum Kurs bei Erstellung, vor Kosten. Keine Prognosegarantie.
          {q.data?.skipped ? ` ${q.data.skipped} Ideen ohne vollständige Angaben ausgelassen.` : ""}
        </p>
      ) : null}
    </div>
  );
}
