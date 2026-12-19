"use client";
/** Regelbasierter Strategie-Editor (Whitelist-Bausteine aus GET /v1/strategies/meta). */
import { Plus, Trash2 } from "lucide-react";

import { Button, Field, Input, Segmented, Select, Toggle } from "@/components/ui";
import type { Condition, ConditionBlock, IndicatorMeta, Operand, StrategyConfig, StrategyMeta } from "@/lib/types/strategy";

const num = (s: string) => (s.trim() === "" ? null : Number(s.replace(",", ".")));

function OperandEditor({ op, meta, allowValue, onChange, label }: { op: Operand; meta: StrategyMeta; allowValue: boolean; onChange: (o: Operand) => void; label: string }) {
  const isValue = "value" in op;
  const ind: IndicatorMeta | undefined = !isValue ? meta.indicators.find((i) => i.key === op.ind) : undefined;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {allowValue && (
        <Segmented
          size="sm"
          ariaLabel={`${label}: Art`}
          options={[{ value: "ind", label: "Indikator" }, { value: "val", label: "Wert" }]}
          value={isValue ? "val" : "ind"}
          onChange={(v) => onChange(v === "val" ? { value: 0 } : { ind: "close", params: {} })}
        />
      )}
      {isValue ? (
        <Input aria-label={`${label}: Wert`} className="w-24" inputMode="decimal" defaultValue={String(op.value)} onBlur={(e) => onChange({ value: num(e.target.value) ?? 0 })} />
      ) : (
        <>
          <Select
            aria-label={`${label}: Indikator`}
            className="w-44"
            value={op.ind}
            options={meta.indicators.map((i) => ({ value: i.key, label: i.label }))}
            onChange={(e) => onChange({ ind: e.target.value, params: {} })}
          />
          {ind?.params.map((p) => (
            <label key={p.name} className="flex items-center gap-1 text-xs text-muted">
              {p.name}
              <Input
                aria-label={`${label}: Parameter ${p.name}`}
                className="w-16"
                inputMode="decimal"
                defaultValue={String(op.params?.[p.name] ?? p.default)}
                title={`${p.min}–${p.max}`}
                onBlur={(e) => onChange({ ind: op.ind, params: { ...(op.params ?? {}), [p.name]: num(e.target.value) ?? p.default } })}
              />
            </label>
          ))}
        </>
      )}
    </div>
  );
}

function BlockEditor({ title, block, meta, onChange }: { title: string; block: ConditionBlock; meta: StrategyMeta; onChange: (b: ConditionBlock) => void }) {
  const set = (i: number, c: Condition) => onChange({ ...block, conditions: block.conditions.map((x, j) => (j === i ? c : x)) });
  return (
    <fieldset className="space-y-2 rounded-md border border-line p-3">
      <legend className="px-1 text-sm font-medium">{title}</legend>
      <div className="flex items-center gap-2 text-xs text-muted">
        Verknüpfung
        <Segmented size="sm" ariaLabel={`${title}: Verknüpfung`} options={[{ value: "all", label: "alle (UND)" }, { value: "any", label: "eine (ODER)" }]} value={block.mode} onChange={(m) => onChange({ ...block, mode: m as "all" | "any" })} />
      </div>
      {block.conditions.map((c, i) => (
        <div key={i} className="flex flex-wrap items-center gap-2 border-t border-line pt-2">
          <OperandEditor op={c.left} meta={meta} allowValue={false} label={`${title} ${i + 1} links`} onChange={(o) => set(i, { ...c, left: o })} />
          <Select aria-label={`${title} ${i + 1} Operator`} className="w-40" value={c.op} options={meta.ops.map((o) => ({ value: o.key, label: o.label }))} onChange={(e) => set(i, { ...c, op: e.target.value })} />
          <OperandEditor op={c.right} meta={meta} allowValue label={`${title} ${i + 1} rechts`} onChange={(o) => set(i, { ...c, right: o })} />
          <Button variant="ghost" size="sm" aria-label="Bedingung entfernen" onClick={() => onChange({ ...block, conditions: block.conditions.filter((_, j) => j !== i) })}>
            <Trash2 className="size-4" aria-hidden />
          </Button>
        </div>
      ))}
      <Button variant="secondary" size="sm" disabled={block.conditions.length >= 12} onClick={() => onChange({ ...block, conditions: [...block.conditions, { left: { ind: "rsi", params: { n: 14 } }, op: "<", right: { value: 30 } }] })}>
        <Plus className="size-4" aria-hidden /> Bedingung
      </Button>
    </fieldset>
  );
}

export function StrategyEditor({ cfg, meta, onChange }: { cfg: StrategyConfig; meta: StrategyMeta; onChange: (c: StrategyConfig) => void }) {
  const up = (patch: Partial<StrategyConfig>) => onChange({ ...cfg, ...patch });
  const gridRows = Object.entries(cfg.grid ?? {});
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Universum: Index">
          <Select value={cfg.universe.membership ?? ""} placeholder="– kein Index –" options={[{ value: "", label: "– kein Index –" }, ...meta.memberships.map((m) => ({ value: m, label: m }))]} onChange={(e) => up({ universe: { ...cfg.universe, membership: e.target.value || null } })} />
        </Field>
        <Field label="Universum: Anlageklasse">
          <Select value={cfg.universe.asset_class ?? ""} options={[{ value: "", label: "– alle –" }, ...meta.asset_classes.map((m) => ({ value: m, label: m }))]} onChange={(e) => up({ universe: { ...cfg.universe, asset_class: e.target.value || null } })} />
        </Field>
        <Field label="Instrument-IDs (optional)" hint="Kommagetrennt, z. B. 12, 15">
          <Input defaultValue={(cfg.universe.instrument_ids ?? []).join(", ")} onBlur={(e) => {
            const ids = e.target.value.split(/[,;\s]+/).map((x) => parseInt(x, 10)).filter((x) => Number.isFinite(x));
            up({ universe: { ...cfg.universe, instrument_ids: ids.length ? ids : null } });
          }} />
        </Field>
        <Field label="Benchmark (Instrument-ID)">
          <Input inputMode="numeric" defaultValue={cfg.benchmark_instrument_id ?? ""} onBlur={(e) => up({ benchmark_instrument_id: num(e.target.value) })} />
        </Field>
        <Field label="Start"><Input type="date" value={cfg.start ?? ""} onChange={(e) => up({ start: e.target.value || null })} /></Field>
        <Field label="Ende"><Input type="date" value={cfg.end ?? ""} onChange={(e) => up({ end: e.target.value || null })} /></Field>
        <Field label="Rebalancing">
          <Segmented ariaLabel="Rebalancing" options={meta.rebalance.map((r) => ({ value: r.key, label: r.label }))} value={cfg.rebalance} onChange={(v) => up({ rebalance: v as StrategyConfig["rebalance"] })} />
        </Field>
        <Toggle checked={cfg.universe.include_inactive} onChange={(v) => up({ universe: { ...cfg.universe, include_inactive: v } })} label="Delistete Titel einbeziehen" description="Inaktive Instrumente mit Kurshistorie" />
      </div>

      <BlockEditor title="Einstieg" block={cfg.entry} meta={meta} onChange={(b) => up({ entry: b })} />
      <BlockEditor title="Ausstieg" block={cfg.exit} meta={meta} onChange={(b) => up({ exit: b })} />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Toggle checked={!!cfg.ranking} onChange={(v) => up({ ranking: v ? { by: "momentum", lookback: 126, top_n: 5 } : null })} label="Momentum-Rang (Top N)" />
        {cfg.ranking && (
          <>
            <Field label="Momentum-Zeitraum (Tage)"><Input inputMode="numeric" defaultValue={cfg.ranking.lookback} onBlur={(e) => up({ ranking: { ...cfg.ranking!, lookback: num(e.target.value) ?? 126 } })} /></Field>
            <Field label="Top N"><Input inputMode="numeric" defaultValue={cfg.ranking.top_n} onBlur={(e) => up({ ranking: { ...cfg.ranking!, top_n: num(e.target.value) ?? 5 } })} /></Field>
          </>
        )}
        <Field label="Mindest-Score (optional)" hint="Nur Scores, die vor dem Signaltag vorlagen"><Input inputMode="decimal" defaultValue={cfg.filters.min_score ?? ""} onBlur={(e) => up({ filters: { ...cfg.filters, min_score: num(e.target.value) } })} /></Field>
      </div>

      <fieldset className="space-y-2 rounded-md border border-line p-3">
        <legend className="px-1 text-sm font-medium">Fundamentalfilter (point-in-time)</legend>
        {cfg.filters.fundamental.map((f, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2">
            <Select aria-label="Kennzahl" className="w-48" value={f.metric} options={meta.fundamental_metrics.map((m) => ({ value: m, label: m }))} onChange={(e) => up({ filters: { ...cfg.filters, fundamental: cfg.filters.fundamental.map((x, j) => (j === i ? { ...x, metric: e.target.value } : x)) } })} />
            <Select aria-label="Operator" className="w-20" value={f.op} options={["<", "<=", ">", ">="].map((o) => ({ value: o, label: o }))} onChange={(e) => up({ filters: { ...cfg.filters, fundamental: cfg.filters.fundamental.map((x, j) => (j === i ? { ...x, op: e.target.value } : x)) } })} />
            <Input aria-label="Wert" className="w-24" inputMode="decimal" defaultValue={f.value} onBlur={(e) => up({ filters: { ...cfg.filters, fundamental: cfg.filters.fundamental.map((x, j) => (j === i ? { ...x, value: num(e.target.value) ?? 0 } : x)) } })} />
            <Button variant="ghost" size="sm" aria-label="Filter entfernen" onClick={() => up({ filters: { ...cfg.filters, fundamental: cfg.filters.fundamental.filter((_, j) => j !== i) } })}><Trash2 className="size-4" aria-hidden /></Button>
          </div>
        ))}
        <Button variant="secondary" size="sm" onClick={() => up({ filters: { ...cfg.filters, fundamental: [...cfg.filters.fundamental, { metric: "pe", op: "<", value: 20 }] } })}><Plus className="size-4" aria-hidden /> Filter</Button>
      </fieldset>

      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Field label="Startkapital"><Input inputMode="decimal" defaultValue={cfg.initial_capital} onBlur={(e) => up({ initial_capital: num(e.target.value) ?? 100000 })} /></Field>
        <Field label="Max. Positionen"><Input inputMode="numeric" defaultValue={cfg.max_positions} onBlur={(e) => up({ max_positions: num(e.target.value) ?? 10 })} /></Field>
        <Field label="Gebühr fix (€)"><Input inputMode="decimal" defaultValue={cfg.costs.fee_fixed} onBlur={(e) => up({ costs: { ...cfg.costs, fee_fixed: num(e.target.value) ?? 0 } })} /></Field>
        <Field label="Gebühr (bp)"><Input inputMode="decimal" defaultValue={cfg.costs.fee_bps} onBlur={(e) => up({ costs: { ...cfg.costs, fee_bps: num(e.target.value) ?? 0 } })} /></Field>
        <Field label="Slippage (bp)"><Input inputMode="decimal" defaultValue={cfg.costs.slippage_bps} onBlur={(e) => up({ costs: { ...cfg.costs, slippage_bps: num(e.target.value) ?? 0 } })} /></Field>
        <Field label="Spread (bp)"><Input inputMode="decimal" defaultValue={cfg.costs.spread_bps} onBlur={(e) => up({ costs: { ...cfg.costs, spread_bps: num(e.target.value) ?? 0 } })} /></Field>
        <Field label="Max. % des Ø-Volumens"><Input inputMode="decimal" defaultValue={cfg.max_adv_pct} onBlur={(e) => up({ max_adv_pct: num(e.target.value) ?? 5 })} /></Field>
        <Toggle checked={cfg.require_volume} onChange={(v) => up({ require_volume: v })} label="Volumen erforderlich" />
      </div>

      <fieldset className="space-y-2 rounded-md border border-line p-3">
        <legend className="px-1 text-sm font-medium">Parametergitter (Sensitivität, max. 3 Pfade / 60 Kombinationen)</legend>
        {gridRows.map(([path, values], i) => (
          <div key={i} className="flex flex-wrap items-center gap-2">
            <Input aria-label="Pfad" className="w-72" defaultValue={path} placeholder="z. B. entry.conditions.0.right.value" onBlur={(e) => {
              const g = { ...(cfg.grid ?? {}) };
              delete g[path];
              g[e.target.value.trim()] = values;
              up({ grid: g });
            }} />
            <Input aria-label="Werte" className="w-56" defaultValue={values.join("; ")} placeholder="20; 30; 40" onBlur={(e) => up({ grid: { ...(cfg.grid ?? {}), [path]: e.target.value.split(/[;\s]+/).map(num).filter((x): x is number => x !== null) } })} />
            <Button variant="ghost" size="sm" aria-label="Gitterzeile entfernen" onClick={() => {
              const g = { ...(cfg.grid ?? {}) };
              delete g[path];
              up({ grid: Object.keys(g).length ? g : null });
            }}><Trash2 className="size-4" aria-hidden /></Button>
          </div>
        ))}
        <Button variant="secondary" size="sm" disabled={gridRows.length >= 3} onClick={() => {
          const key = ["max_positions", "costs.slippage_bps", "max_adv_pct"].find((k) => !(k in (cfg.grid ?? {}))) ?? "max_positions";
          up({ grid: { ...(cfg.grid ?? {}), [key]: key === "max_positions" ? [5, 10] : [5, 10, 20] } });
        }}>
          <Plus className="size-4" aria-hidden /> Gitterzeile
        </Button>
        <p className="text-xs text-faint">Jede zusätzliche Variante erhöht das Risiko einer Überanpassung – die Anzahl wird im Ergebnis ausgewiesen (Deflated Sharpe).</p>
      </fieldset>
      <p className="text-xs text-faint">{meta.execution}</p>
    </div>
  );
}
