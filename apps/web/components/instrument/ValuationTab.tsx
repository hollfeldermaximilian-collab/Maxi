"use client";
import { Trash2 } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/Button";
import { Change } from "@/components/ui/Change";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Disclaimer } from "@/components/ui/Disclaimer";
import { Field } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { InstrumentLink } from "@/components/ui/InstrumentLink";
import { KeyValue } from "@/components/ui/KeyValue";
import { SignInToSave, useCanSave } from "@/components/ui/Locked";
import { Panel } from "@/components/ui/Panel";
import { Empty, ErrorState, Loading } from "@/components/ui/States";
import { errorMessage, useApiMutation } from "@/lib/api";
import { DASH, fmtCompact, fmtDateTime, fmtNumber, fmtPct, fmtPrice } from "@/lib/format";
import type { DcfInputs, DcfResult, Multiples } from "@/lib/types/instrument";

import { useDcfDefaults, useDcfModels, useMultiples } from "./hooks";
import { fromPct, toPct } from "./shared";

type Draft = Record<string, string>;

function toDraft(i: DcfInputs): Draft {
  const g = Array.isArray(i.growth) ? i.growth : [i.growth];
  return {
    years: String(i.years),
    growth: g.map((x) => toPct(x)).join("; "),
    base_revenue: i.base_revenue != null ? String(Math.round(i.base_revenue)) : "",
    fcf_margin: toPct(i.fcf_margin),
    margin_target: toPct(i.margin_target),
    base_fcf: i.base_fcf != null ? String(Math.round(i.base_fcf)) : "",
    wacc: toPct(i.wacc),
    terminal_growth: toPct(i.terminal_growth),
    net_debt: String(Math.round(i.net_debt ?? 0)),
    adjustments: String(i.adjustments?.reduce((a, b) => a + b.amount, 0) ?? 0),
    shares_diluted: i.shares_diluted != null ? String(i.shares_diluted) : "",
    fx_rate: i.fx_rate != null ? String(i.fx_rate) : "",
  };
}

function fromDraft(d: Draft, base: DcfInputs, instrumentId: number): DcfInputs {
  const num = (s: string) => (s.trim() === "" ? null : Number(s.replace(/\./g, "").replace(",", ".")));
  const growth = d.growth.split(/[;\s]+/).filter(Boolean).map((x) => fromPct(x) ?? 0);
  const margin = fromPct(d.fcf_margin);
  const adj = num(d.adjustments) ?? 0;
  return {
    ...base,
    instrument_id: instrumentId,
    years: Number(d.years) || 5,
    growth: growth.length > 1 ? growth : (growth[0] ?? 0),
    base_revenue: margin != null ? num(d.base_revenue) : null,
    fcf_margin: margin,
    margin_target: fromPct(d.margin_target),
    base_fcf: num(d.base_fcf),
    wacc: fromPct(d.wacc) ?? base.wacc,
    terminal_growth: fromPct(d.terminal_growth) ?? base.terminal_growth,
    net_debt: num(d.net_debt) ?? 0,
    adjustments: adj ? [{ label: "Anpassungen", amount: adj }] : [],
    shares_diluted: num(d.shares_diluted) ?? base.shares_diluted,
    fx_rate: num(d.fx_rate),
  };
}

const FIELDS: { key: string; label: string; hint?: string }[] = [
  { key: "years", label: "Prognosejahre" },
  { key: "growth", label: "Wachstum p. a. in %", hint: "Ein Wert oder je Jahr mit ; getrennt" },
  { key: "base_revenue", label: "Basisumsatz", hint: "Berichtswährung" },
  { key: "fcf_margin", label: "FCF-Marge in %" },
  { key: "margin_target", label: "Ziel-FCF-Marge in %", hint: "Linearer Übergang bis zum letzten Jahr" },
  { key: "base_fcf", label: "Basis-FCF", hint: "Nur ohne Marge verwendet" },
  { key: "wacc", label: "WACC in %" },
  { key: "terminal_growth", label: "Ewiges Wachstum g in %", hint: "Muss kleiner als WACC sein" },
  { key: "net_debt", label: "Nettoverschuldung", hint: "Negativ = Nettoliquidität" },
  { key: "adjustments", label: "Weitere Anpassungen", hint: "± z. B. Beteiligungen, Minderheiten" },
  { key: "shares_diluted", label: "Verwässerte Aktien" },
  { key: "fx_rate", label: "Devisenkurs Bericht→Kurs" },
];

export function ValuationTab({ instrumentId }: { instrumentId: number }) {
  const defaults = useDcfDefaults(instrumentId);
  const multiples = useMultiples(instrumentId);
  const { canSave } = useCanSave();
  const models = useDcfModels(instrumentId, canSave);
  const run = useApiMutation<DcfInputs, DcfResult>("POST", "/v1/analytics/dcf");
  const save = useApiMutation<{ instrument_id: number; name: string; inputs: DcfInputs }, unknown>("POST", "/v1/analytics/dcf/models", { invalidate: ["/v1/analytics/dcf/models"] });
  const del = useApiMutation<number, unknown>("DELETE", (id) => `/v1/analytics/dcf/models/${id}`, { invalidate: ["/v1/analytics/dcf/models"] });
  const [edited, setDraft] = useState<Draft | null>(null);
  const [name, setName] = useState("");
  const base = defaults.data?.defaults.inputs;
  const draft: Draft | null = edited ?? (base ? toDraft(base) : null);

  if (defaults.isLoading) return <Loading rows={8} />;
  if (defaults.error) return <ErrorState error={defaults.error} retry={() => defaults.refetch()} />;
  const dd = defaults.data?.defaults;
  const result: DcfResult | undefined = run.data ?? defaults.data?.result;

  return (
    <div className="space-y-6">
      {!dd?.available || !base || !draft ? (
        <Empty title="DCF nicht berechenbar" hint={dd?.reason ?? "Es fehlen Fundamentaldaten (Umsatz/Free Cashflow, Aktienzahl)."} />
      ) : (
        <>
          <Panel title="DCF-Annahmen (editierbar)">
            {dd.note ? <p className="mb-2 text-sm text-warn">{dd.note}</p> : null}
            <form
              className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
              onSubmit={(e) => {
                e.preventDefault();
                run.mutate(fromDraft(draft, base, instrumentId));
              }}
            >
              {FIELDS.map((f) => (
                <Field key={f.key} label={f.label} hint={f.hint} htmlFor={`dcf-${f.key}`}>
                  <Input id={`dcf-${f.key}`} inputMode="decimal" value={draft[f.key] ?? ""} onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })} />
                </Field>
              ))}
              <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-4">
                <Button type="submit" loading={run.isPending}>Berechnen</Button>
                <Button type="button" variant="ghost" onClick={() => { setDraft(toDraft(base)); run.reset(); }}>Standardannahmen</Button>
              </div>
            </form>
            {run.error ? <p className="mt-2 text-sm text-down">{errorMessage(run.error)}</p> : null}
            <details className="mt-3 text-sm">
              <summary className="cursor-pointer text-muted">Herleitung der Standardannahmen</summary>
              <ul className="mt-2 space-y-1 text-muted">
                {dd.derivation?.map((x) => (
                  <li key={x.name}>
                    <span className="text-fg">{x.name}:</span> {x.name === "Beta" ? fmtNumber(x.value, 2) : fmtPct(x.value * 100, 2, false)} – {x.explanation}
                  </li>
                ))}
                {dd.missing?.length ? <li className="text-warn">Fehlend: {dd.missing.join(", ")}</li> : null}
              </ul>
            </details>
          </Panel>
          {result ? <DcfResultView r={result} /> : null}
          <Panel title="Modell speichern">
            {!canSave ? <SignInToSave /> : null}
            <form
              hidden={!canSave}
              className="flex flex-wrap items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (name.trim()) save.mutate({ instrument_id: instrumentId, name: name.trim(), inputs: fromDraft(draft, base, instrumentId) }, { onSuccess: () => setName("") });
              }}
            >
              <Field label="Name" htmlFor="dcf-name" className="w-64">
                <Input id="dcf-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="z. B. Basisfall" />
              </Field>
              <Button type="submit" variant="secondary" loading={save.isPending} disabled={!name.trim()}>Speichern</Button>
            </form>
            {save.error ? <p className="mt-2 text-sm text-down">{errorMessage(save.error)}</p> : null}
            {models.data?.items.length ? (
              <ul className="mt-3 divide-y divide-line text-sm">
                {models.data.items.map((m) => (
                  <li key={m.id} className="flex flex-wrap items-center gap-3 py-2">
                    <button type="button" className="font-medium hover:underline" onClick={() => { setDraft(toDraft(m.inputs)); run.mutate({ ...m.inputs, instrument_id: instrumentId }); }}>
                      {m.name}
                    </button>
                    <span className="text-muted">{fmtPrice(m.result.per_share_price_ccy ?? m.result.per_share, m.result.price_currency ?? m.result.currency)} je Aktie</span>
                    <span className="text-faint">{fmtDateTime(m.created_at)}</span>
                    <Button size="sm" variant="ghost" className="ml-auto" aria-label={`Modell ${m.name} löschen`} onClick={() => del.mutate(m.id)}>
                      <Trash2 className="size-4" aria-hidden />
                    </Button>
                  </li>
                ))}
              </ul>
            ) : null}
          </Panel>
        </>
      )}
      <MultiplesView m={multiples.data} loading={multiples.isLoading} error={multiples.error} retry={() => multiples.refetch()} />
      <Disclaimer kind="prognose" />
    </div>
  );
}

function DcfResultView({ r }: { r: DcfResult }) {
  const ccy = r.price_currency ?? r.currency;
  const fair = r.per_share_price_ccy ?? r.per_share;
  const cols: Column<DcfResult["projection"][number]>[] = [
    { key: "year", header: "Jahr", cell: (p) => p.year },
    { key: "revenue", header: "Umsatz", align: "right", cell: (p) => fmtCompact(p.revenue) },
    { key: "growth", header: "Wachstum", align: "right", cell: (p) => fmtPct(p.growth * 100, 1) },
    { key: "fcf_margin", header: "FCF-Marge", align: "right", hideBelow: "sm", cell: (p) => (p.fcf_margin != null ? fmtPct(p.fcf_margin * 100, 1, false) : DASH) },
    { key: "fcf", header: "FCF", align: "right", cell: (p) => fmtCompact(p.fcf) },
    { key: "df", header: "Abzinsung", align: "right", hideBelow: "md", cell: (p) => fmtNumber(p.discount_factor, 3) },
    { key: "pv", header: "Barwert", align: "right", cell: (p) => fmtCompact(p.pv) },
  ];
  const center = Math.floor(r.sensitivity.wacc.length / 2);
  return (
    <>
      <Panel title="Ergebnis">
        <KeyValue
          columns={3}
          items={[
            { label: "Fairer Wert je Aktie", value: <span className="text-lg font-semibold tabular-nums">{fmtPrice(fair, ccy)}</span>, hint: r.price != null ? `Kurs ${fmtPrice(r.price, ccy)}` : undefined },
            { label: "Abstand zum Kurs", value: <Change value={r.upside_pct} /> },
            { label: "Unternehmenswert (EV)", value: `${fmtCompact(r.enterprise_value)} ${r.currency ?? ""}` },
            { label: "Barwert FCF", value: fmtCompact(r.pv_fcf_sum) },
            { label: "Barwert Endwert", value: fmtCompact(r.terminal.pv), hint: `${fmtNumber(r.terminal.share_of_ev_pct, 0)} % des EV` },
            { label: "Eigenkapitalwert", value: fmtCompact(r.equity_value), hint: `− Nettoverschuldung ${fmtCompact(r.net_debt)} ± Anpassungen ${fmtCompact(r.adjustments_total)}` },
          ]}
        />
        {r.warnings.length ? (
          <ul className="mt-3 space-y-1 text-sm text-warn">
            {r.warnings.map((w, i) => <li key={i}>{w}</li>)}
          </ul>
        ) : null}
        <p className="mt-2 text-xs text-faint">{r.formula}</p>
      </Panel>
      <Panel title="Prognose">
        <DataTable caption="DCF-Prognose" columns={cols} rows={r.projection} rowKey="year" dense />
      </Panel>
      <Panel title={`Sensitivität: Wert je Aktie (${r.sensitivity.unit ?? ""}) nach WACC × g`}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm tabular-nums">
            <caption className="sr-only">Sensitivitätsmatrix</caption>
            <thead>
              <tr className="border-b border-line text-muted">
                <th scope="col" className="px-2 py-1 text-left font-normal">WACC \ g</th>
                {r.sensitivity.terminal_growth.map((g) => <th key={g} scope="col" className="px-2 py-1 text-right font-normal">{fmtPct(g * 100, 1, false)}</th>)}
              </tr>
            </thead>
            <tbody>
              {r.sensitivity.values.map((row, i) => (
                <tr key={i} className="border-b border-line/60">
                  <th scope="row" className="px-2 py-1 text-left font-normal text-muted">{fmtPct(r.sensitivity.wacc[i] * 100, 1, false)}</th>
                  {row.map((v, j) => {
                    const tone = v == null || r.price == null ? "" : v >= r.price ? "text-up" : "text-down";
                    return (
                      <td key={j} className={`px-2 py-1 text-right ${tone} ${i === center && j === center ? "font-semibold underline" : ""}`}>
                        {v == null ? <span title="WACC ≤ g: Endwert nicht definiert" className="text-faint">n. d.</span> : fmtNumber(v, 2)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
      {r.comparison?.length ? (
        <Panel title="Vergleich der Verfahren (deterministisch)">
          <ul className="list-disc space-y-1 pl-5 text-sm text-muted">{r.comparison.map((c, i) => <li key={i}>{c}</li>)}</ul>
        </Panel>
      ) : null}
    </>
  );
}

function MultiplesView({ m, loading, error, retry }: { m?: Multiples; loading: boolean; error: unknown; retry: () => void }) {
  if (loading) return <Loading rows={4} />;
  if (error) return <ErrorState error={error} retry={retry} />;
  if (!m || !m.available) return null;
  const names: Record<string, string> = { peer_pe: "Peer-KGV", historical_pe: "Historisches KGV", peer_ev_ebitda: "Peer-EV/EBITDA", peer_ps: "Peer-KUV" };
  type PeerRow = Multiples["peers"]["rows"][number];
  const cols: Column<PeerRow>[] = [
    { key: "ticker", header: "Vergleichswert", cell: (p) => <InstrumentLink id={p.instrument_id} ticker={p.ticker} name={p.name} /> },
    { key: "pe", header: "KGV", align: "right", cell: (p) => fmtNumber(p.pe, 1), sortValue: (p) => p.pe },
    { key: "ev_ebitda", header: "EV/EBITDA", align: "right", cell: (p) => fmtNumber(p.ev_ebitda, 1), sortValue: (p) => p.ev_ebitda },
    { key: "ps", header: "KUV", align: "right", cell: (p) => fmtNumber(p.ps, 1), sortValue: (p) => p.ps },
    { key: "pb", header: "KBV", align: "right", hideBelow: "sm", cell: (p) => fmtNumber(p.pb, 1), sortValue: (p) => p.pb },
  ];
  return (
    <>
      <Panel title="Multiplikatoren">
        <KeyValue
          columns={3}
          items={[
            { label: "KGV aktuell", value: fmtNumber(m.current.pe, 1), hint: m.current_notes.pe },
            { label: "KGV-Median historisch", value: fmtNumber(m.historical.median_pe, 1), hint: `${m.historical.series.length} Geschäftsjahre` },
            { label: `KGV-Median Peers (${m.peers.count})`, value: fmtNumber(m.peers.median.pe, 1), hint: m.peers.basis },
            { label: "EV/EBITDA aktuell / Peers", value: `${fmtNumber(m.current.ev_ebitda, 1)} / ${fmtNumber(m.peers.median.ev_ebitda, 1)}` },
            { label: "KUV aktuell / Peers", value: `${fmtNumber(m.current.ps, 1)} / ${fmtNumber(m.peers.median.ps, 1)}` },
            { label: "KBV aktuell / Peers", value: `${fmtNumber(m.current.pb, 1)} / ${fmtNumber(m.peers.median.pb, 1)}` },
            ...Object.entries(m.implied_per_share).map(([k, v]) => ({ label: `Wert lt. ${names[k] ?? k}`, value: fmtPrice(v, m.currency) })),
          ]}
        />
        <p className="mt-2 text-xs text-faint">{m.historical.note}</p>
        {m.comparison?.length ? <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-muted">{m.comparison.map((c, i) => <li key={i}>{c}</li>)}</ul> : null}
      </Panel>
      {m.peers.rows.length ? (
        <Panel title={`Vergleichsgruppe (${m.peers.basis})`}>
          <DataTable caption="Vergleichsgruppe" columns={cols} rows={m.peers.rows} rowKey="instrument_id" dense />
        </Panel>
      ) : null}
    </>
  );
}
