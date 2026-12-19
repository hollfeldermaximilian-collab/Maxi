"use client";
import { useState } from "react";

import { DataTable, type Column } from "@/components/ui/DataTable";
import { Dialog } from "@/components/ui/Dialog";
import { Segmented } from "@/components/ui/Segmented";
import { Select } from "@/components/ui/Select";
import { ErrorState } from "@/components/ui/States";
import { useApi } from "@/lib/api";
import { fmtDateTime, fmtPrice } from "@/lib/format";
import type { Idea, ListKind } from "@/lib/types/ranking";
import type { Page } from "@/lib/types/core";

import { IdeaDetail } from "./IdeaDetail";
import { HORIZON_OPTIONS, IdeaStatusBadge, LIST_LABELS, LIST_ORDER, num, RiskBadge } from "./shared";

type StatusFilter = "offen" | "aktiv" | "in_pruefung" | "zurueckgezogen" | "abgelaufen" | "alle";

const STATUS_OPTS: { value: StatusFilter; label: string }[] = [
  { value: "offen", label: "Offen" },
  { value: "aktiv", label: "Aktiv" },
  { value: "in_pruefung", label: "In Prüfung" },
  { value: "zurueckgezogen", label: "Zurückgezogen" },
  { value: "abgelaufen", label: "Abgelaufen" },
  { value: "alle", label: "Alle" },
];

function rangeText(i: Idea, key: "entry_zone" | "target_range" | "stop_range"): string {
  const r = i.current?.[key];
  const ccy = i.current?.instrument?.currency;
  if (!r || r.low === null || r.high === null) return "–";
  return `${fmtPrice(r.low, ccy)}–${fmtPrice(r.high, ccy)}`;
}

/** Ideenliste mit Filtern; Auswahl öffnet die Detailansicht mit Versionen und Szenarien. */
export function IdeasList({ instrumentId, selected, onSelect }: { instrumentId?: number; selected?: number | null; onSelect?: (id: number | null) => void }) {
  const [status, setStatus] = useState<StatusFilter>("offen");
  const [horizon, setHorizon] = useState<string>("");
  const [listKind, setListKind] = useState<string>("");
  const [local, setLocal] = useState<number | null>(null);
  const open = selected !== undefined ? selected : local;
  const setOpen = onSelect ?? setLocal;
  const q = useApi<Page<Idea> & { disclaimer: string }>("/v1/ideas", {
    query: {
      status: status === "alle" ? undefined : status,
      horizon: horizon || undefined,
      list_kind: listKind || undefined,
      instrument_id: instrumentId,
      limit: 200,
    },
  });

  const columns: Column<Idea>[] = [
    {
      key: "wert",
      header: "Wert",
      cell: (i) => (
        <div className="min-w-0">
          <span className="font-medium">{i.current?.instrument?.ticker ?? i.instrument_id}</span>
          <span className="ml-2 hidden text-xs text-muted sm:inline">{i.current?.instrument?.name}</span>
        </div>
      ),
      sortValue: (i) => i.current?.instrument?.ticker ?? "",
    },
    { key: "liste", header: "Liste", cell: (i) => <span className="text-xs">{i.list_label}</span>, sortValue: (i) => i.list_kind, hideBelow: "md" },
    { key: "h", header: "Horizont", cell: (i) => <span className="text-xs">{i.horizon_label}</span>, sortValue: (i) => i.horizon, hideBelow: "sm" },
    { key: "entry", header: "Einstieg", cell: (i) => <span className="num text-xs">{rangeText(i, "entry_zone")}</span>, hideBelow: "lg", align: "right" },
    { key: "target", header: "Ziel", cell: (i) => <span className="num text-xs text-up">{rangeText(i, "target_range")}</span>, hideBelow: "md", align: "right" },
    { key: "stop", header: "Stop", cell: (i) => <span className="num text-xs text-down">{rangeText(i, "stop_range")}</span>, hideBelow: "lg", align: "right" },
    { key: "crv", header: "CRV", cell: (i) => <span className="num">{num(i.current?.crv, 2)}</span>, sortValue: (i) => i.current?.crv ?? null, align: "right" },
    { key: "risk", header: "Risiko", cell: (i) => <RiskBadge risk={i.current?.risk} />, sortValue: (i) => i.current?.risk ?? null, hideBelow: "lg" },
    { key: "status", header: "Status", cell: (i) => <IdeaStatusBadge status={i.status} />, sortValue: (i) => i.status },
    { key: "upd", header: "Aktualisiert", cell: (i) => <span className="num text-xs text-muted">{fmtDateTime(i.updated_at)}</span>, sortValue: (i) => i.updated_at, hideBelow: "lg", align: "right" },
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <Segmented ariaLabel="Status" options={STATUS_OPTS} value={status} onChange={setStatus} size="sm" />
        <Select
          aria-label="Horizont"
          className="w-36"
          value={horizon}
          onChange={(e) => setHorizon(e.target.value)}
          options={[{ value: "", label: "alle Horizonte" }, ...HORIZON_OPTIONS]}
        />
        {!instrumentId ? (
          <Select
            aria-label="Liste"
            className="w-44"
            value={listKind}
            onChange={(e) => setListKind(e.target.value)}
            options={[{ value: "", label: "alle Listen" }, ...LIST_ORDER.filter((k) => k !== "verschlechterung").map((k: ListKind) => ({ value: k, label: LIST_LABELS[k] }))]}
          />
        ) : null}
      </div>
      {q.isError ? (
        <ErrorState error={q.error} retry={() => q.refetch()} />
      ) : (
        <DataTable
          caption="Investmentideen"
          columns={columns}
          rows={q.data?.items ?? []}
          rowKey="id"
          loading={q.isLoading}
          onRowClick={(i) => setOpen(i.id)}
          empty={
            <span className="text-sm text-muted">
              Keine Ideen für diese Auswahl. Ideen entstehen nur, wenn Rangliste, Datenlage und Chance-Risiko-Verhältnis es rechtfertigen.
            </span>
          }
        />
      )}
      <Dialog open={open !== null} onClose={() => setOpen(null)} title="Investmentidee" size="xl">
        {open !== null ? <IdeaDetail id={open} /> : null}
      </Dialog>
    </div>
  );
}
