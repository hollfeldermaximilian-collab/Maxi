"use client";
/** Erfassung/Bearbeitung einer Transaktion (Kauf, Verkauf, Dividende, Ein-/Auszahlung, Gebühr, Zinsen, Split, Steuer, Devisen). */
import { useEffect, useMemo, useState } from "react";

import { Button, Dialog, Field, Input, Select, Textarea, Toggle } from "@/components/ui";
import { ApiError, errorMessage, useApiMutation } from "@/lib/api";
import { fmtMoney } from "@/lib/format";
import { TX_KIND_LABELS, type Transaction, type TxInput, type TxKind } from "@/lib/types/portfolio";

import { decInput, InstrumentSearch, localInputToIso, nowLocalInput, PF_INVALIDATE } from "./shared";

type Inst = { id: number; ticker: string; name?: string | null; currency?: string | null };

const NEEDS_INSTRUMENT: TxKind[] = ["buy", "sell", "dividend", "split"];
const HAS_QTY_PRICE: TxKind[] = ["buy", "sell"];
const HAS_AMOUNT: TxKind[] = ["dividend", "deposit", "withdrawal", "fee", "interest", "tax", "fx"];

function toLocal(iso: string): string {
  const d = new Date(iso.endsWith("Z") || iso.includes("+") ? iso : iso + "Z");
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}

export function TransactionForm({
  open,
  onClose,
  portfolioId,
  baseCurrency,
  initial,
  presetInstrument,
}: {
  open: boolean;
  onClose: () => void;
  portfolioId: number;
  baseCurrency: string;
  initial?: Transaction | null;
  presetInstrument?: Inst | null;
}) {
  const [kind, setKind] = useState<TxKind>("buy");
  const [when, setWhen] = useState(nowLocalInput());
  const [inst, setInst] = useState<Inst | null>(null);
  const [qty, setQty] = useState("");
  const [price, setPrice] = useState("");
  const [amount, setAmount] = useState("");
  const [fees, setFees] = useState("");
  const [taxes, setTaxes] = useState("");
  const [currency, setCurrency] = useState("");
  const [fx, setFx] = useState("");
  const [split, setSplit] = useState("");
  const [note, setNote] = useState("");
  const [allowDup, setAllowDup] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (initial) {
      setKind(initial.kind);
      setWhen(toLocal(initial.executed_at));
      setInst(initial.instrument_id ? { id: initial.instrument_id, ticker: initial.ticker ?? String(initial.instrument_id), name: initial.name } : null);
      setQty(initial.quantity === "0" ? "" : initial.quantity);
      setPrice(Number(initial.price) === 0 ? "" : initial.price);
      setAmount(initial.amount ?? "");
      setFees(Number(initial.fees) === 0 ? "" : initial.fees);
      setTaxes(Number(initial.taxes) === 0 ? "" : initial.taxes);
      setCurrency(initial.currency);
      setFx(initial.currency === baseCurrency ? "" : initial.fx_rate);
      setSplit(initial.split_ratio ?? "");
      setNote(initial.note ?? "");
    } else {
      setKind("buy");
      setWhen(nowLocalInput());
      setInst(presetInstrument ?? null);
      setQty("");
      setPrice("");
      setAmount("");
      setFees("");
      setTaxes("");
      setCurrency("");
      setFx("");
      setSplit("");
      setNote("");
    }
    setAllowDup(false);
  }, [open, initial, presetInstrument, baseCurrency]);

  const effCurrency = (currency || (NEEDS_INSTRUMENT.includes(kind) && kind !== "split" ? inst?.currency : null) || baseCurrency).toUpperCase();
  const foreign = effCurrency !== baseCurrency.toUpperCase();
  const preview = useMemo(() => {
    const q = Number(decInput(qty) ?? NaN);
    const p = Number(decInput(price) ?? NaN);
    const f = Number(decInput(fees) ?? 0);
    const r = foreign ? Number(decInput(fx) ?? NaN) : 1;
    if (!HAS_QTY_PRICE.includes(kind) || !Number.isFinite(q) || !Number.isFinite(p)) return null;
    const gross = q * p * (Number.isFinite(r) ? r : NaN);
    if (!Number.isFinite(gross)) return null;
    return kind === "buy" ? gross + f : gross - f;
  }, [qty, price, fees, fx, kind, foreign]);

  const create = useApiMutation<TxInput, Transaction>("POST", "/v1/portfolio/transactions", { invalidate: PF_INVALIDATE });
  const update = useApiMutation<TxInput, Transaction>("PUT", () => `/v1/portfolio/transactions/${initial?.id}`, { invalidate: PF_INVALIDATE });
  const mut = initial ? update : create;
  const isDup = mut.error instanceof ApiError && mut.error.code === "duplikat";

  const submit = () => {
    const body: TxInput = {
      portfolio_id: portfolioId,
      kind,
      executed_at: localInputToIso(when),
      instrument_id: NEEDS_INSTRUMENT.includes(kind) || kind === "fee" || kind === "tax" ? (inst?.id ?? null) : null,
      quantity: HAS_QTY_PRICE.includes(kind) || kind === "dividend" ? decInput(qty) : null,
      price: HAS_QTY_PRICE.includes(kind) || kind === "dividend" ? decInput(price) : null,
      amount: HAS_AMOUNT.includes(kind) ? decInput(amount) : null,
      fees: decInput(fees),
      taxes: decInput(taxes),
      currency: currency ? currency.toUpperCase() : null,
      fx_rate: foreign ? decInput(fx) : null,
      split_ratio: kind === "split" ? decInput(split) : null,
      note: note.trim() || null,
      allow_duplicate: allowDup,
    };
    mut.mutate(body, { onSuccess: () => onClose() });
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title={initial ? "Transaktion bearbeiten" : "Transaktion erfassen"}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Abbrechen
          </Button>
          <Button onClick={submit} loading={mut.isPending}>
            Speichern
          </Button>
        </>
      }
    >
      <form
        className="grid gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Art" htmlFor="tx-kind" required>
            <Select
              id="tx-kind"
              value={kind}
              onChange={(e) => setKind(e.target.value as TxKind)}
              options={(Object.keys(TX_KIND_LABELS) as TxKind[]).map((k) => ({ value: k, label: TX_KIND_LABELS[k] }))}
            />
          </Field>
          <Field label="Ausführung" htmlFor="tx-when" required>
            <Input id="tx-when" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
          </Field>
        </div>
        {NEEDS_INSTRUMENT.includes(kind) || kind === "fee" || kind === "tax" ? (
          <Field label={NEEDS_INSTRUMENT.includes(kind) ? "Instrument" : "Instrument (optional)"} required={NEEDS_INSTRUMENT.includes(kind)}>
            <InstrumentSearch value={inst} onChange={setInst} />
          </Field>
        ) : null}
        {HAS_QTY_PRICE.includes(kind) || kind === "dividend" ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Stück" htmlFor="tx-qty" required={kind !== "dividend"}>
              <Input id="tx-qty" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} placeholder="z. B. 10" />
            </Field>
            <Field label={kind === "dividend" ? "Dividende je Stück" : "Kurs je Stück"} htmlFor="tx-price" required={kind !== "dividend"} hint={`in ${effCurrency}`}>
              <Input id="tx-price" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="z. B. 123,45" />
            </Field>
          </div>
        ) : null}
        {HAS_AMOUNT.includes(kind) ? (
          <Field
            label={kind === "dividend" ? "Betrag brutto (statt Stück × je Stück)" : kind === "fx" ? "Betrag (± Umtauschergebnis)" : kind === "tax" ? "Betrag (+ gezahlt, − Erstattung)" : "Betrag"}
            htmlFor="tx-amount"
            required={kind !== "dividend"}
            hint={`in ${effCurrency}`}
          >
            <Input id="tx-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </Field>
        ) : null}
        {kind === "split" ? (
          <Field label="Split-Verhältnis (neu je alt)" htmlFor="tx-split" required hint="4 bei 4:1, 0,5 bei Zusammenlegung 1:2">
            <Input id="tx-split" inputMode="decimal" value={split} onChange={(e) => setSplit(e.target.value)} />
          </Field>
        ) : null}
        {kind !== "split" && kind !== "deposit" && kind !== "withdrawal" ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Gebühren" htmlFor="tx-fees" hint={`in ${baseCurrency}`}>
              <Input id="tx-fees" inputMode="decimal" value={fees} onChange={(e) => setFees(e.target.value)} />
            </Field>
            <Field label="Einbehaltene Steuern" htmlFor="tx-taxes" hint={`in ${baseCurrency}`}>
              <Input id="tx-taxes" inputMode="decimal" value={taxes} onChange={(e) => setTaxes(e.target.value)} />
            </Field>
          </div>
        ) : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Währung" htmlFor="tx-ccy" hint={`leer = ${NEEDS_INSTRUMENT.includes(kind) && inst?.currency ? "Instrumentwährung" : "Basiswährung"}`}>
            <Input id="tx-ccy" value={currency} maxLength={3} onChange={(e) => setCurrency(e.target.value.toUpperCase())} placeholder={effCurrency} />
          </Field>
          {foreign ? (
            <Field label={`Devisenkurs ${baseCurrency} je ${effCurrency}`} htmlFor="tx-fx" hint="leer = gespeicherter Tageskurs zum Ausführungstag">
              <Input id="tx-fx" inputMode="decimal" value={fx} onChange={(e) => setFx(e.target.value)} />
            </Field>
          ) : null}
        </div>
        <Field label="Notiz" htmlFor="tx-note">
          <Textarea id="tx-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} />
        </Field>
        {preview !== null ? (
          <p className="text-sm text-muted">
            {kind === "buy" ? "Anschaffungskosten inkl. Gebühren" : "Erlös nach Gebühren"}:{" "}
            <span className="num text-fg">{fmtMoney(preview, baseCurrency)}</span>
          </p>
        ) : null}
        {isDup ? (
          <Toggle checked={allowDup} onChange={setAllowDup} label="Trotzdem speichern" description="Eine identische Buchung existiert bereits (z. B. aus einem Import)." />
        ) : null}
        {mut.isError ? <p className="text-sm text-down" role="alert">{errorMessage(mut.error)}</p> : null}
        <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
      </form>
    </Dialog>
  );
}
