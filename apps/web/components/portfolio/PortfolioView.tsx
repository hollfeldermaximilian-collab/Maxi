"use client";
/** Seite /portfolio: Depotauswahl und Reiter (Übersicht … Journal). `?neu=transaktion` öffnet das Erfassungsformular. */
import { useQueryClient } from "@tanstack/react-query";
import { Download, Plus, Trash2 } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { Badge, Button, Dialog, Empty, ErrorState, Field, Input, Loading, PageHeader, Select, Tabs } from "@/components/ui";
import { buildUrl, errorMessage, keyMatches, useApi, useApiMutation } from "@/lib/api";
import { fmtMoney } from "@/lib/format";
import { useStream } from "@/lib/stream";
import type { PortfolioDetail } from "@/lib/types/portfolio";

import { ImportSection } from "./sections/Import";
import { JournalSection } from "./sections/Journal";
import { OverviewSection, PositionsSection } from "./sections/Overview";
import { AllocationSection, PerformanceSection } from "./sections/Performance";
import { MonteCarloSection, RiskSection } from "./sections/Risk";
import { TaxSection } from "./sections/Tax";
import { TransactionsSection } from "./sections/Transactions";
import { CreatePortfolioDialog, PF_INVALIDATE, usePortfolios } from "./shared";

const TABS = [
  { id: "uebersicht", label: "Übersicht" },
  { id: "positionen", label: "Positionen" },
  { id: "transaktionen", label: "Transaktionen" },
  { id: "import", label: "Import" },
  { id: "performance", label: "Performance" },
  { id: "allokation", label: "Allokation" },
  { id: "risiko", label: "Risiko & Stresstest" },
  { id: "montecarlo", label: "Monte Carlo" },
  { id: "steuern", label: "Steuern" },
  { id: "journal", label: "Journal" },
];

export function PortfolioView() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const qc = useQueryClient();
  const list = usePortfolios();
  const [createOpen, setCreateOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [confirmName, setConfirmName] = useState("");
  const [txOpen, setTxOpen] = useState(false);

  const items = useMemo(() => list.data?.items ?? [], [list.data]);
  const paramId = Number(params.get("id")) || null;
  const selectedId = paramId && items.some((p) => p.id === paramId) ? paramId : (items[0]?.id ?? null);
  const tabParam = params.get("tab");
  const neu = params.get("neu");
  const tab = neu === "transaktion" ? "transaktionen" : TABS.some((t) => t.id === tabParam) ? (tabParam as string) : "uebersicht";
  const presetId = Number(params.get("instrument")) || null;
  const preset = useApi<{ id: number; ticker: string; name: string; currency: string | null }>(presetId ? `/v1/instruments/${presetId}` : null);

  const setParam = (next: Record<string, string | null>) => {
    const sp = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(next)) {
      if (v === null) sp.delete(k);
      else sp.set(k, v);
    }
    router.replace(`${pathname}?${sp.toString()}`, { scroll: false });
  };

  useEffect(() => {
    if (neu === "transaktion" && selectedId) setTxOpen(true);
  }, [neu, selectedId]);

  const detail = useApi<PortfolioDetail>(selectedId ? `/v1/portfolio/${selectedId}` : null, { refetchInterval: 60_000 });
  useStream(["portfolio"], (ev) => {
    if (!selectedId || ev.data?.portfolio_id === selectedId) {
      void qc.invalidateQueries({ predicate: (q) => keyMatches(q.queryKey, PF_INVALIDATE) });
    }
  });
  const del = useApiMutation<{ id: number; name: string }, void>("DELETE", (b) => `/v1/portfolio/${b.id}?confirm=${encodeURIComponent(b.name)}`, {
    invalidate: PF_INVALIDATE,
  });

  const d = detail.data;
  const ccy = d?.base_currency ?? "EUR";

  if (list.isError) return <ErrorState error={list.error} retry={() => list.refetch()} />;
  if (!list.data) return <Loading rows={8} />;

  return (
    <div className="grid gap-5">
      <PageHeader
        title="Portfolio"
        subtitle={d ? `${d.kind === "paper" ? "Papierdepot" : "Depot"} · Basiswährung ${d.base_currency}` : "Depots, Transaktionen, Performance, Risiko und Steuern"}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {items.length > 0 ? (
              <Select
                aria-label="Depot wählen"
                className="w-56"
                value={selectedId ? String(selectedId) : ""}
                onChange={(e) => setParam({ id: e.target.value })}
                options={items.map((p) => ({ value: String(p.id), label: `${p.name}${p.kind === "paper" ? " (Papier)" : ""} · ${fmtMoney(p.summary.value, p.base_currency, 0)}` }))}
              />
            ) : null}
            <Button variant="secondary" onClick={() => setCreateOpen(true)}>
              <Plus className="size-4" aria-hidden /> Depot
            </Button>
          </div>
        }
      />
      {items.length === 0 ? (
        <Empty
          title="Noch kein Depot angelegt"
          hint="Legen Sie ein echtes Depot oder ein Papierdepot an und erfassen Sie Transaktionen oder importieren Sie eine CSV-Datei Ihrer Bank."
          action={<Button onClick={() => setCreateOpen(true)}>Depot anlegen</Button>}
        />
      ) : selectedId === null ? null : (
        <>
          <Tabs
            ariaLabel="Portfolio-Bereiche"
            tabs={TABS.map((t) => (t.id === "positionen" && d ? { ...t, badge: d.summary.positions } : t))}
            value={tab}
            onChange={(id) => setParam({ tab: id, neu: null })}
          />
          <div role="tabpanel" aria-labelledby={`tab-${tab}`}>
            {detail.isError ? (
              <ErrorState error={detail.error} retry={() => detail.refetch()} />
            ) : !d ? (
              <Loading rows={8} />
            ) : tab === "uebersicht" ? (
              <OverviewSection data={d} />
            ) : tab === "positionen" ? (
              <PositionsSection data={d} />
            ) : tab === "transaktionen" ? (
              <TransactionsSection
                portfolioId={d.id}
                baseCurrency={ccy}
                formOpen={txOpen}
                setFormOpen={(v) => {
                  setTxOpen(v);
                  if (!v && neu) setParam({ neu: null, instrument: null });
                }}
                presetInstrument={preset.data ? { id: preset.data.id, ticker: preset.data.ticker, name: preset.data.name, currency: preset.data.currency } : null}
              />
            ) : tab === "import" ? (
              <ImportSection portfolioId={d.id} baseCurrency={ccy} />
            ) : tab === "performance" ? (
              <PerformanceSection portfolioId={d.id} baseCurrency={ccy} benchmarkId={d.benchmark_instrument_id} />
            ) : tab === "allokation" ? (
              <AllocationSection portfolioId={d.id} baseCurrency={ccy} />
            ) : tab === "risiko" ? (
              <RiskSection portfolioId={d.id} baseCurrency={ccy} />
            ) : tab === "montecarlo" ? (
              <MonteCarloSection portfolioId={d.id} baseCurrency={ccy} />
            ) : tab === "steuern" ? (
              <TaxSection portfolioId={d.id} baseCurrency={ccy} />
            ) : (
              <JournalSection portfolioId={d.id} />
            )}
          </div>
          {d ? (
            <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4 text-sm">
              <span className="text-muted">Daten:</span>
              <a className="inline-flex items-center gap-1 text-accent hover:underline" href={buildUrl(`/v1/portfolio/${d.id}/export`, { format: "csv" })}>
                <Download className="size-3.5" aria-hidden /> CSV-Export
              </a>
              <a className="inline-flex items-center gap-1 text-accent hover:underline" href={buildUrl(`/v1/portfolio/${d.id}/export`, { format: "json" })}>
                <Download className="size-3.5" aria-hidden /> JSON-Export
              </a>
              {d.kind === "paper" ? <Badge tone="info">Papierdepot</Badge> : null}
              <Button className="ml-auto" size="sm" variant="danger" onClick={() => { setConfirmName(""); setDeleteOpen(true); }}>
                <Trash2 className="size-3.5" aria-hidden /> Depot löschen
              </Button>
            </div>
          ) : null}
        </>
      )}
      <CreatePortfolioDialog open={createOpen} onClose={() => setCreateOpen(false)} onCreated={(p) => setParam({ id: String(p.id), tab: "transaktionen" })} />
      <Dialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        title="Depot endgültig löschen?"
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeleteOpen(false)}>
              Abbrechen
            </Button>
            <Button
              variant="danger"
              disabled={!d || confirmName.trim() !== d.name}
              loading={del.isPending}
              onClick={() =>
                d &&
                del.mutate(
                  { id: d.id, name: confirmName.trim() },
                  {
                    onSuccess: () => {
                      setDeleteOpen(false);
                      setParam({ id: null, tab: null });
                    },
                  },
                )
              }
            >
              Löschen
            </Button>
          </>
        }
      >
        <div className="grid gap-3 text-sm">
          <p>Alle Transaktionen, Importe und Tagebucheinträge dieses Depots werden gelöscht. Exportieren Sie die Daten vorher, wenn Sie sie behalten möchten.</p>
          <Field label={`Zur Bestätigung „${d?.name ?? ""}“ eingeben`} htmlFor="pf-del-confirm">
            <Input id="pf-del-confirm" value={confirmName} onChange={(e) => setConfirmName(e.target.value)} autoComplete="off" />
          </Field>
          {del.isError ? <p className="text-down">{errorMessage(del.error)}</p> : null}
        </div>
      </Dialog>
    </div>
  );
}
