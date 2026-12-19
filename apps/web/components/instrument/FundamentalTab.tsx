"use client";
import { useState } from "react";

import { LineChart } from "@/components/charts/LineChart";
import { Badge } from "@/components/ui/Badge";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { KeyValue } from "@/components/ui/KeyValue";
import { Panel } from "@/components/ui/Panel";
import { ScoreBadge } from "@/components/ui/ScoreBadge";
import { Segmented } from "@/components/ui/Segmented";
import { Empty, ErrorState, Loading, NotConfigured } from "@/components/ui/States";
import { fmtCompact, fmtDate, fmtNumber } from "@/lib/format";
import type { FundamentalsResponse, MetricPoint } from "@/lib/types/instrument";

import { useFundamentals } from "./hooks";
import { RatioValue } from "./shared";
import { providerName } from "@/lib/providers";

const GROUPS: { title: string; keys: string[] }[] = [
  { title: "Bewertung", keys: ["market_cap", "pe", "pb", "ps", "ev", "ev_ebitda", "fcf_yield"] },
  { title: "Profitabilität", keys: ["gross_margin", "operating_margin", "net_margin", "fcf_margin", "roe", "roic"] },
  { title: "Wachstum", keys: ["revenue_growth_yoy", "eps_growth_yoy", "net_income_growth_yoy", "revenue_cagr_3y", "eps_cagr_3y", "fcf_cagr_3y"] },
  { title: "Verschuldung & Stabilität", keys: ["net_debt", "debt_to_equity", "net_debt_ebitda", "interest_coverage", "positive_years", "revenue_growth_volatility"] },
  { title: "Dividende & Verwässerung", keys: ["dividend_yield", "payout_ratio", "dilution_yoy", "dilution_3y"] },
];
const FACTOR_LABELS: Record<string, string> = { fundamental: "Qualität", growth: "Wachstum", valuation: "Bewertung", stability: "Stabilität" };
const HISTORY = [
  { key: "revenue", label: "Umsatz" },
  { key: "net_income", label: "Nettogewinn" },
  { key: "fcf", label: "Free Cashflow" },
  { key: "eps_diluted", label: "EPS verwässert" },
];

export function FundamentalTab({ instrumentId }: { instrumentId: number }) {
  const f = useFundamentals(instrumentId);
  if (f.isLoading) return <Loading rows={8} />;
  if (f.error) return <ErrorState error={f.error} retry={() => f.refetch()} />;
  const d = f.data;
  if (!d) return null;
  if (!d.available) {
    return d.status === "nicht_konfiguriert" ? <NotConfigured reason={d.reason ?? "Keine Fundamentaldaten konfiguriert."} /> : <Empty title="Keine Fundamentaldaten" hint={d.reason} />;
  }
  return <FundamentalBody d={d} />;
}

function FundamentalBody({ d }: { d: FundamentalsResponse }) {
  const [hist, setHist] = useState("revenue");
  const ratios = d.ratios ?? {};
  const metrics = Object.values(d.metrics ?? {});
  const cols: Column<MetricPoint>[] = [
    { key: "label", header: "Kennzahl", cell: (r) => r.label, sortValue: (r) => r.label },
    { key: "value", header: "Wert", align: "right", cell: (r) => <span className="tabular-nums">{r.unit === "shares" ? fmtCompact(r.value) : `${fmtCompact(r.value)} ${r.unit ?? ""}`}</span>, sortValue: (r) => r.value },
    { key: "period", header: "Periode", cell: (r) => r.period },
    { key: "filed_at", header: "Veröffentlicht", hideBelow: "md", cell: (r) => fmtDate(r.filed_at) },
    { key: "provider", header: "Quelle", hideBelow: "sm", cell: (r) => <span className="text-muted">{providerName(r.provider) ?? "–"}</span> },
    { key: "flags", header: "", cell: (r) => (r.restated ? <Badge tone="warning" title="Wert wurde nachträglich korrigiert">korrigiert</Badge> : r.derived ? <Badge tone="info" title={r.note ?? "berechnet"}>berechnet</Badge> : null) },
  ];
  const series = (d.history?.[hist] ?? []).map((p) => ({ x: p.period_end ?? p.period, y: p.value }));
  return (
    <div className="space-y-6">
      {d.notes?.length ? <p className="text-sm text-warn">{d.notes.join(" ")}</p> : null}
      <p className="text-xs text-faint">
        Berichtswährung {d.currency ?? "–"}
        {d.price_context?.price_currency && d.price_context.price_currency !== d.currency ? ` · Kurswährung ${d.price_context.price_currency} (Umrechnung zum aktuellen Devisenkurs)` : ""}
        {d.price_context?.price_basis && d.price_context.price_basis !== "Kurs" ? ` · Bewertung auf Basis ${d.price_context.price_basis}` : ""}
        {d.kind_label && d.kind !== "general" ? ` · Branchentyp ${d.kind_label}` : ""} · letzte Veröffentlichung {fmtDate(d.latest_filing)} · Quellen {d.providers?.map((p) => providerName(p) ?? p).join(", ") || "–"}
      </p>
      {d.factor_scores ? (
        <Panel title="Teilscores">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {Object.entries(d.factor_scores).map(([k, s]) => (
              <div key={k} className="space-y-1 border-l border-line pl-3">
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span>{FACTOR_LABELS[k] ?? k}</span>
                  {s ? <ScoreBadge score={s.score} /> : <span className="text-faint">nicht bewertbar</span>}
                </div>
                <p className="text-xs text-muted">{s?.reason ?? "Zu wenige Kennzahlen – keine Ersatzbewertung."}</p>
              </div>
            ))}
          </div>
        </Panel>
      ) : null}
      <div className="grid gap-6 lg:grid-cols-2">
        {GROUPS.map((g) => (
          <Panel key={g.title} title={g.title}>
            <KeyValue columns={2} items={g.keys.filter((k) => ratios[k]).map((k) => ({ label: ratios[k].name, value: <RatioValue r={ratios[k]} />, hint: ratios[k].value === null ? ratios[k].note : undefined }))} />
          </Panel>
        ))}
        {d.sector_specific && Object.keys(d.sector_specific).length ? (
          <Panel title={`Branchenspezifisch (${d.kind_label})`}>
            <KeyValue columns={2} items={Object.values(d.sector_specific).map((r) => ({ label: r.name, value: <RatioValue r={r} /> }))} />
          </Panel>
        ) : null}
      </div>
      <Panel title="Historie (Geschäftsjahre)" actions={<Segmented options={HISTORY.map((h) => ({ value: h.key, label: h.label }))} value={hist} onChange={setHist} ariaLabel="Kennzahl" size="sm" />}>
        {series.length ? (
          <LineChart series={[{ label: HISTORY.find((h) => h.key === hist)?.label ?? hist, data: series }]} xType="time" yFormat={(v) => fmtCompact(v)} height={220} ariaLabel="Historie der Kennzahl" />
        ) : (
          <Empty title="Keine Historie für diese Kennzahl" />
        )}
        {d.restated_metrics?.length ? <p className="mt-2 text-xs text-faint">Nachträglich korrigierte Werte (Restatements): {d.restated_metrics.join(", ")} – angezeigt wird jeweils die neueste Revision.</p> : null}
      </Panel>
      <Panel title="Kennzahlen mit Periode, Veröffentlichung und Quelle">
        <DataTable caption="Kennzahlen" columns={cols} rows={metrics} rowKey="metric" dense empty={<Empty title="Keine Kennzahlen" />} />
        <p className="mt-2 text-xs text-faint">Flussgrößen: TTM bzw. Summe der letzten vier Quartale, sonst letztes Geschäftsjahr. Werte in {d.currency ?? "Berichtswährung"}; EPS je Aktie {fmtNumber(d.metrics?.eps_diluted?.value, 2)}.</p>
      </Panel>
    </div>
  );
}
