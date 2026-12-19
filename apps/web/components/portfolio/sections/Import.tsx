"use client";
/** CSV-Import: Datei wählen → Spaltenzuordnung → Vorschau → Übernehmen; Rückgängig je Importlauf. */
import { FileUp, RotateCcw } from "lucide-react";
import { useRef, useState } from "react";

import { Badge, Button, DataTable, Dialog, Empty, Field, Panel, Select, type Column } from "@/components/ui";
import { errorMessage, useApi, useApiMutation } from "@/lib/api";
import { fmtDate, fmtDateTime, fmtMoney, fmtNumber } from "@/lib/format";
import { TX_KIND_LABELS, type ImportBatch, type ImportPreview, type ImportRow } from "@/lib/types/portfolio";

import { num, PF_INVALIDATE, Warnings } from "../shared";

const STATUS: Record<ImportBatch["status"], { label: string; tone: "neutral" | "positive" | "warning" }> = {
  vorschau: { label: "Vorschau", tone: "neutral" },
  importiert: { label: "importiert", tone: "positive" },
  zurueckgerollt: { label: "zurückgerollt", tone: "warning" },
};
const DELIM: Record<string, string> = { ";": "Semikolon", ",": "Komma", "\t": "Tabulator", "|": "senkrechter Strich" };

export function ImportSection({ portfolioId, baseCurrency }: { portfolioId: number; baseCurrency: string }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [rollback, setRollback] = useState<ImportBatch | null>(null);
  const imports = useApi<{ items: ImportBatch[] }>(`/v1/portfolio/${portfolioId}/imports`);
  const pv = useApiMutation<FormData, ImportPreview>("POST", `/v1/portfolio/${portfolioId}/import/preview`, {
    invalidate: [`/v1/portfolio/${portfolioId}/imports`],
  });
  const commit = useApiMutation<{ batch: number; mapping: Record<string, string> }, { imported: number; duplicates: number; invalid?: number; note?: string }>(
    "POST",
    (b) => `/v1/portfolio/import/${b.batch}/commit`,
    { invalidate: PF_INVALIDATE },
  );
  const rb = useApiMutation<ImportBatch, { removed: number }>("POST", (b) => `/v1/portfolio/import/${b.id}/rollback`, { invalidate: PF_INVALIDATE });

  const runPreview = (f: File, m?: Record<string, string>) => {
    const fd = new FormData();
    fd.append("file", f);
    if (m && Object.keys(m).length) fd.append("mapping", JSON.stringify(m));
    setDone(null);
    pv.mutate(fd, {
      onSuccess: (res) => {
        setPreview(res);
        setMapping(res.mapping);
      },
    });
  };

  const rowColumns: Column<ImportRow>[] = [
    { key: "line", header: "Zeile", align: "right", cell: (r) => <span className="num text-muted">{r.line}</span> },
    { key: "date", header: "Datum", cell: (r) => <span className="num">{r.date ? fmtDate(r.date) : "–"}</span> },
    { key: "kind", header: "Art", cell: (r) => (r.kind ? TX_KIND_LABELS[r.kind] : "–") },
    { key: "inst", header: "Instrument", cell: (r) => r.ticker ?? r.isin ?? "–" },
    { key: "qty", header: "Stück", align: "right", cell: (r) => <span className="num">{num(r.quantity) ? fmtNumber(num(r.quantity)) : "–"}</span> },
    { key: "price", header: "Kurs", align: "right", cell: (r) => <span className="num">{num(r.price) ? r.price : "–"}</span> },
    { key: "amount", header: "Betrag", align: "right", cell: (r) => <span className="num">{r.amount !== null ? fmtMoney(r.amount, r.currency) : "–"}</span> },
    { key: "ccy", header: "Währung", cell: (r) => (r.currency !== baseCurrency ? `${r.currency} (${r.fx_rate}${r.fx_source ? ", " + r.fx_source : ""})` : r.currency) },
    {
      key: "status",
      header: "Prüfung",
      cell: (r) =>
        r.errors.length ? (
          <span className="text-xs text-down">{r.errors.join(" · ")}</span>
        ) : r.duplicate ? (
          <Badge tone="warning">Duplikat – wird übersprungen</Badge>
        ) : (
          <Badge tone="positive">ok</Badge>
        ),
    },
  ];
  const batchColumns: Column<ImportBatch>[] = [
    { key: "at", header: "Zeitpunkt", cell: (b) => <span className="num">{fmtDateTime(b.created_at)}</span> },
    { key: "file", header: "Datei", cell: (b) => b.filename },
    { key: "status", header: "Status", cell: (b) => <Badge tone={STATUS[b.status].tone}>{STATUS[b.status].label}</Badge> },
    { key: "rows", header: "Zeilen", align: "right", cell: (b) => <span className="num">{b.rows_total}</span> },
    { key: "imp", header: "Übernommen", align: "right", cell: (b) => <span className="num">{b.rows_imported}</span> },
    { key: "dup", header: "Duplikate", align: "right", cell: (b) => <span className="num">{b.rows_duplicate}</span> },
    {
      key: "act",
      header: "",
      srHeader: "Aktionen",
      align: "right",
      cell: (b) =>
        b.status === "importiert" && b.rows_imported > 0 ? (
          <Button size="sm" variant="secondary" onClick={() => setRollback(b)}>
            <RotateCcw className="size-3.5" aria-hidden /> Rückgängig
          </Button>
        ) : null,
    },
  ];

  return (
    <div className="grid gap-6">
      <Panel title="CSV-Datei importieren">
        <div className="flex flex-wrap items-center gap-3">
          <input
            ref={fileRef}
            type="file"
            accept=".csv,text/csv,text/plain"
            className="sr-only"
            id="pf-import-file"
            onChange={(e) => {
              const f = e.target.files?.[0] ?? null;
              setFile(f);
              setPreview(null);
              if (f) runPreview(f);
              e.target.value = "";
            }}
          />
          <Button variant="secondary" onClick={() => fileRef.current?.click()} loading={pv.isPending}>
            <FileUp className="size-4" aria-hidden /> Datei wählen
          </Button>
          <span className="text-sm text-muted">{file ? file.name : "CSV bis 5 MB; Trennzeichen, Zeichensatz und Dezimalkomma werden erkannt."}</span>
        </div>
        {pv.isError ? <p className="mt-2 text-sm text-down">{errorMessage(pv.error)}</p> : null}
        {done ? <p className="mt-2 text-sm text-up" role="status">{done}</p> : null}
      </Panel>

      {preview ? (
        <>
          <Panel title="Spaltenzuordnung">
            <p className="mb-3 text-xs text-muted">
              Erkannt: {preview.encoding}, Trennzeichen {DELIM[preview.delimiter] ?? preview.delimiter}, Dezimaltrennzeichen{" "}
              {preview.decimal === "," ? "Komma" : "Punkt"}, Datumsformat {preview.date_format ?? "unbekannt"}. Betrag und Kurs in der Währung der
              Zeile; Gebühren und Steuern in {baseCurrency}.
            </p>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {preview.fields.map((f) => (
                <Field key={f.key} label={f.label} htmlFor={`map-${f.key}`} required={f.key === "date" || f.key === "kind"}>
                  <Select
                    id={`map-${f.key}`}
                    value={mapping[f.key] ?? ""}
                    onChange={(e) => {
                      const next = { ...mapping };
                      if (e.target.value) next[f.key] = e.target.value;
                      else delete next[f.key];
                      setMapping(next);
                    }}
                    options={[{ value: "", label: "– nicht zugeordnet –" }, ...preview.headers.map((h) => ({ value: h, label: h }))]}
                  />
                </Field>
              ))}
            </div>
            <div className="mt-3">
              <Button variant="secondary" size="sm" onClick={() => file && runPreview(file, mapping)} loading={pv.isPending} disabled={!file}>
                Vorschau aktualisieren
              </Button>
            </div>
          </Panel>
          <Panel
            title={`Vorschau (${preview.counts.total} Zeilen)`}
            actions={
              <Button
                onClick={() =>
                  commit.mutate(
                    { batch: preview.batch_id, mapping },
                    {
                      onSuccess: (r) => {
                        setDone(r.note ?? `${r.imported} Buchungen übernommen, ${r.duplicates} Duplikate übersprungen.`);
                        setPreview(null);
                        setFile(null);
                      },
                    },
                  )
                }
                loading={commit.isPending}
                disabled={preview.counts.valid === 0}
              >
                {preview.counts.valid} Buchungen übernehmen
              </Button>
            }
          >
            <div className="mb-3 flex flex-wrap gap-2 text-xs">
              <Badge tone="positive">{preview.counts.valid} gültig</Badge>
              <Badge tone={preview.counts.invalid ? "negative" : "neutral"}>{preview.counts.invalid} fehlerhaft</Badge>
              <Badge tone={preview.counts.duplicates ? "warning" : "neutral"}>{preview.counts.duplicates} Duplikate</Badge>
            </div>
            {preview.already_imported ? (
              <Warnings
                className="mb-3"
                items={[
                  `Diese Datei wurde bereits am ${fmtDateTime(preview.already_imported.created_at)} importiert. Bereits vorhandene Buchungen werden als Duplikate übersprungen.`,
                ]}
              />
            ) : null}
            <Warnings className="mb-3" items={preview.errors} />
            {commit.isError ? <p className="mb-2 text-sm text-down">{errorMessage(commit.error)}</p> : null}
            <DataTable caption="Importvorschau" columns={rowColumns} rows={preview.rows} rowKey="line" dense empty={<Empty title="Keine Zeilen" />} />
            {preview.counts.total > preview.rows.length ? (
              <p className="mt-2 text-xs text-muted">Es werden die ersten {preview.rows.length} Zeilen angezeigt; übernommen werden alle gültigen.</p>
            ) : null}
          </Panel>
        </>
      ) : null}

      <Panel title="Bisherige Importe">
        <DataTable
          caption="Importläufe"
          columns={batchColumns}
          rows={(imports.data?.items ?? []).filter((b) => b.status !== "vorschau")}
          rowKey="id"
          loading={imports.isLoading}
          dense
          empty={<Empty title="Noch keine Importe" />}
        />
        <p className="mt-2 text-xs text-faint">
          Ein Brokeranschluss (nur lesend) ist vorbereitet, aber ohne dokumentierte Broker-Schnittstelle nicht umgesetzt – bitte CSV-Export der Bank nutzen.
        </p>
      </Panel>

      <Dialog
        open={rollback !== null}
        onClose={() => setRollback(null)}
        title="Import rückgängig machen?"
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setRollback(null)}>
              Abbrechen
            </Button>
            <Button variant="danger" loading={rb.isPending} onClick={() => rollback && rb.mutate(rollback, { onSuccess: () => setRollback(null) })}>
              Rückgängig machen
            </Button>
          </>
        }
      >
        <p className="text-sm">
          Alle {rollback?.rows_imported} Buchungen aus „{rollback?.filename}“ werden entfernt. Manuell erfasste Buchungen bleiben unverändert.
        </p>
        {rb.isError ? <p className="mt-2 text-sm text-down">{errorMessage(rb.error)}</p> : null}
      </Dialog>
    </div>
  );
}
