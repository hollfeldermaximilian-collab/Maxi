"use client";
/** Übersicht und Positionen eines Depots. */
import { AlertTriangle } from "lucide-react";
import { useState } from "react";

import { Badge, Change, DataTable, Dialog, Empty, FreshnessBadge, InstrumentLink, KeyValue, Panel, Stat, type Column } from "@/components/ui";
import { fmtDate, fmtMoney, fmtNumber, fmtPct, fmtPrice } from "@/lib/format";
import type { Holding, PortfolioDetail } from "@/lib/types/portfolio";

import { MoneyTone, num, Warnings } from "../shared";

export function OverviewSection({ data }: { data: PortfolioDetail }) {
  const s = data.summary;
  const ccy = data.base_currency;
  const top = data.holdings.filter((h) => h.market_value !== null).slice(0, 5);
  return (
    <div className="grid gap-6">
      <div className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label="Depotwert" value={fmtMoney(s.value, ccy)} hint={s.complete ? undefined : "unvollständig bewertet"} />
        <Stat label="Heute" value={<MoneyTone value={s.day_change} currency={ccy} />} change={<Change value={s.day_change_pct} />} />
        <Stat label="Gesamtergebnis" value={<MoneyTone value={s.total_gain} currency={ccy} />} change={<Change value={s.total_gain_pct} />} />
        <Stat label="Investiertes Kapital" value={fmtMoney(s.invested, ccy)} hint="Einzahlungen − Auszahlungen" />
        <Stat label="Unrealisiert" value={<MoneyTone value={s.unrealized} currency={ccy} />} />
        <Stat label="Realisiert" value={<MoneyTone value={s.realized} currency={ccy} />} />
      </div>
      <Warnings items={s.warnings} />
      {num(s.implicit_deposits) ? (
        <p className="text-xs text-muted">
          Käufe ohne erfasste Einzahlung wurden als implizite Einzahlung von {fmtMoney(s.implicit_deposits, ccy)} gebucht, damit die
          Rendite korrekt bleibt.
        </p>
      ) : null}
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Kennzahlen">
          <KeyValue
            items={[
              { label: "Wertpapiere", value: fmtMoney(s.securities_value, ccy) },
              { label: "Liquidität", value: fmtMoney(s.cash, ccy) },
              { label: "Einstand offene Positionen", value: fmtMoney(s.cost_basis_open, ccy) },
              { label: "Dividenden (brutto)", value: fmtMoney(s.dividends, ccy) },
              { label: "Zinsen", value: fmtMoney(s.interest, ccy) },
              { label: "Gebühren", value: fmtMoney(s.fees, ccy) },
              { label: "Einbehaltene Steuern", value: fmtMoney(s.taxes, ccy) },
              { label: "Positionen", value: fmtNumber(s.positions, 0) },
            ]}
          />
        </Panel>
        <Panel title="Hinweise zur Streuung">
          {data.insights.length === 0 ? (
            <p className="text-sm text-muted">Keine auffälligen Konzentrationen nach den eingestellten Schwellen.</p>
          ) : (
            <ul className="space-y-2">
              {data.insights.map((i) => (
                <li key={i.code + i.title} className="flex gap-2 text-sm">
                  <AlertTriangle className={i.severity === "hoch" ? "mt-0.5 size-4 shrink-0 text-down" : "mt-0.5 size-4 shrink-0 text-warn"} aria-hidden />
                  <span>
                    <span className="font-medium">{i.title}</span>
                    <span className="block text-muted">{i.message}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-2 text-xs text-faint">Regelbasierte Hinweise auf Konzentrationen – keine Bewertung Ihrer Person und keine Empfehlung.</p>
        </Panel>
      </div>
      <Panel title="Größte Positionen">
        {top.length === 0 ? (
          <Empty title="Noch keine bewerteten Positionen" hint="Erfassen Sie eine Transaktion oder importieren Sie eine CSV-Datei." />
        ) : (
          <ul className="divide-y divide-line">
            {top.map((h) => (
              <li key={h.instrument_id} className="flex items-center justify-between gap-3 py-2 text-sm">
                <span className="min-w-0 truncate">
                  <InstrumentLink id={h.instrument_id} ticker={h.ticker ?? String(h.instrument_id)} name={h.name} />
                </span>
                <span className="flex items-baseline gap-3">
                  <span className="num">{fmtMoney(h.market_value, ccy)}</span>
                  <span className="num w-16 text-right text-muted">{fmtPct(h.weight, 1, false)}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}

export function PositionsSection({ data }: { data: PortfolioDetail }) {
  const ccy = data.base_currency;
  const [lots, setLots] = useState<Holding | null>(null);
  const columns: Column<Holding>[] = [
    {
      key: "name",
      header: "Instrument",
      cell: (h) => (
        <div className="min-w-0">
          <InstrumentLink id={h.instrument_id} ticker={h.ticker ?? String(h.instrument_id)} name={h.name} />
          {h.warnings.length ? (
            <Badge tone="warning" className="ml-2" title={h.warnings.join(" · ")}>
              nicht bewertet
            </Badge>
          ) : null}
        </div>
      ),
      sortValue: (h) => h.ticker ?? "",
    },
    { key: "qty", header: "Stück", align: "right", cell: (h) => <span className="num">{fmtNumber(num(h.quantity), undefined)}</span>, sortValue: (h) => num(h.quantity) },
    {
      key: "price",
      header: "Kurs",
      align: "right",
      cell: (h) => (
        <span className="inline-flex items-center gap-1.5">
          <span className="num">{fmtPrice(num(h.price), h.currency)}</span>
          {h.quote?.freshness ? <FreshnessBadge freshness={h.quote.freshness} compact /> : null}
        </span>
      ),
      hideBelow: "sm",
    },
    { key: "avg", header: "Ø Einstand", align: "right", cell: (h) => <span className="num">{fmtMoney(h.avg_cost, ccy)}</span>, hideBelow: "md", sortValue: (h) => num(h.avg_cost) },
    { key: "mv", header: "Wert", align: "right", cell: (h) => <span className="num">{fmtMoney(h.market_value, ccy)}</span>, sortValue: (h) => num(h.market_value) },
    { key: "weight", header: "Anteil", align: "right", cell: (h) => <span className="num">{fmtPct(h.weight, 1, false)}</span>, sortValue: (h) => h.weight, hideBelow: "sm" },
    {
      key: "unreal",
      header: "Unrealisiert",
      align: "right",
      cell: (h) => (
        <span className="inline-flex flex-col items-end">
          <MoneyTone value={h.unrealized} currency={ccy} />
          <Change value={h.unrealized_pct} className="text-xs" />
        </span>
      ),
      sortValue: (h) => h.unrealized_pct,
    },
    { key: "day", header: "Heute", align: "right", cell: (h) => <MoneyTone value={h.day_change} currency={ccy} />, hideBelow: "md", sortValue: (h) => num(h.day_change) },
    { key: "real", header: "Realisiert", align: "right", cell: (h) => <MoneyTone value={h.realized} currency={ccy} />, hideBelow: "lg", sortValue: (h) => num(h.realized) },
    { key: "div", header: "Dividenden", align: "right", cell: (h) => <span className="num">{fmtMoney(h.dividends, ccy)}</span>, hideBelow: "lg", sortValue: (h) => num(h.dividends) },
  ];
  return (
    <>
      <DataTable
        caption="Positionen"
        columns={columns}
        rows={data.holdings}
        rowKey="instrument_id"
        onRowClick={(h) => setLots(h)}
        initialSort={{ key: "mv", dir: "desc" }}
        empty={<Empty title="Keine offenen Positionen" />}
      />
      <p className="mt-2 text-xs text-faint">
        Einstand nach Durchschnittskosten (Anzeige); steuerlich gilt FIFO – Zeile anklicken für die einzelnen Kaufpartien.
      </p>
      <Dialog open={lots !== null} onClose={() => setLots(null)} title={`Kaufpartien (FIFO) – ${lots?.ticker ?? ""}`} size="lg">
        {lots?.lots?.length ? (
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted">
              <tr>
                <th className="py-1 font-normal">Erworben</th>
                <th className="py-1 text-right font-normal">Stück</th>
                <th className="py-1 text-right font-normal">Kurs</th>
                <th className="py-1 text-right font-normal">Devisenkurs</th>
                <th className="py-1 text-right font-normal">Einstand</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {lots.lots.map((l, i) => (
                <tr key={i}>
                  <td className="py-1.5">{fmtDate(l.acquired_at)}</td>
                  <td className="num py-1.5 text-right">{fmtNumber(num(l.quantity))}</td>
                  <td className="num py-1.5 text-right">{fmtPrice(num(l.price), lots.currency)}</td>
                  <td className="num py-1.5 text-right">{l.fx_rate}</td>
                  <td className="num py-1.5 text-right">{fmtMoney(l.cost_basis, ccy)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="text-sm text-muted">Keine offenen Partien.</p>
        )}
      </Dialog>
    </>
  );
}
