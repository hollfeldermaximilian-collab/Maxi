"use client";
import { useState } from "react";

import { Change } from "@/components/ui/Change";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { FreshnessBadge } from "@/components/ui/FreshnessBadge";
import { InstrumentLink } from "@/components/ui/InstrumentLink";
import { Panel } from "@/components/ui/Panel";
import { Select } from "@/components/ui/Select";
import { ErrorState, Loading } from "@/components/ui/States";
import { Tabs } from "@/components/ui/Tabs";
import { fmtCompact, fmtPrice } from "@/lib/format";
import type { MoverRow } from "@/lib/types/markets";

import { UniverseSelect } from "./controls";
import { useMovers } from "./hooks";

const LIQUIDITY = [
  { value: "", label: "Mindestumsatz: Standard" },
  { value: "0", label: "ohne Mindestumsatz" },
  { value: "250000", label: "≥ 250 Tsd. € / Tag" },
  { value: "1000000", label: "≥ 1 Mio. € / Tag" },
  { value: "10000000", label: "≥ 10 Mio. € / Tag" },
  { value: "50000000", label: "≥ 50 Mio. € / Tag" },
];

const TABS = [
  { id: "gainers", label: "Gewinner" },
  { id: "losers", label: "Verlierer" },
  { id: "most_active", label: "Umsatzstärkste" },
] as const;
type TabId = (typeof TABS)[number]["id"];

const columns: Column<MoverRow>[] = [
  { key: "t", header: "Wert", cell: (r) => <InstrumentLink id={r.instrument_id} ticker={r.ticker} name={r.name} />, sortValue: (r) => r.ticker },
  { key: "p", header: "Kurs", align: "right", cell: (r) => <span className="num">{fmtPrice(r.price, r.currency)}</span>, sortValue: (r) => r.price },
  { key: "c", header: "Veränd.", align: "right", cell: (r) => <Change value={r.change_pct} />, sortValue: (r) => r.change_pct },
  { key: "v", header: "Ø Umsatz/Tag", align: "right", hideBelow: "sm", cell: (r) => <span className="num text-muted">{fmtCompact(r.turnover_eur)} €</span>, sortValue: (r) => r.turnover_eur },
  { key: "f", header: "Daten", align: "right", hideBelow: "md", cell: (r) => <FreshnessBadge freshness={r.freshness} compact showProvider />, sortValue: (r) => r.freshness?.status },
];

/** Top-Bewegungen mit Mindestliquidität (Ø-Tagesumsatz in EUR); veraltete Kurse werden nicht gelistet. */
export function MoversPanel({ initialUniverse = "alle", compact = false }: { initialUniverse?: string; compact?: boolean }) {
  const [universe, setUniverse] = useState(initialUniverse);
  const [minVol, setMinVol] = useState("");
  const [tab, setTab] = useState<TabId>("gainers");
  const q = useMovers(universe, minVol === "" ? null : Number(minVol), compact ? 5 : 10);
  const d = q.data;
  const rows = d ? d[tab] : [];
  const excludedTotal = d ? Object.values(d.excluded).reduce((a, b) => a + b, 0) : 0;

  const controls = (
    <div className="flex flex-wrap items-center gap-2">
      <UniverseSelect value={universe} onChange={setUniverse} />
      {!compact ? (
        <Select aria-label="Mindestliquidität" value={minVol} onChange={(e) => setMinVol(e.target.value)} options={LIQUIDITY} className="w-48" />
      ) : null}
    </div>
  );
  const body = q.isLoading ? (
    <Loading rows={5} />
  ) : q.error ? (
    <ErrorState error={q.error} retry={() => q.refetch()} />
  ) : (
    <div className="space-y-2">
      <Tabs tabs={TABS.map((t) => ({ id: t.id, label: t.label }))} value={tab} onChange={(id) => setTab(id as TabId)} ariaLabel="Top-Bewegungen" />
      <DataTable
        caption={`Top-Bewegungen: ${TABS.find((t) => t.id === tab)?.label}`}
        columns={compact ? columns.filter((c) => c.key !== "f") : columns}
        rows={rows}
        rowKey={(r) => r.instrument_id}
        dense
        empty="Keine Werte erfüllen die Kriterien (aktueller Kurs und Mindestumsatz)."
      />
      {d ? (
        <p className="text-xs text-faint">
          {d.eligible} von {d.members} Werten berücksichtigt · Mindestumsatz {fmtCompact(d.min_turnover_eur)} € / Tag
          {excludedTotal
            ? ` · ausgeschlossen: ${d.excluded.veraltet_oder_ohne_kurs ?? 0} ohne aktuellen Kurs, ${d.excluded.illiquide ?? 0} illiquide, ${d.excluded.umsatz_unbekannt ?? 0} Umsatz unbekannt, ${d.excluded.qualitaet ?? 0} Qualitätsmarke`
            : ""}
        </p>
      ) : null}
    </div>
  );
  if (compact)
    return (
      <div className="space-y-2">
        {controls}
        {body}
      </div>
    );
  return (
    <Panel title="Top-Bewegungen" actions={controls}>
      {body}
    </Panel>
  );
}
