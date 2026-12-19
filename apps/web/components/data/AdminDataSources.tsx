"use client";
/**
 * Admin: Datenquellen (F-DATA) – nur lesend. Entitlements je Anbieter, Aktivzustand, Nutzung, Circuit-Breaker
 * und Quarantäne. Schlüsselwerte werden nie angezeigt – nur „gesetzt“ und die Herkunft (Oberfläche/Umgebung).
 * Quellen schalten, Quarantäne entscheiden und Instrumente anlegen geschieht ausschließlich über die
 * Betriebs-CLI (`python -m mi_api.ops_cli`).
 */
import { useState } from "react";

import { CliCommand } from "@/components/ops/AdminOperations";
import { useApi } from "@/lib/api";
import { fmtDateTime, fmtNumber, fmtRelative } from "@/lib/format";
import type { Page } from "@/lib/types/core";
import {
  Badge,
  Button,
  type Column,
  DataTable,
  Empty,
  ErrorState,
  Field,
  Input,
  KeyValue,
  Loading,
  Panel,
  Segmented,
  Toggle,
} from "@/components/ui";

type Usage = {
  calls_7d: number;
  errors_7d: number;
  rate_limited_7d: number;
  units_7d: number;
  calls_today: number;
  units_today: number;
  avg_latency_ms: number | null;
  last_call_at: string | null;
  last_error: string | null;
};

type Source = {
  name: string;
  label: string;
  license: string;
  data_types: string[];
  data_type_labels: string[];
  asset_classes: string[];
  regions: string[];
  delays: Record<string, number | null>;
  history: string;
  rate_limit: string;
  cost: string;
  usage_rights: string;
  docs_url: string;
  tested: string;
  notes: string;
  key_required: boolean;
  enabled: boolean;
  configured: boolean;
  configured_reason: string | null;
  active: boolean;
  implemented: boolean;
  overridden?: boolean;
  keys: Record<string, { set: boolean; origin: string | null }>;
  usage: Usage | null;
  circuit: { state: string | null; failures?: number; next_attempt_at?: string | null; last_error?: string | null } | null;
  quota?: { used: number; limit: number; reserve: number; day: string } | null;
};

type SourcesResponse = { items: Source[]; demo_mode: boolean; conservative_delay_minutes: number };

type QuarantineItem = {
  id: number;
  created_at: string;
  instrument_id: number | null;
  ticker: string | null;
  kind: string;
  provider: string | null;
  reason: string;
  code: string;
  resolved_at: string | null;
  resolution: string | null;
};

type Status = {
  instruments: number;
  by_asset_class: Record<string, number>;
  freshness: Record<string, number>;
  open_quarantine: number;
  demo_mode: boolean;
  active_sources: string[];
};

const LICENSE_LABEL: Record<string, string> = {
  licensed: "lizenziert",
  public: "öffentlich",
  unofficial: "inoffiziell",
  demo: "Demo",
};

const FRESHNESS_LABEL: Record<string, string> = {
  live: "Live",
  verzoegert: "Verzögert",
  schluss: "Schlusskurs",
  veraltet: "Veraltet",
  keine_quelle: "Keine Quelle",
  demo: "Demo",
};

function delayText(delays: Record<string, number | null>): string {
  const parts = Object.entries(delays).map(([seg, v]) => `${seg}: ${v === null ? "Tagesende" : v === 0 ? "Echtzeit" : `${v} Min.`}`);
  return parts.length ? parts.join(" · ") : "–";
}

function stateBadge(s: Source) {
  if (!s.implemented) return <Badge tone="neutral">nicht implementiert</Badge>;
  if (s.active) return <Badge tone="positive">aktiv</Badge>;
  if (!s.enabled) return <Badge tone="neutral">aus</Badge>;
  return <Badge tone="warning">nicht konfiguriert</Badge>;
}

function circuitBadge(c: Source["circuit"]) {
  if (!c?.state || c.state === "closed") return null;
  return (
    <Badge tone={c.state === "open" ? "negative" : "warning"} title={c.last_error ?? undefined}>
      {c.state === "open" ? "Sicherung offen" : "Sicherung halboffen"}
    </Badge>
  );
}

function SourceDetails({ s }: { s: Source }) {
  const keys = Object.entries(s.keys);
  return (
    <div className="space-y-3 py-2 text-sm">
      <KeyValue
        columns={2}
        items={[
          { label: "Datenarten", value: s.data_type_labels.join(", ") || "–" },
          { label: "Verzögerung", value: delayText(s.delays), hint: s.overridden ? "überschrieben" : undefined },
          { label: "Historie", value: s.history || "–" },
          { label: "Limits", value: s.rate_limit || "–" },
          { label: "Kosten", value: s.cost || "–" },
          { label: "Nutzungsrechte", value: s.usage_rights || "–" },
          { label: "Abdeckung", value: `${s.asset_classes.join(", ")} · ${s.regions.join(", ")}` },
          { label: "Getestet", value: s.tested === "live" ? "live" : "nur mit Testdaten" },
        ]}
      />
      {keys.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {keys.map(([k, v]) => (
            <Badge key={k} tone={v.set ? "positive" : "neutral"}>
              {k}: {v.set ? `gesetzt (${v.origin === "oberflaeche" ? "Oberfläche" : "Umgebung"})` : "fehlt"}
            </Badge>
          ))}
        </div>
      )}
      {s.configured_reason && !s.configured && <p className="text-warn">{s.configured_reason}</p>}
      {s.quota && (
        <p className="text-muted">
          Tageskontingent: {fmtNumber(s.quota.used, 0)} / {fmtNumber(s.quota.limit, 0)} Einheiten verbraucht (Reserve{" "}
          {fmtNumber(s.quota.reserve, 0)}) – eine Suche kostet 100 Einheiten.
        </p>
      )}
      {s.notes && <p className="text-muted">{s.notes}</p>}
      {s.usage?.last_error && <p className="text-down">Letzter Fehler: {s.usage.last_error}</p>}
      {s.docs_url && (
        <a href={s.docs_url} target="_blank" rel="noreferrer noopener" className="text-accent underline-offset-2 hover:underline">
          Anbieterdokumentation
        </a>
      )}
    </div>
  );
}

function Sources() {
  const q = useApi<SourcesResponse>("/v1/data/sources", { refetchInterval: 60_000 });
  const [open, setOpen] = useState<string | null>(null);

  if (q.isLoading) return <Loading rows={6} />;
  if (q.error) return <ErrorState error={q.error} retry={() => void q.refetch()} />;
  const rows = q.data?.items ?? [];

  const columns: Column<Source>[] = [
    {
      key: "label",
      header: "Quelle",
      cell: (s) => (
        <button type="button" className="text-left hover:underline" onClick={() => setOpen(open === s.name ? null : s.name)} aria-expanded={open === s.name}>
          <span className="font-medium">{s.label}</span>
          <span className="ml-2 text-faint">{LICENSE_LABEL[s.license] ?? s.license}</span>
        </button>
      ),
      sortValue: (s) => s.label,
    },
    { key: "state", header: "Status", cell: (s) => <span className="flex flex-wrap gap-1">{stateBadge(s)}{circuitBadge(s.circuit)}</span>, sortValue: (s) => (s.active ? 0 : s.enabled ? 1 : 2) },
    { key: "delay", header: "Verzögerung", cell: (s) => <span className="text-muted">{delayText(s.delays)}</span>, hideBelow: "lg" },
    {
      key: "usage",
      header: "Abrufe heute / 7 T.",
      align: "right",
      cell: (s) => (s.usage ? `${fmtNumber(s.usage.calls_today, 0)} / ${fmtNumber(s.usage.calls_7d, 0)}` : "–"),
      sortValue: (s) => s.usage?.calls_7d ?? -1,
      hideBelow: "md",
    },
    {
      key: "rl",
      header: "429 (7 T.)",
      align: "right",
      cell: (s) => (s.usage?.rate_limited_7d ? <span className="text-warn">{fmtNumber(s.usage.rate_limited_7d, 0)}</span> : "0"),
      hideBelow: "md",
    },
    {
      key: "last",
      header: "Letzter Abruf",
      cell: (s) => <span className="text-muted">{s.usage?.last_call_at ? fmtRelative(s.usage.last_call_at) : "–"}</span>,
      hideBelow: "lg",
    },
    {
      key: "enabled",
      header: "Eingeschaltet",
      cell: (s) => (s.enabled ? <Badge tone="positive">ja</Badge> : <Badge tone="neutral">nein</Badge>),
      sortValue: (s) => (s.enabled ? 0 : 1),
    },
  ];

  const detail = rows.find((r) => r.name === open);
  return (
    <div className="space-y-3">
      {q.data?.demo_mode && <Badge tone="warning">Demo-Modus aktiv – echte Quellen pausieren</Badge>}
      <DataTable columns={columns} rows={rows} rowKey={(s) => s.name} dense caption="Datenquellen mit Entitlements und Nutzung" />
      {detail && (
        <Panel title={`Details: ${detail.label}`}>
          <SourceDetails s={detail} />
        </Panel>
      )}
      <p className="text-xs text-faint">
        Angaben laut öffentlicher Anbieterdokumentation; unbekannte Verzögerung gilt konservativ als {q.data?.conservative_delay_minutes ?? 15} Min.
        Schlüssel werden nie angezeigt.
      </p>
      <CliCommand label="Quelle schalten (Kommandozeile):" command="python -m mi_api.ops_cli source-enable|source-disable NAME" />
    </div>
  );
}

function Quarantine() {
  const [status, setStatus] = useState<"open" | "resolved">("open");
  const q = useApi<Page<QuarantineItem>>("/v1/data/quarantine", { query: { status, limit: 100 } });

  const columns: Column<QuarantineItem>[] = [
    { key: "created", header: "Zeit", cell: (r) => <span className="text-muted">{fmtDateTime(r.created_at)}</span>, sortValue: (r) => r.created_at },
    { key: "ticker", header: "Instrument", cell: (r) => r.ticker ?? "–", sortValue: (r) => r.ticker ?? "" },
    { key: "kind", header: "Art", cell: (r) => r.kind, hideBelow: "md" },
    { key: "provider", header: "Quelle", cell: (r) => r.provider ?? "–", hideBelow: "md" },
    { key: "reason", header: "Grund", cell: (r) => <span className="break-words">{r.reason}</span> },
    status === "open"
      ? { key: "id", header: "Nr.", align: "right", cell: (r) => <span className="font-mono text-xs">{r.id}</span>, hideBelow: "md" }
      : { key: "resolution", header: "Erledigt", cell: (r) => <span className="text-muted">{r.resolution ?? "–"}</span> },
  ];

  return (
    <div className="space-y-3">
      <Segmented
        ariaLabel="Quarantäne-Filter"
        options={[
          { value: "open", label: "Offen" },
          { value: "resolved", label: "Erledigt" },
        ]}
        value={status}
        onChange={(v) => setStatus(v)}
      />
      {q.error ? (
        <ErrorState error={q.error} retry={() => void q.refetch()} />
      ) : (
        <DataTable
          columns={columns}
          rows={q.data?.items ?? []}
          rowKey={(r) => r.id}
          dense
          loading={q.isLoading}
          caption="Quarantänierte Datenpunkte"
          empty={<Empty title={status === "open" ? "Keine offenen Einträge" : "Noch nichts erledigt"} hint="Widersprüchliche oder unplausible Werte landen hier und fließen nicht in Analysen ein." />}
        />
      )}
      {status === "open" ? (
        <CliCommand label="Entscheiden (Kommandozeile):" command="python -m mi_api.ops_cli quarantine-resolve NR accept|reject" />
      ) : null}
    </div>
  );
}

function StatusLine() {
  const q = useApi<Status>("/v1/data/status", { refetchInterval: 60_000 });
  if (!q.data) return null;
  const f = q.data.freshness;
  return (
    <KeyValue
      columns={3}
      items={[
        { label: "Instrumente", value: fmtNumber(q.data.instruments, 0) },
        { label: "Offene Quarantäne", value: fmtNumber(q.data.open_quarantine, 0) },
        { label: "Aktive Quellen", value: q.data.active_sources.length ? q.data.active_sources.join(", ") : "keine" },
        ...Object.entries(f).map(([k, v]) => ({ label: FRESHNESS_LABEL[k] ?? k, value: fmtNumber(v, 0) })),
      ]}
    />
  );
}

export function AdminDataSources() {
  return (
    <div className="space-y-6">
      <Panel title="Datenlage">
        <StatusLine />
      </Panel>
      <Panel title="Datenquellen">
        <Sources />
      </Panel>
      <Panel title="Quarantäne">
        <Quarantine />
      </Panel>
      <Panel title="Instrument hinzufügen">
        <p className="mb-2 text-sm text-muted">
          Der Admin-Bereich verändert keine Daten. Neue Instrumente werden nach Bestätigung durch eine aktive Quelle
          über die Kommandozeile angelegt:
        </p>
        <CliCommand command="python -m mi_api.ops_cli instrument-add SYMBOL" />
      </Panel>
    </div>
  );
}

export default AdminDataSources;
