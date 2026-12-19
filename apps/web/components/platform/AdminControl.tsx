"use client";
/**
 * Admin-Kontrollansichten (nur lesend, GET /v1/admin/*): Datenabgleich mit dem Markt, Aktualität und
 * Datenqualität, Datenquellen (Lizenz/öffentliche Anzeige), Nutzer und Sicherheit. Alle Werte mit Zeitstempel
 * und Quelle; Schlüsselwerte werden nie angezeigt.
 */
import { useState } from "react";

import {
  Badge,
  DataTable,
  Empty,
  ErrorState,
  KeyValue,
  Loading,
  Panel,
  Segmented,
  Stat,
  type BadgeTone,
  type Column,
} from "@/components/ui";
import { useApi } from "@/lib/api";
import { fmtAge, fmtDateTime, fmtNumber, fmtPct, fmtRelative } from "@/lib/format";

// --------------------------------------------------------------------------- Typen (Antworten /v1/admin/*)
export type ReconcileRun = {
  id: number;
  started_at: string;
  finished_at: string | null;
  trigger: string;
  status: "laeuft" | "ok" | "abweichungen" | "fehler";
  checks: number;
  ok: number;
  notices: number;
  warnings: number;
  errors: number;
  skipped: number;
  summary: {
    instrumente?: number;
    dauer_s?: number | null;
    fehler?: string;
    pruefungen?: Record<string, Record<string, unknown> & { uebersprungen_gruende?: Record<string, number>; quellen?: string[] }>;
  };
};

export type ReconcileFinding = {
  id: number;
  check: string;
  check_label: string;
  external: boolean;
  ticker: string | null;
  severity: "ok" | "hinweis" | "warnung" | "fehler";
  source_a: string | null;
  value_a: number | null;
  source_b: string | null;
  value_b: number | null;
  diff_abs: number | null;
  diff_rel: number | null;
  tolerance: number | null;
  as_of: string | null;
  message: string;
};

export type ReconcileView = {
  generated_at: string;
  run: ReconcileRun | null;
  runs: ReconcileRun[];
  findings: ReconcileFinding[];
  finding_counts: Record<string, number>;
  checks: { key: string; label: string; external: boolean }[];
  schedule: { job: string; label: string }[];
};

type FreshnessView = {
  generated_at: string;
  instruments: number;
  totals: Record<string, number>;
  by_class: { asset_class: string; instruments: number; status: Record<string, number>; shares: Record<string, number>; oldest_event_time: string | null }[];
  oldest: { instrument_id: number; ticker: string; asset_class: string; provider: string | null; event_time: string; age_seconds: number; status: string; label: string }[];
  without_quote: { count: number; items: { instrument_id: number; ticker: string; asset_class: string }[] };
  without_daily_bars: { count: number; items: { instrument_id: number; ticker: string; asset_class: string }[] };
};

type QualityView = {
  generated_at: string;
  quality_runs: { job_id: number; status: string; finished_at: string | null; result: Record<string, unknown> }[];
  quarantine: { open: number; resolved_7d: number; by_kind: Record<string, number>; by_code: Record<string, number>; by_provider: Record<string, number> };
  outliers: { open: number; recent: { id: number; created_at: string; ticker: string | null; provider: string | null; reason: string }[] };
};

type ProviderRow = {
  provider: string;
  label: string;
  enabled: boolean;
  active: boolean;
  license: string;
  public_display: boolean;
  unofficial: boolean;
  key_required: boolean;
  key_configured: boolean | null;
  rate_limit: string | null;
  daily_limit: number | null;
  calls_today: number;
  daily_used_pct: number | null;
  calls_7d: number;
  error_rate_7d: number | null;
  last_success_at: string | null;
  last_success_kind: string | null;
  last_error: string | null;
};

type UsersView = {
  generated_at: string;
  total: number;
  by_role: Record<string, number>;
  registrations: { day: string; count: number }[];
  new_7d: number;
  sessions_active: number;
  users_active: number;
  users_seen_24h: number;
  locked: { id: number; username: string; role: string; locked_until: string; failed_logins: number }[];
  email_verified?: number;
};

type SecurityView = {
  generated_at: string;
  failed_logins_24h: number;
  failed_logins_7d: number;
  lockouts_7d: number;
  logins_ok_24h: number;
  top_ips_24h: { ip: string; count: number }[];
  recent: { id: number; ts: string; action: string; target: string | null; ip: string | null }[];
};

// --------------------------------------------------------------------------- Hilfen
export const SEVERITY: Record<string, { tone: BadgeTone; label: string }> = {
  ok: { tone: "positive", label: "ok" },
  hinweis: { tone: "info", label: "Hinweis" },
  warnung: { tone: "warning", label: "Warnung" },
  fehler: { tone: "negative", label: "Fehler" },
};

const RUN_STATUS: Record<string, { tone: BadgeTone; label: string }> = {
  ok: { tone: "positive", label: "alles stimmt" },
  abweichungen: { tone: "warning", label: "Abweichungen" },
  fehler: { tone: "negative", label: "abgebrochen" },
  laeuft: { tone: "info", label: "läuft" },
};

const FRESH: Record<string, string> = {
  live: "live",
  verzoegert: "verzögert",
  schluss: "Schluss",
  veraltet: "veraltet",
  keine_quelle: "keine Quelle",
  demo: "Demo",
};

const ASSET: Record<string, string> = {
  stock: "Aktien", etf: "ETFs", fund: "Fonds", index: "Indizes", crypto: "Krypto", commodity: "Rohstoffe",
  fx: "Devisen", bond: "Anleihen", rate: "Zinsen", volatility: "Volatilität",
};

function num(v: number | null | undefined): string {
  if (v === null || v === undefined) return "–";
  const a = Math.abs(v);
  return fmtNumber(v, a >= 1000 ? 2 : a >= 10 ? 3 : 5);
}

function Stand({ at }: { at: string | null | undefined }) {
  return at ? <span className="text-xs text-faint">Stand {fmtDateTime(at)}</span> : null;
}

function Query<T>({ q, children }: { q: { isPending: boolean; isError: boolean; error: unknown; data: T | undefined; refetch: () => unknown }; children: (d: T) => React.ReactNode }) {
  if (q.isPending) return <Loading rows={4} />;
  if (q.isError || q.data === undefined) return <ErrorState error={q.error} retry={() => void q.refetch()} />;
  return <>{children(q.data)}</>;
}

// --------------------------------------------------------------------------- Datenabgleich
export function ReconcileFindingsTable({ rows }: { rows: ReconcileFinding[] }) {
  const columns: Column<ReconcileFinding>[] = [
    { key: "sev", header: "Bewertung", cell: (f) => <Badge tone={SEVERITY[f.severity]?.tone ?? "neutral"}>{SEVERITY[f.severity]?.label ?? f.severity}</Badge>, width: 100 },
    { key: "t", header: "Instrument", cell: (f) => <span className="font-mono text-xs">{f.ticker ?? "–"}</span>, sortValue: (f) => f.ticker ?? "" },
    { key: "c", header: "Prüfung", cell: (f) => f.check_label, sortValue: (f) => f.check_label, hideBelow: "sm" },
    { key: "a", header: "Quelle A", cell: (f) => <span className="text-xs">{f.source_a ?? "–"}: {num(f.value_a)}</span>, hideBelow: "md" },
    { key: "b", header: "Quelle B", cell: (f) => <span className="text-xs">{f.source_b ?? "–"}: {num(f.value_b)}</span>, hideBelow: "md" },
    {
      key: "d",
      header: "Differenz",
      align: "right",
      cell: (f) => (f.diff_rel !== null ? fmtPct(f.diff_rel * 100, 3) : f.diff_abs !== null ? num(f.diff_abs) : "–"),
      sortValue: (f) => Math.abs(f.diff_rel ?? f.diff_abs ?? 0),
    },
    { key: "m", header: "Befund", cell: (f) => <span className="text-xs">{f.message}</span> },
    { key: "z", header: "Datenstand", cell: (f) => (f.as_of ? fmtDateTime(f.as_of) : "–"), hideBelow: "lg" },
  ];
  return (
    <DataTable
      caption="Befunde des Datenabgleichs"
      columns={columns}
      rows={rows}
      rowKey="id"
      dense
      empty={<Empty title="Keine Abweichungen" hint="Alle Prüfungen dieses Laufs liegen innerhalb der Schwellen." />}
    />
  );
}

export function AdminReconcile() {
  const [severity, setSeverity] = useState<"" | "fehler" | "warnung" | "hinweis">("");
  const [runId, setRunId] = useState<number | null>(null);
  const q = useApi<ReconcileView>("/v1/admin/reconcile", {
    query: { severity: severity || undefined, run_id: runId ?? undefined },
    refetchInterval: 60_000,
  });
  return (
    <Query q={q}>
      {(d) => {
        const r = d.run;
        if (!r) {
          return (
            <Panel title="Datenabgleich mit dem Markt">
              <Empty
                title="Noch kein Abgleich gelaufen"
                hint={`Der Abgleich läuft ${d.schedule.map((s) => s.label).join(" und ")} (Jobs ${d.schedule.map((s) => s.job).join(", ")}).`}
              />
            </Panel>
          );
        }
        const checks = Object.entries(r.summary.pruefungen ?? {});
        const label = (k: string) => d.checks.find((c) => c.key === k)?.label ?? k;
        return (
          <div className="flex flex-col gap-6">
            <Panel title="Datenabgleich mit dem Markt" actions={<Stand at={d.generated_at} />}>
              <div className="grid grid-cols-2 gap-x-6 gap-y-4 md:grid-cols-3 xl:grid-cols-6">
                <Stat label="Letzter Lauf" value={fmtRelative(r.started_at)} hint={`${fmtDateTime(r.started_at)} · ${r.trigger}`} />
                <Stat label="Ergebnis" value={<Badge tone={RUN_STATUS[r.status]?.tone ?? "neutral"}>{RUN_STATUS[r.status]?.label ?? r.status}</Badge>} hint={`${fmtNumber(r.summary.instrumente ?? 0, 0)} Instrumente`} />
                <Stat label="Prüfungen" value={fmtNumber(r.checks, 0)} hint={`${fmtNumber(r.ok, 0)} ok`} />
                <Stat label="Fehler" value={<span className={r.errors ? "text-down" : undefined}>{fmtNumber(r.errors, 0)}</span>} />
                <Stat label="Warnungen" value={<span className={r.warnings ? "text-warn" : undefined}>{fmtNumber(r.warnings, 0)}</span>} hint={`${fmtNumber(r.notices, 0)} Hinweise`} />
                <Stat label="Übersprungen" value={fmtNumber(r.skipped, 0)} hint="Quelle fehlt/gesperrt" />
              </div>
              {r.summary.fehler ? <p className="mt-3 text-sm text-down">Abbruch: {r.summary.fehler}</p> : null}
              <p className="mt-3 text-xs text-faint">
                Zeitplan: {d.schedule.map((s) => `${s.label} (${s.job})`).join(" · ")}. Abweichungen erzeugen eine Benachrichtigung.
              </p>
            </Panel>
            <Panel
              title="Befunde"
              actions={
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Lauf wählen"
                    className="h-8 rounded border border-line bg-surface px-2 text-xs"
                    value={runId ?? ""}
                    onChange={(e) => setRunId(e.target.value ? Number(e.target.value) : null)}
                  >
                    <option value="">neuester Lauf</option>
                    {d.runs.map((x) => (
                      <option key={x.id} value={x.id}>
                        {fmtDateTime(x.started_at)} · {RUN_STATUS[x.status]?.label ?? x.status}
                      </option>
                    ))}
                  </select>
                  <Segmented
                    ariaLabel="Bewertung filtern"
                    size="sm"
                    value={severity}
                    onChange={setSeverity}
                    options={[
                      { value: "", label: "alle Abweichungen" },
                      { value: "fehler", label: "Fehler" },
                      { value: "warnung", label: "Warnungen" },
                      { value: "hinweis", label: "Hinweise" },
                    ]}
                  />
                </div>
              }
            >
              <ReconcileFindingsTable rows={d.findings} />
            </Panel>
            <Panel title="Prüfungen dieses Laufs">
              <DataTable
                caption="Prüfungen je Art"
                columns={[
                  { key: "k", header: "Prüfung", cell: (x) => label(x[0]), sortValue: (x) => label(x[0]) },
                  ...(["ok", "hinweis", "warnung", "fehler", "uebersprungen"] as const).map((s) => ({
                    key: s,
                    header: s === "uebersprungen" ? "übersprungen" : (SEVERITY[s]?.label ?? s),
                    align: "right" as const,
                    cell: (x: [string, Record<string, unknown>]) => fmtNumber(Number(x[1][s] ?? 0), 0),
                  })),
                  {
                    key: "src",
                    header: "Quellen / Gründe",
                    hideBelow: "md",
                    cell: (x) => {
                      const v = x[1] as { quellen?: string[]; uebersprungen_gruende?: Record<string, number> };
                      const reasons = Object.entries(v.uebersprungen_gruende ?? {}).map(([k, n]) => `${k} (${n})`);
                      return <span className="text-xs text-muted">{[...(v.quellen ?? []), ...reasons].join(" · ") || "–"}</span>;
                    },
                  },
                ]}
                rows={checks}
                rowKey={(x) => x[0]}
                dense
              />
            </Panel>
          </div>
        );
      }}
    </Query>
  );
}

// --------------------------------------------------------------------------- Aktualität & Qualität
export function AdminFreshness() {
  const f = useApi<FreshnessView>("/v1/admin/freshness", { refetchInterval: 60_000 });
  const ql = useApi<QualityView>("/v1/admin/quality", { refetchInterval: 120_000 });
  const p = useApi<{ generated_at: string; items: ProviderRow[] }>("/v1/admin/providers", { refetchInterval: 120_000 });
  return (
    <div className="flex flex-col gap-6">
      <Query q={f}>
        {(d) => (
          <>
            <Panel title="Aktualität je Anlageklasse" actions={<Stand at={d.generated_at} />}>
              <DataTable
                caption="Aktualität je Anlageklasse"
                columns={[
                  { key: "c", header: "Anlageklasse", cell: (r) => ASSET[r.asset_class] ?? r.asset_class, sortValue: (r) => r.asset_class },
                  { key: "n", header: "Instrumente", align: "right", cell: (r) => fmtNumber(r.instruments, 0) },
                  ...["live", "verzoegert", "schluss", "veraltet", "keine_quelle"].map((k) => ({
                    key: k,
                    header: FRESH[k],
                    align: "right" as const,
                    cell: (r: FreshnessView["by_class"][number]) => (r.shares[k] ? `${fmtNumber(r.shares[k], 1)} %` : "–"),
                  })),
                  { key: "o", header: "Ältester Kurs", cell: (r) => (r.oldest_event_time ? fmtDateTime(r.oldest_event_time) : "–"), hideBelow: "md" },
                ]}
                rows={d.by_class}
                rowKey="asset_class"
                dense
                empty={<Empty title="Keine aktiven Instrumente" />}
              />
            </Panel>
            <div className="grid gap-6 lg:grid-cols-2">
              <Panel title="Älteste Kurse">
                <DataTable
                  caption="Älteste Kurse"
                  columns={[
                    { key: "t", header: "Instrument", cell: (r) => <span className="font-mono text-xs">{r.ticker}</span> },
                    { key: "z", header: "Kurszeit", cell: (r) => fmtDateTime(r.event_time) },
                    { key: "a", header: "Alter", align: "right", cell: (r) => fmtAge(r.age_seconds) },
                    { key: "s", header: "Status", cell: (r) => r.label },
                    { key: "q", header: "Quelle", cell: (r) => r.provider ?? "–", hideBelow: "sm" },
                  ]}
                  rows={d.oldest}
                  rowKey="instrument_id"
                  dense
                  empty={<Empty title="Noch keine Kurse" />}
                />
              </Panel>
              <Panel title="Instrumente ohne Daten">
                <KeyValue
                  columns={2}
                  items={[
                    { label: "ohne Kurs", value: fmtNumber(d.without_quote.count, 0) },
                    { label: "ohne Tageskerzen", value: fmtNumber(d.without_daily_bars.count, 0) },
                  ]}
                />
                {d.without_quote.items.length ? (
                  <p className="mt-3 text-xs text-muted">Ohne Kurs: {d.without_quote.items.slice(0, 40).map((x) => x.ticker).join(", ")}</p>
                ) : null}
              </Panel>
            </div>
          </>
        )}
      </Query>
      <Query q={ql}>
        {(d) => (
          <Panel title="Datenqualität" actions={<Stand at={d.generated_at} />}>
            <KeyValue
              columns={3}
              items={[
                { label: "Offene Quarantäne", value: fmtNumber(d.quarantine.open, 0) },
                { label: "Erledigt (7 Tage)", value: fmtNumber(d.quarantine.resolved_7d, 0) },
                { label: "Offene Ausreißer", value: fmtNumber(d.outliers.open, 0) },
                ...Object.entries(d.quarantine.by_code).map(([k, v]) => ({ label: `Grund: ${k}`, value: fmtNumber(v, 0) })),
              ]}
            />
            <p className="mt-3 text-xs text-muted">
              Letzte Qualitätsprüfungen:{" "}
              {d.quality_runs.length
                ? d.quality_runs
                    .slice(0, 3)
                    .map((r) => `${fmtDateTime(r.finished_at)} – ${Object.entries(r.result).map(([k, v]) => `${k} ${String(v)}`).join(", ") || r.status}`)
                    .join(" · ")
                : "noch keine"}
            </p>
          </Panel>
        )}
      </Query>
      <Query q={p}>
        {(d) => (
          <Panel title="Datenquellen: Lizenz und Abrufe" actions={<Stand at={d.generated_at} />}>
            <DataTable
              caption="Datenquellen mit Lizenz, öffentlicher Anzeige und letztem Erfolg"
              columns={[
                { key: "p", header: "Anbieter", cell: (r) => r.label, sortValue: (r) => r.label },
                { key: "a", header: "Aktiv", cell: (r) => (r.active ? <Badge tone="positive">aktiv</Badge> : <Badge tone="neutral">{r.enabled ? "nicht konfiguriert" : "aus"}</Badge>) },
                { key: "l", header: "Lizenz", cell: (r) => <span className="text-xs">{r.license}</span>, hideBelow: "sm" },
                { key: "o", header: "Öffentlich", cell: (r) => (r.public_display ? "ja" : "nur Eigentümer") },
                { key: "k", header: "Schlüssel", cell: (r) => (r.key_configured === null ? "nicht nötig" : r.key_configured ? "konfiguriert" : r.key_required ? "fehlt" : "optional"), hideBelow: "md" },
                { key: "c", header: "Abrufe heute", align: "right", cell: (r) => (r.daily_limit ? `${fmtNumber(r.calls_today, 0)} / ${fmtNumber(r.daily_limit, 0)}` : fmtNumber(r.calls_today, 0)) },
                { key: "e", header: "Fehlerquote 7 T.", align: "right", cell: (r) => (r.error_rate_7d === null ? "–" : fmtPct(r.error_rate_7d * 100, 1, false)), hideBelow: "md" },
                { key: "s", header: "Letzter Erfolg", cell: (r) => (r.last_success_at ? `${fmtRelative(r.last_success_at)} (${r.last_success_kind})` : "–"), hideBelow: "lg" },
              ]}
              rows={d.items}
              rowKey="provider"
              dense
            />
          </Panel>
        )}
      </Query>
    </div>
  );
}

// --------------------------------------------------------------------------- Nutzer & Sicherheit
export function AdminUsersSecurity() {
  const u = useApi<UsersView>("/v1/admin/users", { refetchInterval: 120_000 });
  const s = useApi<SecurityView>("/v1/admin/security", { refetchInterval: 60_000 });
  return (
    <div className="flex flex-col gap-6">
      <Query q={u}>
        {(d) => (
          <Panel title="Nutzer" actions={<Stand at={d.generated_at} />}>
            <div className="grid grid-cols-2 gap-x-6 gap-y-4 md:grid-cols-3 xl:grid-cols-6">
              <Stat label="Konten" value={fmtNumber(d.total, 0)} hint={Object.entries(d.by_role).map(([k, v]) => `${k} ${v}`).join(" · ")} />
              <Stat label="Neu (7 Tage)" value={fmtNumber(d.new_7d, 0)} />
              <Stat label="Aktive Sitzungen" value={fmtNumber(d.sessions_active, 0)} hint={`${fmtNumber(d.users_active, 0)} Nutzer`} />
              <Stat label="Aktiv (24 h)" value={fmtNumber(d.users_seen_24h, 0)} />
              <Stat label="Gesperrt" value={fmtNumber(d.locked.length, 0)} />
              {d.email_verified !== undefined ? <Stat label="E-Mail bestätigt" value={fmtNumber(d.email_verified, 0)} /> : null}
            </div>
            <p className="mt-3 text-xs text-muted">
              Registrierungen je Tag (30 Tage):{" "}
              {d.registrations.filter((r) => r.count).map((r) => `${r.day.slice(8, 10)}.${r.day.slice(5, 7)}. ${r.count}`).join(" · ") || "keine"}
            </p>
            {d.locked.length ? (
              <p className="mt-2 text-xs text-warn">
                Gesperrt: {d.locked.map((x) => `${x.username} bis ${fmtDateTime(x.locked_until)}`).join(" · ")}
              </p>
            ) : null}
          </Panel>
        )}
      </Query>
      <Query q={s}>
        {(d) => (
          <Panel title="Sicherheit" actions={<Stand at={d.generated_at} />}>
            <KeyValue
              columns={3}
              items={[
                { label: "Fehlgeschlagene Anmeldungen (24 h)", value: fmtNumber(d.failed_logins_24h, 0) },
                { label: "Fehlgeschlagene Anmeldungen (7 Tage)", value: fmtNumber(d.failed_logins_7d, 0) },
                { label: "Kontosperren (7 Tage)", value: fmtNumber(d.lockouts_7d, 0) },
                { label: "Erfolgreiche Anmeldungen (24 h)", value: fmtNumber(d.logins_ok_24h, 0) },
                { label: "Häufigste IPs (24 h)", value: d.top_ips_24h.map((x) => `${x.ip} (${x.count})`).join(", ") || "–" },
              ]}
            />
            <div className="mt-3">
              <DataTable
                caption="Sicherheitsrelevante Ereignisse"
                columns={[
                  { key: "ts", header: "Zeit", cell: (r) => fmtDateTime(r.ts), width: 150 },
                  { key: "a", header: "Aktion", cell: (r) => <span className="font-mono text-xs">{r.action}</span> },
                  { key: "t", header: "Ziel", cell: (r) => r.target ?? "–", hideBelow: "sm" },
                  { key: "ip", header: "IP", cell: (r) => <span className="font-mono text-xs">{r.ip ?? "–"}</span>, hideBelow: "md" },
                ]}
                rows={d.recent}
                rowKey="id"
                dense
                empty={<Empty title="Keine Ereignisse" />}
              />
            </div>
          </Panel>
        )}
      </Query>
    </div>
  );
}
