"use client";
/** Slot Detailseite: zur Watchlist hinzufügen, Alarm anlegen, vorhandene Alarme/Listen anzeigen. */
import { Bell, Star } from "lucide-react";
import Link from "next/link";
import { useState, type FormEvent } from "react";

import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Field } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { SignInToSave, useCanSave } from "@/components/ui/Locked";
import { Select } from "@/components/ui/Select";
import { Textarea } from "@/components/ui/Textarea";
import { errorMessage, useApi, useApiMutation } from "@/lib/api";
import type { ContainingItem, RuleView, WatchlistDetail, WatchlistSummary } from "@/lib/types/alerts";
import type { QuoteView } from "@/lib/types/core";

import { RuleForm } from "./RuleForm";
import { parseNum, ruleSummary } from "./shared";

const INVALIDATE = ["/v1/watchlists", "/v1/alerts"];

/** Besucher sehen statt der Knöpfe einen Anmeldehinweis; unbestätigte Konten einen Bestätigungshinweis. */
export function InstrumentActions({ instrumentId }: { instrumentId: number }) {
  const { canSave } = useCanSave();
  if (!canSave) return <SignInToSave />;
  return <PersonalActions instrumentId={instrumentId} />;
}

function PersonalActions({ instrumentId }: { instrumentId: number }) {
  const containing = useApi<{ items: ContainingItem[] }>(`/v1/watchlists/containing/${instrumentId}`);
  const rules = useApi<{ items: RuleView[] }>("/v1/alerts/rules", { query: { instrument_id: instrumentId } });
  const inst = useApi<{ id: number; ticker: string; name: string; quote?: QuoteView | null }>(`/v1/instruments/${instrumentId}`);
  const [wlOpen, setWlOpen] = useState(false);
  const [ruleOpen, setRuleOpen] = useState(false);
  const ruleList = rules.data?.items ?? [];
  const active = ruleList.filter((r) => r.active);
  const lists = containing.data?.items ?? [];
  const ticker = inst.data?.ticker ?? ruleList[0]?.ticker ?? `#${instrumentId}`;
  const name = inst.data?.name ?? ruleList[0]?.name ?? null;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" onClick={() => setWlOpen(true)}>
          <Star className="size-4" aria-hidden /> {lists.length ? "Watchlist" : "Zur Watchlist"}
        </Button>
        <Button size="sm" variant="secondary" onClick={() => setRuleOpen(true)}>
          <Bell className="size-4" aria-hidden /> Alarm anlegen
        </Button>
      </div>
      {lists.length || active.length ? (
        <p className="text-xs text-muted">
          {lists.length ? (
            <>
              In{" "}
              {lists.map((l, i) => (
                <span key={l.item_id}>
                  {i ? ", " : ""}
                  <Link href={`/watchlists?id=${l.watchlist_id}`} className="underline-offset-2 hover:underline">
                    {l.name}
                  </Link>
                </span>
              ))}
            </>
          ) : null}
          {lists.length && active.length ? " · " : null}
          {active.length ? (
            <Link href="/alerts?tab=regeln" className="underline-offset-2 hover:underline" title={active.map((r) => ruleSummary(r)).join("\n")}>
              {active.length} aktive{active.length === 1 ? "r" : ""} Alarm{active.length === 1 ? "" : "e"}
            </Link>
          ) : null}
        </p>
      ) : null}

      <Dialog open={wlOpen} onClose={() => setWlOpen(false)} title={`${ticker} zur Watchlist`}>
        {wlOpen ? <AddToWatchlist instrumentId={instrumentId} containing={lists} onDone={() => setWlOpen(false)} /> : null}
      </Dialog>
      <Dialog open={ruleOpen} onClose={() => setRuleOpen(false)} title={`Alarm für ${ticker}`} size="lg">
        {ruleOpen ? (
          <RuleForm instrument={{ id: instrumentId, ticker, name }} onDone={() => setRuleOpen(false)} onCancel={() => setRuleOpen(false)} />
        ) : null}
      </Dialog>
    </div>
  );
}

function AddToWatchlist({ instrumentId, containing, onDone }: { instrumentId: number; containing: ContainingItem[]; onDone: () => void }) {
  const lists = useApi<{ items: WatchlistSummary[] }>("/v1/watchlists");
  const available = (lists.data?.items ?? []).filter((w) => !containing.some((c) => c.watchlist_id === w.id));
  const [choice, setChoice] = useState<string>("");
  const [newName, setNewName] = useState("");
  const [target, setTarget] = useState("");
  const [note, setNote] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const createList = useApiMutation<{ name: string }, WatchlistDetail>("POST", "/v1/watchlists", { invalidate: INVALIDATE });
  const addItem = useApiMutation<{ wl: number; instrument_id: number; target_price: number | null; note: string | null }>(
    "POST",
    (b) => `/v1/watchlists/${b.wl}/items`,
    { invalidate: INVALIDATE },
  );
  const selected = choice || (available[0] ? String(available[0].id) : "neu");

  async function submit(e: FormEvent) {
    e.preventDefault();
    setErr(null);
    const t = parseNum(target);
    if (target.trim() && (t === null || t <= 0)) return setErr("Kursziel: positive Zahl angeben.");
    setBusy(true);
    try {
      let wlId = Number(selected);
      if (selected === "neu") {
        if (!newName.trim()) throw new Error("Bitte einen Namen für die neue Watchlist angeben.");
        wlId = (await createList.mutateAsync({ name: newName.trim() })).id;
      }
      await addItem.mutateAsync({ wl: wlId, instrument_id: instrumentId, target_price: target.trim() ? t : null, note: note.trim() || null });
      onDone();
    } catch (x) {
      setErr(errorMessage(x));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      {containing.length ? (
        <p className="text-xs text-muted">Bereits in: {containing.map((c) => c.name).join(", ")}</p>
      ) : null}
      <Field label="Watchlist">
        <Select
          value={selected}
          onChange={(e) => setChoice(e.target.value)}
          options={[...available.map((w) => ({ value: String(w.id), label: w.name })), { value: "neu", label: "Neue Watchlist …" }]}
        />
      </Field>
      {selected === "neu" ? (
        <Field label="Name der neuen Watchlist" required>
          <Input value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={128} />
        </Field>
      ) : null}
      <Field label="Kursziel" hint="Optional – Alarm beim Erreichen">
        <Input inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} />
      </Field>
      <Field label="Notiz">
        <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={4000} />
      </Field>
      {err ? (
        <p role="alert" className="text-sm text-down">
          {err}
        </p>
      ) : null}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onDone}>
          Abbrechen
        </Button>
        <Button type="submit" loading={busy}>
          Hinzufügen
        </Button>
      </div>
    </form>
  );
}
