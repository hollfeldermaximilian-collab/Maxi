"use client";
/** Performance (zeitgewichtet vs. Benchmark) und Allokation. */
import { useState } from "react";

import { BarChart } from "@/components/charts/BarChart";
import { CorrelationMatrix } from "@/components/charts/CorrelationMatrix";
import { LineChart } from "@/components/charts/LineChart";
import { StackedBar } from "@/components/charts/StackedBar";
import { Empty, ErrorState, Field, Loading, Panel, Segmented, Stat } from "@/components/ui";
import { useApi } from "@/lib/api";
import { fmtMoney, fmtPct } from "@/lib/format";
import type { AllocItem, Allocations, Performance } from "@/lib/types/portfolio";

import { InstrumentSearch, num, Warnings } from "../shared";

const RANGES = [
  { value: "1m", label: "1M" },
  { value: "3m", label: "3M" },
  { value: "6m", label: "6M" },
  { value: "ytd", label: "YTD" },
  { value: "1y", label: "1J" },
  { value: "3y", label: "3J" },
  { value: "5y", label: "5J" },
  { value: "max", label: "Max" },
] as const;
type Range = (typeof RANGES)[number]["value"];

const pct = (v: number | null | undefined) => (v === null || v === undefined ? null : v * 100);

export function PerformanceSection({ portfolioId, baseCurrency, benchmarkId }: { portfolioId: number; baseCurrency: string; benchmarkId: number | null }) {
  const [range, setRange] = useState<Range>("1y");
  const [bench, setBench] = useState<{ id: number; ticker: string; name?: string | null } | null>(null);
  const perf = useApi<Performance>(`/v1/portfolio/${portfolioId}/performance`, { query: { range, benchmark_id: bench?.id ?? null } });
  const d = perf.data;
  const series = d
    ? [
        { id: "pf", label: "Depot (zeitgewichtet)", data: d.series.map((p) => ({ x: p.date, y: p.twr * 100 })) },
        ...(d.benchmark?.series.length
          ? [{ id: "bm", label: `Benchmark ${d.benchmark.ticker ?? ""}`, data: d.benchmark.series.map((p) => ({ x: p.date, y: p.return === null ? null : p.return * 100 })) }]
          : []),
      ]
    : [];
  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end gap-3">
        <Segmented ariaLabel="Zeitraum" options={RANGES.map((r) => ({ value: r.value, label: r.label }))} value={range} onChange={setRange} />
        <Field label={benchmarkId ? "Anderer Benchmark (optional)" : "Benchmark"} className="w-72">
          <InstrumentSearch value={bench} onChange={setBench} placeholder="Index oder ETF suchen" />
        </Field>
      </div>
      {perf.isError ? (
        <ErrorState error={perf.error} retry={() => perf.refetch()} />
      ) : !d ? (
        <Loading rows={6} />
      ) : d.series.length === 0 ? (
        <Empty title="Keine Daten für die Performance" hint="Erfassen Sie Transaktionen, um die Wertentwicklung zu sehen." />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
            <Stat label="Zeitgewichtete Rendite" value={fmtPct(pct(d.twr_total))} />
            <Stat label="p. a." value={fmtPct(pct(d.twr_annualized))} hint={d.twr_annualized === null ? "ab 1 Jahr" : undefined} />
            <Stat label="Geldgewichtet (XIRR p. a.)" value={fmtPct(pct(d.xirr))} />
            <Stat label="Benchmark" value={fmtPct(pct(d.benchmark_total))} hint={d.benchmark?.ticker} />
            <Stat label="Differenz" value={fmtPct(pct(d.excess))} />
          </div>
          <Panel title="Wertentwicklung in %">
            <LineChart series={series} xType="time" yFormat={(v) => fmtPct(v, 1)} baseline={0} height={300} ariaLabel="Zeitgewichtete Rendite im Vergleich zum Benchmark" />
            <p className="mt-2 text-xs text-faint">
              {d.method}. Ein- und Auszahlungen verzerren den Vergleich nicht; die geldgewichtete Rendite (XIRR) berücksichtigt dagegen den
              Zeitpunkt Ihrer Zahlungen.
              {d.benchmark?.note ? ` ${d.benchmark.note}.` : ""}
            </p>
          </Panel>
          <Panel title={`Depotwert und investiertes Kapital (${baseCurrency})`}>
            <LineChart
              series={[
                { id: "v", label: "Depotwert", data: d.series.map((p) => ({ x: p.date, y: p.value })) },
                { id: "i", label: "Investiert", data: d.series.map((p) => ({ x: p.date, y: p.invested })) },
              ]}
              xType="time"
              yFormat={(v) => fmtMoney(v, baseCurrency, 0)}
              height={240}
              ariaLabel="Depotwert und investiertes Kapital"
            />
          </Panel>
          <Warnings items={d.warnings} />
        </>
      )}
    </div>
  );
}

function AllocBlock({ title, items, ccy }: { title: string; items: AllocItem[]; ccy: string }) {
  return (
    <Panel title={title}>
      {items.length === 0 ? (
        <p className="text-sm text-muted">Keine Daten</p>
      ) : (
        <>
          <StackedBar items={items.map((i) => ({ label: i.label, value: num(i.value) }))} valueFormat={(v) => fmtMoney(v, ccy, 0)} ariaLabel={title} />
          <ul className="mt-3 space-y-1 text-sm">
            {items.map((i) => (
              <li key={i.label} className="flex justify-between gap-3">
                <span className="truncate text-muted">{i.label}</span>
                <span className="num">
                  {fmtMoney(i.value, ccy)} <span className="ml-2 inline-block w-14 text-right text-muted">{fmtPct(i.pct, 1, false)}</span>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </Panel>
  );
}

export function AllocationSection({ portfolioId, baseCurrency }: { portfolioId: number; baseCurrency: string }) {
  const al = useApi<Allocations>(`/v1/portfolio/${portfolioId}/allocations`);
  if (al.isError) return <ErrorState error={al.error} retry={() => al.refetch()} />;
  if (!al.data) return <Loading rows={6} />;
  const a = al.data;
  return (
    <div className="grid gap-6">
      <div className="grid gap-6 lg:grid-cols-2">
        <AllocBlock title="Anlageklassen" items={a.asset_class} ccy={baseCurrency} />
        <AllocBlock title="Sektoren" items={a.sector} ccy={baseCurrency} />
        <AllocBlock title="Regionen" items={a.region} ccy={baseCurrency} />
        <AllocBlock title="Währungen" items={a.currency} ccy={baseCurrency} />
      </div>
      <Panel title="Positionsgewichte">
        <BarChart
          horizontal
          data={a.positions.map((p) => ({ label: p.label, value: p.pct, href: `/instrumente/${p.instrument_id}` }))}
          valueFormat={(v) => fmtPct(v, 1, false)}
          ariaLabel="Gewicht je Position"
        />
      </Panel>
      <Panel title="Korrelation der Tagesrenditen (1 Jahr)">
        {a.correlation.labels.length >= 2 ? (
          <CorrelationMatrix labels={a.correlation.labels} matrix={a.correlation.matrix} />
        ) : (
          <p className="text-sm text-muted">{a.correlation.note ?? "Zu wenig gemeinsame Kurshistorie."}</p>
        )}
      </Panel>
      {a.unvalued.length ? <Warnings items={[`Ohne Bewertung (nicht enthalten): ${a.unvalued.join(", ")}`]} /> : null}
    </div>
  );
}
