"use client";
/** Steuerschätzung (Abgeltungsteuer) – Schätzung, keine Steuerberatung. */
import Link from "next/link";
import { useState } from "react";

import { Badge, Disclaimer, Empty, ErrorState, Field, KeyValue, Loading, Panel, Select, Stat } from "@/components/ui";
import { useApi } from "@/lib/api";
import { fmtDate, fmtMoney, fmtNumber, fmtPct } from "@/lib/format";
import type { TaxEstimate } from "@/lib/types/portfolio";

import { num, Warnings } from "../shared";

const CATEGORY: Record<string, string> = { aktie: "Aktie", fonds: "Fonds", sonstige: "Sonstige", krypto: "Krypto" };

export function TaxSection({ portfolioId, baseCurrency }: { portfolioId: number; baseCurrency: string }) {
  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(thisYear);
  const est = useApi<TaxEstimate>(`/v1/portfolio/${portfolioId}/tax`, { query: { year } });
  const t = est.data;
  const m = (v: string | null | undefined) => fmtMoney(v ?? null, baseCurrency);
  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <Field label="Steuerjahr" htmlFor="tax-year" className="w-32">
          <Select
            id="tax-year"
            value={String(year)}
            onChange={(e) => setYear(Number(e.target.value))}
            options={Array.from({ length: 8 }, (_, i) => thisYear - i).map((y) => ({ value: String(y), label: String(y) }))}
          />
        </Field>
        <Link href="/einstellungen?tab=steuern" className="text-sm text-accent hover:underline">
          Steuerprofil und Regeln (Kirchensteuer, Freistellung, Basiszins) bearbeiten
        </Link>
      </div>
      {est.isError ? (
        <ErrorState error={est.error} retry={() => est.refetch()} />
      ) : !t ? (
        <Loading rows={6} />
      ) : t.empty ? (
        <Empty title="Keine Daten für dieses Jahr" hint={t.reason} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <Stat label="Erträge nach Verrechnung" value={m(t.income_after_netting)} />
            <Stat label="Sparer-Pauschbetrag genutzt" value={m(t.allowance_used)} hint={`von ${m(t.allowance)}`} />
            <Stat label="Steuerpflichtig" value={m(t.taxable)} />
            <Stat label="Geschätzte Steuer" value={m(t.tax?.total)} hint={`bereits einbehalten: ${m(t.withheld_recorded)}`} />
          </div>
          <div className="grid gap-6 lg:grid-cols-2">
            <Panel title="Berechnung">
              <KeyValue
                columns={1}
                items={[
                  { label: "Aktiengewinne", value: m(t.stock_gains) },
                  { label: "Aktienverluste", value: m(t.stock_losses) },
                  { label: "Übrige positive Erträge (nach Teilfreistellung)", value: m(t.general_positive), hint: "Fonds, Dividenden, Zinsen, Vorabpauschale" },
                  { label: "Übrige Verluste", value: m(t.general_negative) },
                  { label: "davon Dividenden", value: m(t.dividends_taxable) },
                  { label: "davon Zinsen", value: m(t.interest) },
                  { label: "davon Vorabpauschale (Vorjahr)", value: m(t.vorabpauschale) },
                  { label: "Verlustvortrag Aktien (Beginn → Ende)", value: `${m(t.carry_in?.aktien)} → ${m(t.carry_out?.aktien)}` },
                  { label: "Verlustvortrag allgemein (Beginn → Ende)", value: `${m(t.carry_in?.allgemein)} → ${m(t.carry_out?.allgemein)}` },
                ]}
              />
            </Panel>
            <Panel title="Steuer">
              <KeyValue
                columns={1}
                items={[
                  { label: "Kapitalertragsteuer", value: m(t.tax?.kapest) },
                  { label: "Solidaritätszuschlag", value: m(t.tax?.soli) },
                  { label: "Kirchensteuer", value: m(t.tax?.kirchensteuer) },
                  { label: "Summe", value: <strong>{m(t.tax?.total)}</strong> },
                  { label: "Erfasst einbehalten", value: m(t.withheld_recorded) },
                  { label: "Differenz (+ Nachzahlung / − Erstattung, geschätzt)", value: m(t.difference) },
                ]}
              />
              {t.rules ? (
                <p className="mt-2 text-xs text-faint">
                  Regeln {t.year}: KapESt {fmtPct((num(t.rules.kapest_rate as string) ?? 0) * 100, 0, false)}, Soli{" "}
                  {fmtPct((num(t.rules.soli_rate as string) ?? 0) * 100, 1, false)}, Pauschbetrag {m(t.rules.sparer_pauschbetrag as string)}
                  {t.rules.zusammenveranlagung ? " (zusammen veranlagt)" : ""}, Kirchensteuer{" "}
                  {num(t.rules.kirchensteuer as string) ? fmtPct((num(t.rules.kirchensteuer as string) ?? 0) * 100, 0, false) : "keine"}, Basiszins Vorjahr{" "}
                  {t.rules.basiszins_vorjahr ? fmtPct((num(t.rules.basiszins_vorjahr as string) ?? 0) * 100, 2, false) : "nicht hinterlegt"}.
                </p>
              ) : null}
            </Panel>
          </div>
          <Panel title="Veräußerungen (FIFO)">
            {t.realizations?.length ? (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-left text-xs text-muted">
                    <tr>
                      <th className="py-1 font-normal">Verkauf</th>
                      <th className="py-1 font-normal">Instrument</th>
                      <th className="py-1 font-normal">Topf</th>
                      <th className="py-1 text-right font-normal">Stück</th>
                      <th className="py-1 text-right font-normal">Erworben</th>
                      <th className="py-1 text-right font-normal">Erlös</th>
                      <th className="py-1 text-right font-normal">Einstand</th>
                      <th className="py-1 text-right font-normal">Gewinn</th>
                      <th className="py-1 text-right font-normal">Steuerlich</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {t.realizations.map((r, i) => (
                      <tr key={i}>
                        <td className="num py-1.5">{fmtDate(r.date)}</td>
                        <td className="py-1.5">{r.ticker}</td>
                        <td className="py-1.5">
                          <Badge tone="neutral">{CATEGORY[r.category] ?? r.category}</Badge>
                          {r.teilfreistellung && num(r.teilfreistellung) ? (
                            <span className="ml-1 text-xs text-muted">TF {fmtPct((num(r.teilfreistellung) ?? 0) * 100, 0, false)}</span>
                          ) : null}
                        </td>
                        <td className="num py-1.5 text-right">{fmtNumber(num(r.quantity))}</td>
                        <td className="num py-1.5 text-right">{fmtDate(r.acquired_at)}</td>
                        <td className="num py-1.5 text-right">{m(r.proceeds)}</td>
                        <td className="num py-1.5 text-right">{m(r.cost)}</td>
                        <td className="num py-1.5 text-right">{m(r.gain)}</td>
                        <td className="num py-1.5 text-right">{r.taxable !== undefined ? m(r.taxable) : m(r.gain)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-sm text-muted">Keine Veräußerungen in {t.year}.</p>
            )}
          </Panel>
          {t.vorabpauschale_detail?.length ? (
            <Panel title={`Vorabpauschale ${t.year - 1} (zugeflossen ${t.year})`}>
              <ul className="space-y-1 text-sm">
                {t.vorabpauschale_detail.map((v) => (
                  <li key={v.instrument_id} className="flex justify-between gap-3">
                    <span>
                      {v.ticker} {!v.complete ? <Badge tone="warning">unvollständig</Badge> : null}
                    </span>
                    <span className="num">
                      {m(v.vorabpauschale)} <span className="text-muted">→ steuerlich {m(v.taxable)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </Panel>
          ) : null}
          {t.crypto?.length ? (
            <Panel title="Kryptowerte (nicht Abgeltungsteuer)">
              <ul className="space-y-1 text-sm">
                {t.crypto.map((c, i) => (
                  <li key={i} className="flex justify-between gap-3">
                    <span>
                      {c.ticker} · {fmtDate(c.date)} · {c.held_days} Tage gehalten
                    </span>
                    <span className="num">
                      {m(c.gain)} {c.steuerfrei_nach_haltefrist ? <Badge tone="positive">nach Haltefrist</Badge> : <Badge tone="warning">innerhalb 1 Jahr</Badge>}
                    </span>
                  </li>
                ))}
              </ul>
            </Panel>
          ) : null}
          <Warnings items={t.warnings} />
          <Panel title="Annahmen">
            <ul className="list-disc space-y-1 pl-5 text-xs text-muted">
              {t.assumptions.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
          </Panel>
        </>
      )}
      <Disclaimer kind="steuer" />
    </div>
  );
}
