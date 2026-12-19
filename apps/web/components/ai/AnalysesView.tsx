"use client";
import { RefreshCw } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useState } from "react";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { PageHeader } from "@/components/ui/PageHeader";
import { Panel } from "@/components/ui/Panel";
import { Select } from "@/components/ui/Select";
import { Empty, ErrorState, Loading, NotConfigured } from "@/components/ui/States";
import { api, errorMessage, useApi, useApiMutation } from "@/lib/api";
import { cn } from "@/lib/cn";
import { fmtDateTime, fmtPct } from "@/lib/format";
import {
  COMPONENT_OPTIONS,
  type AnalysisDetail,
  type AnalysisList,
  type AnalysisSummary,
  type LlmStatus,
  type MarketAnalysis,
} from "@/lib/types/ai";

import { AnalysisDetailView, ModeBadge, StanceText, StatusBadge } from "./AnalysisDetail";

export function LlmStatusNote({ status }: { status: LlmStatus | undefined }) {
  if (!status || status.available) return null;
  if (status.reason === "nicht_konfiguriert") {
    return (
      <NotConfigured
        reason="Kein Anthropic-API-Schlüssel hinterlegt. Analysen werden regelbasiert aus den Daten erstellt und als „regelbasiert“ gekennzeichnet; KI-Interpretationen und der Assistent sind deaktiviert."
        action="Einstellungen › Datenquellen & Schlüssel"
        href="/einstellungen?tab=datenquellen"
      />
    );
  }
  return (
    <NotConfigured
      reason={status.reason_text ?? "KI derzeit nicht verfügbar – Analysen laufen regelbasiert weiter."}
      action="Einstellungen › KI & Budget"
      href="/einstellungen?tab=ki"
    />
  );
}

export function RunAnalysisButton({ body, label = "Neu erstellen" }: { body: Record<string, unknown>; label?: string }) {
  const run = useApiMutation<Record<string, unknown>, { job_id: number | null }>("POST", "/v1/analyses/run");
  const [done, setDone] = useState(false);
  return (
    <span className="inline-flex items-center gap-2">
      <Button
        size="sm"
        variant="secondary"
        loading={run.isPending}
        onClick={() => run.mutate(body, { onSuccess: () => setDone(true) })}
      >
        <RefreshCw className="size-3.5" aria-hidden /> {label}
      </Button>
      {done ? <span className="text-xs text-muted">eingereiht – erscheint nach Abschluss</span> : null}
      {run.error ? <span className="text-xs text-down">{errorMessage(run.error)}</span> : null}
    </span>
  );
}

function MarketSection() {
  const q = useApi<MarketAnalysis>("/v1/analyses/market", { refetchInterval: 120_000 });
  return (
    <Panel title="KI-Marktanalyse" actions={<RunAnalysisButton body={{ component: "chief", scope: "market" }} />}>
      {q.isLoading ? (
        <Loading rows={4} />
      ) : q.error ? (
        <ErrorState error={q.error} retry={() => q.refetch()} />
      ) : !q.data?.analysis ? (
        <Empty title="Noch keine Marktanalyse" hint={q.data?.note ?? "Sie wird alle 15 Minuten erstellt."} />
      ) : (
        <AnalysisDetailView a={q.data.analysis} compact />
      )}
    </Panel>
  );
}

function AnalysisRow({ a, active, onSelect }: { a: AnalysisSummary; active: boolean; onSelect: () => void }) {
  return (
    <li>
      <button
        type="button"
        onClick={onSelect}
        aria-current={active ? "true" : undefined}
        className={cn(
          "flex w-full flex-col gap-1 border-l-2 px-3 py-2 text-left hover:bg-surface-2",
          active ? "border-accent bg-surface-2" : "border-transparent",
        )}
      >
        <span className="flex flex-wrap items-center gap-2 text-xs text-muted">
          <span className="font-medium text-fg">{a.component_label}</span>
          {a.instrument ? <span className="text-fg">{a.instrument.ticker}</span> : a.scope === "market" ? <span>Markt</span> : null}
          <ModeBadge mode={a.mode} />
          <StatusBadge a={a} />
          {a.conflict_count ? <Badge tone="warning">{a.conflict_count} Widersprüche</Badge> : null}
          <span className="num ml-auto">{fmtDateTime(a.as_of)}</span>
        </span>
        <span className="line-clamp-2 text-sm text-fg">{a.thesis}</span>
        <span className="text-xs text-muted">
          <StanceText stance={a.stance} /> · Konfidenz {a.confidence === null ? "–" : fmtPct(a.confidence * 100, 0, false)} · Abdeckung{" "}
          {a.coverage === null ? "–" : fmtPct(a.coverage * 100, 0, false)}
        </span>
      </button>
    </li>
  );
}

function DetailPanel({ id }: { id: number }) {
  const q = useApi<AnalysisDetail>(`/v1/analyses/${id}`);
  if (q.isLoading) return <Loading rows={8} />;
  if (q.error) return <ErrorState error={q.error} retry={() => q.refetch()} />;
  if (!q.data) return null;
  const a = q.data;
  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <RunAnalysisButton
          label="Neu analysieren"
          body={{ component: a.component, instrument_id: a.instrument_id ?? undefined, scope: a.instrument_id ? undefined : (a.scope ?? undefined) }}
        />
      </div>
      <AnalysisDetailView a={a} />
    </div>
  );
}

const STATUS_OPTIONS = [
  { value: "", label: "Alle Status" },
  { value: "veroeffentlicht", label: "Veröffentlicht" },
  { value: "blockiert", label: "Gesperrt" },
];
const MODE_OPTIONS = [
  { value: "", label: "KI und regelbasiert" },
  { value: "ki", label: "Nur KI-Interpretation" },
  { value: "regelbasiert", label: "Nur regelbasiert" },
];

export function AnalysesView() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const selected = params.get("id") ? Number(params.get("id")) : null;
  const instrumentId = params.get("instrument_id") ?? "";
  const [component, setComponent] = useState(params.get("component") ?? "");
  const [status, setStatus] = useState("veroeffentlicht");
  const [mode, setMode] = useState("");
  const [more, setMore] = useState<{ key: string; pages: AnalysisSummary[][]; cursor: string | null }>({ key: "", pages: [], cursor: null });
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState<string | null>(null);
  const st = useApi<LlmStatus>("/v1/analyses/status");
  const query = { component, status, mode, instrument_id: instrumentId, limit: 30 };
  const list = useApi<AnalysisList>("/v1/analyses", { query, refetchInterval: 60_000 });

  // Nachgeladene Seiten gelten nur für die aktuelle Filterkombination.
  const filterKey = `${component}|${status}|${mode}|${instrumentId}`;
  const pages = more.key === filterKey ? more.pages : [];
  const cursor = more.key === filterKey ? more.cursor : null;

  const select = useCallback(
    (id: number | null) => {
      const sp = new URLSearchParams(params.toString());
      if (id === null) sp.delete("id");
      else sp.set("id", String(id));
      router.replace(`${pathname}?${sp.toString()}`, { scroll: false });
    },
    [params, pathname, router],
  );

  const loadMore = async () => {
    const next = cursor ?? list.data?.next_cursor;
    if (!next) return;
    setLoadingMore(true);
    setMoreError(null);
    try {
      const res = await api<AnalysisList>("/v1/analyses", { query: { ...query, cursor: next } });
      setMore({ key: filterKey, pages: [...pages, res.items], cursor: res.next_cursor });
    } catch (e) {
      setMoreError(errorMessage(e));
    } finally {
      setLoadingMore(false);
    }
  };

  const items = [...(list.data?.items ?? []), ...pages.flat()];
  const hasMore = pages.length ? cursor !== null : Boolean(list.data?.next_cursor);

  return (
    <div className="space-y-6">
      <PageHeader
        title="KI-Analysen"
        subtitle="Zahlen stammen deterministisch aus den Daten; das Sprachmodell interpretiert nur. Widersprüche werden gezeigt, nicht gemittelt."
        meta={
          st.data ? (
            <span className="text-xs text-muted">
              {st.data.available ? `KI aktiv (${st.data.model ?? "Modell"}, serverseitige Fallbacks)` : "KI inaktiv – regelbasiert"}
            </span>
          ) : null
        }
      />
      <LlmStatusNote status={st.data} />
      <MarketSection />
      <Panel title="Analysen">
        <div className="mb-3 grid gap-2 sm:grid-cols-3">
          <Select
            aria-label="Komponente"
            value={component}
            onChange={(e) => setComponent(e.target.value)}
            options={[{ value: "", label: "Alle Komponenten" }, ...COMPONENT_OPTIONS]}
          />
          <Select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)} options={STATUS_OPTIONS} />
          <Select aria-label="Erstellungsart" value={mode} onChange={(e) => setMode(e.target.value)} options={MODE_OPTIONS} />
        </div>
        {instrumentId ? (
          <p className="mb-2 text-xs text-muted">
            Gefiltert auf Instrument #{instrumentId}.{" "}
            <button
              type="button"
              className="text-accent hover:underline"
              onClick={() => {
                const sp = new URLSearchParams(params.toString());
                sp.delete("instrument_id");
                router.replace(`${pathname}?${sp.toString()}`);
              }}
            >
              Filter entfernen
            </button>
          </p>
        ) : null}
        <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <div className="min-w-0">
            {list.isLoading ? (
              <Loading rows={6} />
            ) : list.error ? (
              <ErrorState error={list.error} retry={() => list.refetch()} />
            ) : !items.length ? (
              <Empty title="Keine Analysen" hint="Analysen entstehen stündlich für Top-Ranglisten und Watchlists oder auf Anforderung." />
            ) : (
              <>
                <ul className="divide-y divide-line border-y border-line" aria-label="Analysen">
                  {items.map((a) => (
                    <AnalysisRow key={a.id} a={a} active={a.id === selected} onSelect={() => select(a.id)} />
                  ))}
                </ul>
                {hasMore ? (
                  <div className="mt-2">
                    <Button size="sm" variant="ghost" loading={loadingMore} onClick={loadMore}>
                      Weitere laden
                    </Button>
                    {moreError ? <span className="ml-2 text-xs text-down">{moreError}</span> : null}
                  </div>
                ) : null}
                <p className="mt-1 text-xs text-faint">{list.data?.total ?? items.length} Analysen</p>
              </>
            )}
          </div>
          <div className="min-w-0">
            {selected ? (
              <DetailPanel id={selected} />
            ) : (
              <Empty title="Analyse auswählen" hint="Details mit Fakten, Belegen, Szenarien, Risiken und Konflikten erscheinen hier." />
            )}
          </div>
        </div>
      </Panel>
    </div>
  );
}
