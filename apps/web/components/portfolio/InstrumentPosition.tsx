"use client";
/** Slot auf der Instrument-Detailseite: eigene Position(en) in diesem Instrument. */
import Link from "next/link";

import { Change, ErrorState, Loading } from "@/components/ui";
import { useApi } from "@/lib/api";
import { fmtMoney, fmtNumber } from "@/lib/format";
import type { InstrumentPositionResponse } from "@/lib/types/portfolio";

import { MoneyTone, num } from "./shared";

export function InstrumentPosition({ instrumentId }: { instrumentId: number }) {
  const res = useApi<InstrumentPositionResponse>(`/v1/portfolio/instrument/${instrumentId}`);
  const add = `/portfolio?neu=transaktion&instrument=${instrumentId}`;
  if (res.isError) return <ErrorState error={res.error} retry={() => res.refetch()} />;
  if (!res.data) return <Loading rows={2} />;
  const items = res.data.items;
  if (items.length === 0) {
    return (
      <div className="flex items-center justify-between gap-3 text-sm">
        <span className="text-muted">Nicht im Depot.</span>
        <Link href={add} className="text-accent hover:underline">
          Transaktion erfassen
        </Link>
      </div>
    );
  }
  return (
    <div className="grid gap-3">
      {items.map(({ portfolio, holding, realized, dividends, transactions }) => {
        const ccy = portfolio.base_currency;
        return (
          <div key={portfolio.id} className="grid gap-1 text-sm">
            <div className="flex items-baseline justify-between gap-3">
              <Link href={`/portfolio?id=${portfolio.id}&tab=positionen`} className="font-medium hover:underline">
                {portfolio.name}
                {portfolio.kind === "paper" ? <span className="ml-1 text-xs text-muted">(Papier)</span> : null}
              </Link>
              <span className="text-xs text-muted">{transactions} Buchungen</span>
            </div>
            {holding ? (
              <div className="grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-4">
                <span>
                  <span className="block text-xs text-muted">Stück</span>
                  <span className="num">{fmtNumber(num(holding.quantity))}</span>
                </span>
                <span>
                  <span className="block text-xs text-muted">Wert</span>
                  <span className="num">{fmtMoney(holding.market_value, ccy)}</span>
                </span>
                <span>
                  <span className="block text-xs text-muted">Ø Einstand</span>
                  <span className="num">{fmtMoney(holding.avg_cost, ccy)}</span>
                </span>
                <span>
                  <span className="block text-xs text-muted">Unrealisiert</span>
                  <MoneyTone value={holding.unrealized} currency={ccy} /> <Change value={holding.unrealized_pct} className="text-xs" />
                </span>
              </div>
            ) : (
              <p className="text-muted">Position geschlossen.</p>
            )}
            <p className="text-xs text-muted">
              Realisiert <MoneyTone value={realized} currency={ccy} /> · Dividenden {fmtMoney(dividends, ccy)}
            </p>
          </div>
        );
      })}
      <Link href={add} className="text-sm text-accent hover:underline">
        Transaktion erfassen
      </Link>
    </div>
  );
}
