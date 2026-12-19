"use client";
/** Musterdepot / Paper-Trading: virtuelle Depots, Orders (Market/Limit), Positionen, „folgt Tagesideen“. */
import { useState } from "react";

import { Badge, Button, DataTable, Disclaimer, Empty, ErrorState, Field, Input, Loading, Panel, Segmented, Select, Stat, Toggle, type Column } from "@/components/ui";
import { errorMessage, useApi, useApiMutation } from "@/lib/api";
import { fmtDateTime, fmtMoney, fmtPct } from "@/lib/format";
import type { Paged, PaperAccount, PaperAccountSummary, PaperOrder, PaperPosition } from "@/lib/types/strategy";

const STATUS_TONE = { ausgefuehrt: "positive", abgelehnt: "negative", storniert: "neutral", offen: "info", wartend: "warning" } as const;
const STATUS_LABEL = { ausgefuehrt: "ausgeführt", abgelehnt: "abgelehnt", storniert: "storniert", offen: "offen", wartend: "wartet auf Marktöffnung" } as const;

export function PaperTrading() {
  const list = useApi<Paged<PaperAccountSummary>>("/v1/paper/portfolios");
  const [chosen, setSel] = useState<number | null>(null);
  const sel = chosen ?? list.data?.items[0]?.id ?? null;
  if (list.isLoading) return <Loading rows={5} />;
  if (list.error) return <ErrorState error={list.error} retry={() => list.refetch()} />;
  return (
    <div className="grid gap-4 lg:grid-cols-[16rem_1fr]">
      <div className="space-y-4">
        <Panel title="Musterdepots">
          <ul className="space-y-1 text-sm">
            {list.data?.items.map((a) => (
              <li key={a.id}>
                <button type="button" onClick={() => setSel(a.id)} className={`w-full rounded px-2 py-1 text-left hover:bg-surface-2 ${sel === a.id ? "bg-surface-2" : ""}`}>
                  <span className="block truncate">{a.name}</span>
                  <span className={`text-xs ${(a.return_pct ?? 0) < 0 ? "text-down" : "text-muted"}`}>{fmtMoney(a.equity, a.base_currency)} · {fmtPct(a.return_pct)}</span>
                </button>
              </li>
            ))}
          </ul>
        </Panel>
        <CreateAccount onCreated={setSel} />
      </div>
      {sel ? <AccountDetail id={sel} /> : <Empty title="Noch kein Musterdepot" hint="Legen Sie ein virtuelles Depot an – es werden niemals echte Orders erzeugt." />}
    </div>
  );
}

function CreateAccount({ onCreated }: { onCreated: (id: number) => void }) {
  const [name, setName] = useState("Musterdepot");
  const [cash, setCash] = useState("100000");
  const [follow, setFollow] = useState(false);
  const m = useApiMutation<{ name: string; starting_cash: number; follow_ideas: boolean }, PaperAccount>("POST", "/v1/paper/portfolios", { invalidate: ["/v1/paper"] });
  return (
    <Panel title="Neues Musterdepot">
      <div className="space-y-2">
        <Field label="Name"><Input value={name} onChange={(e) => setName(e.target.value)} maxLength={128} /></Field>
        <Field label="Startkapital (EUR)"><Input inputMode="decimal" value={cash} onChange={(e) => setCash(e.target.value)} /></Field>
        <Toggle checked={follow} onChange={setFollow} label="Folgt Tagesideen" description="Kauft aktive Ideen mit 1 % Risiko je Idee" />
        <Button size="sm" loading={m.isPending} onClick={async () => {
          const a = await m.mutateAsync({ name, starting_cash: Number(cash.replace(",", ".")), follow_ideas: follow });
          onCreated(a.id);
        }}>Anlegen</Button>
        {m.error && <p className="text-sm text-down">{errorMessage(m.error)}</p>}
      </div>
    </Panel>
  );
}

function AccountDetail({ id }: { id: number }) {
  const acc = useApi<PaperAccount>(`/v1/paper/portfolios/${id}`, { refetchInterval: 30_000 });
  const [ticker, setTicker] = useState("");
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [qty, setQty] = useState("");
  const [type, setType] = useState<"market" | "limit">("market");
  const [limit, setLimit] = useState("");
  const [last, setLast] = useState<PaperOrder | null>(null);
  const order = useApiMutation<Record<string, unknown>, PaperOrder>("POST", "/v1/paper/orders", { invalidate: ["/v1/paper"] });
  const cancel = useApiMutation<number, PaperOrder>("POST", (oid) => `/v1/paper/orders/${oid}/cancel`, { invalidate: ["/v1/paper"] });
  const patch = useApiMutation<Record<string, unknown>, PaperAccount>("PATCH", `/v1/paper/portfolios/${id}`, { invalidate: ["/v1/paper"] });

  if (acc.isLoading) return <Loading rows={6} />;
  if (acc.error || !acc.data) return <ErrorState error={acc.error} retry={() => acc.refetch()} />;
  const a = acc.data;
  const posCols: Column<PaperPosition>[] = [
    { key: "ticker", header: "Titel", cell: (p) => p.ticker ?? p.instrument_id, sortValue: (p) => p.ticker },
    { key: "quantity", header: "Stück", cell: (p) => p.quantity, align: "right" },
    { key: "cost", header: "Einstand", cell: (p) => fmtMoney(p.cost_base, a.base_currency), align: "right" },
    { key: "value", header: "Wert", cell: (p) => fmtMoney(p.value_base, a.base_currency), align: "right" },
    { key: "pnl", header: "G/V", cell: (p) => <span className={Number(p.pnl_base) < 0 ? "text-down" : "text-up"}>{fmtMoney(p.pnl_base, a.base_currency)}</span>, align: "right" },
    { key: "fresh", header: "Kurs", cell: (p) => <span className="text-xs text-muted">{p.freshness?.label ?? "kein Kurs"}</span>, hideBelow: "md" },
  ];
  const orderCols: Column<PaperOrder>[] = [
    { key: "created_at", header: "Zeit", cell: (o) => fmtDateTime(o.created_at), sortValue: (o) => o.created_at },
    { key: "ticker", header: "Titel", cell: (o) => o.ticker },
    { key: "side", header: "Seite", cell: (o) => (o.side === "buy" ? "Kauf" : "Verkauf") },
    { key: "qty", header: "Stück", cell: (o) => o.quantity, align: "right" },
    { key: "type", header: "Art", cell: (o) => (o.order_type === "limit" ? `Limit ${o.limit_price}` : "Market"), hideBelow: "md" },
    { key: "status", header: "Status", cell: (o) => <Badge tone={STATUS_TONE[o.status]} title={o.reason ?? undefined}>{STATUS_LABEL[o.status]}</Badge> },
    { key: "fill", header: "Ausführung", cell: (o) => (o.fill_price ? `${o.fill_price} (+${o.fees} Geb.)` : <span className="text-xs text-muted">{o.reason ?? "–"}</span>) },
    { key: "src", header: "Quelle", cell: (o) => o.source, hideBelow: "lg" },
    { key: "x", header: "", align: "right", cell: (o) => (o.status === "offen" || o.status === "wartend" ? <Button size="sm" variant="ghost" onClick={() => cancel.mutate(o.id)}>Stornieren</Button> : null) },
  ];
  return (
    <div className="min-w-0 space-y-4">
      <Panel title={a.name} actions={<Badge tone="info">virtuell</Badge>}>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Stat label="Gesamtwert" value={fmtMoney(a.equity, a.base_currency)} hint={a.valuation_complete ? undefined : "Bewertung unvollständig (fehlende Kurse)"} />
          <Stat label="Rendite" value={<span className={(a.return_pct ?? 0) < 0 ? "text-down" : "text-up"}>{fmtPct(a.return_pct)}</span>} />
          <Stat label="Cash" value={fmtMoney(a.cash, a.base_currency)} />
          <Stat label="Investiert" value={fmtMoney(a.invested, a.base_currency)} />
        </div>
      </Panel>
      <Panel title="Order aufgeben (virtuell)">
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Ticker"><Input className="w-32" value={ticker} onChange={(e) => setTicker(e.target.value.toUpperCase())} placeholder="SAP.DE" /></Field>
          <Field label="Seite"><Segmented ariaLabel="Seite" options={[{ value: "buy", label: "Kauf" }, { value: "sell", label: "Verkauf" }]} value={side} onChange={(v) => setSide(v as "buy" | "sell")} /></Field>
          <Field label="Stück"><Input className="w-24" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} /></Field>
          <Field label="Art"><Select className="w-28" value={type} options={[{ value: "market", label: "Market" }, { value: "limit", label: "Limit" }]} onChange={(e) => setType(e.target.value as "market" | "limit")} /></Field>
          {type === "limit" && <Field label="Limit"><Input className="w-24" inputMode="decimal" value={limit} onChange={(e) => setLimit(e.target.value)} /></Field>}
          <Button loading={order.isPending} disabled={!ticker || !qty} onClick={async () => {
            setLast(await order.mutateAsync({ portfolio_id: id, ticker, side, quantity: qty, order_type: type, limit_price: type === "limit" ? limit : null }));
          }}>Absenden</Button>
        </div>
        {order.error && <p className="mt-2 text-sm text-down" role="alert">{errorMessage(order.error)}</p>}
        {last && (
          <p className={`mt-2 text-sm ${last.status === "abgelehnt" ? "text-down" : "text-muted"}`} role="status">
            Order #{last.id}: {STATUS_LABEL[last.status]}{last.reason ? ` – ${last.reason}` : ""}{last.fill_price ? ` zu ${last.fill_price}` : ""}
          </p>
        )}
        <p className="mt-2 text-xs text-faint">Ausführung zum nächsten gültigen Kurs inkl. Spread ({a.config.spread_bps} bp ohne Geld/Brief), Slippage ({a.config.slippage_bps} bp) und Gebühren ({fmtMoney(a.config.fee_fixed, a.base_currency)} + {a.config.fee_bps} bp). Bei geschlossenem Markt wartet die Order; veraltete Kurse werden abgelehnt.</p>
      </Panel>
      <Panel title="Positionen"><DataTable caption="Positionen im Musterdepot" columns={posCols} rows={a.positions} rowKey="instrument_id" dense empty="Keine Positionen." /></Panel>
      <Panel title="Orders"><DataTable caption="Orders im Musterdepot" columns={orderCols} rows={a.orders} rowKey="id" dense empty="Keine Orders." /></Panel>
      <Panel title="Einstellungen">
        <div className="flex flex-wrap items-end gap-4">
          <Toggle checked={a.follow_ideas} onChange={(v) => patch.mutate({ follow_ideas: v })} label="Folgt Tagesideen" description={`Ranglisten: ${a.config.list_kinds.join(", ")} · Risiko je Idee ${fmtPct(a.config.risk_fraction * 100, 1, false)} · max. ${a.config.max_positions} Positionen`} />
          <Field label="Risiko je Idee (%)">
            <Input className="w-24" inputMode="decimal" defaultValue={String(a.config.risk_fraction * 100)} onBlur={(e) => patch.mutate({ config: { risk_fraction: Number(e.target.value.replace(",", ".")) / 100 } })} />
          </Field>
        </div>
        {patch.error && <p className="mt-2 text-sm text-down">{errorMessage(patch.error)}</p>}
      </Panel>
      <Disclaimer kind="backtest" />
      <p className="text-xs text-faint">{a.disclaimer}</p>
    </div>
  );
}
