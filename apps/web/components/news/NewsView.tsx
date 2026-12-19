"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { Disclaimer } from "@/components/ui/Disclaimer";
import { PageHeader } from "@/components/ui/PageHeader";
import { Tabs, type TabItem } from "@/components/ui/Tabs";
import { Toggle } from "@/components/ui/Toggle";
import { useSourcePrefs } from "@/lib/prefs";
import { useViewer } from "@/lib/session";

import { ClusterList } from "./ClusterList";
import { CompanyGraph } from "./CompanyGraph";
import { NewsFeed } from "./NewsFeed";
import { SentimentView } from "./SentimentView";
import { SourcesView } from "./SourcesView";
import { TrendScout } from "./TrendScout";

const TABS: TabItem[] = [
  { id: "feed", label: "Feed" },
  { id: "cluster", label: "Ereigniscluster" },
  { id: "trends", label: "Trend Scout" },
  { id: "graph", label: "Unternehmensgraph" },
  { id: "stimmung", label: "Stimmung" },
  { id: "quellen", label: "Quellen" },
];

export function NewsView() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  // Cluster, Trends, Graph, Stimmung und Quellen beruhen auf Bewertungen/KI → nur Eigentümer/Admin
  const tabs = useViewer() === "owner" ? TABS : TABS.filter((t) => t.id === "feed");
  const tab = tabs.some((t) => t.id === params.get("tab")) ? (params.get("tab") as string) : "feed";
  const topic = params.get("thema");
  const { showSources, setShowSources } = useSourcePrefs();
  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Nachrichten"
        subtitle="Meldungen aus Agenturen, Medien, Behörden sowie – nach Seriosität eingeordnet – Video, Podcast, Blog und Foren. Ereignisse, Trends, Beziehungen und Stimmung."
        actions={<Toggle checked={showSources} onChange={setShowSources} label="Quellen anzeigen" />}
      />
      <Tabs
        ariaLabel="Nachrichtenbereiche"
        tabs={tabs}
        value={tab}
        onChange={(id) => router.replace(`${pathname}?tab=${id}`, { scroll: false })}
      />
      <div role="tabpanel" aria-labelledby={`tab-${tab}`}>
        {tab === "feed" ? <NewsFeed initial={topic ? { topic } : undefined} /> : null}
        {tab === "cluster" ? <ClusterList /> : null}
        {tab === "trends" ? <TrendScout /> : null}
        {tab === "graph" ? <CompanyGraph /> : null}
        {tab === "stimmung" ? <SentimentView /> : null}
        {tab === "quellen" ? <SourcesView /> : null}
      </div>
      <Disclaimer kind="analyse" />
    </div>
  );
}
