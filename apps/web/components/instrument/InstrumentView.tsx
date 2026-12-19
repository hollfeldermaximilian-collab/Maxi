"use client";
import Link from "next/link";
import { useMemo, useState } from "react";

import { InstrumentAnalyses } from "@/components/ai/InstrumentAnalyses";
import { InstrumentActions } from "@/components/alerts/InstrumentActions";
import { InstrumentProvenance } from "@/components/data/InstrumentProvenance";
import { InstrumentEvents } from "@/components/macro/InstrumentEvents";
import { InstrumentNews } from "@/components/news/InstrumentNews";
import { SourceCheck } from "@/components/news/SourceCheck";
import { InstrumentPosition } from "@/components/portfolio/InstrumentPosition";
import { InstrumentIdeas } from "@/components/ranking/InstrumentIdeas";
import { InstrumentScore } from "@/components/ranking/InstrumentScore";
import { Badge } from "@/components/ui/Badge";
import { Change } from "@/components/ui/Change";
import { Disclaimer } from "@/components/ui/Disclaimer";
import { FreshnessBadge } from "@/components/ui/FreshnessBadge";
import { KeyValue } from "@/components/ui/KeyValue";
import { LivePrice } from "@/components/ui/LivePrice";
import { PageHeader } from "@/components/ui/PageHeader";
import { Panel } from "@/components/ui/Panel";
import { Empty, ErrorState, Loading } from "@/components/ui/States";
import { Tabs } from "@/components/ui/Tabs";
import { fmtCompact, fmtDate, fmtDateTime, fmtNumber, fmtPrice } from "@/lib/format";
import { useViewer } from "@/lib/session";
import { isRestricted } from "@/lib/live";
import { useLiveQuote } from "@/lib/stream";
import { mergeQuote } from "@/lib/stream-core";
import type { QuoteView } from "@/lib/types/core";
import type { InstrumentDetail } from "@/lib/types/instrument";

import { FundamentalTab } from "./FundamentalTab";
import { useInstrument } from "./hooks";
import { InstrumentChart } from "./InstrumentChart";
import { ASSET_LABELS } from "./shared";
import { TechnicalTab } from "./TechnicalTab";
import { ValuationTab } from "./ValuationTab";
import { providerName, qualityFlagLabels } from "@/lib/providers";

const STATE_LABELS: Record<string, string> = {
  open: "Börse geöffnet",
  closed: "Börse geschlossen",
  break: "Mittagspause",
  holiday: "Feiertag",
  weekend: "Wochenende",
  always: "24/7-Handel",
  unknown: "Handelszeiten unbekannt",
};

/** REST-Kurs und Live-Kurs zusammenführen: der neuere (Sequenz/Kurszeit) gewinnt. */
function useQuote(rest: QuoteView | null | undefined, id: number): QuoteView | null {
  const live = useLiveQuote(Number.isFinite(id) ? id : null);
  return useMemo(() => {
    if (!rest) return live ?? null;
    if (!live) return rest;
    return mergeQuote({ [id]: rest }, live)[id] ?? rest;
  }, [rest, live, id]);
}

export function InstrumentView({ id }: { id: number }) {
  const q = useInstrument(id);
  const [tab, setTab] = useState("ueberblick");
  const quote = useQuote(q.data?.quote, id);
  if (!Number.isFinite(id)) return <Empty title="Ungültige Instrument-ID" />;
  if (q.isLoading) return <Loading rows={10} label="Instrument wird geladen …" />;
  if (q.error) {
    return q.error.status === 404 ? (
      <Empty
        title="Instrument nicht gefunden"
        action={
          <Link href="/aktien" className="underline">
            Zur Aktienliste
          </Link>
        }
      />
    ) : (
      <ErrorState error={q.error} retry={() => q.refetch()} />
    );
  }
  const d = q.data;
  if (!d) return null;
  const isStock = d.asset_class === "stock";
  const tabs = [
    { id: "ueberblick", label: "Überblick" },
    { id: "technik", label: "Technik" },
    ...(isStock
      ? [
          { id: "fundamental", label: "Fundamental" },
          { id: "bewertung", label: "Bewertung" },
        ]
      : []),
    { id: "profil", label: "Profil" },
  ];
  const ccy = quote?.currency ?? d.currency;
  return (
    <div className="space-y-6">
      <PageHeader
        title={d.name}
        subtitle={[d.ticker, d.isin, ASSET_LABELS[d.asset_class] ?? d.asset_class, d.venue?.name ?? d.mic, d.sector]
          .filter(Boolean)
          .join(" · ")}
        meta={
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <LivePrice value={quote?.price} currency={ccy} className="text-2xl font-semibold" />
            <Change value={quote?.change} kind="abs" />
            <Change value={quote?.change_pct} />
            <FreshnessBadge freshness={quote?.freshness} />
            {isRestricted(quote) && quote?.freshness?.hint ? <span className="text-xs text-muted">{quote.freshness.hint}</span> : null}
            <Badge tone={d.market_state.is_open ? "positive" : "neutral"}>
              {STATE_LABELS[d.market_state.state] ?? d.market_state.state}
            </Badge>
            {d.memberships.map((m) => (
              <Badge key={m}>{m}</Badge>
            ))}
          </div>
        }
        actions={<InstrumentActions instrumentId={d.id} />}
      />
      <InstrumentChart instrumentId={d.id} ticker={d.ticker} currency={ccy} live={quote} />
      <Tabs tabs={tabs} value={tab} onChange={setTab} ariaLabel="Analysebereiche" />
      {tab === "ueberblick" ? <Overview d={d} q={quote} /> : null}
      {tab === "technik" ? <TechnicalTab instrumentId={d.id} currency={ccy} /> : null}
      {tab === "fundamental" && isStock ? <FundamentalTab instrumentId={d.id} /> : null}
      {tab === "bewertung" && isStock ? <ValuationTab instrumentId={d.id} /> : null}
      {tab === "profil" ? <ProfileTab d={d} /> : null}
      <Disclaimer />
    </div>
  );
}

function Overview({ d, q }: { d: InstrumentDetail; q: QuoteView | null }) {
  // Score, Ideen und KI-Analysen nur für Eigentümer/Admin; Position nur mit Konto (docs/KONTEN.md)
  const viewer = useViewer();
  const owner = viewer === "owner";
  const ccy = q?.currency ?? d.currency;
  const flagLabels = qualityFlagLabels(q?.quality_flags);
  return (
    <div className="space-y-6">
      <Panel title="Kursdaten">
        <KeyValue
          columns={3}
          items={[
            {
              label: "Referenzschluss",
              value: fmtPrice(q?.reference_close, ccy),
              hint: q?.reference_date ? `vom ${fmtDate(q.reference_date)}` : undefined,
            },
            { label: "Eröffnung", value: fmtPrice(q?.open, ccy) },
            { label: "Tageshoch / -tief", value: `${fmtPrice(q?.day_high, ccy)} / ${fmtPrice(q?.day_low, ccy)}` },
            { label: "52-Wochen-Hoch / -Tief", value: `${fmtPrice(q?.high_52w, ccy)} / ${fmtPrice(q?.low_52w, ccy)}` },
            { label: "Volumen (Ø 20 T.)", value: `${fmtCompact(q?.volume)} (${fmtCompact(q?.avg_volume_20d)})` },
            {
              label: "Marktkapitalisierung",
              value: q?.market_cap != null ? `${fmtCompact(q.market_cap)} ${ccy ?? ""}` : "–",
              hint:
                q?.market_cap != null
                  ? "Berechnet: Kurs × Aktienanzahl aus den letzten Geschäftszahlen"
                  : d.asset_class === "stock"
                    ? "Noch keine Aktienanzahl vorhanden (kommt mit den Geschäftszahlen) oder Wert nicht plausibel"
                    : undefined,
            },
            { label: "Geld / Brief", value: `${fmtPrice(q?.bid, ccy)} / ${fmtPrice(q?.ask, ccy)}` },
            {
              label: "Handelszeiten",
              value: d.venue
                ? `${d.venue.open_time}–${d.venue.close_time} (${d.venue.timezone})`
                : d.market_state.state === "always"
                  ? "rund um die Uhr"
                  : "–",
            },
            {
              label: "Nächste Öffnung",
              value: d.market_state.is_open
                ? `Schluss ${fmtDateTime(d.market_state.next_close_utc)}`
                : fmtDateTime(d.market_state.next_open_utc),
            },
          ]}
        />
        {flagLabels.length ? <p className="mt-2 text-xs text-warn">Datenhinweise: {flagLabels.join(", ")}</p> : null}
      </Panel>
      {owner || viewer === "user" ? (
        <div className="grid gap-6 lg:grid-cols-2">
          {owner ? <InstrumentScore instrumentId={d.id} /> : null}
          <InstrumentPosition instrumentId={d.id} />
        </div>
      ) : null}
      {owner ? <InstrumentIdeas instrumentId={d.id} /> : null}
      {owner ? <InstrumentAnalyses instrumentId={d.id} /> : null}
      <SourceCheck instrumentId={d.id} />
      <div className="grid gap-6 lg:grid-cols-2">
        <InstrumentNews instrumentId={d.id} />
        <InstrumentEvents instrumentId={d.id} />
      </div>
      {owner ? <InstrumentProvenance instrumentId={d.id} /> : null}
    </div>
  );
}

function ProfileTab({ d }: { d: InstrumentDetail }) {
  const p = d.profile;
  return (
    <div className="space-y-6">
      <Panel title="Stammdaten">
        <KeyValue
          columns={3}
          items={[
            { label: "Ticker", value: d.ticker },
            { label: "ISIN", value: d.isin ?? "–" },
            { label: "Anlageklasse", value: ASSET_LABELS[d.asset_class] ?? d.asset_class },
            { label: "Handelsplatz", value: d.venue ? `${d.venue.name} (${d.venue.mic})` : (d.mic ?? "–") },
            { label: "Währung", value: d.currency ?? "–" },
            { label: "Land / Region", value: [d.country, d.region].filter(Boolean).join(" / ") || "–" },
            { label: "Sektor", value: d.sector ?? "–" },
            { label: "Branche", value: d.industry ?? "–" },
            { label: "Indizes", value: d.memberships.join(", ") || "–" },
            {
              label: "Verfügbare Kerzen",
              value:
                Object.entries(d.bar_intervals)
                  .map(([k, n]) => `${k}: ${fmtNumber(n, 0)}`)
                  .join(" · ") || "–",
            },
          ]}
        />
      </Panel>
      <Panel title="Geschäftsmodell & Management">
        {p ? (
          <div className="space-y-3 text-sm">
            {p.description ? (
              <p className="max-w-prose leading-relaxed text-muted">{p.description}</p>
            ) : (
              <p className="text-muted">Keine Beschreibung vorhanden.</p>
            )}
            <KeyValue
              columns={3}
              items={[
                {
                  label: "Website",
                  value: p.website ? (
                    <a href={p.website} target="_blank" rel="noopener noreferrer nofollow" className="underline">
                      {p.website.replace(/^https?:\/\//, "")}
                    </a>
                  ) : (
                    "–"
                  ),
                },
                { label: "Mitarbeitende", value: fmtNumber(p.employees, 0) },
                { label: "Börsengang", value: fmtDate(p.ipo_date) },
              ]}
            />
            {p.management?.length ? (
              <ul className="space-y-1">
                {p.management.slice(0, 10).map((m, i) => (
                  <li key={i}>
                    <span className="text-fg">{m.name}</span> <span className="text-muted">{m.title}</span>
                  </li>
                ))}
              </ul>
            ) : null}
            <p className="text-xs text-faint">
              Qualitative Angaben laut {providerName(p.provider) ?? "Datenanbieter"}, Stand {fmtDateTime(p.received_at)}. Keine eigene
              Bewertung des Managements.
            </p>
          </div>
        ) : (
          <Empty
            title="Kein Unternehmensprofil vorhanden"
            hint="Profile liefert ein Fundamentaldaten-Anbieter (Einstellungen › Datenquellen)."
          />
        )}
      </Panel>
    </div>
  );
}
