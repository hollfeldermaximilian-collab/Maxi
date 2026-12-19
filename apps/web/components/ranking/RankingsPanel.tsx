"use client";
import { useState } from "react";

import { Badge } from "@/components/ui/Badge";
import { Panel } from "@/components/ui/Panel";
import { Select } from "@/components/ui/Select";
import { ErrorState, Loading } from "@/components/ui/States";
import { useApi } from "@/lib/api";
import type { ListKind, RankingSummary, RankingView } from "@/lib/types/ranking";

import { RankingTable } from "./RankingTable";
import { LIST_LABELS, LIST_ORDER, ScoreHint } from "./shared";

export function useRanking(kind: ListKind) {
  return useApi<RankingView>("/v1/rankings", { query: { kind }, refetchInterval: 300_000 });
}

/** Alle Ranglisten mit Auswahl; jede Liste zeigt ihre dokumentierte Regel. */
export function RankingsPanel({ initial = "top10" }: { initial?: ListKind }) {
  const [kind, setKind] = useState<ListKind>(initial);
  const summary = useApi<RankingSummary>("/v1/rankings", { refetchInterval: 300_000 });
  const q = useRanking(kind);
  const counts = new Map((summary.data?.items ?? []).map((i) => [i.kind, i]));
  const options = LIST_ORDER.map((k) => {
    const s = counts.get(k);
    const suffix = s ? (s.locked ? " · gesperrt" : ` · ${s.entries}`) : "";
    return { value: k, label: `${LIST_LABELS[k]}${suffix}` };
  });

  return (
    <Panel
      title={
        <span className="flex items-center gap-2">
          Ranglisten
          {q.data?.horizon ? <Badge tone="neutral">Horizont {q.data.horizon}</Badge> : null}
        </span>
      }
      actions={
        <label className="flex items-center gap-2 text-xs text-muted">
          <span className="sr-only sm:not-sr-only">Liste</span>
          <Select
            aria-label="Rangliste wählen"
            options={options}
            value={kind}
            onChange={(e) => setKind(e.target.value as ListKind)}
            className="w-56"
          />
        </label>
      }
      footer={<ScoreHint />}
    >
      {q.isLoading ? <Loading rows={6} /> : q.isError ? <ErrorState error={q.error} retry={() => q.refetch()} /> : q.data ? <RankingTable ranking={q.data} /> : null}
    </Panel>
  );
}
