"use client";
/**
 * Wirtschaft (F-MACRO): Indikatoren mit Bezugsperiode, Veröffentlichung und Revisionen, Zinskurven,
 * Marktregime mit Wahrscheinlichkeiten, Stimmungsradar (Eigenbau) und Institutionelle.
 */
import { useMemo, useState } from "react";

import { BarChart } from "@/components/charts/BarChart";
import { Gauge } from "@/components/charts/Gauge";
import { LineChart } from "@/components/charts/LineChart";
import { Badge } from "@/components/ui/Badge";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Disclaimer } from "@/components/ui/Disclaimer";
import { Field } from "@/components/ui/Field";
import { FreshnessBadge } from "@/components/ui/FreshnessBadge";
import { Input } from "@/components/ui/Input";
import { KeyValue } from "@/components/ui/KeyValue";
import { isLicenseLocked, LicenseLocked } from "@/components/ui/Locked";
import { PageHeader } from "@/components/ui/PageHeader";
import { Panel } from "@/components/ui/Panel";
import { Empty, ErrorState, Loading } from "@/components/ui/States";
import { Tabs } from "@/components/ui/Tabs";
import { useApi } from "@/lib/api";
import { DASH, fmtCompact, fmtDate, fmtDateTime, fmtNumber, fmtPrice } from "@/lib/format";
import type {
  Institutional,
  MacroDashboard,
  MacroSeriesDetail,
  MacroSeriesSummary,
  Regime,
  Sentiment,
  YieldCurve,
} from "@/lib/types/macro";

import { fmtMacro, fmtShare, FREQ_LABEL, periodLabel, REGIME_TONE, SENTIMENT_BANDS, StatusBadge } from "./shared";

const TABS = [
  { id: "indikatoren", label: "Indikatoren" },
  { id: "zinskurven", label: "Zinskurven" },
  { id: "regime", label: "Marktregime & Stimmung" },
  { id: "institutionelle", label: "Institutionelle" },
];

export function EconomyView() {
  const [tab, setTab] = useState("indikatoren");
  const q = useApi<MacroDashboard>("/v1/macro/dashboard", { refetchInterval: 300_000 });
  return (
    <div className="space-y-4">
      <PageHeader
        title="Wirtschaft"
        subtitle="Konjunktur, Zinsen und Inflation mit Bezugsperiode, Veröffentlichung und Revisionen; Marktregime und Stimmungsradar als regelbasierte Modelle."
        meta={q.data ? <span className="text-xs text-muted">Stand {fmtDateTime(q.data.as_of)}</span> : null}
      />
      <Tabs tabs={TABS} value={tab} onChange={setTab} ariaLabel="Bereiche der Wirtschaftsseite" />
      {q.error ? <ErrorState error={q.error} retry={() => q.refetch()} /> : null}
      {q.isLoading ? <Loading rows={6} /> : null}
      {q.data && tab === "indikatoren" ? <Indicators data={q.data} /> : null}
      {q.data && tab === "zinskurven" ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <CurvePanel curve={q.data.curves.US} />
          <CurvePanel curve={q.data.curves.EA} />
        </div>
      ) : null}
      {q.data && tab === "regime" ? (
        <div className="grid gap-4 xl:grid-cols-2">
          <RegimePanel regime={q.data.regime} />
          <SentimentPanel sentiment={q.data.sentiment} />
        </div>
      ) : null}
      {tab === "institutionelle" ? <InstitutionalPanel /> : null}
    </div>
  );
}

// --------------------------------------------------------------------------- Indikatoren
function Indicators({ data }: { data: MacroDashboard }) {
  const [selected, setSelected] = useState<string | null>(null);
  const cols = useMemo<Column<MacroSeriesSummary>[]>(
    () => [
      {
        key: "name",
        header: "Indikator",
        cell: (s) => (
          <span>
            {s.name}
            {s.license !== "public" ? <span className="ml-1 text-[10px] text-faint">(Lizenzhinweis)</span> : null}
          </span>
        ),
        sortValue: (s) => s.name,
      },
      { key: "region", header: "Region", cell: (s) => s.region, sortValue: (s) => s.region, hideBelow: "sm" },
      {
        key: "value",
        header: "Wert",
        align: "right",
        cell: (s) => <span className="num">{fmtMacro(s.latest?.value, s.display_unit ?? s.unit)}</span>,
        sortValue: (s) => s.latest?.value,
      },
      {
        key: "change",
        header: "Δ Vorperiode",
        align: "right",
        hideBelow: "md",
        cell: (s) => <span className="num">{s.change === null ? DASH : fmtNumber(s.change, 2)}</span>,
        sortValue: (s) => s.change,
      },
      { key: "ref", header: "Bezugsperiode", cell: (s) => periodLabel(s.latest?.ref_date, s.frequency), sortValue: (s) => s.latest?.ref_date },
      {
        key: "pub",
        header: "Veröffentlicht",
        hideBelow: "md",
        cell: (s) =>
          s.latest?.released_at ? (
            fmtDate(s.latest.released_at)
          ) : s.latest ? (
            <span title="Ohne Veröffentlichungsdatum der Quelle: Datum der ersten Sichtung">erstm. {fmtDate(s.latest.first_seen)}</span>
          ) : (
            DASH
          ),
      },
      {
        key: "rev",
        header: "Revisionen",
        hideBelow: "lg",
        cell: (s) => (s.revisions ? <Badge tone={s.last_revised_latest ? "warning" : "neutral"}>{s.revisions}</Badge> : <span className="text-faint">0</span>),
        sortValue: (s) => s.revisions,
      },
      {
        key: "status",
        header: "Status",
        cell: (s) => (s.status === "ok" ? <FreshnessBadge freshness={s.freshness} compact /> : <StatusBadge status={s.status} />),
      },
    ],
    [],
  );
  return (
    <div className="space-y-4">
      <p className="text-xs text-muted">
        Bezugsperiode ≠ Veröffentlichung: Monatswerte erscheinen Wochen später. Revisionen überschreiben keine früheren Stände (Vintages). Ohne
        Veröffentlichungsdatum der Quelle gilt das Datum der ersten Sichtung. PMI/ifo: nur mit lizenzierter Quelle – sonst „nicht verfügbar“.
      </p>
      {data.groups.map((g) => (
        <Panel key={g.category} title={g.label}>
          <DataTable dense caption={`${g.label} – Indikatoren`} columns={cols} rows={g.series} rowKey="series_id" onRowClick={(s) => setSelected(s.series_id)} />
        </Panel>
      ))}
      {data.markets.map((m) => (
        <Panel key={m.asset_class} title={`${m.label} (Marktdaten)`}>
          {m.quotes.length ? (
            <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {m.quotes.map((qv) => (
                <li key={qv.instrument_id} className="flex items-center justify-between gap-2 text-sm">
                  <span className="truncate">{qv.name ?? qv.ticker}</span>
                  <span className="flex items-center gap-2">
                    <span className="num">{fmtPrice(qv.price, qv.currency)}</span>
                    <FreshnessBadge freshness={qv.freshness} compact />
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <Empty title="Keine Kurse" hint="Für diese Anlageklasse liegen noch keine Kurse vor." />
          )}
        </Panel>
      ))}
      {selected ? <SeriesDetail seriesId={selected} onClose={() => setSelected(null)} /> : null}
    </div>
  );
}

function SeriesDetail({ seriesId, onClose }: { seriesId: string; onClose: () => void }) {
  const [asOf, setAsOf] = useState("");
  const q = useApi<MacroSeriesDetail>(`/v1/macro/series/${seriesId}`, { query: { as_of: asOf || undefined } });
  const d = q.data;
  return (
    <Panel
      title={d ? d.name : "Indikator"}
      actions={
        <button type="button" className="text-xs text-accent hover:underline" onClick={onClose}>
          Schließen
        </button>
      }
    >
      {q.error ? <ErrorState error={q.error} retry={() => q.refetch()} /> : null}
      {q.isLoading ? <Loading rows={4} /> : null}
      {d ? (
        <div className="space-y-4">
          <KeyValue
            columns={3}
            items={[
              { label: "Quelle", value: `${d.provider.toUpperCase()} · ${d.key}` },
              { label: "Frequenz", value: FREQ_LABEL[d.frequency] ?? d.frequency },
              { label: "Einheit", value: d.display_unit ?? d.unit },
              { label: "Letzte Bezugsperiode", value: periodLabel(d.latest?.ref_date, d.frequency) },
              { label: "Datenstand (Vintage)", value: d.latest ? fmtDate(d.latest.vintage) : DASH },
              { label: "Revidierte Perioden", value: String(d.revisions) },
            ]}
          />
          <Field label="Stand per (point-in-time)" hint="Zeigt die Reihe so, wie sie an diesem Tag bekannt war.">
            <Input type="date" value={asOf} onChange={(e) => setAsOf(e.target.value)} className="max-w-xs" />
          </Field>
          {d.points.length ? (
            <LineChart
              series={[{ label: d.name, data: d.points.map((p) => ({ x: p.ref_date, y: p.value })) }]}
              height={240}
              ariaLabel={`Verlauf ${d.name}`}
            />
          ) : (
            <Empty title="Keine Daten" hint={d.last_error ? `Letzter Abruffehler: ${d.last_error}` : "Noch nicht geladen."} />
          )}
          {d.revision_history.length ? (
            <div>
              <h4 className="mb-2 text-xs font-semibold text-muted">Revisionen (alle Datenstände)</h4>
              <ul className="space-y-1 text-xs">
                {d.revision_history.map((r) => (
                  <li key={r.ref_date}>
                    <span className="font-medium">{periodLabel(r.ref_date, d.frequency)}:</span>{" "}
                    {r.vintages.map((v) => `${fmtNumber(v.value, 2)} (Stand ${fmtDate(v.vintage)})`).join(" → ")}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {d.note ? <p className="text-xs text-faint">{d.note}</p> : null}
        </div>
      ) : null}
    </Panel>
  );
}

// --------------------------------------------------------------------------- Zinskurven
const CURVE_LABEL: Record<string, string> = { aktuell: "Aktuell", vor_1_monat: "Vor 1 Monat", vor_1_jahr: "Vor 1 Jahr" };

function tenorLabel(m: number): string {
  return m < 12 ? `${m} M` : `${m / 12} J`;
}

export function CurvePanel({ curve, compact = false }: { curve: YieldCurve; compact?: boolean }) {
  const series = (Object.keys(CURVE_LABEL) as (keyof YieldCurve["curves"])[])
    .filter((k) => curve.curves[k]?.length)
    .map((k) => ({
      id: k,
      label: `${CURVE_LABEL[k]}${curve.as_of?.[k] ? ` (${fmtDate(curve.as_of[k])})` : ""}`,
      data: [...curve.curves[k]].sort((a, b) => a.tenor_months - b.tenor_months).map((p) => ({ x: tenorLabel(p.tenor_months), y: p.value })),
    }));
  return (
    <Panel title={curve.label}>
      {series.length ? (
        <div className="space-y-2">
          <LineChart series={series} xType="category" height={compact ? 180 : 260} ariaLabel={`Zinskurve ${curve.label}`} />
          <p className="text-xs text-muted">
            Spread 10J–2J: <span className="num">{curve.spread_10y_2y === null ? DASH : `${fmtNumber(curve.spread_10y_2y, 2)} Pp.`}</span>
            {curve.inverted ? (
              <Badge tone="warning" className="ml-2">
                invertiert
              </Badge>
            ) : null}
          </p>
          <p className="text-xs text-faint">Eine inverse Kurve war historisch ein Rezessionsindikator – keine Prognose.</p>
        </div>
      ) : isLicenseLocked(curve) ? (
        <LicenseLocked />
      ) : (
        <Empty title="Keine Zinsdaten" hint="Die Renditereihen wurden noch nicht geladen." />
      )}
    </Panel>
  );
}

// --------------------------------------------------------------------------- Regime / Stimmung
const DERIVED_REASON =
  "Abgeleitete Kennzahlen aus Kursdaten werden öffentlich erst angezeigt, wenn die Lizenz der Datenquelle das erlaubt.";

export function RegimePanel({ regime, compact = false }: { regime: Regime; compact?: boolean }) {
  if (isLicenseLocked(regime)) {
    const locked = <LicenseLocked reason={DERIVED_REASON} />;
    return compact ? locked : <Panel title="Marktregime">{locked}</Panel>;
  }
  const labels = regime.labels ?? {};
  const probs = regime.probabilities ?? {};
  const bars = Object.entries(probs)
    .sort((a, b) => b[1] - a[1])
    .map(([k, v]) => ({ label: labels[k] ?? k, value: v * 100, id: k }));
  const overlays = Object.entries(regime.overlays ?? {}).filter(([, v]) => v !== null) as [string, number][];
  const body = (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={REGIME_TONE[regime.regime ?? ""] ?? "neutral"}>{regime.label ?? labels[regime.regime ?? ""] ?? regime.regime}</Badge>
        {regime.uncertainty !== undefined ? (
          <span className="text-xs text-muted">
            Unsicherheit {regime.uncertainty_label} ({fmtShare(regime.uncertainty)}) · Datenabdeckung {fmtShare(regime.coverage)}
          </span>
        ) : null}
      </div>
      {bars.length ? (
        <BarChart data={bars} horizontal valueFormat={(v) => `${fmtNumber(v, 0)} %`} height={compact ? 150 : 200} ariaLabel="Regimewahrscheinlichkeiten" />
      ) : (
        <Empty title="Regime nicht bestimmbar" hint={regime.reason ?? "Zu wenige Kursdaten des Leitindex."} />
      )}
      {!compact && overlays.length ? (
        <KeyValue columns={2} items={overlays.map(([k, v]) => ({ label: labels[k] ?? k, value: fmtShare(v) }))} />
      ) : null}
      {!compact && regime.drivers?.length ? (
        <div>
          <h4 className="mb-1 text-xs font-semibold text-muted">Treiber</h4>
          <ul className="list-disc space-y-0.5 pl-5 text-xs">
            {regime.drivers.slice(0, 10).map((d, i) => (
              <li key={`${d.name}-${i}`}>
                {d.text}
                {d.source ? <span className="text-faint"> · {d.source}</span> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <p className="text-xs text-faint">{regime.note ?? "Regelbasiertes Modell, keine Prognose."}</p>
    </div>
  );
  return compact ? body : <Panel title="Marktregime">{body}</Panel>;
}

export function SentimentGauge({ sentiment, size = 200 }: { sentiment: Sentiment; size?: number }) {
  if (isLicenseLocked(sentiment)) return <LicenseLocked reason={DERIVED_REASON} />;
  return (
    <Gauge
      value={sentiment.index?.value ?? null}
      label={sentiment.index ? `${sentiment.index.label_text} · Eigenbau-Index` : "Nicht bestimmbar"}
      bands={SENTIMENT_BANDS}
      valueFormat={(v) => fmtNumber(v, 0)}
      size={size}
    />
  );
}

function SentimentPanel({ sentiment }: { sentiment: Sentiment }) {
  if (isLicenseLocked(sentiment))
    return (
      <Panel title="Stimmungsradar (Eigenbau)">
        <LicenseLocked reason={DERIVED_REASON} />
      </Panel>
    );
  const comps = Object.entries(sentiment.index?.components ?? {});
  const ra = sentiment.risk_appetite;
  const hist = sentiment.history ?? [];
  return (
    <Panel title="Stimmungsradar (Eigenbau)">
      <div className="space-y-4">
        <div className="flex flex-wrap items-start gap-6">
          <SentimentGauge sentiment={sentiment} />
          <KeyValue
            columns={1}
            items={[
              { label: "Abdeckung", value: fmtShare(sentiment.index?.coverage) },
              { label: "VIX", value: sentiment.volatility?.vix === null || sentiment.volatility?.vix === undefined ? DASH : fmtNumber(sentiment.volatility.vix, 1) },
              {
                label: "Realisierte Vola 20 T.",
                value: sentiment.volatility?.realized_vol_20d == null ? DASH : `${fmtNumber(sentiment.volatility.realized_vol_20d * 100, 1)} %`,
              },
              {
                label: "Breite (über SMA200)",
                value: sentiment.breadth?.pct_above_sma200 == null ? DASH : `${fmtNumber(sentiment.breadth.pct_above_sma200, 0)} %`,
              },
              { label: "Risikoappetit", value: ra?.state_text ?? DASH },
            ]}
          />
        </div>
        <ul className="space-y-1 text-sm">
          {comps.map(([k, c]) => (
            <li key={k} className="flex items-start justify-between gap-3">
              <span>
                {c.label}
                <span className="block text-xs text-faint">{c.text}</span>
              </span>
              {c.status === "ok" ? <span className="num">{fmtNumber(c.score, 0)}</span> : <StatusBadge status={c.status} />}
            </li>
          ))}
        </ul>
        {ra?.rotation?.length ? (
          <BarChart
            data={ra.rotation.map((r) => ({ label: `${r.ticker} (${r.group})`, value: r.ret_1m }))}
            horizontal
            diverging
            valueFormat="pctSigned"
            height={180}
            ariaLabel="Sektorrotation 1 Monat"
          />
        ) : null}
        {hist.length > 1 ? (
          <LineChart series={[{ label: "Index", data: hist.map((h) => ({ x: h.date, y: h.value })) }]} height={160} ariaLabel="Verlauf Stimmungsindex" />
        ) : null}
        <p className="text-xs text-faint">{sentiment.index?.note}</p>
      </div>
    </Panel>
  );
}

// --------------------------------------------------------------------------- Institutionelle
function InstitutionalPanel() {
  const q = useApi<Institutional>("/v1/institutional");
  if (q.error) return <ErrorState error={q.error} retry={() => q.refetch()} />;
  if (q.isLoading || !q.data) return <Loading rows={5} />;
  const d = q.data;
  return (
    <div className="space-y-4">
      <p className="rounded-md border border-warn/40 bg-warn-soft p-3 text-xs text-fg">{d.disclaimer_13f}</p>
      {d.filers.map((f) => (
        <Panel key={f.filer_cik} title={`13F: ${f.filer_name ?? f.filer_cik}`}>
          {f.top?.length ? (
            <div className="space-y-2">
              <p className="text-xs text-muted">
                Stichtag {fmtDate(f.report_period)} · gemeldet {fmtDate(f.filed_at)} · {f.positions} Positionen · Gesamtwert {fmtCompact(f.total_value_usd)} USD
              </p>
              <ul className="space-y-1 text-sm">
                {f.top.map((h) => (
                  <li key={`${h.issuer}-${h.instrument_id}`} className="flex justify-between gap-3">
                    <span className="truncate">{h.issuer}</span>
                    <span className="flex items-center gap-2">
                      <span className="num">{h.weight === null ? DASH : `${fmtNumber(h.weight, 1)} %`}</span>
                      {h.status ? <Badge tone={h.status === "neu" ? "positive" : "neutral"}>{h.status}</Badge> : null}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <Empty title="Keine 13F-Daten" hint="Noch nicht geladen oder SEC-Adapter nicht verfügbar." />
          )}
        </Panel>
      ))}
      <Panel title="Insidergeschäfte (offene Marktkäufe/-verkäufe)">
        {d.recent_insiders.length ? (
          <ul className="space-y-1 text-sm">
            {d.recent_insiders.map((i) => (
              <li key={i.id} className="flex flex-wrap justify-between gap-2">
                <span>
                  {i.symbol ?? DASH} · {i.insider_name}
                  {i.role ? <span className="text-faint"> ({i.role})</span> : null}
                </span>
                <span className="flex items-center gap-2 text-xs">
                  <Badge tone={i.code === "P" ? "positive" : "negative"}>{i.code_label ?? i.code}</Badge>
                  <span className="num">{i.value === null ? DASH : fmtCompact(i.value)}</span>
                  <span className="text-muted">{fmtDate(i.transaction_date)}</span>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <Empty title="Keine Insidergeschäfte" hint="Erfasst werden Werte aus Watchlist und Portfolio (Form 4 / Anbieter)." />
        )}
      </Panel>
      <Panel title="Nicht verfügbar">
        <ul className="space-y-1 text-xs">
          {d.unavailable.map((u) => (
            <li key={u.key}>
              <span className="font-medium">{u.label}:</span> <span className="text-muted">{u.reason}</span>
            </li>
          ))}
        </ul>
      </Panel>
      <Disclaimer kind="analyse" />
    </div>
  );
}
