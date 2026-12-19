"use client";
import { useState } from "react";

import { BarChart } from "@/components/charts/BarChart";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { InstrumentLink } from "@/components/ui/InstrumentLink";
import { Select } from "@/components/ui/Select";
import { Stat } from "@/components/ui/Stat";
import { Empty, ErrorState, Loading } from "@/components/ui/States";
import { useApi } from "@/lib/api";
import { fmtDate, fmtPct } from "@/lib/format";
import { SOURCE_LABELS, type Prediction, type PredictionStats, type StatsGroup } from "@/lib/types/ranking";

import { HORIZON_OPTIONS, pct01, PredictionStatusBadge } from "./shared";

const GROUPS = [
  { value: "list_horizon", label: "nach Liste und Horizont" },
  { value: "list_kind", label: "nach Liste" },
  { value: "horizon", label: "nach Horizont" },
  { value: "source_key", label: "nach Quelle (Kursaussagen)" },
];

function ci(g: StatsGroup): string {
  return g.hit_rate_ci95 ? `${pct01(g.hit_rate_ci95[0])}–${pct01(g.hit_rate_ci95[1])}` : "–";
}

/** Erfolgsbilanz: Trefferquoten mit Konfidenzintervall, Renditen je Horizont, Zuverlässigkeit, sichtbare Fehlschläge. */
export function TrackRecord({ compact = false }: { compact?: boolean }) {
  const [source, setSource] = useState("");
  const [group, setGroup] = useState("list_horizon");
  const [horizon, setHorizon] = useState("");
  const q = useApi<PredictionStats>("/v1/predictions/stats", {
    query: { source: source || undefined, group, horizon: horizon || undefined },
    refetchInterval: 600_000,
  });
  if (q.isLoading) return <Loading rows={compact ? 3 : 6} />;
  if (q.isError) return <ErrorState error={q.error} retry={() => q.refetch()} />;
  const s = q.data;
  if (!s) return null;
  const t = s.totals;
  const sourceOpts = [{ value: "", label: "alle Quellen" }, ...s.sources.map((x) => ({ value: x, label: SOURCE_LABELS[x] ?? x }))];

  const stats = (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      <Stat label="Archivierte Prognosen" value={<span className="num">{t.n}</span>} hint={`${t.offen} offen`} />
      <Stat label="Trefferquote" value={<span className="num">{pct01(t.hit_rate)}</span>} hint="Treffer ÷ (Treffer + Fehlschläge)" />
      <Stat label="Treffer" value={<span className="num text-up">{t.treffer}</span>} />
      <Stat label="Fehlschläge" value={<span className="num text-down">{t.fehler}</span>} hint={`${t.neutral} neutral`} />
    </div>
  );
  if (compact) {
    return (
      <div className="space-y-3">
        {stats}
        {t.n === 0 ? <p className="text-xs text-muted">Noch keine Prognosen archiviert – die Bilanz entsteht mit veröffentlichten Ideen und Ranglisten.</p> : null}
      </div>
    );
  }

  const columns: Column<StatsGroup>[] = [
    { key: "src", header: "Quelle", cell: (g) => <span className="text-xs">{SOURCE_LABELS[g.source] ?? g.source}</span>, sortValue: (g) => g.source },
    { key: "grp", header: "Gruppe", cell: (g) => <span>{g.label}</span>, sortValue: (g) => g.label },
    { key: "n", header: "n", cell: (g) => <span className="num">{g.n}</span>, sortValue: (g) => g.n, align: "right" },
    { key: "hit", header: "Trefferquote", cell: (g) => <span className="num">{pct01(g.hit_rate)}</span>, sortValue: (g) => g.hit_rate, align: "right" },
    { key: "ci", header: "95 %-Intervall", cell: (g) => <span className="num text-xs text-muted">{ci(g)}</span>, align: "right", hideBelow: "md" },
    { key: "ret", header: "Ø Rendite", cell: (g) => <span className="num">{g.avg_return_pct === null ? "–" : fmtPct(g.avg_return_pct, 2)}</span>, sortValue: (g) => g.avg_return_pct, align: "right" },
    { key: "exc", header: "Ø Mehrrendite", cell: (g) => <span className="num">{g.avg_excess_pct === null ? "–" : fmtPct(g.avg_excess_pct, 2)}</span>, sortValue: (g) => g.avg_excess_pct, align: "right", hideBelow: "md" },
    { key: "f", header: "Fehlschläge", cell: (g) => <span className="num text-down">{g.fehler}</span>, sortValue: (g) => g.fehler, align: "right", hideBelow: "sm" },
    { key: "o", header: "offen", cell: (g) => <span className="num text-muted">{g.offen}</span>, sortValue: (g) => g.offen, align: "right", hideBelow: "lg" },
  ];
  const failCols: Column<Prediction>[] = [
    { key: "w", header: "Wert", cell: (p) => <InstrumentLink id={p.instrument_id} ticker={p.ticker ?? String(p.instrument_id)} name={p.name} /> },
    { key: "src", header: "Quelle", cell: (p) => <span className="text-xs">{SOURCE_LABELS[p.source] ?? p.source}</span>, hideBelow: "sm" },
    { key: "h", header: "Horizont", cell: (p) => <span className="text-xs">{p.horizon}</span>, hideBelow: "md" },
    { key: "c", header: "Erstellt", cell: (p) => <span className="num text-xs">{fmtDate(p.created_at)}</span>, hideBelow: "md" },
    { key: "r", header: "Rendite", cell: (p) => <span className="num">{p.outcome?.return_pct === undefined ? "–" : fmtPct(p.outcome.return_pct, 1)}</span>, align: "right" },
    { key: "hit", header: "Ergebnis", cell: (p) => <span className="flex items-center justify-end gap-1"><PredictionStatusBadge status={p.status} />{p.outcome?.hit === "stop" ? <span className="text-xs text-muted">Stop</span> : null}</span>, align: "right" },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <Select aria-label="Quelle" className="w-56" value={source} onChange={(e) => setSource(e.target.value)} options={sourceOpts} />
        <Select aria-label="Gruppierung" className="w-60" value={group} onChange={(e) => setGroup(e.target.value)} options={GROUPS} />
        <Select aria-label="Horizont" className="w-36" value={horizon} onChange={(e) => setHorizon(e.target.value)} options={[{ value: "", label: "alle Horizonte" }, ...HORIZON_OPTIONS]} />
      </div>
      {stats}
      {t.n === 0 ? (
        <Empty title="Noch keine archivierten Prognosen" hint="Jede veröffentlichte Idee und Ranglistenposition wird unveränderlich archiviert und bei Fälligkeit ausgewertet." />
      ) : (
        <>
          <DataTable caption="Erfolgsbilanz nach Gruppe" columns={columns} rows={s.items} rowKey={(g) => `${g.source}|${g.group}`} initialSort={{ key: "n", dir: "desc" }} />
          {s.reliability.length ? (
            <div>
              <h3 className="mb-2 text-sm font-medium">Zuverlässigkeit nach Score-Klasse</h3>
              <BarChart
                data={s.reliability.map((r) => ({ label: `${r.bucket} (n=${r.n})`, value: r.hit_rate === null ? null : r.hit_rate * 100 }))}
                valueFormat="pct"
                horizontal
                ariaLabel="Trefferquote je Score-Klasse"
              />
              <p className="mt-1 text-xs text-faint">Höhere Score-Klassen sollten höhere Trefferquoten zeigen; sonst ist der Score für diese Gruppe wenig aussagekräftig.</p>
            </div>
          ) : null}
          <div>
            <h3 className="mb-2 text-sm font-medium">Letzte Fehlschläge</h3>
            <DataTable caption="Letzte Fehlschläge" columns={failCols} rows={s.recent_failures} rowKey="id" dense empty={<span className="text-sm text-muted">Keine Fehlschläge.</span>} />
          </div>
        </>
      )}
      <p className="text-xs text-faint">
        Methode: {s.method} Kleine Stichproben (n &lt; 30) sind wenig aussagekräftig; das 95 %-Intervall zeigt die Unsicherheit.
      </p>
    </div>
  );
}
