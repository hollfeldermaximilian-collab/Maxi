"use client";
import { useMemo, useState } from "react";

import { Sparkline } from "@/components/charts/Sparkline";
import { Badge } from "@/components/ui/Badge";
import { Change } from "@/components/ui/Change";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { FreshnessBadge } from "@/components/ui/FreshnessBadge";
import { Input } from "@/components/ui/Input";
import { InstrumentLink } from "@/components/ui/InstrumentLink";
import { Segmented } from "@/components/ui/Segmented";
import { fmtCompact, fmtNumber, fmtPrice, fmtSigned } from "@/lib/format";
import type { AssetList, AssetRow } from "@/lib/types/markets";

import { useLiveRows } from "./live";

const NONE: AssetRow[] = [];

type Variant = "default" | "commodity" | "crypto" | "rates";

const ret = (p: "1w" | "1m" | "ytd" | "1y", label: string, hideBelow?: "sm" | "md" | "lg"): Column<AssetRow> => ({
  key: `r_${p}`,
  header: label,
  align: "right",
  hideBelow,
  cell: (r) => <Change value={r.returns?.[p] ?? null} />,
  sortValue: (r) => r.returns?.[p],
});

function priceCell(r: AssetRow) {
  if (r.is_yield) return <span className="num">{r.price === null ? "–" : `${fmtNumber(r.price, 3)} %`}</span>;
  return <span className="num">{fmtPrice(r.price, r.currency)}</span>;
}

function changeCell(r: AssetRow) {
  if (r.is_yield) {
    // Renditen: Veränderung in Basispunkten (1 Prozentpunkt = 100 Bp.), auch nach Live-Aktualisierung
    const bp = typeof r.change === "number" ? r.change * 100 : r.change_bp ?? null;
    return (
      <span className={`num ${bp == null ? "text-faint" : bp > 0 ? "text-up" : bp < 0 ? "text-down" : "text-muted"}`}>
        {bp == null ? "–" : `${fmtSigned(bp, 1)} Bp.`}
      </span>
    );
  }
  return <Change value={r.change_pct} />;
}

function columnsFor(variant: Variant): Column<AssetRow>[] {
  const name: Column<AssetRow> = {
    key: "name",
    header: "Instrument",
    cell: (r) => (
      <div className="flex min-w-0 flex-col">
        <InstrumentLink id={r.instrument_id} ticker={r.ticker} name={r.name} />
        {variant === "commodity" ? (
          <span className="text-xs text-faint">
            {r.contract ?? "Kontrakt unbekannt"}
            {r.unit ? ` · ${r.unit}` : " · Einheit nicht angegeben"}
          </span>
        ) : r.venue ? (
          <span className="text-xs text-faint">{r.venue}</span>
        ) : null}
      </div>
    ),
    sortValue: (r) => r.name,
  };
  const cols: Column<AssetRow>[] = [];
  if (variant === "crypto") cols.push({ key: "rank", header: "#", align: "right", width: 40, cell: (r) => <span className="num text-faint">{r.rank ?? "–"}</span>, sortValue: (r) => r.rank ?? null });
  cols.push(name);
  if (variant === "commodity") cols.push({ key: "type", header: "Typ", hideBelow: "sm", cell: (r) => <Badge tone="neutral" title="Terminkontrakt – kein Kassakurs">{r.instrument_type ?? "Future"}</Badge> });
  cols.push(
    { key: "price", header: variant === "rates" ? "Stand" : "Kurs", align: "right", cell: priceCell, sortValue: (r) => r.price },
    { key: "chg", header: variant === "rates" ? "Veränd." : "Veränd. ggü. Ref.", align: "right", cell: changeCell, sortValue: (r) => (r.is_yield ? r.change_bp : r.change_pct) },
  );
  if (variant === "crypto")
    cols.push({ key: "mcap", header: "Marktkap.", align: "right", hideBelow: "sm", cell: (r) => <span className="num text-muted">{r.market_cap == null ? "–" : `${fmtCompact(r.market_cap)} ${r.currency ?? ""}`}</span>, sortValue: (r) => r.market_cap });
  cols.push(ret("1w", "1W", "md"), ret("1m", "1M", "sm"), ret("ytd", "YTD", "md"), ret("1y", "1J", "lg"));
  cols.push({
    key: "spark",
    header: "30 T.",
    align: "right",
    hideBelow: "md",
    cell: (r) => (r.sparkline?.filter((v) => v !== null).length > 1 ? <Sparkline values={r.sparkline} width={88} ariaLabel={`Verlauf 30 Tage ${r.name}`} /> : <span className="text-faint">–</span>),
  });
  cols.push({ key: "f", header: "Quelle / Stand", align: "right", cell: (r) => <FreshnessBadge freshness={r.freshness} compact showProvider />, sortValue: (r) => r.freshness?.status });
  return cols;
}

/** Generische Anlageklassenliste mit Renditen, Verlauf, Aktualität; optional nach Kategorie gruppiert. */
export function AssetTable({ data, variant = "default", caption, groupable = true, live = true }: {
  data: AssetList;
  variant?: Variant;
  caption: string;
  groupable?: boolean;
  live?: boolean;
}) {
  const liveRows = useLiveRows(live ? data.items : NONE);
  const rows = live ? (liveRows as AssetRow[]) : data.items;
  const [filter, setFilter] = useState("");
  const groupNames = Object.keys(data.groups);
  const [group, setGroup] = useState("alle");
  const columns = useMemo(() => columnsFor(variant), [variant]);

  const filtered = useMemo(() => {
    const f = filter.trim().toLowerCase();
    const ids = group !== "alle" ? new Set(data.groups[group] ?? []) : null;
    return rows.filter((r) => (!ids || ids.has(r.instrument_id)) && (!f || r.name.toLowerCase().includes(f) || r.ticker.toLowerCase().includes(f)));
  }, [rows, filter, group, data.groups]);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Input aria-label="Liste filtern" placeholder="Filtern …" value={filter} onChange={(e) => setFilter(e.target.value)} className="w-48" />
        {groupable && groupNames.length > 1 && groupNames.length <= 8 ? (
          <Segmented
            ariaLabel="Kategorie"
            value={group}
            onChange={setGroup}
            options={[{ value: "alle", label: "Alle" }, ...groupNames.map((g) => ({ value: g, label: g }))]}
          />
        ) : null}
        <span className="ml-auto text-xs text-faint">{filtered.length} Instrumente</span>
      </div>
      <DataTable caption={caption} columns={columns} rows={filtered} rowKey={(r) => r.instrument_id} dense empty="Keine Instrumente dieser Anlageklasse mit Daten erfasst." />
    </div>
  );
}
