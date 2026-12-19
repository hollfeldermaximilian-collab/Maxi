"use client";
import { Badge } from "@/components/ui/Badge";
import { isLicenseLocked, LicenseLocked } from "@/components/ui/Locked";
import { Panel } from "@/components/ui/Panel";
import { Empty, ErrorState, Loading } from "@/components/ui/States";
import { fmtDateTime, fmtNumber } from "@/lib/format";

import { useMarketAnalysis } from "./hooks";

/** Regelbasierte Marktlage (Fakten mit Belegen; keine Prognose). */
export function MarketAnalysisPanel({ compact = false }: { compact?: boolean }) {
  const q = useMarketAnalysis();
  const body = (() => {
    if (q.isLoading) return <Loading rows={3} />;
    if (q.error) return <ErrorState error={q.error} retry={() => q.refetch()} />;
    if (isLicenseLocked(q.data)) return <LicenseLocked reason="Die Marktanalyse beruht auf Kursdaten, deren Anzeige ohne lizenzierte Datenquelle nicht erlaubt ist." />;
    const a = q.data?.analysis;
    if (!a) return <Empty title="Noch keine Marktanalyse" hint={q.data?.reason} />;
    const facts = compact ? a.facts.slice(0, 4) : a.facts;
    return (
      <div className="space-y-3 text-sm">
        {a.thesis ? <p className="text-fg">{a.thesis}</p> : null}
        <ul className="divide-y divide-line border-y border-line">
          {facts.map((f, i) => (
            <li key={i} className="flex flex-col gap-0.5 py-1.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
              <span className="text-fg">{f.text}</span>
              <span className="shrink-0 text-xs text-faint">
                {f.evidence.map((e) => `${e.source}${e.as_of ? ` · ${fmtDateTime(e.as_of)}` : ""}`).join("; ") || "ohne Beleg"}
              </span>
            </li>
          ))}
        </ul>
        {!compact && a.missing_data.length ? (
          <div className="text-xs text-muted">
            <span className="font-medium text-fg">Fehlende oder veraltete Daten: </span>
            {a.missing_data.join(" · ")}
          </div>
        ) : null}
        <div className="flex flex-wrap items-center gap-2 text-xs text-faint">
          <Badge tone="neutral">Regelbasiert</Badge>
          <span>Stand {fmtDateTime(a.as_of)}</span>
          <span>Abdeckung {fmtNumber((a.coverage ?? 0) * 100, 0)} %</span>
          <span>{a.model_version}</span>
        </div>
      </div>
    );
  })();
  if (compact) return body;
  return <Panel title="Marktlage">{body}</Panel>;
}
