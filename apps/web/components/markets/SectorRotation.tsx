"use client";
import { useState } from "react";

import { ScatterPlot } from "@/components/charts/ScatterPlot";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { Change } from "@/components/ui/Change";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Panel } from "@/components/ui/Panel";
import { Empty, ErrorState, Loading } from "@/components/ui/States";
import { fmtDate, fmtNumber } from "@/lib/format";
import type { RotationItem } from "@/lib/types/markets";

import { UniverseSelect } from "./controls";
import { useRotation } from "./hooks";

const TONE: Record<RotationItem["quadrant"], BadgeTone> = {
  fuehrend: "positive",
  abschwaechend: "warning",
  nachlaufend: "negative",
  verbessernd: "info",
};

export function QuadrantBadge({ item }: { item: RotationItem }) {
  return <Badge tone={TONE[item.quadrant]}>{item.quadrant_label}</Badge>;
}

/** Sektorrotation (RRG-Logik): RS-Ratio (x) ggü. RS-Momentum (y), Quadranten um 100/100. */
export function SectorRotation({ initialUniverse = "S&P 500", compact = false }: { initialUniverse?: string; compact?: boolean }) {
  const [universe, setUniverse] = useState(initialUniverse);
  const q = useRotation(universe);
  const data = q.data;

  const columns: Column<RotationItem>[] = [
    { key: "sector", header: "Sektor", cell: (r) => <span className="text-fg">{r.sector}</span>, sortValue: (r) => r.sector },
    { key: "q", header: "Quadrant", cell: (r) => <QuadrantBadge item={r} />, sortValue: (r) => r.quadrant },
    { key: "ratio", header: "RS-Ratio", align: "right", cell: (r) => <span className="num">{fmtNumber(r.rs_ratio, 2)}</span>, sortValue: (r) => r.rs_ratio },
    { key: "mom", header: "RS-Momentum", align: "right", cell: (r) => <span className="num">{fmtNumber(r.rs_momentum, 2)}</span>, sortValue: (r) => r.rs_momentum },
    { key: "m1", header: "1M ggü. Bench.", align: "right", hideBelow: "sm", cell: (r) => <Change value={r.performance["1m_excess"] ?? null} />, sortValue: (r) => r.performance["1m_excess"] },
    { key: "m3", header: "3M ggü. Bench.", align: "right", hideBelow: "md", cell: (r) => <Change value={r.performance["3m_excess"] ?? null} />, sortValue: (r) => r.performance["3m_excess"] },
    { key: "n", header: "Werte", align: "right", hideBelow: "md", cell: (r) => <span className="num text-muted">{r.members}</span>, sortValue: (r) => r.members },
  ];

  const controls = <UniverseSelect value={universe} onChange={setUniverse} />;
  let body;
  if (q.isLoading) body = <Loading rows={5} />;
  else if (q.error) body = <ErrorState error={q.error} retry={() => q.refetch()} />;
  else if (!data || !data.items.length)
    body = (
      <Empty
        title="Keine Sektorrotation berechenbar"
        hint={data?.insufficient.length ? `${data.insufficient.length} Sektoren mit zu wenigen Werten oder zu kurzer Historie.` : "Es fehlen Tageskerzen oder Sektorangaben."}
      />
    );
  else
    body = (
      <div className="space-y-3">
        <ScatterPlot
          points={data.items.map((i) => ({ id: i.sector, x: i.rs_ratio, y: i.rs_momentum, size: i.members, label: i.sector, group: i.quadrant_label }))}
          xLabel="RS-Ratio (relative Stärke)"
          yLabel="RS-Momentum"
          xFormat={(v) => fmtNumber(v, 1)}
          yFormat={(v) => fmtNumber(v, 1)}
          sizeLabel="Werte"
          sizeFormat="integer"
          quadrantLabels={["Verbessernd", "Führend", "Nachlaufend", "Abschwächend"]}
          quadrantSplit={{ x: 100, y: 100 }}
          height={compact ? 260 : 340}
          labelTop={compact ? 4 : 11}
          ariaLabel="Sektorrotation: relative Stärke gegenüber Momentum"
        />
        {!compact ? <DataTable caption="Sektoren nach relativer Stärke" columns={columns} rows={data.items} rowKey={(r) => r.sector} dense initialSort={{ key: "ratio", dir: "desc" }} /> : null}
        <p className="text-xs text-faint">
          Benchmark: {data.benchmark} · RS-Ratio = 100 × RS / gleitender Durchschnitt ({data.window} T.) · RS-Momentum = Änderung über {data.momentum_lag} T. · gleichgewichtete Sektorkörbe aus Tagesschlüssen · Stand {fmtDate(data.as_of)}
        </p>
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
    <Panel title="Sektorrotation" actions={controls}>
      {body}
    </Panel>
  );
}
