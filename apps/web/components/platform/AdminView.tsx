"use client";
/**
 * Admin-Bereich (Pflichtenheft Kap. 18): eigene Übersicht (Quellen, Schlüsselstatus, Quoten, Kosten, Budget,
 * Datenalter, Jobs, DB, Backups, Fehler, Modelle, Analysequalität, Alarme, Audit), Datenabgleich mit dem Markt,
 * Aktualität/Datenqualität, Nutzer/Sicherheit + Slots anderer Bereiche.
 * Nur lesend: ausschließlich GET-Abfragen; Betriebsaktionen laufen über `python -m mi_api.ops_cli`.
 */
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState, type ReactNode } from "react";

import { AdminAiQuality } from "@/components/ai/AdminAiQuality";
import { AdminDataSources } from "@/components/data/AdminDataSources";
import { AdminOperations } from "@/components/ops/AdminOperations";
import { AdminFreshness, AdminReconcile, AdminUsersSecurity } from "@/components/platform/AdminControl";
import {
  Badge,
  Button,
  DataTable,
  Empty,
  ErrorState,
  Input,
  KeyValue,
  Loading,
  PageHeader,
  Panel,
  Stat,
  Tabs,
  type BadgeTone,
  type Column,
} from "@/components/ui";
import { useApi } from "@/lib/api";
import { fmtAge, fmtCompact, fmtDateTime, fmtMoney, fmtNumber, fmtRelative } from "@/lib/format";
import { isAdmin, useSession } from "@/lib/session";
import type {
  AdminOverview,
  AdminSource,
  AuditRow,
  DataAgeRow,
  DbStats,
  ErrorLogRow,
  ModelVersionRow,
} from "@/lib/types/platform";
import type { Page } from "@/lib/types/core";

const usd = (v: number | null | undefined) => fmtMoney(v ?? null, "USD");

const STATE: Record<string, { tone: BadgeTone; label: string }> = {
  bereit: { tone: "positive", label: "bereit" },
  deaktiviert: { tone: "neutral", label: "deaktiviert" },
  nicht_konfiguriert: { tone: "warning", label: "Schlüssel fehlt" },
  fehler: { tone: "negative", label: "Fehler" },
};

const ASSET: Record<string, string> = {
  stock: "Aktien", etf: "ETFs", fund: "Fonds", index: "Indizes", crypto: "Krypto", commodity: "Rohstoffe",
  fx: "Devisen", bond: "Anleihen", rate: "Zinsen", volatility: "Volatilität",
};

function Slot({ children }: { children: ReactNode }) {
  return (
    <div>
      <div className="peer empty:hidden">{children}</div>
      <p className="hidden text-sm text-muted peer-empty:block">Dieser Bereich liefert noch keine zusätzlichen Angaben.</p>
    </div>
  );
}

// --------------------------------------------------------------------------- Kennzahlen
function Headline({ o }: { o: AdminOverview }) {
  const b = o.budget;
  const backupOk = o.backup.status === "ok" || o.backup.status === "erfolgreich";
  return (
    <div className="grid grid-cols-2 gap-x-6 gap-y-4 border-t border-line pt-4 md:grid-cols-3 xl:grid-cols-6">
      <Stat
        label="Kosten diesen Monat"
        value={usd(b.spent_usd)}
        hint={`weich ${usd(b.soft_usd)} · hart ${usd(b.hard_usd)}`}
        change={b.state !== "ok" ? <Badge tone={b.state === "soft" ? "warning" : "negative"}>{b.state === "soft" ? "weiche Grenze" : "harte Grenze"}</Badge> : undefined}
      />
      <Stat label="Fehler (24 h)" value={fmtNumber(o.errors_24h, 0)} hint={`${fmtNumber(o.quarantine_open, 0)} Datensätze in Quarantäne`} />
      <Stat
        label="Jobs fehlgeschlagen (24 h)"
        value={fmtNumber(o.jobs.failed_24h, 0)}
        hint={`Warteschlange ${fmtAge(o.jobs.queue_lag_seconds)} · ${fmtNumber(o.jobs.dead_letter, 0)} endgültig`}
      />
      <Stat
        label="Letzter Worker-Lauf"
        value={o.jobs.last_finished_at ? fmtRelative(o.jobs.last_finished_at) : "–"}
        hint={o.jobs.last_heartbeat_at ? `Herzschlag ${fmtRelative(o.jobs.last_heartbeat_at)}` : "kein laufender Job"}
      />
      <Stat
        label="Backup"
        value={o.backup.status === "kein_backup" ? "keins gefunden" : o.backup.finished_at ? fmtRelative(o.backup.finished_at) : o.backup.status}
        change={!backupOk ? <Badge tone="warning">prüfen</Badge> : undefined}
        hint={o.backup.message ?? (o.backup.restore_test_at ? `Wiederherstellungstest ${fmtDateTime(o.backup.restore_test_at)}` : undefined)}
      />
      <Stat label="Ungelesene Alarme" value={fmtNumber(o.alerts.unread, 0)} />
    </div>
  );
}

// --------------------------------------------------------------------------- Quellen
function SourcesTable({ rows }: { rows: AdminSource[] }) {
  const columns: Column<AdminSource>[] = [
    {
      key: "provider",
      header: "Anbieter",
      cell: (r) => (
        <span className="flex items-center gap-1.5">
          {r.provider}
          {r.unofficial ? <Badge tone="warning">inoffiziell</Badge> : null}
        </span>
      ),
      sortValue: (r) => r.provider,
    },
    { key: "state", header: "Status", cell: (r) => <Badge tone={STATE[r.state]?.tone ?? "neutral"}>{STATE[r.state]?.label ?? r.state}</Badge>, sortValue: (r) => r.state },
    {
      key: "key",
      header: "Schlüssel",
      cell: (r) => (r.key_name ? (r.key_set ? "gesetzt" : r.key_required ? "fehlt" : "optional") : "nicht nötig"),
      hideBelow: "sm",
    },
    { key: "today", header: "Abrufe heute", align: "right", cell: (r) => fmtNumber(r.today.calls, 0), sortValue: (r) => r.today.calls },
    { key: "errors", header: "Fehler heute", align: "right", cell: (r) => fmtNumber(r.today.errors, 0), sortValue: (r) => r.today.errors },
    { key: "rl", header: "Limit erreicht", align: "right", cell: (r) => fmtNumber(r.today.rate_limited, 0), sortValue: (r) => r.today.rate_limited, hideBelow: "md" },
    { key: "month", header: "Abrufe Monat", align: "right", cell: (r) => fmtCompact(r.month?.calls_month ?? 0), sortValue: (r) => r.month?.calls_month ?? 0, hideBelow: "md" },
    { key: "cost", header: "Kosten Monat", align: "right", cell: (r) => usd(r.month?.cost_month_usd ?? 0), sortValue: (r) => r.month?.cost_month_usd ?? 0 },
    {
      key: "last",
      header: "Letzter Fehler",
      cell: (r) => <span className="line-clamp-1 text-xs text-muted" title={r.today.last_error ?? undefined}>{r.today.last_error ?? "–"}</span>,
      hideBelow: "lg",
    },
  ];
  return <DataTable caption="Datenquellen" columns={columns} rows={rows} rowKey="provider" dense initialSort={{ key: "provider", dir: "asc" }} />;
}

function DataAgeTable({ rows }: { rows: DataAgeRow[] }) {
  const columns: Column<DataAgeRow>[] = [
    { key: "cls", header: "Anlageklasse", cell: (r) => ASSET[r.asset_class] ?? r.asset_class, sortValue: (r) => r.asset_class },
    { key: "n", header: "Instrumente", align: "right", cell: (r) => fmtNumber(r.instruments, 0), sortValue: (r) => r.instruments },
    { key: "q", header: "mit Kurs", align: "right", cell: (r) => fmtNumber(r.with_quote, 0), sortValue: (r) => r.with_quote },
    { key: "med", header: "Alter (Median)", align: "right", cell: (r) => (r.age_seconds ? fmtAge(r.age_seconds.median) : "–"), sortValue: (r) => r.age_seconds?.median ?? null },
    { key: "max", header: "Alter (max.)", align: "right", cell: (r) => (r.age_seconds ? fmtAge(r.age_seconds.max) : "–"), sortValue: (r) => r.age_seconds?.max ?? null, hideBelow: "sm" },
    {
      key: "st",
      header: "Status",
      cell: (r) => (
        <span className="text-xs text-muted">
          {Object.entries(r.status).map(([k, v]) => `${k} ${v}`).join(" · ")}
        </span>
      ),
      hideBelow: "md",
    },
  ];
  return <DataTable caption="Datenalter je Anlageklasse" columns={columns} rows={rows} rowKey="asset_class" dense empty={<Empty title="Noch keine Instrumente" />} />;
}

function OverviewTab({ o }: { o: AdminOverview }) {
  const alerts7 = o.alerts["7d"];
  return (
    <div className="flex flex-col gap-6">
      <Panel title="Datenalter je Anlageklasse">
        <DataAgeTable rows={o.data_age} />
      </Panel>
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Budget nach Kategorie">
          <KeyValue
            items={Object.entries(o.budget.breakdown).map(([k, v]) => ({
              label: k,
              value: usd(v),
              hint: o.budget.limits[k] !== undefined ? `Grenze ${usd(o.budget.limits[k])}` : undefined,
            }))}
          />
        </Panel>
        <Panel title="Alarme (7 Tage)">
          {alerts7.length ? (
            <KeyValue items={alerts7.map((a) => ({ label: `${a.category} · ${a.priority}`, value: fmtNumber(a.count, 0) }))} />
          ) : (
            <p className="text-sm text-muted">Keine Alarme in den letzten 7 Tagen.</p>
          )}
          {o.alerts.deliveries.length ? (
            <p className="mt-3 text-xs text-muted">
              Zustellungen: {o.alerts.deliveries.map((d) => `${d.channel} ${d.status} ${d.count}`).join(" · ")}
            </p>
          ) : null}
        </Panel>
      </div>
      <Panel title="System">
        <KeyValue
          columns={3}
          items={[
            { label: "Version", value: o.app.version },
            { label: "Umgebung", value: o.app.env },
            { label: "Demo-Modus", value: o.app.demo_mode ? "an" : "aus" },
            { label: "Zwei-Faktor-Pflicht", value: o.app.require_2fa ? "an" : "aus" },
            { label: "Broker-Aufträge", value: o.app.broker_orders ? "aktiviert" : "deaktiviert" },
            { label: "Worker im API-Prozess", value: o.app.worker_in_api ? "ja" : "nein" },
          ]}
        />
      </Panel>
      <Panel title="Intervalle">
        <KeyValue columns={3} items={Object.entries(o.intervals).map(([k, v]) => ({ label: k, value: `${fmtNumber(v, 0)} s` }))} />
      </Panel>
    </div>
  );
}

// --------------------------------------------------------------------------- Betrieb
function DbPanel() {
  const q = useApi<DbStats>("/v1/admin/db");
  return (
    <Panel title="Datenbank">
      {q.isPending ? (
        <Loading rows={3} />
      ) : q.isError ? (
        <ErrorState error={q.error} retry={() => void q.refetch()} />
      ) : (
        <div className="flex flex-col gap-3">
          <KeyValue
            columns={3}
            items={[
              { label: "System", value: q.data.dialect + (q.data.timescale ? " + TimescaleDB" : "") },
              { label: "Größe", value: q.data.size_bytes != null ? `${fmtCompact(q.data.size_bytes)}B` : "–" },
              { label: "Tabellen", value: fmtNumber(q.data.tables.length, 0) },
            ]}
          />
          {q.data.missing_tables.length ? (
            <p className="text-sm text-warn">Fehlende Tabellen (Migration ausstehend): {q.data.missing_tables.join(", ")}</p>
          ) : null}
          <DataTable
            caption="Tabellen"
            columns={[
              { key: "t", header: "Tabelle", cell: (r) => <span className="font-mono text-xs">{r.table}</span>, sortValue: (r) => r.table },
              { key: "n", header: "Zeilen", align: "right", cell: (r) => fmtNumber(r.rows, 0), sortValue: (r) => r.rows },
            ]}
            rows={q.data.tables}
            rowKey="table"
            dense
            initialSort={{ key: "n", dir: "desc" }}
          />
        </div>
      )}
    </Panel>
  );
}

function LogsPanel() {
  const [level, setLevel] = useState("");
  const [cursor, setCursor] = useState<string | null>(null);
  const q = useApi<Page<ErrorLogRow>>("/v1/admin/logs", { query: { level: level || undefined, cursor, limit: 50 } });
  const columns: Column<ErrorLogRow>[] = [
    { key: "ts", header: "Zeit", cell: (r) => fmtDateTime(r.ts), width: 150 },
    { key: "lvl", header: "Stufe", cell: (r) => <Badge tone={r.level === "error" || r.level === "critical" ? "negative" : "warning"}>{r.level}</Badge>, width: 90 },
    { key: "src", header: "Quelle", cell: (r) => <span className="font-mono text-xs">{r.source}</span>, hideBelow: "sm" },
    { key: "msg", header: "Meldung", cell: (r) => <span className="line-clamp-2 text-xs" title={r.detail ?? undefined}>{r.message}</span> },
  ];
  return (
    <Panel
      title="Fehlerprotokoll"
      actions={
        <select
          aria-label="Stufe filtern"
          className="h-8 rounded border border-line bg-surface px-2 text-xs"
          value={level}
          onChange={(e) => {
            setLevel(e.target.value);
            setCursor(null);
          }}
        >
          <option value="">alle Stufen</option>
          <option value="warning">Warnung</option>
          <option value="error">Fehler</option>
          <option value="critical">Kritisch</option>
        </select>
      }
    >
      {q.isError ? (
        <ErrorState error={q.error} retry={() => void q.refetch()} />
      ) : (
        <>
          <DataTable caption="Fehlerprotokoll" columns={columns} rows={q.data?.items ?? []} rowKey="id" dense loading={q.isPending} empty={<Empty title="Keine Einträge" />} />
          <Pager cursor={cursor} next={q.data?.next_cursor ?? null} onFirst={() => setCursor(null)} onNext={(c) => setCursor(c)} total={q.data?.total ?? null} />
        </>
      )}
    </Panel>
  );
}

function Pager({ cursor, next, onFirst, onNext, total }: { cursor: string | null; next: string | null; onFirst: () => void; onNext: (c: string) => void; total: number | null }) {
  if (!cursor && !next) return total != null ? <p className="mt-2 text-xs text-faint">{fmtNumber(total, 0)} Einträge</p> : null;
  return (
    <div className="mt-2 flex items-center gap-2 text-xs text-faint">
      {total != null ? <span>{fmtNumber(total, 0)} Einträge</span> : null}
      <Button size="sm" variant="ghost" disabled={!cursor} onClick={onFirst}>
        Zum Anfang
      </Button>
      <Button size="sm" variant="ghost" disabled={!next} onClick={() => next && onNext(next)}>
        Ältere
      </Button>
    </div>
  );
}

function OperationsTab({ o }: { o: AdminOverview }) {
  return (
    <div className="flex flex-col gap-6">
      <Panel title="Jobs">
        <KeyValue
          columns={3}
          items={[
            ...Object.entries(o.jobs.counts).map(([k, v]) => ({ label: k, value: fmtNumber(v, 0) })),
            { label: "Warteschlangen-Verzug", value: fmtAge(o.jobs.queue_lag_seconds) },
            { label: "Zuletzt beendet", value: fmtDateTime(o.jobs.last_finished_at) },
          ]}
        />
      </Panel>
      <Panel title="Backup">
        {o.backup.status === "kein_backup" || o.backup.status === "unlesbar" ? (
          <p className="text-sm text-warn">{o.backup.message}</p>
        ) : (
          <KeyValue
            columns={3}
            items={[
              { label: "Status", value: o.backup.status },
              { label: "Abgeschlossen", value: fmtDateTime(o.backup.finished_at) },
              { label: "Größe", value: o.backup.size_bytes != null ? `${fmtCompact(o.backup.size_bytes)}B` : "–" },
              { label: "Verschlüsselt", value: o.backup.encrypted === undefined ? "–" : o.backup.encrypted ? "ja" : "nein" },
              { label: "Wiederherstellungstest", value: o.backup.restore_test_at ? `${fmtDateTime(o.backup.restore_test_at)} · ${o.backup.restore_test_ok ? "ok" : "fehlgeschlagen"}` : "–" },
              { label: "Aufbewahrung", value: o.backup.retention_days != null ? `${o.backup.retention_days} Tage` : "–" },
            ]}
          />
        )}
        {o.backup.error ? <p className="mt-2 text-sm text-down">{o.backup.error}</p> : null}
      </Panel>
      <DbPanel />
      <LogsPanel />
      <Slot>
        <AdminOperations />
      </Slot>
    </div>
  );
}

// --------------------------------------------------------------------------- KI-Qualität
function QualityTab({ o }: { o: AdminOverview }) {
  const aq = o.analysis_quality;
  const models: Column<ModelVersionRow>[] = [
    { key: "kind", header: "Art", cell: (r) => r.kind, sortValue: (r) => r.kind },
    { key: "v", header: "Version", cell: (r) => <span className="font-mono text-xs">{r.version}</span> },
    { key: "s", header: "Status", cell: (r) => <Badge tone={r.status === "aktiv" || r.status === "active" ? "positive" : "neutral"}>{r.status}</Badge> },
    { key: "c", header: "Erstellt", cell: (r) => fmtDateTime(r.created_at), sortValue: (r) => r.created_at ?? "", hideBelow: "sm" },
    { key: "n", header: "Notiz", cell: (r) => <span className="text-xs text-muted">{r.note ?? ""}</span>, hideBelow: "md" },
  ];
  return (
    <div className="flex flex-col gap-6">
      <Panel title={`Analysen (${aq.window_days} Tage)`}>
        <KeyValue columns={3} items={Object.entries(aq.by_status).map(([k, v]) => ({ label: k, value: fmtNumber(v, 0) }))} />
        <div className="mt-3">
          <DataTable
            caption="Analysen je Komponente"
            columns={[
              { key: "c", header: "Komponente", cell: (r) => r.component, sortValue: (r) => r.component },
              { key: "n", header: "Anzahl", align: "right", cell: (r) => fmtNumber(r.count, 0), sortValue: (r) => r.count },
              { key: "b", header: "blockiert", align: "right", cell: (r) => fmtNumber(r.blocked, 0), sortValue: (r) => r.blocked },
              { key: "k", header: "Kosten", align: "right", cell: (r) => usd(r.cost_usd), sortValue: (r) => r.cost_usd },
              { key: "l", header: "Ø Latenz", align: "right", cell: (r) => (r.avg_latency_ms != null ? `${fmtNumber(r.avg_latency_ms, 0)} ms` : "–"), hideBelow: "sm" },
            ]}
            rows={aq.by_component}
            rowKey="component"
            dense
            empty={<Empty title="Keine Analysen im Zeitraum" />}
          />
        </div>
      </Panel>
      <Panel title="Zuletzt blockierte Analysen">
        {aq.recent_blocked.length ? (
          <ul className="divide-y divide-line text-sm">
            {aq.recent_blocked.map((b) => (
              <li key={b.id} className="py-2">
                <span className="text-xs text-muted">
                  {fmtDateTime(b.as_of)} · {b.component}
                  {b.instrument_id ? ` · Instrument ${b.instrument_id}` : ""}
                  {b.model_version ? ` · ${b.model_version}` : ""}
                </span>
                <span className="block">{b.reason || "ohne Begründung"}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">Keine blockierten Analysen.</p>
        )}
      </Panel>
      <Panel title="Modellversionen">
        <DataTable caption="Modellversionen" columns={models} rows={o.models} rowKey="id" dense empty={<Empty title="Noch keine Modellversionen" />} />
      </Panel>
      <Slot>
        <AdminAiQuality />
      </Slot>
    </div>
  );
}

// --------------------------------------------------------------------------- Audit
function AuditTab() {
  const [action, setAction] = useState("");
  const [cursor, setCursor] = useState<string | null>(null);
  const q = useApi<Page<AuditRow>>("/v1/admin/audit", { query: { action: action.trim() || undefined, cursor, limit: 50 } });
  const columns: Column<AuditRow>[] = [
    { key: "ts", header: "Zeit", cell: (r) => fmtDateTime(r.ts), width: 150 },
    { key: "a", header: "Aktion", cell: (r) => <span className="font-mono text-xs">{r.action}</span> },
    { key: "t", header: "Ziel", cell: (r) => r.target ?? "–", hideBelow: "sm" },
    { key: "ip", header: "IP", cell: (r) => <span className="font-mono text-xs">{r.ip ?? "–"}</span>, hideBelow: "md" },
    {
      key: "d",
      header: "Details",
      cell: (r) => <span className="line-clamp-1 font-mono text-xs text-muted">{r.details ? JSON.stringify(r.details) : ""}</span>,
      hideBelow: "lg",
    },
  ];
  return (
    <Panel
      title="Audit-Protokoll"
      actions={
        <Input
          aria-label="Nach Aktion filtern"
          placeholder="Aktion, z. B. login"
          className="h-8 w-48 text-xs"
          value={action}
          onChange={(e) => {
            setAction(e.target.value);
            setCursor(null);
          }}
        />
      }
    >
      {q.isError ? (
        <ErrorState error={q.error} retry={() => void q.refetch()} />
      ) : (
        <>
          <DataTable caption="Audit-Protokoll" columns={columns} rows={q.data?.items ?? []} rowKey="id" dense loading={q.isPending} empty={<Empty title="Keine Einträge" />} />
          <Pager cursor={cursor} next={q.data?.next_cursor ?? null} onFirst={() => setCursor(null)} onNext={(c) => setCursor(c)} total={q.data?.total ?? null} />
        </>
      )}
    </Panel>
  );
}

const TABS = [
  { id: "uebersicht", label: "Übersicht" },
  { id: "abgleich", label: "Datenabgleich" },
  { id: "aktualitaet", label: "Aktualität & Qualität" },
  { id: "quellen", label: "Datenquellen" },
  { id: "betrieb", label: "Betrieb" },
  { id: "ki", label: "KI-Qualität" },
  { id: "nutzer", label: "Nutzer & Sicherheit" },
  { id: "audit", label: "Audit" },
];

export function AdminView() {
  const session = useSession();
  const admin = isAdmin(session);
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname() ?? "/admin";
  const tab = TABS.find((t) => t.id === params.get("tab"))?.id ?? "uebersicht";
  const q = useApi<AdminOverview>(admin ? "/v1/admin/overview" : null, { refetchInterval: 60_000 });

  if (!admin) {
    return (
      <div className="flex flex-col gap-4">
        <PageHeader title="Admin" />
        <Empty title="Nur für Administratoren" hint="Ihr Konto hat keine Administratorrechte." />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Admin"
        subtitle="Kontrolle von Betrieb, Daten, Kosten und Qualität – nur lesend"
        meta={q.data ? `Stand ${fmtDateTime(q.data.generated_at)} · Version ${q.data.app.version}` : undefined}
      />
      {q.isPending ? (
        <Loading rows={6} />
      ) : q.isError ? (
        <ErrorState error={q.error} retry={() => void q.refetch()} />
      ) : (
        <>
          <Headline o={q.data} />
          <Tabs ariaLabel="Admin-Bereiche" tabs={TABS} value={tab} onChange={(id) => router.replace(`${pathname}?tab=${id}`, { scroll: false })} />
          <div role="tabpanel" aria-labelledby={`tab-${tab}`} className="pt-2">
            {tab === "uebersicht" ? <OverviewTab o={q.data} /> : null}
            {tab === "abgleich" ? <AdminReconcile /> : null}
            {tab === "aktualitaet" ? <AdminFreshness /> : null}
            {tab === "nutzer" ? <AdminUsersSecurity /> : null}
            {tab === "quellen" ? (
              <div className="flex flex-col gap-6">
                <Panel title="Quellen, Schlüsselstatus und Quoten">
                  <SourcesTable rows={q.data.sources} />
                </Panel>
                <Slot>
                  <AdminDataSources />
                </Slot>
              </div>
            ) : null}
            {tab === "betrieb" ? <OperationsTab o={q.data} /> : null}
            {tab === "ki" ? <QualityTab o={q.data} /> : null}
            {tab === "audit" ? <AuditTab /> : null}
          </div>
        </>
      )}
    </div>
  );
}
