"use client";
import { useMemo, useState } from "react";

import { Treemap } from "@/components/charts/Treemap";
import { Button } from "@/components/ui/Button";
import { Change } from "@/components/ui/Change";
import { Panel } from "@/components/ui/Panel";
import { Empty, ErrorState, Loading } from "@/components/ui/States";
import { fmtCompact, fmtDateTime, fmtNumber } from "@/lib/format";

import { PERIOD_OPTIONS, PeriodSwitch, UniverseSelect, WeightSwitch } from "./controls";
import { useHeatmap } from "./hooks";

/** Heatmap: Kachelgröße nach Marktkapitalisierung/Umsatz/gleich, Farbe nach Rendite; Drilldown Sektor → Werte. */
export function MarketHeatmap({ initialUniverse = "DAX", height = 420, compact = false }: {
  initialUniverse?: string;
  height?: number;
  compact?: boolean;
}) {
  const [universe, setUniverse] = useState(initialUniverse);
  const [period, setPeriod] = useState("1d");
  const [weight, setWeight] = useState("market_cap");
  const [sector, setSector] = useState<string | null>(null);
  const q = useHeatmap(universe, period, weight);
  const data = q.data;

  const items = useMemo(() => {
    if (!data) return [];
    const src = sector ? data.sectors.find((s) => s.sector === sector)?.items ?? [] : data.items;
    return src.map((i) => ({
      id: i.instrument_id,
      label: i.ticker,
      sublabel: i.stale ? "veraltet" : undefined,
      size: i.size,
      value: i.return_pct,
      href: `/instrumente/${i.instrument_id}`,
      group: sector ? undefined : i.sector,
    }));
  }, [data, sector]);

  const domain = useMemo<[number, number]>(() => {
    const m = Math.max(1, ...items.map((i) => Math.abs(i.value)));
    const cap = period === "1d" ? Math.min(m, 5) : Math.min(m, 20);
    return [-cap, cap];
  }, [items, period]);

  const controls = (
    <div className="flex flex-wrap items-center gap-2">
      <UniverseSelect value={universe} onChange={(v) => { setUniverse(v); setSector(null); }} />
      <PeriodSwitch value={period} onChange={setPeriod} />
      {!compact ? <WeightSwitch value={weight} onChange={setWeight} /> : null}
    </div>
  );

  let body;
  if (q.isLoading) body = <Loading rows={6} />;
  else if (q.error) body = <ErrorState error={q.error} retry={() => q.refetch()} />;
  else if (!data || !data.items.length)
    body = (
      <Empty
        title="Keine Werte mit gültigen Daten"
        hint={data ? `${data.members} Mitglieder, ${data.excluded.length} ausgeschlossen (z. B. fehlende Kurse oder Marktkapitalisierung).` : undefined}
      />
    );
  else
    body = (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
          <div className="flex items-center gap-2">
            {sector ? (
              <>
                <Button variant="ghost" size="sm" onClick={() => setSector(null)}>
                  ← Alle Sektoren
                </Button>
                <span className="text-fg">{sector}</span>
              </>
            ) : (
              <span>
                {data.items.length} Werte · Größe: {data.weight_label} · gewichtete Rendite <Change value={data.return_pct} />
              </span>
            )}
          </div>
          <span>Stand {fmtDateTime(data.as_of)}</span>
        </div>
        <Treemap
          items={items}
          height={compact ? Math.min(height, 300) : height}
          valueDomain={domain}
          sizeLabel={data.weight_label}
          sizeFormat={weight === "equal" ? (v) => fmtNumber(v, 0) : "compact"}
          ariaLabel={`Heatmap ${data.universe ?? "alle Aktien"}, Rendite ${PERIOD_OPTIONS.find((p) => p.value === period)?.label ?? period}`}
        />
        {!compact ? (
          <div className="grid gap-x-6 sm:grid-cols-2 lg:grid-cols-3">
            {data.sectors.map((s) => (
              <button
                key={s.sector}
                type="button"
                onClick={() => setSector(s.sector)}
                aria-pressed={sector === s.sector}
                className="flex items-center justify-between border-b border-line py-1.5 text-left text-sm hover:bg-surface-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
              >
                <span className="truncate text-fg">
                  {s.sector} <span className="text-faint">({s.count})</span>
                </span>
                <Change value={s.return_pct} />
              </button>
            ))}
          </div>
        ) : null}
        {!compact && data.excluded.length ? (
          <details className="text-xs text-muted">
            <summary className="cursor-pointer">{data.excluded.length} Werte ohne ausreichende Daten ausgeschlossen</summary>
            <ul className="mt-1 columns-1 gap-6 sm:columns-2">
              {data.excluded.map((e) => (
                <li key={e.instrument_id}>
                  {e.ticker}: {e.reason}
                </li>
              ))}
            </ul>
          </details>
        ) : null}
        {!compact && weight === "market_cap" ? (
          <p className="text-xs text-faint">Gesamte erfasste Marktkapitalisierung: {fmtCompact(data.total_size)} (Mischwährungen nicht umgerechnet).</p>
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
    <Panel title="Heatmap" actions={controls}>
      {body}
    </Panel>
  );
}
