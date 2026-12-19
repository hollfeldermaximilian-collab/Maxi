"use client";
import { useState } from "react";

import { Button } from "@/components/ui/Button";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Field } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { KeyValue } from "@/components/ui/KeyValue";
import { Panel } from "@/components/ui/Panel";
import { Segmented } from "@/components/ui/Segmented";
import { Empty, ErrorState, Loading } from "@/components/ui/States";
import { fmtDateTime, fmtNumber, fmtPct, fmtPrice } from "@/lib/format";
import type { SignalRow, TechnicalSignal, Timeframe } from "@/lib/types/instrument";

import { useSignals, useTechnicals } from "./hooks";
import { Direction, EntryBadge, SignalStatusBadge } from "./shared";

const TIMEFRAMES: { value: Timeframe; label: string }[] = [
  { value: "1m", label: "1m" },
  { value: "5m", label: "5m" },
  { value: "15m", label: "15m" },
  { value: "1h", label: "1h" },
  { value: "4h", label: "4h" },
  { value: "1d", label: "1T" },
  { value: "1w", label: "1W" },
  { value: "1mo", label: "1M" },
];

const PARAM_FIELDS: { key: string; label: string }[] = [
  { key: "rsi_period", label: "RSI-Periode" },
  { key: "rsi_oversold", label: "RSI überverkauft" },
  { key: "rsi_overbought", label: "RSI überkauft" },
  { key: "macd_fast", label: "MACD schnell" },
  { key: "macd_slow", label: "MACD langsam" },
  { key: "macd_signal", label: "MACD Signal" },
  { key: "bb_period", label: "Bollinger-Periode" },
  { key: "bb_k", label: "Bollinger-Faktor" },
  { key: "atr_period", label: "ATR-Periode" },
  { key: "momentum_period", label: "Momentum-Periode" },
  { key: "swing_k", label: "Swing-Fenster" },
];

export function TechnicalTab({ instrumentId, currency }: { instrumentId: number; currency: string | null }) {
  const [tf, setTf] = useState<Timeframe>("1d");
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [params, setParams] = useState<Record<string, string>>({});
  const tech = useTechnicals(instrumentId, tf, params, undefined, false);
  const stored = useSignals(instrumentId, tf);
  const snap = tech.data?.snapshot;
  const v = snap?.latest;

  const sigCols: Column<TechnicalSignal | SignalRow>[] = [
    { key: "bar_ts", header: "Kerze", cell: (r) => <span className="tabular-nums">{fmtDateTime(r.bar_ts)}</span>, sortValue: (r) => r.bar_ts },
    { key: "label", header: "Signal", cell: (r) => r.label },
    { key: "direction", header: "Richtung", cell: (r) => <Direction d={r.direction} /> },
    { key: "strength", header: "Stärke", align: "right", hideBelow: "sm", cell: (r) => fmtNumber(r.strength * 100, 0), sortValue: (r) => r.strength },
    { key: "status", header: "Status", cell: (r) => <SignalStatusBadge status={r.status} /> },
    { key: "explanation", header: "Begründung", hideBelow: "md", cell: (r) => <span className="text-muted">{r.explanation}</span> },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <Segmented options={TIMEFRAMES} value={tf} onChange={setTf} ariaLabel="Zeiteinheit" size="sm" />
        {snap?.note ? <span className="text-xs text-faint">{snap.note}</span> : null}
      </div>
      {tech.isLoading ? (
        <Loading rows={6} />
      ) : tech.error ? (
        <ErrorState error={tech.error} retry={() => tech.refetch()} />
      ) : !snap?.available ? (
        <Empty title="Keine technische Auswertung" hint={snap?.reason ?? "Für diese Zeiteinheit liegen keine Kerzen vor."} />
      ) : (
        <>
          <Panel title="Einstiegsstatus (regelbasiert)" actions={snap.entry ? <EntryBadge status={snap.entry.status} label={snap.entry.label} /> : null}>
            <ul className="list-disc space-y-1 pl-5 text-sm text-muted">
              {snap.entry?.reasons.map((r, i) => <li key={i}>{r}</li>)}
            </ul>
            <p className="mt-2 text-xs text-faint">
              Ausgewertet auf der letzten abgeschlossenen Kerze ({fmtDateTime(snap.as_of)}). {snap.disclaimer}
            </p>
          </Panel>
          <Panel title="Indikatoren">
            <KeyValue
              columns={3}
              items={[
                { label: "Trend", value: snap.trend?.label ?? "–" },
                { label: `RSI (${snap.params.rsi_period})`, value: fmtNumber(v?.rsi, 1), hint: snap.warmed_up?.rsi ? undefined : "Aufwärmphase" },
                { label: "MACD / Signal", value: `${fmtNumber(v?.macd, 3)} / ${fmtNumber(v?.macd_signal, 3)}`, hint: `Histogramm ${fmtNumber(v?.macd_hist, 3)}` },
                { label: "Bollinger oben/unten", value: `${fmtPrice(v?.bb_upper, currency)} / ${fmtPrice(v?.bb_lower, currency)}`, hint: `%B ${fmtNumber(v?.bb_pct_b, 2)}` },
                { label: `ATR (${snap.params.atr_period})`, value: fmtPrice(v?.atr, currency), hint: v?.atr_pct != null ? `${fmtPct(v.atr_pct, 2, false)} vom Kurs` : undefined },
                { label: `Momentum (${snap.params.momentum_period})`, value: fmtPct(v?.momentum, 2) },
                { label: "SMA 50 / 200", value: `${fmtPrice(v?.sma50 as number | null, currency)} / ${fmtPrice(v?.sma200 as number | null, currency)}`, hint: snap.warmed_up?.sma200 ? undefined : "SMA 200 noch nicht verfügbar" },
                ...(v?.vwap != null ? [{ label: "VWAP (Sitzung)", value: fmtPrice(v.vwap, currency) }] : []),
                { label: "Kerzen", value: `${snap.bars ?? 0}${snap.last_bar_complete ? "" : " (letzte läuft noch)"}` },
              ]}
            />
          </Panel>
          <div className="grid gap-6 lg:grid-cols-2">
            <Panel title="Unterstützung & Widerstand">
              <KeyValue
                columns={1}
                items={[
                  ...(snap.levels?.resistance ?? []).slice(0, 3).map((l) => ({ label: "Widerstand", value: fmtPrice(l.price, currency), hint: `${l.touches}× berührt, zuletzt ${fmtDateTime(l.last_touch)}` })),
                  ...(snap.levels?.support ?? []).slice(0, 3).map((l) => ({ label: "Unterstützung", value: fmtPrice(l.price, currency), hint: `${l.touches}× berührt, zuletzt ${fmtDateTime(l.last_touch)}` })),
                ]}
              />
              {snap.trendlines?.length ? (
                <ul className="mt-3 space-y-1 text-sm text-muted">
                  {snap.trendlines.map((t, i) => (
                    <li key={i}>
                      {t.label}: aktuell {fmtPrice(t.value_now, currency)} ({t.touches} Berührungen)
                    </li>
                  ))}
                </ul>
              ) : null}
            </Panel>
            <Panel title="Fibonacci (letzter Swing)">
              {snap.fibonacci ? (
                <>
                  <p className="mb-2 text-xs text-faint">
                    Swing {fmtPrice(snap.fibonacci.swing_low.price, currency)} → {fmtPrice(snap.fibonacci.swing_high.price, currency)} ({snap.fibonacci.direction === "aufwaerts" ? "aufwärts" : "abwärts"})
                  </p>
                  <KeyValue columns={2} items={snap.fibonacci.levels.map((l) => ({ label: l.label, value: fmtPrice(l.price, currency) }))} />
                </>
              ) : (
                <p className="text-sm text-muted">Kein ausreichender Swing im Rückblickfenster.</p>
              )}
            </Panel>
          </div>
          <Panel title="Volumenprofil">
            {snap.volume_profile?.available ? (
              <div className="space-y-1">
                <p className="text-sm text-muted">
                  Point of Control {fmtPrice(snap.volume_profile.poc, currency)} · Value Area {fmtPrice(snap.volume_profile.value_area_low, currency)} – {fmtPrice(snap.volume_profile.value_area_high, currency)}
                </p>
                <VolumeBars bins={snap.volume_profile.bins ?? []} />
              </div>
            ) : (
              <p className="text-sm text-muted">Nicht verfügbar: {snap.volume_profile?.reason}</p>
            )}
          </Panel>
          <Panel title="Aktuelle Signale und Muster-Kandidaten">
            <DataTable caption="Aktuelle Signale" columns={sigCols} rows={snap.signals ?? []} rowKey={(r) => `${r.kind}-${r.bar_ts}`} dense empty={<Empty title="Keine Signale in den letzten Kerzen" />} />
            <p className="mt-2 text-xs text-faint">Muster sind heuristische Kandidaten und gelten erst nach Bruch der Nackenlinie auf Schlusskursbasis als bestätigt.</p>
          </Panel>
        </>
      )}
      <Panel title="Gespeicherte Signale (Verlauf)">
        {stored.error ? (
          <ErrorState error={stored.error} retry={() => stored.refetch()} />
        ) : (
          <DataTable caption="Signalverlauf" columns={sigCols} rows={stored.data?.items ?? []} rowKey={(r) => (r as SignalRow).id} dense loading={stored.isLoading} empty={<Empty title="Noch keine gespeicherten Signale" hint="Signale werden nach Handelsschluss und während der Handelszeit regelmäßig berechnet." />} />
        )}
      </Panel>
      <Panel title="Parameter (editierbar)">
        <form
          className="grid gap-3 sm:grid-cols-3 lg:grid-cols-4"
          onSubmit={(e) => {
            e.preventDefault();
            setParams(Object.fromEntries(Object.entries(draft).filter(([, val]) => val.trim() !== "")));
          }}
        >
          {PARAM_FIELDS.map((f) => (
            <Field key={f.key} label={f.label} htmlFor={`p-${f.key}`}>
              <Input id={`p-${f.key}`} inputMode="decimal" placeholder={String(tech.data?.defaults?.[f.key] ?? "")} value={draft[f.key] ?? ""} onChange={(e) => setDraft((d) => ({ ...d, [f.key]: e.target.value }))} />
            </Field>
          ))}
          <div className="flex items-end gap-2">
            <Button type="submit" size="sm">Anwenden</Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => { setDraft({}); setParams({}); }}>Standard</Button>
          </div>
        </form>
        {tech.error && Object.keys(params).length ? <p className="mt-2 text-sm text-down">Ungültige Parameter – bitte prüfen.</p> : null}
      </Panel>
    </div>
  );
}

function VolumeBars({ bins }: { bins: { low: number; high: number; volume: number }[] }) {
  const max = Math.max(1, ...bins.map((b) => b.volume));
  return (
    <div className="space-y-px" aria-label="Volumenprofil" role="img">
      {[...bins].reverse().map((b, i) => (
        <div key={i} className="flex items-center gap-2 text-[11px] text-faint">
          <span className="w-20 shrink-0 text-right tabular-nums">{fmtNumber(b.low, 2)}</span>
          <div className="h-2 bg-accent/60" style={{ width: `${(b.volume / max) * 100}%` }} />
        </div>
      ))}
    </div>
  );
}
