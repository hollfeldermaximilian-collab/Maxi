"use client";
import { useState, type FormEvent } from "react";

import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { KeyValue } from "@/components/ui/KeyValue";
import { errorMessage, useApiMutation } from "@/lib/api";
import { fmtMoney } from "@/lib/format";
import type { CalculatorResult } from "@/lib/types/ranking";

type Form = {
  capital: string;
  risk_pct: string;
  entry: string;
  stop: string;
  target: string;
  fees: string;
  slippage: string;
  fx_rate: string;
  lot_size: string;
};

const INITIAL: Form = { capital: "5000", risk_pct: "1", entry: "100", stop: "95", target: "115", fees: "0", slippage: "0", fx_rate: "1", lot_size: "1" };

/** Dezimal-Eingabe: Komma wird als Dezimaltrennzeichen akzeptiert. */
function dec(v: string): string {
  return v.trim().replace(/\s/g, "").replace(",", ".");
}

function pctToFraction(v: string): string {
  const s = dec(v);
  if (!s) return s;
  // Exakte Umrechnung als Zeichenkette (keine Binär-Gleitkommafehler): "1" -> "0.01", "0.5" -> "0.005"
  const neg = s.startsWith("-");
  const [i, f = ""] = (neg ? s.slice(1) : s).split(".");
  const digits = (i.replace(/^0+/, "") || "0").padStart(3, "0");
  const res = `${digits.slice(0, -2)}.${digits.slice(-2)}${f}`.replace(/^0+(?=\d)/, "");
  return (neg ? "-" : "") + res;
}

/** Positionsrechner (Kap. 10/16): Stück = ⌊min(Kapital/Einstieg, Risikobudget/(Einstieg−Stop))⌋, ohne Hebel. */
export function PositionCalculator({ initial }: { initial?: Partial<Form> }) {
  const [f, setF] = useState<Form>({ ...INITIAL, ...initial });
  const m = useApiMutation<Record<string, string>, CalculatorResult>("POST", "/v1/ideas/calculator");
  const set = (k: keyof Form) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value }));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    m.mutate({
      capital: dec(f.capital),
      risk_fraction: pctToFraction(f.risk_pct),
      entry: dec(f.entry),
      stop: dec(f.stop),
      target: dec(f.target),
      fees: dec(f.fees) || "0",
      slippage: dec(f.slippage) || "0",
      fx_rate: dec(f.fx_rate) || "1",
      lot_size: dec(f.lot_size) || "1",
    });
  };
  const r = m.data;
  const field = (k: keyof Form, label: string, hint?: string) => (
    <Field label={label} hint={hint} htmlFor={`calc-${k}`}>
      <Input id={`calc-${k}`} inputMode="decimal" value={f[k]} onChange={set(k)} className="num h-9" autoComplete="off" />
    </Field>
  );
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
      <form onSubmit={submit} className="grid grid-cols-2 gap-3" aria-label="Positionsrechner">
        {field("capital", "Kapital (EUR)")}
        {field("risk_pct", "Risiko je Position (%)")}
        {field("entry", "Einstieg")}
        {field("stop", "Stop")}
        {field("target", "Ziel", "optional, für CRV")}
        {field("lot_size", "Lotgröße")}
        {field("fees", "Gebühren je Order (EUR)")}
        {field("slippage", "Slippage je Stück")}
        {field("fx_rate", "Wechselkurs", "1 Einheit Instrumentwährung in EUR")}
        <div className="col-span-2 flex items-center gap-3">
          <Button type="submit" loading={m.isPending}>
            Berechnen
          </Button>
          <span className="text-xs text-faint">Long, ohne Hebel. Kein automatischer Hebel.</span>
        </div>
        {m.isError ? (
          <p role="alert" className="col-span-2 text-sm text-down">
            {errorMessage(m.error)}
          </p>
        ) : null}
      </form>
      <div aria-live="polite">
        {r ? (
          <div className="space-y-3">
            <KeyValue
              columns={2}
              items={[
                { label: "Stückzahl", value: <span className="num text-lg font-semibold">{r.shares}</span>, hint: `vor Kosten ${r.shares_before_costs}, begrenzt durch ${r.limiting_factor === "kapital" ? "Kapital" : "Risiko"}` },
                { label: "Positionswert", value: <span className="num">{fmtMoney(r.position_value_base)}</span>, hint: `${r.position_share_of_capital} % des Kapitals` },
                { label: "Risikobudget", value: <span className="num">{fmtMoney(r.risk_budget)}</span> },
                { label: "Verlust bis Stop", value: <span className="num text-down">{fmtMoney(r.loss_at_stop)}</span>, hint: `nach Kosten ${fmtMoney(r.loss_at_stop_after_costs)}` },
                { label: "Gewinn bis Ziel", value: <span className="num text-up">{r.target_gain ? fmtMoney(r.target_gain) : "–"}</span>, hint: r.target_gain_after_costs ? `nach Kosten ${fmtMoney(r.target_gain_after_costs)}` : undefined },
                { label: "CRV", value: <span className="num">{r.crv ?? "–"}</span>, hint: r.crv_after_costs ? `nach Kosten ${r.crv_after_costs}` : "vor Kosten" },
                { label: "Gebühren gesamt", value: <span className="num">{fmtMoney(r.fees_total)}</span> },
                { label: "Hebel", value: <span className="num">{r.leverage}</span> },
              ]}
            />
            {r.notes?.length ? (
              <ul className="list-disc pl-4 text-xs text-muted">
                {r.notes.map((n, i) => (
                  <li key={i}>{n}</li>
                ))}
              </ul>
            ) : null}
            <p className="text-xs text-faint">{r.disclaimer}</p>
          </div>
        ) : (
          <p className="text-sm text-muted">
            Risikobudget = Kapital × Risikoanteil. Stückzahl = abgerundet min(Kapital ÷ Einstieg, Risikobudget ÷ (Einstieg − Stop)); danach Gebühren, Slippage,
            Wechselkurs und Lotgröße. CRV = (Ziel − Einstieg) ÷ (Einstieg − Stop).
          </p>
        )}
      </div>
    </div>
  );
}
