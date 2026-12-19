"use client";
import { useState } from "react";

import { Disclaimer } from "@/components/ui/Disclaimer";
import { PageHeader } from "@/components/ui/PageHeader";
import { Panel } from "@/components/ui/Panel";
import { ErrorState, Loading } from "@/components/ui/States";
import { Tabs } from "@/components/ui/Tabs";
import { useApi } from "@/lib/api";
import { fmtDateTime } from "@/lib/format";
import type { RankingView } from "@/lib/types/ranking";

import { IdeasList } from "./IdeasList";
import { OpportunityRadar } from "./OpportunityRadar";
import { PositionCalculator } from "./PositionCalculator";
import { RankingsPanel } from "./RankingsPanel";
import { RankingTable } from "./RankingTable";
import { TrackRecord } from "./TrackRecord";
import { ScoreHint } from "./shared";

const TABS = [
  { id: "top10", label: "Top 10 & Listen" },
  { id: "ideen", label: "Ideen" },
  { id: "radar", label: "Chancen-Radar" },
  { id: "rechner", label: "Positionsrechner" },
  { id: "bilanz", label: "Erfolgsbilanz" },
] as const;
type TabId = (typeof TABS)[number]["id"];

function readUrl(): { tab: TabId | null; idea: number | null } {
  if (typeof window === "undefined") return { tab: null, idea: null };
  const sp = new URLSearchParams(window.location.search);
  const t = sp.get("tab");
  const i = Number(sp.get("idee"));
  return { tab: (TABS.some((x) => x.id === t) ? (t as TabId) : null), idea: Number.isFinite(i) && i > 0 ? i : null };
}

function writeUrl(tab: TabId, idea: number | null) {
  const sp = new URLSearchParams(window.location.search);
  sp.set("tab", tab);
  if (idea) sp.set("idee", String(idea));
  else sp.delete("idee");
  window.history.replaceState(null, "", `${window.location.pathname}?${sp.toString()}`);
}

function TopToday() {
  const q = useApi<RankingView>("/v1/rankings", { query: { kind: "top10" }, refetchInterval: 300_000 });
  return (
    <Panel
      title="Top 10 heute"
      actions={q.data?.as_of ? <span className="text-xs text-muted">Stand {fmtDateTime(q.data.as_of)}</span> : null}
      footer={<ScoreHint />}
    >
      {q.isLoading ? <Loading rows={6} /> : q.isError ? <ErrorState error={q.error} retry={() => q.refetch()} /> : q.data ? <RankingTable ranking={q.data} /> : null}
    </Panel>
  );
}

/** Seite „Investmentideen“ (Kap. 09/10/16). */
export function IdeasView() {
  // Die App-Shell rendert Seiten erst nach der Sitzungsprüfung im Browser,
  // daher kann der Startzustand direkt aus der URL gelesen werden.
  const [tab, setTab] = useState<TabId>(() => {
    const u = readUrl();
    return u.idea ? (u.tab ?? "ideen") : (u.tab ?? "top10");
  });
  const [idea, setIdea] = useState<number | null>(() => readUrl().idea);
  const change = (t: string) => {
    setTab(t as TabId);
    writeUrl(t as TabId, null);
    setIdea(null);
  };
  const select = (id: number | null) => {
    setIdea(id);
    writeUrl(id ? "ideen" : tab, id);
    if (id) setTab("ideen");
  };
  return (
    <div className="space-y-6">
      <PageHeader
        title="Investmentideen"
        subtitle="Regelbasierte Ranglisten und Ideen mit Einstiegszone, modellierter Zielspanne, Stop, Szenarien und offener Erfolgsbilanz – keine Anlageberatung."
      />
      <Tabs tabs={TABS.map((t) => ({ id: t.id, label: t.label }))} value={tab} onChange={change} ariaLabel="Bereiche" />
      <div role="tabpanel" aria-label={TABS.find((t) => t.id === tab)?.label}>
        {tab === "top10" ? (
          <div className="grid gap-6 2xl:grid-cols-2">
            <TopToday />
            <RankingsPanel initial="tag" />
          </div>
        ) : null}
        {tab === "ideen" ? (
          <Panel title="Ideen">
            <IdeasList selected={idea} onSelect={select} />
          </Panel>
        ) : null}
        {tab === "radar" ? (
          <Panel title="Chancen-Radar">
            <OpportunityRadar onSelect={(id) => select(id)} />
          </Panel>
        ) : null}
        {tab === "rechner" ? (
          <Panel title="Positionsrechner">
            <PositionCalculator />
          </Panel>
        ) : null}
        {tab === "bilanz" ? (
          <Panel title="Erfolgsbilanz">
            <TrackRecord />
          </Panel>
        ) : null}
      </div>
      <Disclaimer kind="prognose" />
    </div>
  );
}
