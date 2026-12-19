"use client";
/** Investmenttagebuch: These, Grund, damalige Analyse (unveränderlicher Snapshot), Ergebnis. */
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";

import { Badge, Button, Dialog, Empty, ErrorState, Field, Loading, Select, Textarea } from "@/components/ui";
import { errorMessage, useApi, useApiMutation } from "@/lib/api";
import { fmtDateTime, fmtPrice } from "@/lib/format";
import type { JournalEntry } from "@/lib/types/portfolio";

import { InstrumentSearch, PF_INVALIDATE } from "../shared";

const KIND_LABEL: Record<JournalEntry["kind"], string> = { kauf: "Kauf", verkauf: "Verkauf", notiz: "Notiz", review: "Rückblick" };

export function JournalSection({ portfolioId }: { portfolioId: number }) {
  const list = useApi<{ items: JournalEntry[] }>("/v1/portfolio/journal", { query: { portfolio_id: portfolioId } });
  const [editing, setEditing] = useState<JournalEntry | null>(null);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<JournalEntry | null>(null);
  const del = useApiMutation<JournalEntry, void>("DELETE", (e) => `/v1/portfolio/journal/${e.id}`, { invalidate: PF_INVALIDATE });
  return (
    <div className="grid gap-4">
      <div className="flex justify-between gap-3">
        <p className="text-sm text-muted">Halten Sie fest, warum Sie handeln. Beim Anlegen wird die damalige Lage (Kurs, Score, Technik) gespeichert.</p>
        <Button onClick={() => setCreating(true)}>
          <Plus className="size-4" aria-hidden /> Eintrag
        </Button>
      </div>
      {list.isError ? (
        <ErrorState error={list.error} retry={() => list.refetch()} />
      ) : !list.data ? (
        <Loading />
      ) : list.data.items.length === 0 ? (
        <Empty title="Noch keine Einträge" />
      ) : (
        <ul className="divide-y divide-line border-t border-line">
          {list.data.items.map((e) => {
            const q = e.analysis_snapshot?.quote;
            return (
              <li key={e.id} className="grid gap-1 py-3">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <Badge tone={e.kind === "kauf" ? "positive" : e.kind === "verkauf" ? "negative" : "neutral"}>{KIND_LABEL[e.kind]}</Badge>
                  {e.ticker ? <span className="font-medium">{e.ticker}</span> : null}
                  <span className="text-xs text-muted">{fmtDateTime(e.created_at)}</span>
                  {q?.price !== undefined && q?.price !== null ? (
                    <span className="text-xs text-muted">damals {fmtPrice(q.price ?? null, q.currency ?? undefined)}</span>
                  ) : null}
                  <span className="ml-auto inline-flex gap-1">
                    <Button size="sm" variant="ghost" aria-label="Bearbeiten" onClick={() => setEditing(e)}>
                      <Pencil className="size-3.5" aria-hidden />
                    </Button>
                    <Button size="sm" variant="ghost" aria-label="Löschen" onClick={() => setDeleting(e)}>
                      <Trash2 className="size-3.5" aria-hidden />
                    </Button>
                  </span>
                </div>
                {e.thesis ? <p className="text-sm"><span className="text-muted">These: </span>{e.thesis}</p> : null}
                {e.reason ? <p className="text-sm"><span className="text-muted">Grund: </span>{e.reason}</p> : null}
                {e.outcome ? <p className="text-sm"><span className="text-muted">Ergebnis: </span>{e.outcome}</p> : null}
              </li>
            );
          })}
        </ul>
      )}
      <JournalDialog open={creating || editing !== null} entry={editing} portfolioId={portfolioId} onClose={() => { setCreating(false); setEditing(null); }} />
      <Dialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title="Eintrag löschen?"
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeleting(null)}>
              Abbrechen
            </Button>
            <Button variant="danger" loading={del.isPending} onClick={() => deleting && del.mutate(deleting, { onSuccess: () => setDeleting(null) })}>
              Löschen
            </Button>
          </>
        }
      >
        <p className="text-sm">Der Eintrag und sein Analyse-Snapshot werden endgültig entfernt.</p>
      </Dialog>
    </div>
  );
}

function JournalDialog({ open, entry, portfolioId, onClose }: { open: boolean; entry: JournalEntry | null; portfolioId: number; onClose: () => void }) {
  const [kind, setKind] = useState<JournalEntry["kind"]>(entry?.kind ?? "notiz");
  const [inst, setInst] = useState<{ id: number; ticker: string; name?: string | null } | null>(null);
  const [thesis, setThesis] = useState(entry?.thesis ?? "");
  const [reason, setReason] = useState(entry?.reason ?? "");
  const [outcome, setOutcome] = useState(entry?.outcome ?? "");
  const [key, setKey] = useState<number | null | undefined>(undefined);
  // Formular beim Öffnen auf den Eintrag zurücksetzen
  const currentKey = open ? (entry?.id ?? null) : undefined;
  if (key !== currentKey) {
    setKey(currentKey);
    setKind(entry?.kind ?? "notiz");
    setInst(null);
    setThesis(entry?.thesis ?? "");
    setReason(entry?.reason ?? "");
    setOutcome(entry?.outcome ?? "");
  }
  const create = useApiMutation<object, JournalEntry>("POST", "/v1/portfolio/journal", { invalidate: PF_INVALIDATE });
  const update = useApiMutation<object, JournalEntry>("PUT", () => `/v1/portfolio/journal/${entry?.id}`, { invalidate: PF_INVALIDATE });
  const mut = entry ? update : create;
  const submit = () => {
    const body = entry
      ? { kind, thesis: thesis || null, reason: reason || null, outcome: outcome || null }
      : { portfolio_id: portfolioId, instrument_id: inst?.id ?? null, kind, thesis: thesis || null, reason: reason || null, outcome: outcome || null };
    mut.mutate(body, { onSuccess: onClose });
  };
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={entry ? "Eintrag bearbeiten" : "Tagebucheintrag"}
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Abbrechen
          </Button>
          <Button onClick={submit} loading={mut.isPending} disabled={!thesis.trim() && !reason.trim() && !outcome.trim()}>
            Speichern
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Art" htmlFor="jr-kind">
            <Select id="jr-kind" value={kind} onChange={(e) => setKind(e.target.value as JournalEntry["kind"])} options={Object.entries(KIND_LABEL).map(([value, label]) => ({ value, label }))} />
          </Field>
          {!entry ? (
            <Field label="Instrument (optional)">
              <InstrumentSearch value={inst} onChange={setInst} />
            </Field>
          ) : (
            <Field label="Instrument">
              <span className="text-sm">{entry.ticker ?? "–"}</span>
            </Field>
          )}
        </div>
        <Field label="These" htmlFor="jr-thesis">
          <Textarea id="jr-thesis" rows={3} value={thesis} onChange={(e) => setThesis(e.target.value)} maxLength={8000} />
        </Field>
        <Field label="Grund für Kauf/Verkauf" htmlFor="jr-reason">
          <Textarea id="jr-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={8000} />
        </Field>
        <Field label="Ergebnis / Rückblick" htmlFor="jr-outcome">
          <Textarea id="jr-outcome" rows={2} value={outcome} onChange={(e) => setOutcome(e.target.value)} maxLength={8000} />
        </Field>
        {entry ? <p className="text-xs text-faint">Der Analyse-Snapshot vom {fmtDateTime(entry.created_at)} bleibt unverändert.</p> : null}
        {mut.isError ? <p className="text-sm text-down">{errorMessage(mut.error)}</p> : null}
      </div>
    </Dialog>
  );
}
