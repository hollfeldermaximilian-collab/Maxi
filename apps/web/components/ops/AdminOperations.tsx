"use client";
/**
 * Admin › Betrieb (F-OPS): Worker, Queue-Lag, Jobs, Dead-Letter mit Retry, Zeitpläne,
 * Circuit Breaker und Kennzahlen. Daten aus /v1/system/* (nur angemeldet, Aktionen nur Admin).
 * Live: Kanal "jobs" aktualisiert die Ansichten (gedrosselt), sonst Polling.
 */
import { useQueryClient } from "@tanstack/react-query";
import { Play, RefreshCw, RotateCcw, Pause, ChevronLeft, ChevronRight } from "lucide-react";
import { useMemo, useRef, useState, type ReactNode } from "react";

import { useApi, useApiMutation, keyMatches, errorMessage } from "@/lib/api";
import { fmtAge, fmtDateTime, fmtNumber, fmtPct, fmtRelative } from "@/lib/format";
import { useStream } from "@/lib/stream";
import {
  Badge,
  Button,
  DataTable,
  Dialog,
  Empty,
  ErrorState,
  Field,
  Loading,
  Panel,
  Select,
  Stat,
  Tabs,
  Textarea,
  type BadgeTone,
  type Column,
} from "@/components/ui";

// ─────────────────────────────────────────────────────────────── Typen (Antworten /v1/system/*)
type JobStatus = "queued" | "running" | "done" | "failed" | "dead";

type JobView = {
  id: number;
  name: string;
  queue: string;
  status: JobStatus;
  priority: number;
  attempts: number;
  max_attempts: number;
  run_after: string | null;
  created_at: string | null;
  started_at: string | null;
  finished_at: string | null;
  duration_ms: number | null;
  locked_by: string | null;
  heartbeat_at: string | null;
  idem_key: string | null;
  error: string | null;
};
type JobDetail = JobView & { payload: unknown; result: unknown; last_error: string | null };
type JobPage = { items: JobView[]; next_cursor: string | null; total: number | null };

type WorkerView = {
  worker_id: string;
  hostname: string;
  pid: number;
  started_at: string | null;
  last_seen_at: string | null;
  age_seconds: number;
  queues: string[] | Record<string, number> | null;
  running: number;
  scheduler: boolean;
  version: string | null;
  stopped_at: string | null;
  alive: boolean;
  modules?: { loaded?: string[]; missing?: string[]; errors?: Record<string, string> | string[] };
};

type CircuitView = {
  provider: string;
  state: "closed" | "open" | "half_open";
  failures: number;
  opens: number;
  total_opens: number;
  opened_at: string | null;
  next_attempt_at: string | null;
  last_failure_at: string | null;
  last_error: string | null;
};

type ScheduleView = {
  name: string;
  queue: string;
  schedule: { type: string; text: string };
  market_hours: string | string[] | null;
  paused: boolean;
  last_slot: string | null;
  last_enqueued_at: string | null;
  last_job_id: number | null;
  last_skip_reason: string | null;
  next_run_at: string | null;
};

type RegistryItem = { name: string; queue: string; schedule: { text: string }; description: string | null };

type JobStat = {
  done?: number;
  dead?: number;
  failed?: number;
  retried?: number;
  retrying?: number;
  error_rate: number;
  p50_ms: number | null;
  p95_ms: number | null;
};
type ProviderUsage = {
  calls: number;
  errors: number;
  rate_limited: number;
  error_rate: number;
  est_cost_usd: number;
  avg_latency_ms: number | null;
  last_call_at: string | null;
  last_error: string | null;
};
type Metrics = {
  generated_at: string;
  data_age: {
    instruments_active: number;
    instruments_with_quote: number;
    instruments_without_source?: number;
    by_asset_class: Record<
      string,
      { count: number; status: Record<string, number>; median_age_seconds: number | null; max_age_seconds: number | null }
    >;
    by_provider: Record<string, { count: number; last_received_at: string | null; age_seconds: number | null }>;
  };
  queue: {
    by_queue: Record<string, { counts: Partial<Record<JobStatus, number>>; lag_seconds: number }>;
    queued_due: number;
    running: number;
    dead: number;
    max_lag_seconds: number;
    oldest_running_seconds: number | null;
  };
  jobs: { window_hours: number; by_job: Record<string, JobStat>; error_rate: number };
  providers: Record<string, ProviderUsage>;
  budget: { state: string; spent_usd?: number; soft_usd?: number; hard_usd?: number };
  workers: WorkerView[];
  worker_heartbeat_age_seconds: number | null;
  circuits: CircuitView[];
  error_logs_24h: number;
};

// ─────────────────────────────────────────────────────────────── Hilfen
const STATUS_LABEL: Record<JobStatus, string> = {
  queued: "wartend",
  running: "läuft",
  done: "erledigt",
  failed: "fehlgeschlagen",
  dead: "Dead-Letter",
};
const STATUS_TONE: Record<JobStatus, BadgeTone> = {
  queued: "neutral",
  running: "info",
  done: "positive",
  failed: "warning",
  dead: "negative",
};
const CIRCUIT: Record<CircuitView["state"], { label: string; tone: BadgeTone }> = {
  closed: { label: "geschlossen", tone: "positive" },
  half_open: { label: "Probelauf", tone: "warning" },
  open: { label: "offen", tone: "negative" },
};
const SKIP_REASON: Record<string, string> = {
  pausiert: "pausiert",
  markt_geschlossen: "Markt geschlossen",
  deaktiviert: "Intervall 0 (deaktiviert)",
  erststart_alt: "beim Erststart zu alt",
};
const FRESH_LABEL: Record<string, string> = {
  live: "live",
  verzoegert: "verzögert",
  schluss: "Schluss",
  veraltet: "veraltet",
  keine_quelle: "keine Quelle",
  demo: "Demo",
};

const SYSTEM = "/v1/system";

function StatusBadge({ status }: { status: JobStatus }) {
  return <Badge tone={STATUS_TONE[status] ?? "neutral"}>{STATUS_LABEL[status] ?? status}</Badge>;
}

function fmtMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) return "–";
  return ms < 1000 ? `${fmtNumber(ms, 0)} ms` : `${fmtNumber(ms / 1000, 1)} s`;
}

function when(iso: string | null): ReactNode {
  if (!iso) return <span className="text-faint">–</span>;
  return (
    <time dateTime={iso} title={fmtDateTime(iso)}>
      {fmtRelative(iso)}
    </time>
  );
}

function Pre({ value }: { value: unknown }) {
  if (value === null || value === undefined || value === "") return <span className="text-faint">–</span>;
  const text = typeof value === "string" ? value : JSON.stringify(value, null, 2);
  return (
    <pre className="max-h-64 overflow-auto rounded border border-line bg-surface-2 p-2 font-mono text-xs whitespace-pre-wrap break-all text-muted">
      {text}
    </pre>
  );
}

/** Aktualisiert alle /v1/system-Abfragen bei Job-Ereignissen (höchstens alle 3 s). */
function useJobEventsRefresh() {
  const qc = useQueryClient();
  const last = useRef(0);
  useStream(["jobs"], () => {
    const now = Date.now();
    if (now - last.current < 3000) return;
    last.current = now;
    void qc.invalidateQueries({ predicate: (q) => keyMatches(q.queryKey, [SYSTEM]) });
  });
}

// ─────────────────────────────────────────────────────────────── Hauptkomponente
export function AdminOperations() {
  const [tab, setTab] = useState("uebersicht");
  const metrics = useApi<Metrics>(`${SYSTEM}/metrics`, { refetchInterval: 15_000 });
  useJobEventsRefresh();

  const m = metrics.data;
  const alive = m?.workers.filter((w) => w.alive) ?? [];
  const openCircuits = m?.circuits.filter((c) => c.state !== "closed").length ?? 0;

  return (
    <Panel
      title="Betrieb"
      id="betrieb"
      actions={
        <Button size="sm" variant="ghost" onClick={() => metrics.refetch()} loading={metrics.isFetching} aria-label="Betriebsdaten aktualisieren">
          <RefreshCw aria-hidden /> Aktualisieren
        </Button>
      }
      footer={m ? <span className="text-xs text-faint">Stand {fmtDateTime(m.generated_at)}</span> : null}
    >
      {metrics.isLoading ? (
        <Loading rows={4} />
      ) : metrics.isError ? (
        <ErrorState error={metrics.error} retry={() => metrics.refetch()} />
      ) : m ? (
        <div className="grid grid-cols-2 gap-x-6 gap-y-4 pb-4 sm:grid-cols-3 lg:grid-cols-6">
          <Stat
            label="Worker"
            value={
              alive.length ? (
                <span className="text-up">{alive.length} aktiv</span>
              ) : (
                <span className="text-down">keiner aktiv</span>
              )
            }
            hint={m.worker_heartbeat_age_seconds !== null ? `Heartbeat vor ${fmtAge(m.worker_heartbeat_age_seconds)}` : "noch nie gemeldet"}
          />
          <Stat
            label="Queue-Lag"
            value={fmtAge(m.queue.max_lag_seconds)}
            hint={`${fmtNumber(m.queue.queued_due, 0)} fällig · ${fmtNumber(m.queue.running, 0)} laufend`}
          />
          <Stat
            label="Dead-Letter"
            value={<span className={m.queue.dead ? "text-down" : undefined}>{fmtNumber(m.queue.dead, 0)}</span>}
            hint="endgültig fehlgeschlagen"
          />
          <Stat
            label={`Fehlerquote ${m.jobs.window_hours} h`}
            value={fmtPct(m.jobs.error_rate * 100, 1, false)}
            hint={`${fmtNumber(m.error_logs_24h, 0)} Fehler-Logs`}
          />
          <Stat
            label="Circuit Breaker"
            value={
              openCircuits ? <span className="text-warn">{openCircuits} nicht geschlossen</span> : <span className="text-up">alle geschlossen</span>
            }
            hint={`${m.circuits.length} Anbieter überwacht`}
          />
          <Stat
            label="Kosten (Monat)"
            value={m.budget.spent_usd !== undefined ? `${fmtNumber(m.budget.spent_usd, 2)} USD` : "–"}
            hint={
              m.budget.soft_usd !== undefined
                ? `Grenze ${fmtNumber(m.budget.soft_usd, 0)} / ${fmtNumber(m.budget.hard_usd ?? null, 0)} USD · ${
                    m.budget.state === "ok" ? "im Rahmen" : m.budget.state === "soft" ? "weiche Grenze erreicht" : m.budget.state === "hard" ? "harte Grenze erreicht" : m.budget.state
                  }`
                : "Budget nicht lesbar"
            }
          />
        </div>
      ) : null}

      <Tabs
        ariaLabel="Betriebsbereiche"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "uebersicht", label: "Übersicht" },
          { id: "jobs", label: "Jobs" },
          { id: "dead", label: "Dead-Letter", badge: m?.queue.dead ? <Badge tone="negative">{m.queue.dead}</Badge> : undefined },
          { id: "zeitplaene", label: "Zeitpläne" },
          { id: "circuits", label: "Circuit Breaker", badge: openCircuits ? <Badge tone="warning">{openCircuits}</Badge> : undefined },
          { id: "metriken", label: "Metriken" },
        ]}
      />
      <div className="pt-4">
        {tab === "uebersicht" && <Overview m={m} loading={metrics.isLoading} />}
        {tab === "jobs" && <JobsTab />}
        {tab === "dead" && <DeadLetterTab />}
        {tab === "zeitplaene" && <SchedulesTab />}
        {tab === "circuits" && <CircuitsTab />}
        {tab === "metriken" && <MetricsTab m={m} loading={metrics.isLoading} />}
      </div>
    </Panel>
  );
}

// ─────────────────────────────────────────────────────────────── Übersicht
function Overview({ m, loading }: { m: Metrics | undefined; loading: boolean }) {
  const workerCols: Column<WorkerView>[] = [
    {
      key: "state",
      header: "Status",
      cell: (w) => (w.alive ? <Badge tone="positive">aktiv</Badge> : w.stopped_at ? <Badge>beendet</Badge> : <Badge tone="negative">ohne Heartbeat</Badge>),
      sortValue: (w) => (w.alive ? 0 : 1),
    },
    { key: "host", header: "Worker", cell: (w) => <span className="font-mono text-xs">{w.hostname} · {w.pid}</span> },
    { key: "seen", header: "Heartbeat", cell: (w) => `vor ${fmtAge(w.age_seconds)}`, sortValue: (w) => w.age_seconds, align: "right" },
    { key: "running", header: "Laufend", cell: (w) => fmtNumber(w.running, 0), align: "right" },
    { key: "sched", header: "Scheduler", cell: (w) => (w.scheduler ? "ja" : "nein"), hideBelow: "sm" },
    {
      key: "modules",
      header: "Job-Module",
      hideBelow: "md",
      cell: (w) => {
        const loaded = w.modules?.loaded?.length ?? 0;
        const missing = w.modules?.missing?.length ?? 0;
        const errs = w.modules?.errors ? Object.keys(w.modules.errors).length : 0;
        return (
          <span className="text-xs text-muted">
            {loaded} geladen{missing ? ` · ${missing} fehlen` : ""}
            {errs ? <span className="text-down"> · {errs} fehlerhaft</span> : null}
          </span>
        );
      },
    },
    { key: "started", header: "Gestartet", cell: (w) => when(w.started_at), hideBelow: "lg" },
  ];
  const queues = Object.entries(m?.queue.by_queue ?? {}).map(([name, q]) => ({ name, ...q }));
  const queueCols: Column<(typeof queues)[number]>[] = [
    { key: "name", header: "Queue", cell: (q) => <span className="font-mono text-xs">{q.name}</span>, sortValue: (q) => q.name },
    { key: "lag", header: "Lag", cell: (q) => fmtAge(q.lag_seconds), sortValue: (q) => q.lag_seconds, align: "right" },
    { key: "queued", header: "wartend", cell: (q) => fmtNumber(q.counts.queued ?? 0, 0), align: "right" },
    { key: "running", header: "läuft", cell: (q) => fmtNumber(q.counts.running ?? 0, 0), align: "right" },
    { key: "done", header: "erledigt", cell: (q) => fmtNumber(q.counts.done ?? 0, 0), align: "right", hideBelow: "sm" },
    {
      key: "dead",
      header: "Dead-Letter",
      cell: (q) => <span className={q.counts.dead ? "text-down" : undefined}>{fmtNumber(q.counts.dead ?? 0, 0)}</span>,
      align: "right",
    },
  ];
  const classes = Object.entries(m?.data_age.by_asset_class ?? {}).map(([name, v]) => ({ name, ...v }));
  const classCols: Column<(typeof classes)[number]>[] = [
    { key: "name", header: "Anlageklasse", cell: (c) => c.name, sortValue: (c) => c.name },
    { key: "count", header: "Kurse", cell: (c) => fmtNumber(c.count, 0), align: "right" },
    { key: "median", header: "Alter (Median)", cell: (c) => fmtAge(c.median_age_seconds), sortValue: (c) => c.median_age_seconds, align: "right" },
    { key: "max", header: "Alter (max.)", cell: (c) => fmtAge(c.max_age_seconds), sortValue: (c) => c.max_age_seconds, align: "right", hideBelow: "sm" },
    {
      key: "status",
      header: "Frische",
      hideBelow: "md",
      cell: (c) => (
        <span className="flex flex-wrap gap-1">
          {Object.entries(c.status).map(([s, n]) => (
            <Badge key={s} tone={s === "live" ? "positive" : s === "veraltet" || s === "keine_quelle" ? "warning" : "neutral"}>
              {FRESH_LABEL[s] ?? s}: {n}
            </Badge>
          ))}
        </span>
      ),
    },
  ];
  if (loading) return <Loading rows={6} />;
  if (!m) return null;
  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="ops-worker">
        <h3 id="ops-worker" className="mb-2 text-sm font-medium text-fg">Worker</h3>
        <DataTable
          caption="Worker-Prozesse"
          columns={workerCols}
          rows={m.workers}
          rowKey="worker_id"
          dense
          empty={
            <Empty
              title="Kein Worker hat sich gemeldet"
              hint="Hintergrundjobs (Datenabrufe, Rankings, Alerts) laufen nur mit Worker: „python -m mi_worker“ bzw. Docker-Dienst „worker“ starten."
            />
          }
        />
      </section>
      <section aria-labelledby="ops-queues">
        <h3 id="ops-queues" className="mb-2 text-sm font-medium text-fg">Queues</h3>
        <DataTable caption="Queues mit Lag" columns={queueCols} rows={queues} rowKey="name" dense empty={<Empty title="Noch keine Jobs" />} />
      </section>
      <section aria-labelledby="ops-data">
        <h3 id="ops-data" className="mb-2 text-sm font-medium text-fg">
          Datenalter{" "}
          <span className="font-normal text-muted">
            · {fmtNumber(m.data_age.instruments_with_quote, 0)} von {fmtNumber(m.data_age.instruments_active, 0)} aktiven Instrumenten mit Kurs
          </span>
        </h3>
        <DataTable
          caption="Datenalter je Anlageklasse"
          columns={classCols}
          rows={classes}
          rowKey="name"
          dense
          empty={<Empty title="Keine Kursdaten" hint="Noch keine Quelle liefert Kurse – Einstellungen › Datenquellen." />}
        />
      </section>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────── Jobs
function JobsTab() {
  const [status, setStatus] = useState("");
  const [queue, setQueue] = useState("");
  const [cursors, setCursors] = useState<(string | null)[]>([null]);
  const [detail, setDetail] = useState<number | null>(null);
  const [runOpen, setRunOpen] = useState(false);
  const cursor = cursors[cursors.length - 1];
  const jobs = useApi<JobPage>(`${SYSTEM}/jobs`, {
    query: { status: status || undefined, queue: queue || undefined, cursor: cursor ?? undefined, limit: 50 },
    refetchInterval: 20_000,
  });
  const registry = useApi<{ items: RegistryItem[] }>(`${SYSTEM}/jobs/registry`);
  const queues = useMemo(
    () => Array.from(new Set((registry.data?.items ?? []).map((r) => r.queue))).sort(),
    [registry.data],
  );
  const reset = () => setCursors([null]);

  const cols: Column<JobView>[] = [
    { key: "id", header: "ID", cell: (j) => <span className="font-mono text-xs">{j.id}</span>, sortValue: (j) => j.id, align: "right" },
    { key: "name", header: "Job", cell: (j) => <span className="font-mono text-xs">{j.name}</span>, sortValue: (j) => j.name },
    { key: "status", header: "Status", cell: (j) => <StatusBadge status={j.status} />, sortValue: (j) => j.status },
    { key: "queue", header: "Queue", cell: (j) => j.queue, hideBelow: "md" },
    { key: "att", header: "Versuche", cell: (j) => `${j.attempts}/${j.max_attempts}`, align: "right", hideBelow: "sm" },
    { key: "run", header: "Fällig/gestartet", cell: (j) => when(j.started_at ?? j.run_after), hideBelow: "md" },
    { key: "dur", header: "Dauer", cell: (j) => fmtMs(j.duration_ms), sortValue: (j) => j.duration_ms, align: "right", hideBelow: "sm" },
    {
      key: "err",
      header: "Fehler",
      hideBelow: "lg",
      cell: (j) => (j.error ? <span className="line-clamp-1 text-xs text-down" title={j.error}>{j.error}</span> : null),
    },
  ];

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Status" htmlFor="ops-filter-status">
          <Select
            id="ops-filter-status"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              reset();
            }}
            options={[{ value: "", label: "alle" }, ...Object.entries(STATUS_LABEL).map(([value, label]) => ({ value, label }))]}
          />
        </Field>
        <Field label="Queue" htmlFor="ops-filter-queue">
          <Select
            id="ops-filter-queue"
            value={queue}
            onChange={(e) => {
              setQueue(e.target.value);
              reset();
            }}
            options={[{ value: "", label: "alle" }, ...queues.map((q) => ({ value: q, label: q }))]}
          />
        </Field>
        <div className="ml-auto">
          <Button variant="primary" size="sm" onClick={() => setRunOpen(true)} disabled={!registry.data?.items.length}>
            <Play aria-hidden /> Job jetzt ausführen
          </Button>
        </div>
      </div>
      {jobs.isError ? (
        <ErrorState error={jobs.error} retry={() => jobs.refetch()} />
      ) : (
        <DataTable
          caption="Jobs (neueste zuerst)"
          columns={cols}
          rows={jobs.data?.items ?? []}
          rowKey="id"
          loading={jobs.isLoading}
          onRowClick={(j) => setDetail(j.id)}
          dense
          empty={<Empty title="Keine Jobs für diesen Filter" />}
        />
      )}
      <div className="flex items-center justify-between text-xs text-muted">
        <span>{jobs.data?.total !== null && jobs.data?.total !== undefined ? `${fmtNumber(jobs.data.total, 0)} Jobs` : ""}</span>
        <span className="flex gap-2">
          <Button size="sm" variant="ghost" disabled={cursors.length <= 1} onClick={() => setCursors((c) => c.slice(0, -1))} aria-label="Vorherige Seite">
            <ChevronLeft aria-hidden /> Zurück
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={!jobs.data?.next_cursor}
            onClick={() => setCursors((c) => [...c, jobs.data?.next_cursor ?? null])}
            aria-label="Nächste Seite"
          >
            Weiter <ChevronRight aria-hidden />
          </Button>
        </span>
      </div>
      <JobDetailDialog id={detail} onClose={() => setDetail(null)} />
      <RunJobDialog open={runOpen} onClose={() => setRunOpen(false)} items={registry.data?.items ?? []} />
    </div>
  );
}

function RetryButton({ job, onDone }: { job: Pick<JobView, "id" | "status">; onDone?: () => void }) {
  const retry = useApiMutation<void, JobView>("POST", `${SYSTEM}/jobs/${job.id}/retry`, { invalidate: [SYSTEM] });
  if (job.status !== "dead" && job.status !== "failed") return null;
  return (
    <span className="inline-flex items-center gap-2">
      <Button
        size="sm"
        variant="secondary"
        loading={retry.isPending}
        onClick={(e) => {
          e.stopPropagation();
          retry.mutate(undefined, { onSuccess: () => onDone?.() });
        }}
      >
        <RotateCcw aria-hidden /> Erneut versuchen
      </Button>
      {retry.isError ? <span className="text-xs text-down">{errorMessage(retry.error)}</span> : null}
    </span>
  );
}

function JobDetailDialog({ id, onClose }: { id: number | null; onClose: () => void }) {
  const job = useApi<JobDetail>(id !== null ? `${SYSTEM}/jobs/${id}` : null);
  const j = job.data;
  return (
    <Dialog
      open={id !== null}
      onClose={onClose}
      title={j ? `Job #${j.id} · ${j.name}` : "Job"}
      size="lg"
      footer={j ? <RetryButton job={j} onDone={onClose} /> : null}
    >
      {job.isLoading ? (
        <Loading rows={5} />
      ) : job.isError ? (
        <ErrorState error={job.error} retry={() => job.refetch()} />
      ) : j ? (
        <div className="flex flex-col gap-3 text-sm">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            <dt className="text-muted">Status</dt>
            <dd><StatusBadge status={j.status} /></dd>
            <dt className="text-muted">Queue / Priorität</dt>
            <dd>{j.queue} · {j.priority}</dd>
            <dt className="text-muted">Versuche</dt>
            <dd>{j.attempts} von {j.max_attempts}</dd>
            <dt className="text-muted">Erstellt</dt>
            <dd>{fmtDateTime(j.created_at)}</dd>
            <dt className="text-muted">Fällig ab</dt>
            <dd>{fmtDateTime(j.run_after)}</dd>
            <dt className="text-muted">Gestartet / beendet</dt>
            <dd>{fmtDateTime(j.started_at)} · {fmtDateTime(j.finished_at)}</dd>
            <dt className="text-muted">Dauer</dt>
            <dd>{fmtMs(j.duration_ms)}</dd>
            <dt className="text-muted">Worker</dt>
            <dd className="font-mono text-xs break-all">{j.locked_by ?? "–"}</dd>
            <dt className="text-muted">Idempotenz</dt>
            <dd className="font-mono text-xs break-all">{j.idem_key ?? "–"}</dd>
          </dl>
          <div>
            <h4 className="mb-1 text-xs font-medium text-muted">Parameter</h4>
            <Pre value={j.payload} />
          </div>
          <div>
            <h4 className="mb-1 text-xs font-medium text-muted">Ergebnis</h4>
            <Pre value={j.result} />
          </div>
          {j.last_error ? (
            <div>
              <h4 className="mb-1 text-xs font-medium text-muted">Letzter Fehler (Geheimnisse geschwärzt)</h4>
              <Pre value={j.last_error} />
            </div>
          ) : null}
        </div>
      ) : null}
    </Dialog>
  );
}

function RunJobDialog({ open, onClose, items }: { open: boolean; onClose: () => void; items: RegistryItem[] }) {
  const [name, setName] = useState("");
  const [payload, setPayload] = useState("{}");
  const [parseError, setParseError] = useState<string | null>(null);
  const run = useApiMutation<{ name: string; payload: Record<string, unknown> }, { job_id: number | null }>(
    "POST",
    `${SYSTEM}/jobs/run`,
    { invalidate: [SYSTEM] },
  );
  const selected = items.find((i) => i.name === name);
  const submit = () => {
    let body: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(payload || "{}");
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Objekt erwartet");
      body = parsed as Record<string, unknown>;
    } catch {
      setParseError("Parameter müssen ein JSON-Objekt sein, z. B. {} oder {\"symbol\": \"SAP\"}.");
      return;
    }
    setParseError(null);
    run.mutate({ name, payload: body });
  };
  const close = () => {
    run.reset();
    setParseError(null);
    onClose();
  };
  return (
    <Dialog
      open={open}
      onClose={close}
      title="Job jetzt ausführen"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={close}>Schließen</Button>
          <Button variant="primary" onClick={submit} disabled={!name} loading={run.isPending}>
            <Play aria-hidden /> In die Queue stellen
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-3">
        <Field label="Job" htmlFor="ops-run-name" hint={selected ? `${selected.description ?? ""} · Queue ${selected.queue} · ${selected.schedule.text}` : undefined}>
          <Select
            id="ops-run-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Job wählen …"
            options={items.map((i) => ({ value: i.name, label: i.name }))}
          />
        </Field>
        <Field label="Parameter (JSON)" htmlFor="ops-run-payload" error={parseError ?? undefined} hint="Meist leer lassen ({}).">
          <Textarea id="ops-run-payload" value={payload} onChange={(e) => setPayload(e.target.value)} rows={4} className="font-mono text-xs" spellCheck={false} />
        </Field>
        {run.isSuccess ? (
          <p role="status" className="text-sm text-up">
            Eingereiht{run.data?.job_id ? ` als Job #${run.data.job_id}` : ""}. Der Worker startet ihn in Kürze.
          </p>
        ) : null}
        {run.isError ? <p role="alert" className="text-sm text-down">{errorMessage(run.error)}</p> : null}
      </div>
    </Dialog>
  );
}

// ─────────────────────────────────────────────────────────────── Dead-Letter
function DeadLetterTab() {
  const dl = useApi<{ items: JobView[] }>(`${SYSTEM}/dead-letter`, { query: { limit: 200 }, refetchInterval: 30_000 });
  const [detail, setDetail] = useState<number | null>(null);
  const cols: Column<JobView>[] = [
    { key: "id", header: "ID", cell: (j) => <span className="font-mono text-xs">{j.id}</span>, sortValue: (j) => j.id, align: "right" },
    { key: "name", header: "Job", cell: (j) => <span className="font-mono text-xs">{j.name}</span>, sortValue: (j) => j.name },
    { key: "status", header: "Status", cell: (j) => <StatusBadge status={j.status} /> },
    { key: "fin", header: "Aufgegeben", cell: (j) => when(j.finished_at), sortValue: (j) => j.finished_at, hideBelow: "sm" },
    { key: "att", header: "Versuche", cell: (j) => `${j.attempts}/${j.max_attempts}`, align: "right", hideBelow: "md" },
    {
      key: "err",
      header: "Fehler",
      hideBelow: "md",
      cell: (j) => <span className="line-clamp-2 text-xs text-down" title={j.error ?? undefined}>{j.error ?? "–"}</span>,
    },
    { key: "act", header: "", srHeader: "Aktion", cell: (j) => <RetryButton job={j} />, align: "right" },
  ];
  if (dl.isError) return <ErrorState error={dl.error} retry={() => dl.refetch()} />;
  return (
    <>
      <DataTable
        caption="Dead-Letter: endgültig fehlgeschlagene Jobs"
        columns={cols}
        rows={dl.data?.items ?? []}
        rowKey="id"
        loading={dl.isLoading}
        onRowClick={(j) => setDetail(j.id)}
        dense
        empty={<Empty title="Dead-Letter ist leer" hint="Alle Jobs wurden erfolgreich oder innerhalb ihrer Wiederholungen abgeschlossen." />}
      />
      <JobDetailDialog id={detail} onClose={() => setDetail(null)} />
    </>
  );
}

// ─────────────────────────────────────────────────────────────── Zeitpläne
function ScheduleActions({ s }: { s: ScheduleView }) {
  const toggle = useApiMutation<void, unknown>("POST", `${SYSTEM}/schedules/${encodeURIComponent(s.name)}/${s.paused ? "resume" : "pause"}`, {
    invalidate: [SYSTEM],
  });
  const run = useApiMutation<{ name: string; payload: Record<string, unknown> }, { job_id: number | null }>("POST", `${SYSTEM}/jobs/run`, {
    invalidate: [SYSTEM],
  });
  return (
    <span className="inline-flex flex-wrap items-center justify-end gap-1.5">
      <Button size="sm" variant="ghost" loading={run.isPending} onClick={() => run.mutate({ name: s.name, payload: {} })} title="Sofort einreihen">
        <Play aria-hidden /> Jetzt
      </Button>
      <Button size="sm" variant="ghost" loading={toggle.isPending} onClick={() => toggle.mutate(undefined)}>
        {s.paused ? <Play aria-hidden /> : <Pause aria-hidden />} {s.paused ? "Fortsetzen" : "Pausieren"}
      </Button>
      {run.isSuccess ? <span role="status" className="text-xs text-up">eingereiht</span> : null}
      {run.isError || toggle.isError ? <span role="alert" className="text-xs text-down">{errorMessage(run.error ?? toggle.error)}</span> : null}
    </span>
  );
}

function SchedulesTab() {
  const sch = useApi<{ items: ScheduleView[] }>(`${SYSTEM}/schedules`, { refetchInterval: 30_000 });
  const cols: Column<ScheduleView>[] = [
    { key: "name", header: "Job", cell: (s) => <span className="font-mono text-xs">{s.name}</span>, sortValue: (s) => s.name },
    {
      key: "plan",
      header: "Zeitplan",
      cell: (s) => (
        <span className="text-xs">
          {s.schedule.text}
          {s.market_hours ? <span className="text-muted"> · nur Handelszeit</span> : null}
        </span>
      ),
      hideBelow: "sm",
    },
    {
      key: "next",
      header: "Nächste Ausführung",
      cell: (s) => (s.paused ? <Badge tone="warning">pausiert</Badge> : s.next_run_at ? <span title={fmtDateTime(s.next_run_at)}>{fmtDateTime(s.next_run_at)}</span> : "–"),
      sortValue: (s) => (s.paused ? null : s.next_run_at),
    },
    { key: "last", header: "Zuletzt eingereiht", cell: (s) => when(s.last_enqueued_at), sortValue: (s) => s.last_enqueued_at, hideBelow: "md" },
    {
      key: "skip",
      header: "Letzter Hinweis",
      cell: (s) => (s.last_skip_reason ? <span className="text-xs text-muted">{SKIP_REASON[s.last_skip_reason] ?? s.last_skip_reason}</span> : null),
      hideBelow: "lg",
    },
    { key: "act", header: "", srHeader: "Aktionen", cell: (s) => <ScheduleActions s={s} />, align: "right" },
  ];
  if (sch.isError) return <ErrorState error={sch.error} retry={() => sch.refetch()} />;
  return (
    <DataTable
      caption="Zeitpläne mit nächster Ausführung"
      columns={cols}
      rows={sch.data?.items ?? []}
      rowKey="name"
      loading={sch.isLoading}
      initialSort={{ key: "next", dir: "asc" }}
      dense
      empty={<Empty title="Keine Zeitpläne registriert" hint="Job-Module werden beim Start des Workers geladen." />}
    />
  );
}

// ─────────────────────────────────────────────────────────────── Circuit Breaker
function CircuitReset({ c }: { c: CircuitView }) {
  const reset = useApiMutation<void, CircuitView>("POST", `${SYSTEM}/circuits/${encodeURIComponent(c.provider)}/reset`, {
    invalidate: [SYSTEM],
  });
  if (c.state === "closed" && c.failures === 0) return null;
  return (
    <span className="inline-flex items-center gap-2">
      <Button size="sm" variant="secondary" loading={reset.isPending} onClick={() => reset.mutate(undefined)}>
        <RotateCcw aria-hidden /> Zurücksetzen
      </Button>
      {reset.isError ? <span className="text-xs text-down">{errorMessage(reset.error)}</span> : null}
    </span>
  );
}

function CircuitsTab() {
  const cs = useApi<{ items: CircuitView[] }>(`${SYSTEM}/circuits`, { refetchInterval: 15_000 });
  const cols: Column<CircuitView>[] = [
    { key: "p", header: "Anbieter", cell: (c) => c.provider, sortValue: (c) => c.provider },
    {
      key: "s",
      header: "Zustand",
      cell: (c) => <Badge tone={CIRCUIT[c.state]?.tone ?? "neutral"}>{CIRCUIT[c.state]?.label ?? c.state}</Badge>,
      sortValue: (c) => (c.state === "open" ? 0 : c.state === "half_open" ? 1 : 2),
    },
    { key: "f", header: "Fehler in Folge", cell: (c) => fmtNumber(c.failures, 0), align: "right" },
    { key: "o", header: "Öffnungen", cell: (c) => fmtNumber(c.total_opens, 0), align: "right", hideBelow: "sm" },
    {
      key: "n",
      header: "Nächster Versuch",
      cell: (c) => (c.state === "open" && c.next_attempt_at ? fmtDateTime(c.next_attempt_at) : "–"),
      hideBelow: "sm",
    },
    {
      key: "e",
      header: "Letzter Fehler",
      hideBelow: "md",
      cell: (c) =>
        c.last_error ? (
          <span className="line-clamp-2 text-xs text-muted" title={c.last_error}>
            {c.last_failure_at ? `${fmtRelative(c.last_failure_at)}: ` : ""}
            {c.last_error}
          </span>
        ) : null,
    },
    { key: "a", header: "", srHeader: "Aktion", cell: (c) => <CircuitReset c={c} />, align: "right" },
  ];
  if (cs.isError) return <ErrorState error={cs.error} retry={() => cs.refetch()} />;
  return (
    <DataTable
      caption="Circuit Breaker je Datenanbieter"
      columns={cols}
      rows={cs.data?.items ?? []}
      rowKey="provider"
      loading={cs.isLoading}
      initialSort={{ key: "s", dir: "asc" }}
      dense
      empty={<Empty title="Noch keine Anbieteraufrufe erfasst" hint="Breaker entstehen beim ersten Abruf eines Anbieters." />}
    />
  );
}

// ─────────────────────────────────────────────────────────────── Metriken
function MetricsTab({ m, loading }: { m: Metrics | undefined; loading: boolean }) {
  const jobRows = Object.entries(m?.jobs.by_job ?? {}).map(([name, s]) => ({ name, ...s }));
  const jobCols: Column<(typeof jobRows)[number]>[] = [
    { key: "n", header: "Job", cell: (r) => <span className="font-mono text-xs">{r.name}</span>, sortValue: (r) => r.name },
    { key: "ok", header: "erledigt", cell: (r) => fmtNumber(r.done ?? 0, 0), sortValue: (r) => r.done ?? 0, align: "right" },
    { key: "err", header: "Fehler", cell: (r) => fmtNumber((r.dead ?? 0) + (r.failed ?? 0), 0), sortValue: (r) => (r.dead ?? 0) + (r.failed ?? 0), align: "right" },
    {
      key: "rate",
      header: "Fehlerquote",
      cell: (r) => <span className={r.error_rate > 0.2 ? "text-down" : undefined}>{fmtPct(r.error_rate * 100, 1, false)}</span>,
      sortValue: (r) => r.error_rate,
      align: "right",
    },
    { key: "p50", header: "p50", cell: (r) => fmtMs(r.p50_ms), sortValue: (r) => r.p50_ms, align: "right", hideBelow: "sm" },
    { key: "p95", header: "p95", cell: (r) => fmtMs(r.p95_ms), sortValue: (r) => r.p95_ms, align: "right", hideBelow: "sm" },
    { key: "retry", header: "wiederholt", cell: (r) => fmtNumber((r.retried ?? 0) + (r.retrying ?? 0), 0), align: "right", hideBelow: "md" },
  ];
  const provRows = Object.entries(m?.providers ?? {}).map(([name, p]) => ({ name, ...p }));
  const provCols: Column<(typeof provRows)[number]>[] = [
    { key: "n", header: "Anbieter", cell: (r) => r.name, sortValue: (r) => r.name },
    { key: "c", header: "Aufrufe heute", cell: (r) => fmtNumber(r.calls, 0), sortValue: (r) => r.calls, align: "right" },
    {
      key: "e",
      header: "Fehlerquote",
      cell: (r) => <span className={r.error_rate > 0.2 ? "text-down" : undefined}>{fmtPct(r.error_rate * 100, 1, false)}</span>,
      sortValue: (r) => r.error_rate,
      align: "right",
    },
    { key: "rl", header: "Rate-Limit", cell: (r) => fmtNumber(r.rate_limited, 0), align: "right", hideBelow: "sm" },
    { key: "l", header: "Latenz ⌀", cell: (r) => fmtMs(r.avg_latency_ms), sortValue: (r) => r.avg_latency_ms, align: "right", hideBelow: "sm" },
    { key: "k", header: "Kosten (geschätzt)", cell: (r) => `${fmtNumber(r.est_cost_usd, 2)} USD`, sortValue: (r) => r.est_cost_usd, align: "right", hideBelow: "md" },
    { key: "t", header: "Letzter Aufruf", cell: (r) => when(r.last_call_at), hideBelow: "lg" },
  ];
  const dataProv = Object.entries(m?.data_age.by_provider ?? {}).map(([name, p]) => ({ name, ...p }));
  if (loading) return <Loading rows={6} />;
  if (!m) return null;
  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="ops-jobstats">
        <h3 id="ops-jobstats" className="mb-2 text-sm font-medium text-fg">Jobs der letzten {m.jobs.window_hours} Stunden</h3>
        <DataTable
          caption="Laufzeiten und Fehlerquoten je Job"
          columns={jobCols}
          rows={jobRows}
          rowKey="name"
          initialSort={{ key: "rate", dir: "desc" }}
          dense
          empty={<Empty title="Keine abgeschlossenen Jobs im Zeitraum" />}
        />
      </section>
      <section aria-labelledby="ops-prov">
        <h3 id="ops-prov" className="mb-2 text-sm font-medium text-fg">Datenanbieter heute</h3>
        <DataTable
          caption="Aufrufe, Fehler, Latenz und Kosten je Anbieter"
          columns={provCols}
          rows={provRows}
          rowKey="name"
          dense
          empty={<Empty title="Heute noch keine Anbieteraufrufe" />}
        />
      </section>
      {dataProv.length ? (
        <section aria-labelledby="ops-provage">
          <h3 id="ops-provage" className="mb-2 text-sm font-medium text-fg">Letzter Datenempfang je Quelle</h3>
          <ul className="divide-y divide-line text-sm">
            {dataProv.map((p) => (
              <li key={p.name} className="flex items-center justify-between gap-3 py-1.5">
                <span>{p.name}</span>
                <span className="text-muted">
                  {fmtNumber(p.count, 0)} Kurse · zuletzt {p.last_received_at ? fmtDateTime(p.last_received_at) : "–"}
                  {p.age_seconds !== null ? ` (vor ${fmtAge(p.age_seconds)})` : ""}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <p className="text-xs text-faint">
        Prometheus-Format: <code className="font-mono">/api/v1/system/metrics/prometheus</code> (angemeldet).
      </p>
    </div>
  );
}
