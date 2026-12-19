"use client";
/** Darstellung eines Backtest-Laufs: Kennzahlen, Equity vs. Benchmark, Drawdown, Trades, Validierung, Warnungen. */
import { AlertTriangle, CheckCircle2 } from "lucide-react";

import { LineChart } from "@/components/charts/LineChart";
import { Badge, DataTable, Disclaimer, KeyValue, Panel, Stat, type Column } from "@/components/ui";
import { fmtDate, fmtDateTime, fmtMoney, fmtNumber, fmtPct } from "@/lib/format";
import type { BacktestRun, Metrics, SlimMetrics, Trade } from "@/lib/types/strategy";

const pctTone = (v: number | null | undefined) => (v == null ? "" : v < 0 ? "text-down" : v > 0 ? "text-up" : "");

export function MetricGrid({ m }: { m: Metrics }) {
  const items: [string, string, number | null | undefined, string?][] = [
    ["Gesamtrendite", fmtPct(m.total_return_pct), m.total_return_pct],
    ["CAGR", fmtPct(m.cagr_pct), m.cagr_pct],
    ["Volatilität p. a.", fmtPct(m.volatility_pct, 2, false), null],
    ["Sharpe", fmtNumber(m.sharpe, 2), m.sharpe],
    ["Sortino", fmtNumber(m.sortino, 2), m.sortino],
    ["Max. Drawdown", fmtPct(m.max_drawdown_pct), m.max_drawdown_pct],
    ["Calmar", fmtNumber(m.calmar, 2), m.calmar],
    ["Trefferquote", fmtPct(m.hit_rate_pct, 1, false), null],
    ["Turnover p. a.", fmtPct(m.turnover_pct_pa, 0, false), null, "Gehandeltes Volumen / Ø Kapital pro Jahr"],
    ["Ø Investitionsgrad", fmtPct(m.exposure_avg_pct, 1, false), null],
    ["Alpha p. a.", fmtPct(m.alpha_pct), m.alpha_pct, "gegenüber Benchmark"],
    ["Beta", fmtNumber(m.beta, 2), null],
    ["Ausführungen", fmtNumber(m.executions, 0), null],
    ["Gebühren gesamt", fmtMoney(m.fees_total ?? null), null],
  ];
  return (
    <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-7">
      {items.map(([label, value, tone, hint]) => (
        <Stat key={label} label={label} value={<span className={pctTone(tone)}>{value}</span>} hint={hint} />
      ))}
    </div>
  );
}

function slimCells(m: SlimMetrics | null | undefined) {
  return (
    <>
      <td className="num px-2 py-1.5 text-right">{fmtPct(m?.total_return_pct)}</td>
      <td className="num px-2 py-1.5 text-right">{fmtPct(m?.cagr_pct)}</td>
      <td className="num px-2 py-1.5 text-right">{fmtNumber(m?.sharpe, 2)}</td>
      <td className="num px-2 py-1.5 text-right">{fmtPct(m?.max_drawdown_pct)}</td>
    </>
  );
}

const SLIM_HEAD = (
  <>
    <th className="px-2 py-1.5 text-right font-medium">Rendite</th>
    <th className="px-2 py-1.5 text-right font-medium">CAGR</th>
    <th className="px-2 py-1.5 text-right font-medium">Sharpe</th>
    <th className="px-2 py-1.5 text-right font-medium">Max. DD</th>
  </>
);

const tradeColumns: Column<Trade & { _i: number }>[] = [
  { key: "signal_date", header: "Signal (Schluss)", cell: (t) => (t.signal_date ? fmtDate(t.signal_date) : "–"), sortValue: (t) => t.signal_date ?? "" },
  { key: "date", header: "Ausführung (Eröffnung)", cell: (t) => fmtDate(t.date), sortValue: (t) => t.date },
  { key: "ticker", header: "Titel", cell: (t) => t.ticker, sortValue: (t) => t.ticker },
  { key: "side", header: "Seite", cell: (t) => <Badge tone={t.side === "buy" ? "positive" : "negative"}>{t.side === "buy" ? "Kauf" : "Verkauf"}</Badge> },
  { key: "quantity", header: "Stück", cell: (t) => fmtNumber(t.quantity, t.quantity % 1 ? 4 : 0), align: "right", sortValue: (t) => t.quantity },
  { key: "price", header: "Kurs inkl. Kosten", cell: (t) => fmtNumber(t.price, 2), align: "right", sortValue: (t) => t.price },
  { key: "fees", header: "Gebühr", cell: (t) => fmtMoney(t.fees), align: "right", hideBelow: "md" },
  { key: "reason", header: "Grund", cell: (t) => <span className="text-muted">{t.reason}</span>, hideBelow: "lg" },
];

export function BacktestResultView({ run }: { run: BacktestRun }) {
  const res = run.result;
  if (run.status === "failed") {
    return (
      <Panel title="Backtest fehlgeschlagen">
        <p className="text-sm text-down">{run.error ?? "Unbekannter Fehler"}</p>
      </Panel>
    );
  }
  if (!res) return null;
  const m = res.metrics;
  const negative = (m.total_return_pct ?? 0) < 0;
  const series = [
    { label: "Strategie", data: res.series?.equity ?? [] },
    ...(res.series?.benchmark ? [{ label: "Benchmark (Buy & Hold)", data: res.series.benchmark }] : []),
    ...(res.series?.equal_weight ? [{ label: "Gleichgewicht (Buy & Hold)", data: res.series.equal_weight }] : []),
  ];
  const v = res.validation;
  return (
    <div className="space-y-4">
      {res.warnings.length > 0 && (
        <Panel title={<span className="flex items-center gap-2"><AlertTriangle className="size-4 text-warn" aria-hidden />Warnungen</span>}>
          <ul className="space-y-1 text-sm">
            {res.warnings.map((w) => (
              <li key={w} className={w.startsWith("Negatives") || w.includes("zurück") ? "text-down" : "text-muted"}>
                {w}
              </li>
            ))}
          </ul>
        </Panel>
      )}
      <Panel
        title="Kennzahlen"
        actions={negative ? <Badge tone="negative">Negatives Ergebnis</Badge> : <Badge tone="positive">Positiv</Badge>}
      >
        <MetricGrid m={m} />
        <p className="mt-3 text-xs text-faint">
          Zeitraum {fmtDate(res.period.start)} – {fmtDate(res.period.end)} ({res.period.days} Handelstage). Signale nach
          Kerzenschluss, Ausführung frühestens zur nächsten Eröffnung.
        </p>
      </Panel>
      <Panel title="Equity vs. Benchmark">
        <LineChart series={series} xType="time" yFormat="compact" height={280} ariaLabel="Equity-Kurve" />
      </Panel>
      <Panel title="Drawdown">
        <LineChart series={[{ label: "Drawdown %", data: res.series?.drawdown ?? [] }]} xType="time" yFormat="pct" height={160} area baseline={0} ariaLabel="Drawdown" />
      </Panel>
      <Panel title="Vergleich mit Baselines">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-muted">
              <tr>
                <th className="px-2 py-1.5 text-left font-medium">Variante</th>
                {SLIM_HEAD}
              </tr>
            </thead>
            <tbody>
              <tr className="border-t border-line"><td className="px-2 py-1.5">Strategie</td>{slimCells(m as SlimMetrics)}</tr>
              <tr className="border-t border-line"><td className="px-2 py-1.5">Benchmark (Buy & Hold)</td>{slimCells(res.baselines.benchmark as SlimMetrics)}</tr>
              <tr className="border-t border-line"><td className="px-2 py-1.5">Gleichgewichtet (Buy & Hold)</td>{slimCells(res.baselines.equal_weight as SlimMetrics)}</tr>
            </tbody>
          </table>
        </div>
      </Panel>
      {v && <ValidationView v={v} />}
      <Panel title={`Trades (${res.trades?.length ?? 0})`}>
        <DataTable
          caption="Ausgeführte Trades des Backtests"
          columns={tradeColumns}
          rows={(res.trades ?? []).map((t, i) => ({ ...t, _i: i }))}
          rowKey="_i"
          dense
          empty="Keine Trades – Bedingungen wurden im Zeitraum nie erfüllt."
        />
      </Panel>
      <Panel title="Reproduzierbarkeit">
        <KeyValue
          columns={2}
          items={[
            { label: "Lauf", value: `#${run.id} · ${fmtDateTime(run.finished_at)}` },
            { label: "Konfigurations-Hash", value: <code className="text-xs">{run.config_hash.slice(0, 16)}…</code> },
            { label: "Daten-Fingerabdruck", value: <code className="text-xs">{run.data_fingerprint?.slice(0, 16) ?? "–"}…</code> },
            { label: "Engine / Indikatoren", value: `${run.engine_version} · ${res.indicator_lib ?? "–"}` },
            {
              label: "Wiederholung",
              value: res.reproduction ? (
                res.reproduction.identical ? (
                  <span className="flex items-center gap-1 text-up"><CheckCircle2 className="size-4" aria-hidden />identisch mit Lauf #{res.reproduction.run_id}</span>
                ) : (
                  <span className="text-down">Abweichung zu Lauf #{res.reproduction.run_id}</span>
                )
              ) : (
                "erster Lauf mit diesen Daten"
              ),
            },
            { label: "Ausgeschlossene Titel", value: res.excluded?.length ? res.excluded.map((e) => `${e.ticker}: ${e.reason}`).join("; ") : "keine" },
          ]}
        />
      </Panel>
      <Disclaimer kind="backtest" />
    </div>
  );
}

function ValidationView({ v }: { v: NonNullable<BacktestRun["result"]>["validation"] & object }) {
  return (
    <>
      {v.split && (
        <Panel title="Train / Validierung / Test" actions={<span className="text-xs text-muted">Gewählt: {JSON.stringify(v.split.chosen_params)}</span>}>
          <table className="w-full text-sm">
            <thead className="text-xs text-muted"><tr><th className="px-2 py-1.5 text-left font-medium">Abschnitt</th><th className="px-2 py-1.5 text-left font-medium">Zeitraum</th>{SLIM_HEAD}</tr></thead>
            <tbody>
              {(["train", "validierung", "test"] as const).map((k) => (
                <tr key={k} className="border-t border-line">
                  <td className="px-2 py-1.5 capitalize">{k}</td>
                  <td className="px-2 py-1.5 text-muted">{fmtDate(v.split!.segments[k].start)} – {fmtDate(v.split!.segments[k].end)}</td>
                  {slimCells(v.split!.segments[k].metrics)}
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      )}
      {v.walk_forward && (
        <Panel title="Walk-forward (out-of-sample)">
          <table className="w-full text-sm">
            <thead className="text-xs text-muted"><tr><th className="px-2 py-1.5 text-left font-medium">Fold</th><th className="px-2 py-1.5 text-left font-medium">Test</th><th className="px-2 py-1.5 text-left font-medium">Parameter</th>{SLIM_HEAD}</tr></thead>
            <tbody>
              {v.walk_forward.folds.map((f) => (
                <tr key={f.fold} className="border-t border-line">
                  <td className="px-2 py-1.5">{f.fold}</td>
                  <td className="px-2 py-1.5 text-muted">{fmtDate(f.test[0])} – {fmtDate(f.test[1])}</td>
                  <td className="px-2 py-1.5 text-xs text-muted">{Object.entries(f.params).map(([k, x]) => `${k}=${x}`).join(", ") || "–"}</td>
                  {slimCells(f.metrics)}
                </tr>
              ))}
              <tr className="border-t border-line-strong font-medium">
                <td className="px-2 py-1.5" colSpan={3}>Gesamt out-of-sample</td>
                {slimCells(v.walk_forward.out_of_sample)}
              </tr>
            </tbody>
          </table>
          {v.walk_forward_curve && v.walk_forward_curve.length > 1 && (
            <div className="mt-3"><LineChart series={[{ label: "Out-of-sample", data: v.walk_forward_curve }]} xType="time" yFormat="compact" height={180} /></div>
          )}
        </Panel>
      )}
      {v.sensitivity && v.sensitivity.rows.length > 1 && (
        <Panel title={`Sensitivität (${v.sensitivity.rows.length} Varianten)`}>
          <table className="w-full text-sm">
            <thead className="text-xs text-muted"><tr><th className="px-2 py-1.5 text-left font-medium">Parameter</th>{SLIM_HEAD}</tr></thead>
            <tbody>
              {v.sensitivity.rows.map((r) => (
                <tr key={JSON.stringify(r.params)} className="border-t border-line">
                  <td className="px-2 py-1.5 text-xs">{Object.entries(r.params).map(([k, x]) => `${k}=${x}`).join(", ")}</td>
                  {slimCells(r.metrics)}
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      )}
      {v.multiple_testing && (
        <Panel title="Risiko multipler Tests">
          <KeyValue
            columns={3}
            items={[
              { label: "Varianten in diesem Lauf", value: v.multiple_testing.variants_in_run },
              { label: "Frühere Läufe der Strategie", value: v.multiple_testing.prior_runs },
              { label: "Deflated Sharpe (Wahrscheinlichkeit)", value: fmtPct(v.multiple_testing.dsr != null ? v.multiple_testing.dsr * 100 : null, 1, false) },
            ]}
          />
          {v.multiple_testing.interpretation && <p className="mt-2 text-xs text-muted">{v.multiple_testing.interpretation}</p>}
        </Panel>
      )}
    </>
  );
}
