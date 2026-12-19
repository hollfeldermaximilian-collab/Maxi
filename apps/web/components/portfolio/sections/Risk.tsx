"use client";
/** Risiko & Stresstest sowie Monte-Carlo-Simulation. Risiken getrennt vom Score, Methoden offen gelegt. */
import { useMemo, useState } from "react";

import { BarChart } from "@/components/charts/BarChart";
import { FanChart } from "@/components/charts/FanChart";
import { Histogram } from "@/components/charts/Histogram";
import { Button, DataTable, Disclaimer, Empty, ErrorState, Field, Input, KeyValue, Loading, Panel, Select, Stat, type Column } from "@/components/ui";
import { errorMessage, useApi, useApiMutation } from "@/lib/api";
import { fmtMoney, fmtNumber, fmtPct } from "@/lib/format";
import type { HistoricalEvent, MonteCarloResult, PortfolioRisk, Scenario, StressResult } from "@/lib/types/portfolio";

import { decInput, Warnings } from "../shared";

const p100 = (v: number | null | undefined) => (v === null || v === undefined ? null : v * 100);

export function RiskSection({ portfolioId, baseCurrency }: { portfolioId: number; baseCurrency: string }) {
  const risk = useApi<PortfolioRisk>(`/v1/risk/portfolio/${portfolioId}`);
  const scen = useApi<{ items: Scenario[]; note: string }>("/v1/risk/scenarios");
  const [selected, setSelected] = useState<string[]>([]);
  const [sector, setSector] = useState("");
  const stress = useApiMutation<{ portfolio_id: number; scenarios: string[] | null; sector: string | null }, StressResult>("POST", "/v1/risk/stress");
  const r = risk.data;

  const eventCols: Column<HistoricalEvent>[] = [
    { key: "label", header: "Ereignis", cell: (e) => e.label },
    { key: "period", header: "Zeitraum", cell: (e) => <span className="num text-muted">{`${e.start} – ${e.end}`}</span>, hideBelow: "sm" },
    { key: "ret", header: "Rendite der heutigen Positionen", align: "right", cell: (e) => <span className="num">{e.available ? fmtPct(p100(e.return)) : "–"}</span> },
    { key: "pnl", header: "Auf heutigen Wert übertragen", align: "right", cell: (e) => <span className="num">{e.pnl_if_repeated !== null ? fmtMoney(e.pnl_if_repeated, baseCurrency) : "–"}</span> },
    { key: "cov", header: "Abdeckung", align: "right", cell: (e) => <span className="num text-muted">{fmtPct(p100(e.coverage), 0, false)}</span>, hideBelow: "md" },
    { key: "note", header: "", srHeader: "Hinweis", cell: (e) => <span className="text-xs text-muted">{e.note ?? ""}</span>, hideBelow: "lg" },
  ];

  return (
    <div className="grid gap-6">
      {risk.isError ? (
        <ErrorState error={risk.error} retry={() => risk.refetch()} />
      ) : !r ? (
        <Loading rows={6} />
      ) : !r.available ? (
        <Empty title="Risikokennzahlen nicht verfügbar" hint={r.reason} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
            <Stat label="Volatilität p. a." value={fmtPct(p100(r.stats?.volatility), 1, false)} />
            <Stat label="Max. Drawdown" value={fmtPct(p100(r.stats?.max_drawdown ? -r.stats.max_drawdown : null), 1)} />
            <Stat label="VaR 95 % (1 Tag)" value={r.var_amounts ? fmtMoney(r.var_amounts.var_95_1d, baseCurrency, 0) : "–"} hint="historisch" />
            <Stat label="CVaR 95 % (1 Tag)" value={r.var_amounts ? fmtMoney(r.var_amounts.cvar_95_1d, baseCurrency, 0) : "–"} />
            <Stat label="Konzentration (HHI)" value={fmtNumber(r.concentration.hhi, 3)} hint={r.concentration.effective_positions ? `≈ ${fmtNumber(r.concentration.effective_positions, 1)} gleichgewichtete Positionen` : undefined} />
            <Stat label="Beta zum Benchmark" value={fmtNumber(r.stats?.beta ?? null, 2)} />
          </div>
          <div className="grid gap-6 lg:grid-cols-2">
            <Panel title="Value at Risk">
              <KeyValue
                columns={1}
                items={[
                  { label: "VaR 95 % historisch (1 Tag)", value: r.var_amounts ? fmtMoney(r.var_amounts.var_95_1d, baseCurrency) : "–" },
                  { label: "VaR 95 % parametrisch (1 Tag)", value: r.var_amounts ? fmtMoney(r.var_amounts.param_var_95_1d, baseCurrency) : "–" },
                  { label: "VaR 99 % historisch (1 Tag)", value: r.var_amounts ? fmtMoney(r.var_amounts.var_99_1d, baseCurrency) : "–" },
                  { label: "VaR 95 % (10 Tage, √10)", value: r.var_amounts ? fmtMoney(r.var_amounts.var_95_10d, baseCurrency) : "–" },
                  { label: "Beobachtungen", value: fmtNumber(r.stats?.observations ?? null, 0) },
                ]}
              />
              <p className="mt-2 text-xs text-faint">{r.method}</p>
            </Panel>
            <Panel title="Risikobeitrag je Position">
              {r.risk_contributions.length ? (
                <BarChart
                  horizontal
                  data={r.risk_contributions.map((c) => ({ label: c.ticker, value: c.risk_contribution * 100 }))}
                  valueFormat={(v) => fmtPct(v, 1, false)}
                  ariaLabel="Anteil am Portfoliorisiko"
                />
              ) : (
                <p className="text-sm text-muted">Nicht berechenbar (zu wenig Historie).</p>
              )}
            </Panel>
            <Panel title="Währungsrisiko">
              <ul className="space-y-1 text-sm">
                {r.fx_exposure.map((f) => (
                  <li key={f.currency} className="flex justify-between">
                    <span className={f.foreign ? "text-fg" : "text-muted"}>{f.currency}{f.foreign ? " (Fremdwährung)" : ""}</span>
                    <span className="num">
                      {fmtMoney(f.value, baseCurrency)} <span className="ml-2 text-muted">{fmtPct(p100(f.pct), 1, false)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </Panel>
            <Panel title="Liquidität">
              <ul className="space-y-1 text-sm">
                {r.liquidity.positions.map((l) => (
                  <li key={l.instrument_id} className="flex justify-between">
                    <span>{l.ticker}</span>
                    <span className="num text-muted">{l.days_to_liquidate === null ? "Umsatz unbekannt" : `${fmtNumber(l.days_to_liquidate, 2)} Handelstage`}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-faint">Annahme: höchstens {fmtPct(r.liquidity.participation * 100, 0, false)} des durchschnittlichen Tagesvolumens.</p>
            </Panel>
          </div>
          <Panel title="Historische Ereignisse (heutige Positionen)">
            <DataTable caption="Historische Ereignisvergleiche" columns={eventCols} rows={r.historical_events} rowKey="key" dense />
            <p className="mt-2 text-xs text-faint">Nur mit vorhandener Kurshistorie; fehlende Daten werden nicht geschätzt.</p>
          </Panel>
          <Warnings items={r.warnings} />
        </>
      )}

      <Panel title="Stresstest">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Szenarien" className="min-w-64 flex-1">
            <div className="flex flex-wrap gap-1.5">
              {(scen.data?.items ?? []).map((s) => {
                const on = selected.includes(s.key);
                return (
                  <button
                    key={s.key}
                    type="button"
                    aria-pressed={on}
                    title={s.description ?? undefined}
                    onClick={() => setSelected(on ? selected.filter((k) => k !== s.key) : [...selected, s.key])}
                    className={on ? "rounded-md border border-accent bg-accent-soft px-2 py-1 text-xs text-accent" : "rounded-md border border-line px-2 py-1 text-xs text-muted hover:text-fg"}
                  >
                    {s.label}
                  </button>
                );
              })}
            </div>
          </Field>
          <Field label="Sektor für Sektorcrash" htmlFor="stress-sector" className="w-56">
            <Select
              id="stress-sector"
              value={sector}
              onChange={(e) => setSector(e.target.value)}
              options={[{ value: "", label: "– wählen –" }, ...(stress.data?.sectors ?? []).map((s) => ({ value: s, label: s }))]}
            />
          </Field>
          <Button onClick={() => stress.mutate({ portfolio_id: portfolioId, scenarios: selected.length ? selected : null, sector: sector || null })} loading={stress.isPending}>
            {selected.length ? "Auswahl berechnen" : "Alle berechnen"}
          </Button>
        </div>
        {stress.isError ? <p className="mt-2 text-sm text-down">{errorMessage(stress.error)}</p> : null}
        {stress.data ? (
          <div className="mt-4 grid gap-4">
            <BarChart
              horizontal
              diverging
              data={stress.data.scenarios.map((s) => ({ label: s.label, value: s.pnl }))}
              valueFormat={(v) => fmtMoney(v, baseCurrency, 0)}
              ariaLabel="Verlust je Szenario"
            />
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted">
                <tr>
                  <th className="py-1 font-normal">Szenario</th>
                  <th className="py-1 text-right font-normal">Ergebnis</th>
                  <th className="py-1 text-right font-normal">Anteil am Depot</th>
                  <th className="hidden py-1 font-normal md:table-cell">Größte Verluste</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {stress.data.scenarios.map((s) => (
                  <tr key={s.key}>
                    <td className="py-1.5" title={s.description ?? undefined}>
                      {s.label}
                      {s.sector_param ? <span className="text-muted"> ({s.sector_param})</span> : null}
                    </td>
                    <td className="num py-1.5 text-right">{fmtMoney(s.pnl, baseCurrency)}</td>
                    <td className="num py-1.5 text-right">{fmtPct(p100(s.pnl_pct))}</td>
                    <td className="hidden py-1.5 text-xs text-muted md:table-cell">
                      {s.positions
                        .filter((p) => p.pnl < 0)
                        .slice(0, 3)
                        .map((p) => `${p.label} ${fmtPct(p.shock * 100, 0)}`)
                        .join(" · ")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="text-xs text-faint">
              {stress.data.note} Stressverlust = Σ Positionswert × (1 + Kursschock) × (1 + Währungsschock) − Positionswert; Liquidität bleibt unverändert.
            </p>
            {stress.data.unvalued.length ? <Warnings items={[`Nicht bewertet und nicht enthalten: ${stress.data.unvalued.join(", ")}`]} /> : null}
          </div>
        ) : null}
      </Panel>
    </div>
  );
}

type McBody = {
  portfolio_id: number | null;
  horizon_days: number;
  paths: number;
  seed: number;
  method: "normal" | "student_t" | "bootstrap";
  rebalancing: "none" | "monthly" | "yearly";
  cashflow_monthly: number;
  fees_annual_pct: number;
  initial_value?: number | null;
  annual_return?: number | null;
  annual_volatility?: number | null;
};

export function MonteCarloSection({ portfolioId, baseCurrency }: { portfolioId: number; baseCurrency: string }) {
  const [source, setSource] = useState<"portfolio" | "annahmen">("portfolio");
  const [years, setYears] = useState("5");
  const [paths, setPaths] = useState("5000");
  const [seed, setSeed] = useState("42");
  const [method, setMethod] = useState<McBody["method"]>("normal");
  const [rebal, setRebal] = useState<McBody["rebalancing"]>("none");
  const [cf, setCf] = useState("0");
  const [fees, setFees] = useState("0");
  const [initial, setInitial] = useState("10000");
  const [ret, setRet] = useState("6");
  const [vol, setVol] = useState("15");
  const mc = useApiMutation<McBody, MonteCarloResult>("POST", "/v1/risk/montecarlo");
  const run = () => {
    const horizon = Math.max(5, Math.round(Number(decInput(years) ?? 1) * 252));
    const body: McBody = {
      portfolio_id: source === "portfolio" ? portfolioId : null,
      horizon_days: horizon,
      paths: Math.max(5000, Math.round(Number(decInput(paths) ?? 5000))),
      seed: Math.round(Number(decInput(seed) ?? 42)),
      method,
      rebalancing: rebal,
      cashflow_monthly: Number(decInput(cf) ?? 0),
      fees_annual_pct: Number(decInput(fees) ?? 0),
    };
    if (source === "annahmen") {
      body.initial_value = Number(decInput(initial) ?? 0);
      body.annual_return = Number(decInput(ret) ?? 0) / 100;
      body.annual_volatility = Number(decInput(vol) ?? 0) / 100;
    }
    mc.mutate(body);
  };
  const d = mc.data;
  const bands = useMemo(() => {
    if (!d) return [];
    const start = new Date();
    return d.fan.map((f) => ({
      time: new Date(start.getTime() + (f.day / 252) * 365.25 * 86400_000),
      p5: f.p5,
      p25: f.p25,
      p50: f.p50,
      p75: f.p75,
      p95: f.p95,
    }));
  }, [d]);
  return (
    <div className="grid gap-6">
      <Panel title="Annahmen">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Grundlage" htmlFor="mc-src">
            <Select
              id="mc-src"
              value={source}
              onChange={(e) => {
                const v = e.target.value as "portfolio" | "annahmen";
                setSource(v);
                if (v === "annahmen" && method === "bootstrap") setMethod("normal");
              }}
              options={[
                { value: "portfolio", label: "Aktuelles Depot (Kurshistorie)" },
                { value: "annahmen", label: "Eigene Annahmen" },
              ]}
            />
          </Field>
          <Field label="Horizont (Jahre)" htmlFor="mc-years">
            <Input id="mc-years" inputMode="decimal" value={years} onChange={(e) => setYears(e.target.value)} />
          </Field>
          <Field label="Pfade (mind. 5.000)" htmlFor="mc-paths">
            <Input id="mc-paths" inputMode="numeric" value={paths} onChange={(e) => setPaths(e.target.value)} />
          </Field>
          <Field label="Startwert des Zufallsgenerators" htmlFor="mc-seed" hint="gleicher Wert = gleiches Ergebnis">
            <Input id="mc-seed" inputMode="numeric" value={seed} onChange={(e) => setSeed(e.target.value)} />
          </Field>
          <Field label="Verteilung" htmlFor="mc-method">
            <Select
              id="mc-method"
              value={method}
              onChange={(e) => setMethod(e.target.value as McBody["method"])}
              options={[
                { value: "normal", label: "Normalverteilung" },
                { value: "student_t", label: "Student-t (dicke Ränder)" },
                { value: "bootstrap", label: "Block-Bootstrap (Historie)", disabled: source === "annahmen" },
              ]}
            />
          </Field>
          <Field label="Rebalancing" htmlFor="mc-rebal">
            <Select
              id="mc-rebal"
              value={rebal}
              onChange={(e) => setRebal(e.target.value as McBody["rebalancing"])}
              options={[
                { value: "none", label: "keins" },
                { value: "monthly", label: "monatlich" },
                { value: "yearly", label: "jährlich" },
              ]}
            />
          </Field>
          <Field label={`Sparrate je Monat (${baseCurrency})`} htmlFor="mc-cf">
            <Input id="mc-cf" inputMode="decimal" value={cf} onChange={(e) => setCf(e.target.value)} />
          </Field>
          <Field label="Laufende Kosten (% p. a.)" htmlFor="mc-fees">
            <Input id="mc-fees" inputMode="decimal" value={fees} onChange={(e) => setFees(e.target.value)} />
          </Field>
          {source === "annahmen" ? (
            <>
              <Field label={`Startwert (${baseCurrency})`} htmlFor="mc-init">
                <Input id="mc-init" inputMode="decimal" value={initial} onChange={(e) => setInitial(e.target.value)} />
              </Field>
              <Field label="Erwartete Rendite (% p. a.)" htmlFor="mc-ret">
                <Input id="mc-ret" inputMode="decimal" value={ret} onChange={(e) => setRet(e.target.value)} />
              </Field>
              <Field label="Volatilität (% p. a.)" htmlFor="mc-vol">
                <Input id="mc-vol" inputMode="decimal" value={vol} onChange={(e) => setVol(e.target.value)} />
              </Field>
            </>
          ) : null}
        </div>
        <div className="mt-3">
          <Button onClick={run} loading={mc.isPending}>
            Simulation starten
          </Button>
        </div>
        {mc.isError ? <p className="mt-2 text-sm text-down">{errorMessage(mc.error)}</p> : null}
      </Panel>
      {d ? (
        <>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
            <Stat label="5 %-Quantil" value={fmtMoney(d.quantiles.p5, baseCurrency, 0)} />
            <Stat label="25 %-Quantil" value={fmtMoney(d.quantiles.p25, baseCurrency, 0)} />
            <Stat label="Median" value={fmtMoney(d.quantiles.p50, baseCurrency, 0)} />
            <Stat label="75 %-Quantil" value={fmtMoney(d.quantiles.p75, baseCurrency, 0)} />
            <Stat label="95 %-Quantil" value={fmtMoney(d.quantiles.p95, baseCurrency, 0)} />
            <Stat label="Anteil Pfade mit Verlust" value={fmtPct(d.loss_probability * 100, 1, false)} hint={`gegenüber ${fmtMoney(d.invested, baseCurrency, 0)} eingesetzt`} />
          </div>
          <Panel title="Fächer der simulierten Depotwerte">
            <FanChart history={[]} bands={bands} yFormat={(v) => fmtMoney(v, baseCurrency, 0)} height={300} ariaLabel="Quantile 5/25/50/75/95 der Simulation" />
          </Panel>
          <Panel title="Verteilung der Endwerte">
            <Histogram
              values={d.final_sample}
              bins={40}
              xFormat={(v) => fmtMoney(v, baseCurrency, 0)}
              markers={[
                { x: d.invested, label: "eingesetzt" },
                { x: d.quantiles.p50, label: "Median" },
              ]}
              ariaLabel="Häufigkeitsverteilung der Endwerte"
            />
          </Panel>
          <Panel title="Modellgrenzen">
            <p className="mb-2 text-sm text-muted">
              {d.assumptions}. {fmtNumber(d.paths, 0)} Pfade, {fmtNumber(d.horizon_days, 0)} Handelstage, Startwert {d.seed} für den Zufallsgenerator
              {d.history_days ? `, ${d.history_days} Tage gemeinsame Historie` : ""}.
              {d.excluded?.length ? ` Ohne ausreichende Historie nicht enthalten: ${d.excluded.join(", ")}.` : ""}
              {d.cash_excluded ? ` Liquidität (${fmtMoney(d.cash_excluded, baseCurrency, 0)}) ist nicht simuliert.` : ""}
            </p>
            <ul className="list-disc space-y-1 pl-5 text-xs text-muted">
              {d.limits.map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
          </Panel>
          <Disclaimer kind="prognose" />
        </>
      ) : null}
    </div>
  );
}
