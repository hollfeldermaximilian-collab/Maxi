"use client";
/** Übersicht-Module des Portfolio-Bereichs (Vertrag §6): Portfolio-Übersicht und Risiko. */
import Link from "next/link";

import type { DashboardModule } from "@/components/dashboard/types";
import { Change, Empty, ErrorState, Loading } from "@/components/ui";
import { useApi } from "@/lib/api";
import { fmtMoney, fmtNumber, fmtPct } from "@/lib/format";
import type { Insight, PortfolioDetail, PortfolioRisk } from "@/lib/types/portfolio";

import { MoneyTone, usePortfolios } from "./shared";

function NoPortfolio() {
  return (
    <Empty
      title="Noch kein Depot"
      hint="Depot anlegen und Transaktionen erfassen."
      action={
        <Link href="/portfolio" className="text-sm text-accent hover:underline">
          Zum Portfolio
        </Link>
      }
    />
  );
}

function PortfolioOverviewModule() {
  const list = usePortfolios();
  const first = list.data?.items.find((p) => p.kind === "real") ?? list.data?.items[0];
  const detail = useApi<PortfolioDetail>(first ? `/v1/portfolio/${first.id}` : null, { refetchInterval: 60_000 });
  if (list.isError) return <ErrorState error={list.error} retry={() => list.refetch()} />;
  if (!list.data) return <Loading rows={3} />;
  if (!first) return <NoPortfolio />;
  const d = detail.data;
  const s = d?.summary ?? first.summary;
  const ccy = first.base_currency;
  return (
    <div className="grid gap-3">
      <div className="flex items-baseline justify-between gap-3">
        <Link href={`/portfolio?id=${first.id}`} className="truncate text-sm text-muted hover:text-fg">
          {first.name}
        </Link>
        <span className="num text-xl font-semibold">{fmtMoney(s.value, ccy)}</span>
      </div>
      <div className="grid grid-cols-2 gap-2 text-sm">
        <div>
          <div className="text-xs text-muted">Heute</div>
          <MoneyTone value={s.day_change} currency={ccy} /> <Change value={s.day_change_pct} className="text-xs" />
        </div>
        <div>
          <div className="text-xs text-muted">Gesamt</div>
          <MoneyTone value={s.total_gain} currency={ccy} /> <Change value={s.total_gain_pct} className="text-xs" />
        </div>
      </div>
      {d ? (
        <ul className="divide-y divide-line text-sm">
          {d.holdings.slice(0, 5).map((h) => (
            <li key={h.instrument_id} className="flex justify-between gap-2 py-1.5">
              <Link href={`/instrumente/${h.instrument_id}`} className="truncate hover:underline">
                {h.ticker}
              </Link>
              <span className="flex gap-3">
                <span className="num">{fmtMoney(h.market_value, ccy, 0)}</span>
                <Change value={h.unrealized_pct} className="w-16 text-right" />
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <Loading rows={3} />
      )}
      {!s.complete ? <p className="text-xs text-warn">Nicht alle Positionen bewertet (fehlende Kurse).</p> : null}
    </div>
  );
}

function PortfolioRiskModule() {
  const list = usePortfolios();
  const first = list.data?.items.find((p) => p.kind === "real") ?? list.data?.items[0];
  const risk = useApi<PortfolioRisk>(first ? `/v1/risk/portfolio/${first.id}` : null);
  const detail = useApi<PortfolioDetail>(first ? `/v1/portfolio/${first.id}` : null);
  if (list.isError) return <ErrorState error={list.error} retry={() => list.refetch()} />;
  if (!list.data) return <Loading rows={3} />;
  if (!first) return <NoPortfolio />;
  if (risk.isError) return <ErrorState error={risk.error} retry={() => risk.refetch()} />;
  const r = risk.data;
  if (!r) return <Loading rows={3} />;
  const ccy = first.base_currency;
  const insights: Insight[] = detail.data?.insights ?? [];
  return (
    <div className="grid gap-3 text-sm">
      {r.available ? (
        <div className="grid grid-cols-2 gap-2">
          <div>
            <div className="text-xs text-muted">Volatilität p. a.</div>
            <span className="num">{fmtPct(r.stats?.volatility != null ? r.stats.volatility * 100 : null, 1, false)}</span>
          </div>
          <div>
            <div className="text-xs text-muted">VaR 95 % (1 Tag)</div>
            <span className="num">{r.var_amounts ? fmtMoney(r.var_amounts.var_95_1d, ccy, 0) : "–"}</span>
          </div>
          <div>
            <div className="text-xs text-muted">Max. Drawdown</div>
            <span className="num">{fmtPct(r.stats?.max_drawdown != null ? -r.stats.max_drawdown * 100 : null, 1)}</span>
          </div>
          <div>
            <div className="text-xs text-muted">Effektive Positionen</div>
            <span className="num">{fmtNumber(r.concentration.effective_positions, 1)}</span>
          </div>
        </div>
      ) : (
        <p className="text-muted">{r.reason}</p>
      )}
      {insights.length ? (
        <ul className="space-y-1">
          {insights.slice(0, 3).map((i) => (
            <li key={i.code + i.title} className="text-xs">
              <span className={i.severity === "hoch" ? "text-down" : "text-warn"}>●</span> {i.title}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-muted">Keine auffälligen Konzentrationen.</p>
      )}
      <Link href={`/portfolio?id=${first.id}&tab=risiko`} className="text-xs text-accent hover:underline">
        Stresstest und Monte Carlo
      </Link>
    </div>
  );
}

export const modules: DashboardModule[] = [
  {
    id: "portfolio-uebersicht",
    title: "Portfolio",
    description: "Depotwert, Tages- und Gesamtergebnis, größte Positionen",
    size: "m",
    defaultEnabled: true,
    Component: PortfolioOverviewModule,
  },
  {
    id: "portfolio-risiko",
    title: "Portfolio-Risiko",
    description: "Volatilität, VaR, Drawdown und Hinweise auf Klumpenrisiken",
    size: "s",
    defaultEnabled: true,
    Component: PortfolioRiskModule,
  },
];
