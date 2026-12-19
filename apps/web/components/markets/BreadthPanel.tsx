"use client";
import { useState } from "react";

import { LineChart } from "@/components/charts/LineChart";
import { Panel } from "@/components/ui/Panel";
import { Stat } from "@/components/ui/Stat";
import { Empty, ErrorState, Loading } from "@/components/ui/States";
import { fmtDate, fmtNumber } from "@/lib/format";
import type { Breadth } from "@/lib/types/markets";

import { UniverseSelect } from "./controls";
import { useBreadth } from "./hooks";

const pct = (v: number | null | undefined) => (typeof v === "number" ? `${fmtNumber(v, 1)} %` : "–");

function AdvanceBar({ b }: { b: Breadth }) {
  const total = b.advancers + b.decliners + b.unchanged;
  if (!total) return null;
  const w = (n: number) => `${(100 * n) / total}%`;
  return (
    <div>
      <div className="flex h-2 w-full overflow-hidden rounded-sm bg-surface-2" role="img" aria-label={`${b.advancers} Steiger, ${b.unchanged} unverändert, ${b.decliners} Fallende`}>
        <div className="bg-up" style={{ width: w(b.advancers) }} />
        <div className="bg-line-strong" style={{ width: w(b.unchanged) }} />
        <div className="bg-down" style={{ width: w(b.decliners) }} />
      </div>
      <div className="mt-1 flex justify-between text-xs text-muted">
        <span className="num text-up">{b.advancers} Steiger</span>
        <span className="num">{b.unchanged} unverändert</span>
        <span className="num text-down">{b.decliners} Fallende</span>
      </div>
    </div>
  );
}

export function BreadthBody({ b, chart = true }: { b: Breadth; chart?: boolean }) {
  if (!b.members) return <Empty title="Keine Mitglieder für dieses Universum erfasst" hint="Indexmitgliedschaften werden vom Datenbereich gepflegt." />;
  return (
    <div className="space-y-4">
      <AdvanceBar b={b} />
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Stat label="Über SMA 50" value={pct(b.pct_above_sma50)} hint={`n = ${b.n_sma50}`} />
        <Stat label="Über SMA 200" value={pct(b.pct_above_sma200)} hint={`n = ${b.n_sma200}`} />
        <Stat label="Neue 52-W-Hochs" value={b.new_highs ?? "–"} hint={b.n_52w ? `von ${b.n_52w} mit 52-W-Historie` : "Historie fehlt"} />
        <Stat label="Neue 52-W-Tiefs" value={b.new_lows ?? "–"} hint={b.n_52w ? `von ${b.n_52w}` : undefined} />
      </div>
      {chart && b.ad_line.length > 1 ? (
        <div>
          <div className="mb-1 text-xs text-muted">Advance-Decline-Linie (kumuliert, Tagesschlüsse)</div>
          <LineChart
            series={[{ label: "A/D-Linie", data: b.ad_line.map((p) => ({ x: p.date, y: p.value })) }]}
            yFormat="integer"
            height={180}
            baseline={0}
            ariaLabel={`Advance-Decline-Linie ${b.universe ?? ""}`}
          />
        </div>
      ) : null}
      <p className="text-xs text-faint">
        {b.with_quote} von {b.members} Mitgliedern mit verwertbarem Kurs · Stand {fmtDate(b.as_of)} · Mitgliedschaft nach aktuellem Stand (kein historischer Index-Zuschnitt).
      </p>
    </div>
  );
}

export function BreadthPanel({ initialUniverse = "DAX", compact = false }: { initialUniverse?: string; compact?: boolean }) {
  const [universe, setUniverse] = useState(initialUniverse);
  const q = useBreadth(universe);
  const body = q.isLoading ? (
    <Loading rows={4} />
  ) : q.error ? (
    <ErrorState error={q.error} retry={() => q.refetch()} />
  ) : q.data ? (
    <BreadthBody b={q.data} chart={!compact} />
  ) : null;
  const controls = <UniverseSelect value={universe} onChange={setUniverse} allowAll={false} />;
  if (compact)
    return (
      <div className="space-y-3">
        {controls}
        {body}
      </div>
    );
  return (
    <Panel title="Marktbreite" actions={controls}>
      {body}
    </Panel>
  );
}
