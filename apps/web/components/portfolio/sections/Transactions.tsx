"use client";
/** Transaktionsliste mit Filtern, Bearbeiten und Löschen. */
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";

import {
  Badge,
  Button,
  DataTable,
  Dialog,
  Empty,
  ErrorState,
  Field,
  Input,
  Select,
  type Column,
} from "@/components/ui";
import { errorMessage, useApi, useApiMutation } from "@/lib/api";
import { fmtDateTime, fmtMoney, fmtNumber, fmtPrice } from "@/lib/format";
import type { Page } from "@/lib/types/core";
import {
  TX_KIND_LABELS,
  type Transaction,
  type TxKind,
} from "@/lib/types/portfolio";

import { TransactionForm } from "../TransactionForm";
import { num, PF_INVALIDATE } from "../shared";

const SOURCE_LABEL: Record<string, string> = {
  manuell: "manuell",
  csv: "CSV",
  paper: "Papier",
  broker: "Broker",
};

export function TransactionsSection({
  portfolioId,
  baseCurrency,
  formOpen,
  setFormOpen,
  presetInstrument,
}: {
  portfolioId: number;
  baseCurrency: string;
  formOpen: boolean;
  setFormOpen: (v: boolean) => void;
  presetInstrument?: {
    id: number;
    ticker: string;
    name?: string | null;
    currency?: string | null;
  } | null;
}) {
  const [kind, setKind] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [cursor, setCursor] = useState<string | null>(null);
  const [editing, setEditing] = useState<Transaction | null>(null);
  const [deleting, setDeleting] = useState<Transaction | null>(null);
  const list = useApi<Page<Transaction>>("/v1/portfolio/transactions", {
    query: { portfolio_id: portfolioId, kind, from, to, cursor, limit: 100 },
  });
  const del = useApiMutation<Transaction, void>(
    "DELETE",
    (t) => `/v1/portfolio/transactions/${t.id}`,
    { invalidate: PF_INVALIDATE },
  );

  const columns: Column<Transaction>[] = [
    {
      key: "date",
      header: "Datum",
      cell: (t) => (
        <span className="num whitespace-nowrap">
          {fmtDateTime(t.executed_at)}
        </span>
      ),
      sortValue: (t) => t.executed_at,
    },
    {
      key: "kind",
      header: "Art",
      cell: (t) => TX_KIND_LABELS[t.kind] ?? t.kind,
    },
    {
      key: "inst",
      header: "Instrument",
      cell: (t) => t.ticker ?? <span className="text-faint">–</span>,
    },
    {
      key: "qty",
      header: "Stück / Verhältnis",
      align: "right",
      cell: (t) => (
        <span className="num">
          {t.kind === "split"
            ? `${t.split_ratio ?? "–"} : 1`
            : num(t.quantity)
              ? fmtNumber(num(t.quantity))
              : "–"}
        </span>
      ),
      hideBelow: "sm",
    },
    {
      key: "price",
      header: "Kurs",
      align: "right",
      cell: (t) => (
        <span className="num">
          {num(t.price) ? fmtPrice(num(t.price), t.currency) : "–"}
        </span>
      ),
      hideBelow: "md",
    },
    {
      key: "amount",
      header: "Betrag",
      align: "right",
      cell: (t) => (
        <span className="num">
          {t.amount !== null ? fmtMoney(t.amount, t.currency) : "–"}
        </span>
      ),
    },
    {
      key: "fees",
      header: "Gebühren",
      align: "right",
      cell: (t) => (
        <span className="num">
          {num(t.fees) ? fmtMoney(t.fees, baseCurrency) : "–"}
        </span>
      ),
      hideBelow: "md",
    },
    {
      key: "taxes",
      header: "Steuern",
      align: "right",
      cell: (t) => (
        <span className="num">
          {num(t.taxes) ? fmtMoney(t.taxes, baseCurrency) : "–"}
        </span>
      ),
      hideBelow: "lg",
    },
    {
      key: "fx",
      header: "Devisenkurs",
      align: "right",
      cell: (t) => (
        <span className="num">
          {t.currency !== baseCurrency ? t.fx_rate : "–"}
        </span>
      ),
      hideBelow: "lg",
    },
    {
      key: "src",
      header: "Quelle",
      cell: (t) => (
        <Badge tone={t.source === "csv" ? "info" : "neutral"}>
          {SOURCE_LABEL[t.source] ?? t.source}
        </Badge>
      ),
      hideBelow: "md",
    },
    {
      key: "actions",
      header: "",
      srHeader: "Aktionen",
      align: "right",
      cell: (t) => (
        <span className="inline-flex gap-1">
          <Button
            size="sm"
            variant="ghost"
            aria-label="Bearbeiten"
            onClick={() => setEditing(t)}
          >
            <Pencil className="size-3.5" aria-hidden />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            aria-label="Löschen"
            onClick={() => setDeleting(t)}
          >
            <Trash2 className="size-3.5" aria-hidden />
          </Button>
        </span>
      ),
    },
  ];

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Art" htmlFor="flt-kind" className="w-40">
          <Select
            id="flt-kind"
            value={kind}
            onChange={(e) => {
              setKind(e.target.value);
              setCursor(null);
            }}
            options={[
              { value: "", label: "Alle" },
              ...(Object.keys(TX_KIND_LABELS) as TxKind[]).map((k) => ({
                value: k,
                label: TX_KIND_LABELS[k],
              })),
            ]}
          />
        </Field>
        <Field label="Von" htmlFor="flt-from">
          <Input
            id="flt-from"
            type="date"
            value={from}
            onChange={(e) => {
              setFrom(e.target.value);
              setCursor(null);
            }}
          />
        </Field>
        <Field label="Bis" htmlFor="flt-to">
          <Input
            id="flt-to"
            type="date"
            value={to}
            onChange={(e) => {
              setTo(e.target.value);
              setCursor(null);
            }}
          />
        </Field>
        <Button className="ml-auto" onClick={() => setFormOpen(true)}>
          <Plus className="size-4" aria-hidden /> Transaktion erfassen
        </Button>
      </div>
      {list.isError ? (
        <ErrorState error={list.error} retry={() => list.refetch()} />
      ) : (
        <DataTable
          caption="Transaktionen"
          columns={columns}
          rows={list.data?.items ?? []}
          rowKey="id"
          loading={list.isLoading}
          dense
          empty={
            <Empty
              title="Keine Transaktionen"
              hint="Erfassen Sie die erste Buchung oder importieren Sie eine CSV-Datei."
            />
          }
        />
      )}
      <div className="flex items-center justify-between text-xs text-muted">
        <span>
          {list.data?.total !== null && list.data?.total !== undefined
            ? `${list.data.total} Buchungen`
            : null}
        </span>
        <span className="flex gap-2">
          {cursor ? (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setCursor(null)}
            >
              Zum Anfang
            </Button>
          ) : null}
          {list.data?.next_cursor ? (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setCursor(list.data!.next_cursor)}
            >
              Weitere
            </Button>
          ) : null}
        </span>
      </div>
      {formOpen || editing !== null ? (
        <TransactionForm
          key={editing?.id ?? "neu"}
          open
          onClose={() => {
            setFormOpen(false);
            setEditing(null);
          }}
          portfolioId={portfolioId}
          baseCurrency={baseCurrency}
          initial={editing}
          presetInstrument={presetInstrument}
        />
      ) : null}
      <Dialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title="Transaktion löschen?"
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeleting(null)}>
              Abbrechen
            </Button>
            <Button
              variant="danger"
              loading={del.isPending}
              onClick={() =>
                deleting &&
                del.mutate(deleting, { onSuccess: () => setDeleting(null) })
              }
            >
              Löschen
            </Button>
          </>
        }
      >
        <p className="text-sm">
          {deleting
            ? `${TX_KIND_LABELS[deleting.kind]} ${deleting.ticker ?? ""} vom ${fmtDateTime(deleting.executed_at)}`
            : null}{" "}
          wird endgültig entfernt. Bestände, Performance und Steuerschätzung
          werden neu berechnet.
        </p>
        {del.isError ? (
          <p className="mt-2 text-sm text-down">{errorMessage(del.error)}</p>
        ) : null}
      </Dialog>
    </div>
  );
}
