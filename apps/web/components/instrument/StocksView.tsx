"use client";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import { Button } from "@/components/ui/Button";
import { Change } from "@/components/ui/Change";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { MarketAnalysisPanel } from "@/components/markets/MarketAnalysisPanel";
import { Disclaimer } from "@/components/ui/Disclaimer";
import { FreshnessBadge } from "@/components/ui/FreshnessBadge";
import { Input } from "@/components/ui/Input";
import { InstrumentLink } from "@/components/ui/InstrumentLink";
import { PageHeader } from "@/components/ui/PageHeader";
import { Panel } from "@/components/ui/Panel";
import { ScoreBadge } from "@/components/ui/ScoreBadge";
import { Select } from "@/components/ui/Select";
import { SourceSummary } from "@/components/ui/SourceSummary";
import { Empty, ErrorState } from "@/components/ui/States";
import { Tabs } from "@/components/ui/Tabs";
import { fmtCompact, fmtPrice } from "@/lib/format";
import type { InstrumentListItem } from "@/lib/types/instrument";

import { useFacets, useInstruments } from "./hooks";

const SORTS = [
  { value: "ticker", label: "Ticker" },
  { value: "name", label: "Name" },
  { value: "-change", label: "Stärkste Gewinner" },
  { value: "change", label: "Stärkste Verlierer" },
  { value: "market_cap", label: "Marktkapitalisierung" },
  { value: "score", label: "Gesamtscore" },
];
const PAGE = 100;

export function StocksView() {
  const router = useRouter();
  const [membership, setMembership] = useState("");
  const [sector, setSector] = useState("");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState("ticker");
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
  const facets = useFacets();
  const cursor = cursors[cursors.length - 1];
  const list = useInstruments({ asset_class: "stock", membership: membership || undefined, sector: sector || undefined, q: q.trim() || undefined, sort, limit: PAGE, cursor });

  const reset = () => setCursors([undefined]);
  const tabs = useMemo(
    () => [{ id: "", label: "Alle" }, ...(facets.data?.memberships ?? []).slice(0, 10).map(([m, n]) => ({ id: m, label: m, badge: <span className="text-faint">{n}</span> }))],
    [facets.data],
  );
  const sectors = [{ value: "", label: "Alle Sektoren" }, ...(facets.data?.sectors ?? []).map(([s, n]) => ({ value: s, label: `${s} (${n})` }))];

  const columns: Column<InstrumentListItem>[] = [
    { key: "ticker", header: "Wert", cell: (r) => <InstrumentLink id={r.id} ticker={r.ticker} name={r.name} />, sortValue: (r) => r.ticker },
    { key: "price", header: "Kurs", align: "right", cell: (r) => <span className="tabular-nums">{fmtPrice(r.price, r.currency)}</span>, sortValue: (r) => r.price },
    { key: "change_pct", header: "Veränderung", align: "right", cell: (r) => <Change value={r.change_pct} />, sortValue: (r) => r.change_pct },
    { key: "market_cap", header: "Marktkap.", align: "right", hideBelow: "md", cell: (r) => <span className="tabular-nums">{fmtCompact(r.market_cap)}</span>, sortValue: (r) => r.market_cap },
    { key: "sector", header: "Sektor", hideBelow: "lg", cell: (r) => <span className="text-muted">{r.sector ?? "–"}</span>, sortValue: (r) => r.sector },
    { key: "score", header: "Score", align: "right", hideBelow: "sm", cell: (r) => (r.score?.total != null ? <ScoreBadge score={r.score.total} rating={r.score.rating} /> : <span className="text-faint">–</span>), sortValue: (r) => r.score?.total ?? null },
    { key: "freshness", header: "Quelle / Stand", align: "right", cell: (r) => <FreshnessBadge freshness={r.freshness} compact showProvider /> },
  ];

  return (
    <div className="space-y-6">
      <PageHeader title="Aktien" subtitle="Aktien des Universums mit Kurs, Veränderung zum Referenzschluss, Score und Datenstand. Ein Klick öffnet die Detailanalyse." />
      <MarketAnalysisPanel focus="aktien" title="Marktanalyse: Aktien, Zinsen, Konjunktur" />
      <Tabs tabs={tabs} value={membership} onChange={(v) => { setMembership(v); reset(); }} ariaLabel="Indexmitgliedschaft" />
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_14rem_14rem]">
        <Input type="search" placeholder="Suche nach Name, Ticker oder ISIN" value={q} onChange={(e) => { setQ(e.target.value); reset(); }} aria-label="Aktien durchsuchen" />
        <Select options={sectors} value={sector} onChange={(e) => { setSector(e.target.value); reset(); }} aria-label="Sektor" />
        <Select options={SORTS} value={sort} onChange={(e) => { setSort(e.target.value); reset(); }} aria-label="Sortierung" />
      </div>
      <Panel
        title={membership || "Alle Aktien"}
        actions={list.data ? <span className="text-xs text-faint">{list.data.total ?? 0} Werte</span> : null}
        footer={
          list.data ? (
            <div className="space-y-2">
              <SourceSummary items={list.data.items.map((r) => r.freshness)} />
              {list.data.next_cursor || cursors.length > 1 ? (
                <div className="flex justify-end gap-2 py-2">
                  <Button size="sm" variant="secondary" disabled={cursors.length <= 1} onClick={() => setCursors((c) => c.slice(0, -1))}>Zurück</Button>
                  <Button size="sm" variant="secondary" disabled={!list.data.next_cursor} onClick={() => setCursors((c) => [...c, list.data!.next_cursor!])}>Weiter</Button>
                </div>
              ) : null}
            </div>
          ) : null
        }
      >
        {list.error ? (
          <ErrorState error={list.error} retry={() => list.refetch()} />
        ) : (
          <DataTable
            caption="Aktienliste"
            columns={columns}
            rows={list.data?.items ?? []}
            rowKey="id"
            loading={list.isLoading}
            onRowClick={(r) => router.push(`/instrumente/${r.id}`)}
            stickyHeader
            empty={<Empty title="Keine Aktien gefunden" hint="Filter anpassen oder Universum in Einstellungen › Datenquellen laden." />}
          />
        )}
      </Panel>
      <Disclaimer />
    </div>
  );
}
