"use client";
/**
 * „Quelle & Qualität“ eines Instruments (F-DATA): Kursquelle mit Lizenz/Verzögerung, Kerzenbestände je
 * Anbieter, Symbolhistorie (Tickerwechsel), Kapitalmaßnahmen und offene Quarantäne.
 */
import Link from "next/link";

import { useApi } from "@/lib/api";
import { fmtDate, fmtDateTime, fmtNumber, fmtRelative } from "@/lib/format";
import type { QuoteView } from "@/lib/types/core";
import { Badge, DataTable, ErrorState, KeyValue, Loading, Panel } from "@/components/ui";

type BarStat = { provider: string; license: string | null; count: number; first: string | null; last: string | null; revisions: number };

type Provenance = {
  instrument_id: number;
  ticker: string;
  quote: QuoteView | null;
  quote_source: {
    provider: string;
    license: string | null;
    delay_minutes: number | null;
    event_time: string | null;
    received_at: string | null;
    entitlement: { label: string; usage_rights: string } | null;
  } | null;
  bars: Record<string, BarStat[]>;
  fundamentals: { provider: string; count: number; last_received: string | null }[];
  profile: { provider: string; received_at: string | null } | null;
  symbols: { provider: string; symbol: string; valid_from: string | null; valid_to: string | null }[];
  corporate_actions: { kind: string; ex_date: string; value: number | null; currency: string | null; provider: string | null }[];
  quarantine_open: { id: number; kind: string; provider: string | null; reason: string }[];
};

const LICENSE: Record<string, string> = { licensed: "lizenziert", public: "öffentlich", unofficial: "inoffiziell", demo: "Demo" };
const KIND: Record<string, string> = { split: "Split", dividend: "Dividende", ticker_change: "Tickerwechsel", spinoff: "Abspaltung" };
const INTERVAL: Record<string, string> = { "1d": "Tageskerzen", "1h": "Stundenkerzen", "5m": "5-Min.-Kerzen", "15m": "15-Min.-Kerzen", "1m": "1-Min.-Kerzen" };

export function InstrumentProvenance({ instrumentId }: { instrumentId: number }) {
  const q = useApi<Provenance>(`/v1/data/instruments/${instrumentId}/provenance`);
  return (
    <Panel title="Quelle & Qualität" actions={q.isFetching ? <span className="text-xs text-faint">aktualisiert …</span> : undefined}>
      {q.isLoading ? (
        <Loading rows={3} />
      ) : q.error ? (
        <ErrorState error={q.error} retry={() => void q.refetch()} />
      ) : q.data ? (
        <Body d={q.data} />
      ) : null}
    </Panel>
  );
}

function Body({ d }: { d: Provenance }) {
  const qs = d.quote_source;
  const barRows = Object.entries(d.bars).flatMap(([interval, list]) => list.map((b) => ({ interval, ...b })));
  return (
    <div className="space-y-4 text-sm">
      {qs ? (
        <KeyValue
          columns={2}
          items={[
            { label: "Kursquelle", value: qs.entitlement?.label ?? qs.provider },
            {
              label: "Lizenz",
              value: (
                <span className="flex items-center gap-2">
                  {LICENSE[qs.license ?? ""] ?? qs.license ?? "–"}
                  {qs.license === "unofficial" && <Badge tone="warning">inoffiziell</Badge>}
                </span>
              ),
            },
            { label: "Verzögerung", value: qs.delay_minutes === null ? "Tagesende" : qs.delay_minutes === 0 ? "Echtzeit" : `${qs.delay_minutes} Min.` },
            { label: "Kurszeit", value: qs.event_time ? `${fmtDateTime(qs.event_time)} (${fmtRelative(qs.event_time)})` : "–" },
            { label: "Empfangen", value: fmtDateTime(qs.received_at) },
            { label: "Status", value: d.quote?.freshness.label ?? "–" },
          ]}
        />
      ) : (
        <p className="text-muted">Kein Kurs vorhanden – es ist keine Quelle für dieses Instrument aktiv. Es wird kein Live-Status angezeigt.</p>
      )}
      {d.quote && d.quote.quality_flags.length > 0 && (
        <div className="flex flex-wrap gap-1" aria-label="Qualitätshinweise">
          {d.quote.quality_flags.map((f) => (
            <Badge key={f} tone={f.startsWith("konflikt") ? "negative" : "neutral"}>
              {f.replaceAll("_", " ")}
            </Badge>
          ))}
        </div>
      )}

      {barRows.length > 0 && (
        <DataTable
          dense
          caption="Kursverlauf je Anbieter"
          rows={barRows}
          rowKey={(r) => `${r.interval}-${r.provider}`}
          columns={[
            { key: "interval", header: "Daten", cell: (r) => INTERVAL[r.interval] ?? r.interval },
            { key: "provider", header: "Quelle", cell: (r) => `${r.provider}${r.license ? ` (${LICENSE[r.license] ?? r.license})` : ""}` },
            { key: "count", header: "Anzahl", align: "right", cell: (r) => fmtNumber(r.count, 0), sortValue: (r) => r.count },
            { key: "range", header: "Zeitraum", cell: (r) => `${fmtDate(r.first)} – ${fmtDate(r.last)}`, hideBelow: "md" },
            { key: "rev", header: "Revisionen", align: "right", cell: (r) => fmtNumber(r.revisions, 0), hideBelow: "md" },
          ]}
        />
      )}

      <KeyValue
        columns={2}
        items={[
          {
            label: "Fundamentaldaten",
            value: d.fundamentals.length
              ? d.fundamentals.map((f) => `${f.provider}: ${fmtNumber(f.count, 0)} Werte (${fmtRelative(f.last_received)})`).join(" · ")
              : "keine",
          },
          { label: "Profil", value: d.profile ? `${d.profile.provider}, ${fmtDate(d.profile.received_at)}` : "keines" },
        ]}
      />

      {d.symbols.length > 0 && (
        <div>
          <h4 className="mb-1 text-xs uppercase tracking-wide text-faint">Anbieter-Symbole</h4>
          <ul className="divide-y divide-line">
            {d.symbols.map((s) => (
              <li key={`${s.provider}-${s.symbol}-${s.valid_from ?? ""}`} className="flex justify-between gap-2 py-1">
                <span>
                  <span className="text-muted">{s.provider}</span> <span className="font-mono">{s.symbol}</span>
                </span>
                <span className="text-faint">
                  {s.valid_from || s.valid_to ? `${s.valid_from ? fmtDate(s.valid_from) : "…"} – ${s.valid_to ? fmtDate(s.valid_to) : "heute"}` : "gültig"}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {d.corporate_actions.length > 0 && (
        <div>
          <h4 className="mb-1 text-xs uppercase tracking-wide text-faint">Kapitalmaßnahmen</h4>
          <ul className="divide-y divide-line">
            {d.corporate_actions.slice(0, 10).map((a) => (
              <li key={`${a.kind}-${a.ex_date}`} className="flex justify-between gap-2 py-1">
                <span>
                  {KIND[a.kind] ?? a.kind}
                  {a.kind === "split" && a.value ? ` ${fmtNumber(a.value, 2)} : 1` : ""}
                  {a.kind === "dividend" && a.value !== null ? ` ${fmtNumber(a.value, 4)} ${a.currency ?? ""}` : ""}
                </span>
                <span className="text-faint">
                  {fmtDate(a.ex_date)} · {a.provider ?? "–"}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {d.quarantine_open.length > 0 && (
        <div className="space-y-1">
          <Badge tone="warning">{d.quarantine_open.length} Datenpunkt(e) in Quarantäne – nicht in Analysen verwendet</Badge>
          <ul className="text-muted">
            {d.quarantine_open.slice(0, 5).map((x) => (
              <li key={x.id}>
                {x.kind} · {x.provider ?? "–"}: {x.reason}
              </li>
            ))}
          </ul>
          <Link href="/admin#daten" className="text-accent underline-offset-2 hover:underline">
            Zur Quarantäne
          </Link>
        </div>
      )}
    </div>
  );
}

export default InstrumentProvenance;
