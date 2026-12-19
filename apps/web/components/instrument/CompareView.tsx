"use client";
import { X } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";

import { LineChart } from "@/components/charts/LineChart";
import { RadarChart } from "@/components/charts/RadarChart";
import { Badge } from "@/components/ui/Badge";
import { Change } from "@/components/ui/Change";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Disclaimer } from "@/components/ui/Disclaimer";
import { Input } from "@/components/ui/Input";
import { InstrumentLink } from "@/components/ui/InstrumentLink";
import { PageHeader } from "@/components/ui/PageHeader";
import { Panel } from "@/components/ui/Panel";
import { Segmented } from "@/components/ui/Segmented";
import { Empty, ErrorState, Loading } from "@/components/ui/States";
import { useApi } from "@/lib/api";
import { fmtCompact, fmtNumber, fmtPct, fmtPrice } from "@/lib/format";
import type { Page } from "@/lib/types/core";
import type { CompareResponse, InstrumentListItem } from "@/lib/types/instrument";

import { useCompare } from "./hooks";

const RANGES = ["1M", "3M", "6M", "YTD", "1Y", "3Y", "5Y", "MAX"] as const;
const MAX = 10;
type Row = CompareResponse["table"][number];

export function CompareView() {
  const router = useRouter();
  const sp = useSearchParams();
  const ids = useMemo(() => (sp.get("ids") ?? "").split(",").map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, MAX), [sp]);
  const [range, setRange] = useState<(typeof RANGES)[number]>("1Y");
  const [q, setQ] = useState("");
  const data = useCompare(ids, range);
  const search = useApi<Page<InstrumentListItem>>(q.trim().length >= 1 ? "/v1/instruments" : null, { query: { q: q.trim(), limit: 8 } });

  const setIds = (next: number[]) => router.replace(next.length ? `/vergleich?ids=${next.join(",")}` : "/vergleich");
  const tickers = Object.fromEntries((data.data?.table ?? []).map((r) => [r.instrument_id, r.ticker]));

  const cols: Column<Row>[] = [
    { key: "ticker", header: "Wert", cell: (r) => <InstrumentLink id={r.instrument_id} ticker={r.ticker} name={r.name} />, sortValue: (r) => r.ticker },
    { key: "price", header: "Kurs", align: "right", cell: (r) => fmtPrice(r.price, r.currency), sortValue: (r) => r.price },
    { key: "perf_1m", header: "1 M", align: "right", cell: (r) => <Change value={r.perf_1m} />, sortValue: (r) => r.perf_1m },
    { key: "perf_3m", header: "3 M", align: "right", hideBelow: "sm", cell: (r) => <Change value={r.perf_3m} />, sortValue: (r) => r.perf_3m },
    { key: "perf_ytd", header: "lfd. Jahr", align: "right", hideBelow: "md", cell: (r) => <Change value={r.perf_ytd} />, sortValue: (r) => r.perf_ytd },
    { key: "perf_1y", header: "1 J", align: "right", cell: (r) => <Change value={r.perf_1y} />, sortValue: (r) => r.perf_1y },
    { key: "vol", header: "Volatilität 1 J", align: "right", hideBelow: "md", cell: (r) => fmtPct(r.volatility_1y, 1, false), sortValue: (r) => r.volatility_1y },
    { key: "dd", header: "Max. Rückgang 1 J", align: "right", hideBelow: "lg", cell: (r) => fmtPct(r.max_drawdown_1y, 1), sortValue: (r) => r.max_drawdown_1y },
    { key: "pe", header: "KGV", align: "right", hideBelow: "lg", cell: (r) => fmtNumber(r.pe, 1), sortValue: (r) => r.pe ?? null },
    { key: "mcap", header: "Marktkap.", align: "right", hideBelow: "lg", cell: (r) => fmtCompact(r.market_cap), sortValue: (r) => r.market_cap ?? null },
  ];

  return (
    <div className="space-y-6">
      <PageHeader title="Vergleich" subtitle="Bis zu zehn Instrumente: normierte Wertentwicklung (Total Return), Kennzahlen und Faktorprofil." />
      <div className="flex flex-wrap items-center gap-2">
        {ids.map((id) => (
          <Badge key={id} tone="info">
            {tickers[id] ?? `#${id}`}
            <button type="button" className="ml-1" aria-label={`${tickers[id] ?? id} entfernen`} onClick={() => setIds(ids.filter((x) => x !== id))}>
              <X className="size-3" aria-hidden />
            </button>
          </Badge>
        ))}
        {ids.length < MAX ? (
          <div className="relative w-72">
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Instrument hinzufügen …" aria-label="Instrument zum Vergleich hinzufügen" />
            {q && search.data?.items.length ? (
              <ul className="absolute z-10 mt-1 w-full border border-line bg-surface text-sm shadow-lg" role="listbox">
                {search.data.items.filter((i) => !ids.includes(i.id)).map((i) => (
                  <li key={i.id}>
                    <button type="button" className="w-full px-3 py-1.5 text-left hover:bg-surface-2" onClick={() => { setIds([...ids, i.id]); setQ(""); }}>
                      <span className="font-medium">{i.ticker}</span> <span className="text-muted">{i.name}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : (
          <span className="text-xs text-faint">Maximal {MAX} Instrumente.</span>
        )}
        <Segmented className="ml-auto" options={RANGES.map((r) => ({ value: r, label: r }))} value={range} onChange={setRange} ariaLabel="Zeitraum" size="sm" />
      </div>
      {!ids.length ? (
        <Empty title="Noch keine Instrumente ausgewählt" hint="Über die Suche bis zu zehn Aktien, ETFs, Indizes oder Kryptowerte hinzufügen." />
      ) : data.isLoading ? (
        <Loading rows={8} />
      ) : data.error ? (
        <ErrorState error={data.error} retry={() => data.refetch()} />
      ) : data.data ? (
        <>
          <Panel title="Wertentwicklung (Start = 100)">
            {data.data.lines.length ? (
              <LineChart
                series={data.data.lines.map((l) => ({ id: String(l.instrument_id), label: l.ticker, data: l.points.map((p) => ({ x: p.time * 1000, y: p.value })) }))}
                xType="time"
                yFormat={(v) => fmtNumber(v, 1)}
                baseline={100}
                baselineLabel="Start"
                height={320}
                ariaLabel="Normierte Wertentwicklung"
              />
            ) : (
              <Empty title="Keine Kurshistorie" />
            )}
            <p className="mt-2 text-xs text-faint">{data.data.method} {data.data.notes.join(" ")}</p>
          </Panel>
          <Panel title="Kennzahlen">
            <DataTable caption="Vergleichstabelle" columns={cols} rows={data.data.table} rowKey="instrument_id" dense />
          </Panel>
          <Panel title="Faktorprofil (0–100)">
            <RadarChart
              axes={data.data.radar.axes}
              series={data.data.radar.series.map((s) => ({ label: s.ticker, values: s.values }))}
              ariaLabel="Faktorprofil im Vergleich"
              valueFormat={(v) => fmtNumber(v, 0)}
            />
            <p className="mt-2 text-xs text-faint">
              Quelle der Faktoren: {Array.from(new Set(data.data.radar.series.map((s) => (s.source === "ranking" ? "Gesamtscore-Komponenten" : "eigene Teilscores")))).join(", ")}. Fehlende Werte werden nicht ersetzt.
            </p>
          </Panel>
        </>
      ) : null}
      <Disclaimer />
    </div>
  );
}
