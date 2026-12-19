"use client";
/** Berichte (F-MACRO): Liste, Detailansicht, Erzeugen auf Anforderung (je Art und Periode höchstens ein Bericht). */
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { PageHeader } from "@/components/ui/PageHeader";
import { Panel } from "@/components/ui/Panel";
import { Select } from "@/components/ui/Select";
import { Empty, ErrorState, Loading } from "@/components/ui/States";
import { errorMessage, useApi, useApiMutation } from "@/lib/api";
import { fmtDateTime } from "@/lib/format";
import type { Report, ReportList } from "@/lib/types/macro";

import { ReportView } from "./ReportView";

const KINDS: { value: string; label: string }[] = [
  { value: "morgen", label: "Morgenbriefing" },
  { value: "mittag", label: "Mittagsbericht" },
  { value: "schluss", label: "Schlussbericht (Abendvergleich)" },
  { value: "woche", label: "Wochenbericht" },
  { value: "monat", label: "Monatsbericht" },
  { value: "quartal", label: "Quartalsausblick" },
  { value: "portfolio", label: "Portfoliobericht" },
];

export function ReportsView() {
  const params = useSearchParams();
  const router = useRouter();
  const selected = params.get("id");
  const [kind, setKind] = useState("");
  const [genKind, setGenKind] = useState("schluss");
  const list = useApi<ReportList>("/v1/reports", { query: { kind: kind || undefined, limit: 50 }, refetchInterval: 60_000 });
  const detailId = selected ?? (list.data?.items[0] ? String(list.data.items[0].id) : null);
  const detail = useApi<Report>(detailId ? `/v1/reports/${detailId}` : null);
  const gen = useApiMutation<{ kind: string }, { job_id: number | null; status: string }>("POST", "/v1/reports/generate", {
    invalidate: ["/v1/reports"],
  });

  const select = (id: number) => router.replace(`/berichte?id=${id}`, { scroll: false });

  return (
    <div className="space-y-4">
      <PageHeader
        title="Berichte"
        subtitle="Morgen-, Mittags- und Schlussbericht (mit Vergleich der Morgenideen), Wochen-, Monats- und Portfoliobericht, Quartalsausblick. Zahlen stammen aus der Datenbank; Berichte werden unveränderlich gespeichert."
        actions={
          <div className="flex items-end gap-2">
            <Select aria-label="Berichtsart erzeugen" value={genKind} onChange={(e) => setGenKind(e.target.value)} options={KINDS} />
            <Button loading={gen.isPending} onClick={() => gen.mutate({ kind: genKind })}>
              Erzeugen
            </Button>
          </div>
        }
      />
      {gen.isSuccess ? (
        <p className="text-xs text-muted" role="status">
          Auftrag eingereiht. Existiert für die Periode schon ein Bericht, wird kein zweiter erstellt.
        </p>
      ) : null}
      {gen.error ? (
        <p className="text-xs text-down" role="alert">
          {errorMessage(gen.error)}
        </p>
      ) : null}
      <div className="grid gap-4 lg:grid-cols-[minmax(16rem,22rem)_1fr]">
        <Panel
          title="Archiv"
          actions={
            <Select
              aria-label="Nach Art filtern"
              value={kind}
              onChange={(e) => setKind(e.target.value)}
              options={[{ value: "", label: "Alle Arten" }, ...KINDS]}
            />
          }
        >
          {list.error ? <ErrorState error={list.error} retry={() => list.refetch()} /> : null}
          {list.isLoading ? <Loading rows={6} /> : null}
          {list.data && !list.data.items.length ? <Empty title="Noch keine Berichte" hint="Berichte entstehen nach Zeitplan oder auf Anforderung." /> : null}
          <ul className="space-y-1">
            {list.data?.items.map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  onClick={() => select(r.id)}
                  aria-current={String(r.id) === detailId ? "true" : undefined}
                  className={`w-full rounded-md px-2 py-1.5 text-left text-sm hover:bg-surface-2 ${String(r.id) === detailId ? "bg-surface-2" : ""}`}
                >
                  <span className="block truncate">{r.title}</span>
                  <span className="flex items-center gap-2 text-xs text-muted">
                    <Badge tone="neutral">{r.kind_label}</Badge>
                    {fmtDateTime(r.created_at)}
                    {r.has_narrative ? <span title="mit KI-Zusammenfassung">· KI</span> : null}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Panel>
        <Panel title={detail.data?.title ?? "Bericht"}>
          {detail.error ? <ErrorState error={detail.error} retry={() => detail.refetch()} /> : null}
          {detail.isLoading ? <Loading rows={8} /> : null}
          {detail.data ? <ReportView report={detail.data} /> : !detailId && !list.isLoading ? <Empty title="Kein Bericht ausgewählt" /> : null}
        </Panel>
      </div>
    </div>
  );
}
