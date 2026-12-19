"use client";
import { BarChart } from "@/components/charts/BarChart";
import { Badge } from "@/components/ui/Badge";
import { isLicenseLocked, LicenseLocked } from "@/components/ui/Locked";
import { Panel } from "@/components/ui/Panel";
import { Stat } from "@/components/ui/Stat";
import { NotConfigured, ErrorState, Loading } from "@/components/ui/States";
import { fmtCompact, fmtDateTime, fmtNumber } from "@/lib/format";

import { useCryptoGlobal } from "./hooks";

const n = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Globale Krypto-Kennzahlen (CoinGecko aus der DB) inkl. Dominanz; berechnete Werte sind als solche gekennzeichnet. */
export function CryptoGlobalPanel() {
  const q = useCryptoGlobal();
  const d = q.data;
  let body;
  if (q.isLoading) body = <Loading rows={3} />;
  else if (q.error) body = <ErrorState error={q.error} retry={() => q.refetch()} />;
  else if (isLicenseLocked(d)) body = <LicenseLocked />;
  else if (!d || d.status === "keine_quelle" || !d.source)
    body = <NotConfigured reason={d?.reason ?? "Keine globalen Krypto-Kennzahlen vorhanden."} href="/einstellungen" />;
  else {
    const cap = n(d.total_market_cap);
    const vol = n(d.total_volume);
    const capChg = n(d.market_cap_change_pct_24h);
    const dom = (d.dominance ?? []).slice(0, 8);
    body = (
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Stat label="Marktkapitalisierung" value={cap === null ? "–" : `${fmtCompact(cap)} ${d.currency ?? ""}`} hint={capChg !== null ? `${fmtNumber(capChg, 2)} % in 24 Std.` : undefined} />
          <Stat label="Handelsvolumen 24 Std." value={vol === null ? "–" : `${fmtCompact(vol)} ${d.currency ?? ""}`} />
          <Stat label="BTC-Dominanz" value={dom.find((x) => x.ticker.toUpperCase().startsWith("BTC")) ? `${fmtNumber(dom.find((x) => x.ticker.toUpperCase().startsWith("BTC"))!.share_pct, 1)} %` : "–"} />
          <Stat label="ETH-Dominanz" value={dom.find((x) => x.ticker.toUpperCase().startsWith("ETH")) ? `${fmtNumber(dom.find((x) => x.ticker.toUpperCase().startsWith("ETH"))!.share_pct, 1)} %` : "–"} />
        </div>
        {dom.length ? (
          <div>
            <div className="mb-1 text-xs text-muted">Anteil an der Marktkapitalisierung</div>
            <BarChart
              horizontal
              data={dom.map((x) => ({ label: x.name || x.ticker, value: x.share_pct, href: x.instrument_id ? `/instrumente/${x.instrument_id}` : undefined }))}
              valueFormat={(v) => `${fmtNumber(v, 1)} %`}
              ariaLabel="Dominanz nach Marktkapitalisierung"
            />
          </div>
        ) : null}
        <p className="flex flex-wrap items-center gap-2 text-xs text-faint">
          {d.source === "berechnet" ? <Badge tone="warning">berechnet</Badge> : <Badge tone="neutral">Anbieter</Badge>}
          {d.source === "berechnet" ? (
            <span>{d.scope}</span>
          ) : (
            <a href="https://www.coingecko.com/" target="_blank" rel="noopener noreferrer" className="text-fg underline underline-offset-2">
              Data provided by CoinGecko
            </a>
          )}
          {d.as_of ? <span>· Stand {fmtDateTime(d.as_of)}</span> : null}
        </p>
      </div>
    );
  }
  return <Panel title="Kryptomarkt gesamt">{body}</Panel>;
}
