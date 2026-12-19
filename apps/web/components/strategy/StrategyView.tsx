"use client";
/** Seite „Strategien“: Editor & Backtest, Läufe, Versionen (Champion/Challenger, Rollback), Musterdepot. */
import { useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";

import { Badge, Button, DataTable, Dialog, Disclaimer, Empty, ErrorState, Field, Input, Loading, PageHeader, Panel, Tabs, Textarea, type Column } from "@/components/ui";
import { api, errorMessage, useApi, useApiMutation, ApiError } from "@/lib/api";
import { fmtDateTime, fmtNumber, fmtPct } from "@/lib/format";
import type { BacktestAccepted, BacktestRun, Paged, Strategy, StrategyConfig, StrategyMeta, StrategyVersion } from "@/lib/types/strategy";

import { BacktestResultView } from "./BacktestResultView";
import { PaperTrading } from "./PaperTrading";
import { StrategyEditor } from "./StrategyEditor";

const STARTER: Partial<StrategyConfig> = {
  universe: { membership: "DAX", asset_class: null, instrument_ids: null, include_inactive: true },
  entry: { mode: "all", conditions: [{ left: { ind: "close" }, op: ">", right: { ind: "sma", params: { n: 200 } } }] },
  exit: { mode: "any", conditions: [{ left: { ind: "close" }, op: "<", right: { ind: "sma", params: { n: 200 } } }] },
};

function problemsOf(e: unknown): string[] {
  if (e instanceof ApiError) {
    const d = e.details as { problems?: string[] } | undefined;
    return d?.problems?.length ? d.problems : [e.message];
  }
  return [errorMessage(e)];
}

function RunStatus({ run }: { run: Pick<BacktestRun, "status"> }) {
  const map = { done: ["positive", "fertig"], failed: ["negative", "fehlgeschlagen"], queued: ["info", "eingereiht"], running: ["warning", "läuft"] } as const;
  const [tone, label] = map[run.status];
  return <Badge tone={tone}>{label}</Badge>;
}

export function StrategyView() {
  const params = useSearchParams();
  const [tab, setTab] = useState(params.get("tab") === "paper" ? "paper" : "editor");
  const meta = useApi<StrategyMeta>("/v1/strategies/meta");
  const strategies = useApi<Paged<Strategy>>("/v1/strategies", { query: { limit: 100 } });
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const detail = useApi<Strategy>(selectedId ? `/v1/strategies/${selectedId}` : null);
  const [draft, setCfg] = useState<StrategyConfig | null>(null);
  const cfg: StrategyConfig | null = draft ?? (meta.data ? ({ ...meta.data.defaults, ...STARTER } as StrategyConfig) : null);
  const [name, setName] = useState("Neue Strategie");
  const [problems, setProblems] = useState<string[]>([]);
  const [runId, setRunId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  // Lauf abfragen; solange eingereiht/laufend alle 2 s aktualisieren
  const run = useQuery<BacktestRun, ApiError>({
    queryKey: [runId ? `/v1/backtests/${runId}` : null, null],
    queryFn: ({ signal }) => api<BacktestRun>(`/v1/backtests/${runId}`, { signal }),
    enabled: runId !== null,
    refetchInterval: (q) => (q.state.data && (q.state.data.status === "done" || q.state.data.status === "failed") ? false : 2000),
  });
  const shownRun = run.data && run.data.id === runId ? run.data : undefined;

  async function openStrategy(id: number, lastRunId: number | null) {
    setSelectedId(id);
    setRunId(lastRunId);
    setProblems([]);
    try {
      const st = await api<Strategy>(`/v1/strategies/${id}`);
      if (st.config) setCfg(st.config);
      setName(st.name);
    } catch (e) {
      setProblems(problemsOf(e));
    }
  }

  const save = useApiMutation<{ name: string; config: StrategyConfig; note?: string }, Strategy>(
    selectedId ? "PATCH" : "POST",
    selectedId ? `/v1/strategies/${selectedId}` : "/v1/strategies",
    { invalidate: ["/v1/strategies"] },
  );

  async function startBacktest(kind: "einzel" | "validierung") {
    if (!cfg) return;
    setBusy(true);
    setProblems([]);
    try {
      const body = selectedId && detail.data?.config && JSON.stringify(detail.data.config) === JSON.stringify(cfg)
        ? { strategy_id: selectedId, kind }
        : { config: cfg, kind };
      const res = await api<BacktestRun | BacktestAccepted>("/v1/backtests", { method: "POST", body });
      setRunId("run_id" in res ? res.run_id : res.id);
    } catch (e) {
      setProblems(problemsOf(e));
    } finally {
      setBusy(false);
    }
  }

  async function onSave() {
    if (!cfg) return;
    setProblems([]);
    try {
      const st = await save.mutateAsync({ name, config: cfg });
      setSelectedId(st.id);
    } catch (e) {
      setProblems(problemsOf(e));
    }
  }

  if (meta.isLoading || !cfg) return <Loading rows={8} />;
  if (meta.error) return <ErrorState error={meta.error} retry={() => meta.refetch()} />;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Strategien"
        subtitle="Regelbasierte Strategien backtesten, validieren und als Musterdepot verfolgen – ohne echte Orders."
      />
      <Tabs
        ariaLabel="Bereiche"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "editor", label: "Editor & Backtest" },
          { id: "runs", label: "Läufe" },
          { id: "versions", label: "Versionen", badge: detail.data?.versions?.length },
          { id: "paper", label: "Musterdepot" },
        ]}
      />
      {tab === "paper" ? (
        <PaperTrading />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[16rem_1fr]">
          <Panel title="Gespeichert">
            <ul className="space-y-1 text-sm">
              <li>
                <button type="button" className={`w-full rounded px-2 py-1 text-left hover:bg-surface-2 ${selectedId === null ? "bg-surface-2" : ""}`} onClick={() => { setSelectedId(null); setCfg({ ...meta.data!.defaults, ...STARTER } as StrategyConfig); setName("Neue Strategie"); setRunId(null); }}>
                  + Neue Strategie
                </button>
              </li>
              {strategies.data?.items.map((s) => (
                <li key={s.id}>
                  <button type="button" className={`w-full rounded px-2 py-1 text-left hover:bg-surface-2 ${selectedId === s.id ? "bg-surface-2" : ""}`} onClick={() => openStrategy(s.id, s.last_run?.id ?? null)}>
                    <span className="block truncate">{s.name}</span>
                    <span className="text-xs text-muted">
                      {s.last_run ? `${fmtPct(s.last_run.metrics.total_return_pct)} · ${s.runs_total} Läufe` : "noch kein Lauf"}
                      {s.champion_version_id ? " · Champion" : ""}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </Panel>
          <div className="min-w-0 space-y-4">
            {tab === "editor" && (
              <>
                <Panel
                  title="Konfiguration"
                  actions={
                    <div className="flex flex-wrap gap-2">
                      <Button variant="secondary" size="sm" onClick={onSave} loading={save.isPending}>Speichern (neue Version)</Button>
                      <Button variant="secondary" size="sm" onClick={() => startBacktest("validierung")} loading={busy}>Validieren (Walk-forward)</Button>
                      <Button size="sm" onClick={() => startBacktest("einzel")} loading={busy}>Backtest starten</Button>
                    </div>
                  }
                >
                  <Field label="Name" className="mb-3 max-w-sm"><Input value={name} onChange={(e) => setName(e.target.value)} maxLength={128} /></Field>
                  <StrategyEditor cfg={cfg} meta={meta.data!} onChange={setCfg} />
                  {problems.length > 0 && (
                    <ul className="mt-3 space-y-1 rounded-md border border-down/40 p-3 text-sm text-down" role="alert">
                      {problems.map((p) => <li key={p}>{p}</li>)}
                    </ul>
                  )}
                </Panel>
                {shownRun && (shownRun.status === "queued" || shownRun.status === "running") && (
                  <Panel title="Backtest läuft im Hintergrund"><Loading rows={2} label={`Lauf #${shownRun.id} – ${shownRun.status === "queued" ? "eingereiht" : "wird gerechnet"} …`} /></Panel>
                )}
                {shownRun && (shownRun.status === "done" || shownRun.status === "failed") && <BacktestResultView run={shownRun} />}
                {!shownRun && <Disclaimer kind="backtest" />}
              </>
            )}
            {tab === "runs" && <RunsList strategyId={selectedId} onOpen={(id) => { setRunId(id); setTab("editor"); }} />}
            {tab === "versions" && (selectedId && detail.data ? <Versions strategy={detail.data} onRun={(id) => { setRunId(id); setTab("editor"); }} /> : <Empty title="Keine Strategie gewählt" hint="Speichern Sie eine Strategie, um Versionen zu verwalten." />)}
          </div>
        </div>
      )}
    </div>
  );
}

function RunsList({ strategyId, onOpen }: { strategyId: number | null; onOpen: (id: number) => void }) {
  const runs = useApi<Paged<BacktestRun>>("/v1/backtests", { query: { strategy_id: strategyId ?? undefined, limit: 100 } });
  const cols: Column<BacktestRun>[] = [
    { key: "id", header: "Lauf", cell: (r) => `#${r.id}`, sortValue: (r) => r.id },
    { key: "created_at", header: "Erstellt", cell: (r) => fmtDateTime(r.created_at), sortValue: (r) => r.created_at },
    { key: "kind", header: "Art", cell: (r) => (r.kind === "validierung" ? "Validierung" : "Einzel") },
    { key: "status", header: "Status", cell: (r) => <RunStatus run={r} /> },
    { key: "ret", header: "Rendite", cell: (r) => <span className={(r.metrics.total_return_pct ?? 0) < 0 ? "text-down" : "text-up"}>{fmtPct(r.metrics.total_return_pct)}</span>, align: "right", sortValue: (r) => r.metrics.total_return_pct ?? null },
    { key: "sharpe", header: "Sharpe", cell: (r) => fmtNumber(r.metrics.sharpe, 2), align: "right", sortValue: (r) => r.metrics.sharpe ?? null },
    { key: "dd", header: "Max. DD", cell: (r) => fmtPct(r.metrics.max_drawdown_pct), align: "right", hideBelow: "md" },
    { key: "var", header: "Varianten", cell: (r) => r.variants_tested, align: "right", hideBelow: "md" },
    { key: "hash", header: "Hash", cell: (r) => <code className="text-xs text-muted">{r.config_hash.slice(0, 8)}</code>, hideBelow: "lg" },
  ];
  if (runs.error) return <ErrorState error={runs.error} retry={() => runs.refetch()} />;
  return (
    <Panel title="Backtest-Läufe (unveränderlich, inkl. negativer Ergebnisse)">
      <DataTable caption="Backtest-Läufe" columns={cols} rows={runs.data?.items ?? []} rowKey="id" loading={runs.isLoading} onRowClick={(r) => onOpen(r.id)} empty="Noch keine Läufe." />
    </Panel>
  );
}

function Versions({ strategy, onRun }: { strategy: Strategy; onRun: (runId: number) => void }) {
  const [promoteV, setPromoteV] = useState<StrategyVersion | null>(null);
  const [rollbackOpen, setRollbackOpen] = useState(false);
  const [note, setNote] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const champion = useMemo(() => strategy.versions?.find((v) => v.id === strategy.champion_version_id), [strategy]);
  const promote = useApiMutation<{ version_id: number; confirm: true; note: string }, Strategy>("POST", `/v1/strategies/${strategy.id}/promote`, { invalidate: ["/v1/strategies", "/v1/backtests"] });
  const rollback = useApiMutation<{ confirm: true; note: string }, Strategy>("POST", `/v1/strategies/${strategy.id}/rollback`, { invalidate: ["/v1/strategies"] });

  async function runVersion(v: StrategyVersion, alignWith?: number) {
    setErr(null);
    try {
      const res = await api<BacktestRun | BacktestAccepted>("/v1/backtests", { method: "POST", body: { strategy_id: strategy.id, version_id: v.id, align_with_run_id: alignWith } });
      onRun("run_id" in res ? res.run_id : res.id);
    } catch (e) {
      setErr(errorMessage(e));
    }
  }

  const cols: Column<StrategyVersion>[] = [
    { key: "version", header: "Version", cell: (v) => v.version, sortValue: (v) => v.n },
    { key: "status", header: "Status", cell: (v) => <Badge tone={v.is_champion ? "positive" : v.status === "retired" ? "neutral" : "info"}>{v.is_champion ? "Champion" : v.status === "retired" ? "abgelöst" : "Challenger"}</Badge> },
    { key: "created_at", header: "Erstellt", cell: (v) => fmtDateTime(v.created_at) },
    { key: "note", header: "Notiz", cell: (v) => <span className="text-muted">{v.note ?? "–"}</span>, hideBelow: "md" },
    {
      key: "actions", header: "", align: "right",
      cell: (v) => (
        <div className="flex justify-end gap-1">
          <Button size="sm" variant="ghost" onClick={() => runVersion(v)}>Backtest</Button>
          {!v.is_champion && <Button size="sm" variant="secondary" onClick={() => { setNote(""); setErr(null); setPromoteV(v); }}>Freigeben …</Button>}
        </div>
      ),
    },
  ];
  return (
    <div className="space-y-4">
      <Panel
        title="Versionen (Champion/Challenger)"
        actions={champion?.comparison?.previous_champion_id ? <Button size="sm" variant="danger" onClick={() => { setNote(""); setRollbackOpen(true); }}>Rollback …</Button> : null}
      >
        <DataTable caption="Strategie-Versionen" columns={cols} rows={strategy.versions ?? []} rowKey="id" dense />
        <p className="mt-2 text-xs text-faint">Jede gespeicherte Änderung erzeugt eine unveränderliche Version. Ein Wechsel des Champions erfolgt nur durch Ihre ausdrückliche Freigabe mit dokumentiertem Vergleich – nie automatisch.</p>
        {err && <p className="mt-2 text-sm text-down" role="alert">{err}</p>}
      </Panel>
      {champion?.comparison?.decided_at && (
        <Panel title={`Dokumentierte Freigabe ${champion.version}`}>
          <p className="text-sm text-muted">Freigegeben {fmtDateTime(champion.comparison.decided_at)} {champion.comparison.note ? `– „${champion.comparison.note}“` : ""}</p>
          {champion.comparison.diff && (
            <ul className="mt-2 grid gap-1 text-sm sm:grid-cols-3">
              {Object.entries(champion.comparison.diff).map(([k, d]) => <li key={k}><span className="text-muted">{k}: </span><span className="num">{d == null ? "–" : fmtNumber(d, 2)}</span></li>)}
            </ul>
          )}
        </Panel>
      )}
      <Dialog
        open={!!promoteV}
        onClose={() => setPromoteV(null)}
        title={`Version ${promoteV?.version} als Champion freigeben?`}
        footer={
          <>
            <Button variant="ghost" onClick={() => setPromoteV(null)}>Abbrechen</Button>
            <Button loading={promote.isPending} onClick={async () => {
              try {
                await promote.mutateAsync({ version_id: promoteV!.id, confirm: true, note });
                setPromoteV(null);
              } catch (e) {
                setErr(errorMessage(e));
              }
            }}>Freigeben</Button>
          </>
        }
      >
        <p className="text-sm text-muted">Voraussetzung: abgeschlossener Backtest dieser Version und – falls vorhanden – ein Lauf des aktuellen Champions mit identischem Universum, Zeitraum und Kosten. Der Vergleich wird gespeichert; ein Rollback bleibt möglich.</p>
        {champion && promoteV && (
          <Button className="mt-2" size="sm" variant="secondary" onClick={async () => {
            const last = strategy.last_run;
            await runVersion(champion, last?.model_version_id === promoteV.id ? last.id : undefined);
          }}>Vergleichslauf des Champions rechnen</Button>
        )}
        <Field label="Begründung (wird dokumentiert)" className="mt-3"><Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} /></Field>
        {err && <p className="mt-2 text-sm text-down" role="alert">{err}</p>}
      </Dialog>
      <Dialog
        open={rollbackOpen}
        onClose={() => setRollbackOpen(false)}
        title="Rollback auf den vorherigen Champion?"
        footer={
          <>
            <Button variant="ghost" onClick={() => setRollbackOpen(false)}>Abbrechen</Button>
            <Button variant="danger" loading={rollback.isPending} onClick={async () => {
              try {
                await rollback.mutateAsync({ confirm: true, note });
                setRollbackOpen(false);
              } catch (e) {
                setErr(errorMessage(e));
              }
            }}>Rollback ausführen</Button>
          </>
        }
      >
        <Field label="Begründung"><Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} /></Field>
      </Dialog>
    </div>
  );
}
