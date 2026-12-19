"use client";
import { Download, X } from "lucide-react";
import { useMemo, useState } from "react";

import { PriceChart, type Overlay, type Pane, type PriceLevel, type PriceMarker } from "@/components/charts/PriceChart";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { FreshnessBadge } from "@/components/ui/FreshnessBadge";
import { Input } from "@/components/ui/Input";
import { Segmented } from "@/components/ui/Segmented";
import { Empty, ErrorState, Loading } from "@/components/ui/States";
import { Toggle } from "@/components/ui/Toggle";
import { useApi } from "@/lib/api";
import { fmtNumber } from "@/lib/format";
import { isRestricted } from "@/lib/live";
import type { Page, QuoteView } from "@/lib/types/core";
import type { InstrumentListItem, Range, SeriesPoint } from "@/lib/types/instrument";

import { useBars, useTechnicals } from "./hooks";
import { RANGES, downloadCsv } from "./shared";

type OverlayKey = "sma20" | "sma50" | "sma200" | "ema12" | "ema26" | "bollinger" | "vwap";
const OVERLAY_LABELS: Record<OverlayKey, string> = {
  sma20: "SMA 20",
  sma50: "SMA 50",
  sma200: "SMA 200",
  ema12: "EMA 12",
  ema26: "EMA 26",
  bollinger: "Bollinger (20, 2)",
  vwap: "VWAP (Sitzung)",
};

function line(id: string, label: string, pts: SeriesPoint[] | undefined, extra?: Partial<Overlay>): Overlay {
  return { id, label, kind: "line", data: (pts ?? []).map((p) => ({ time: p.time, value: p.value })), ...extra };
}

/** Kurschart mit Zeiträumen, Overlays, synchronen Unterfenstern (RSI/MACD), Vergleich, Niveaus und Export. */
/** Live-Kurs → Tick für die letzte Kerze (nur mit Kurszeit und Wert; ohne Lizenz nie). */
function toLiveTick(q: QuoteView | null | undefined) {
  if (!q || isRestricted(q) || q.price == null || !q.freshness?.event_time) return null;
  const t = Math.floor(Date.parse(q.freshness.event_time) / 1000);
  if (!Number.isFinite(t)) return null;
  return { t, price: q.price, dayOpen: q.open, dayHigh: q.day_high, dayLow: q.day_low };
}

export function InstrumentChart({ instrumentId, ticker, currency, live }: { instrumentId: number; ticker: string; currency: string | null; live?: QuoteView | null }) {
  const [range, setRange] = useState<Range>("1Y");
  const [adjusted, setAdjusted] = useState(true);
  const [on, setOn] = useState<Record<OverlayKey, boolean>>({ sma20: false, sma50: true, sma200: true, ema12: false, ema26: false, bollinger: false, vwap: true });
  const [rsiOn, setRsiOn] = useState(true);
  const [macdOn, setMacdOn] = useState(false);
  const [levelsOn, setLevelsOn] = useState(false);
  const [signalsOn, setSignalsOn] = useState(false);
  const [cmp, setCmp] = useState<{ id: number; ticker: string } | null>(null);
  const [q, setQ] = useState("");

  const bars = useBars(instrumentId, range, adjusted);
  const tf = bars.data?.items.length ? bars.data.interval : null;
  const tech = useTechnicals(instrumentId, tf, {}, range);
  const cmpBars = useBars(cmp?.id ?? null, range, true);
  const search = useApi<Page<InstrumentListItem>>(q.trim().length >= 1 && !cmp ? "/v1/instruments" : null, { query: { q: q.trim(), limit: 6 } });

  const data = useMemo(
    () => (bars.data?.items ?? []).map((b) => ({ time: b.time, open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume })),
    [bars.data],
  );
  const s = tech.data?.overlays?.series;
  const snap = tech.data?.snapshot;
  const intraday = Boolean(bars.data?.intraday);
  const liveTick = useMemo(() => toLiveTick(live), [live]);

  const overlays: Overlay[] = useMemo(() => {
    if (!s) return [];
    const out: Overlay[] = [];
    (["sma20", "sma50", "sma200", "ema12", "ema26"] as const).forEach((k) => {
      if (s[k]) out.push(line(k, OVERLAY_LABELS[k], s[k] as SeriesPoint[], { visible: on[k], dashed: k.startsWith("ema") }));
    });
    if (s.bollinger) {
      out.push({ id: "bollinger", label: OVERLAY_LABELS.bollinger, kind: "band", visible: on.bollinger, data: s.bollinger.map((p) => ({ time: p.time, upper: p.upper, lower: p.lower, middle: p.mid })) });
    }
    if (intraday && s.vwap) out.push(line("vwap", OVERLAY_LABELS.vwap, s.vwap, { visible: on.vwap }));
    return out;
  }, [s, on, intraday]);

  const panes: Pane[] = useMemo(() => {
    if (!s) return [];
    const out: Pane[] = [];
    const p = tech.data?.snapshot.params ?? {};
    if (rsiOn && s.rsi) {
      out.push({
        id: "rsi",
        label: `RSI (${p.rsi_period ?? 14})`,
        range: [0, 100],
        levels: [{ price: Number(p.rsi_overbought ?? 70), label: "überkauft" }, { price: Number(p.rsi_oversold ?? 30), label: "überverkauft" }],
        series: [line("rsi", "RSI", s.rsi)],
        valueFormat: (v) => fmtNumber(v, 1),
      });
    }
    if (macdOn && s.macd) {
      out.push({
        id: "macd",
        label: `MACD (${p.macd_fast ?? 12}, ${p.macd_slow ?? 26}, ${p.macd_signal ?? 9})`,
        levels: [{ price: 0 }],
        series: [
          { id: "macd_hist", label: "Histogramm", kind: "histogram", data: s.macd.map((m) => ({ time: m.time, value: m.hist })) },
          { id: "macd_line", label: "MACD", kind: "line", data: s.macd.map((m) => ({ time: m.time, value: m.macd })) },
          { id: "macd_signal", label: "Signal", kind: "line", dashed: true, data: s.macd.map((m) => ({ time: m.time, value: m.signal })) },
        ],
      });
    }
    return out;
  }, [s, rsiOn, macdOn, tech.data]);

  const levels: PriceLevel[] = useMemo(() => {
    if (!levelsOn || !snap?.levels) return [];
    return [
      ...snap.levels.support.slice(0, 3).map((l) => ({ price: l.price, label: `Unterstützung (${l.touches}×)`, tone: "support" as const })),
      ...snap.levels.resistance.slice(0, 3).map((l) => ({ price: l.price, label: `Widerstand (${l.touches}×)`, tone: "resistance" as const })),
    ];
  }, [levelsOn, snap]);

  const markers: PriceMarker[] = useMemo(() => {
    if (!signalsOn || !snap?.signals || !data.length) return [];
    const first = data[0].time as number;
    return snap.signals
      .filter((x) => x.status !== "aufwaermphase")
      .map((x) => ({ x, t: Math.floor(Date.parse(x.bar_ts) / 1000) }))
      .filter(({ t }) => t >= first)
      .map(({ x, t }) => ({
        time: t,
        position: x.direction >= 0 ? ("below" as const) : ("above" as const),
        text: x.status === "provisorisch" ? `${x.label} (prov.)` : x.label,
        tone: x.direction > 0 ? ("up" as const) : x.direction < 0 ? ("down" as const) : undefined,
      }));
  }, [signalsOn, snap, data]);

  const comparison = useMemo(() => {
    if (!cmp || !cmpBars.data?.items.length) return [];
    return [
      { label: ticker, data: (bars.data?.items ?? []).map((b) => ({ time: b.time, value: b.adj_close ?? b.close })) },
      { label: cmp.ticker, data: cmpBars.data.items.map((b) => ({ time: b.time, value: b.adj_close ?? b.close })) },
    ];
  }, [cmp, cmpBars.data, bars.data, ticker]);

  const exportCsv = () => {
    if (!bars.data) return;
    downloadCsv(`${ticker}_${range}_${bars.data.interval}`, ["Zeit (UTC)", "Eröffnung", "Hoch", "Tief", "Schluss", "Bereinigt", "Volumen", "Abgeschlossen"],
      bars.data.items.map((b) => [b.ts, b.open, b.high, b.low, b.close, b.adj_close, b.volume, b.complete ? "ja" : "nein"]));
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Segmented options={RANGES.map((r) => ({ value: r, label: r }))} value={range} onChange={setRange} ariaLabel="Zeitraum" size="sm" />
        {bars.data ? (
          <span className="text-xs text-faint">
            Auflösung {bars.data.interval}
            {bars.data.aggregated ? ` (aus ${bars.data.source_interval} aggregiert)` : ""}
          </span>
        ) : null}
        <span className="ml-auto flex items-center gap-2">
          {bars.data?.freshness ? <FreshnessBadge freshness={bars.data.freshness} compact showProvider /> : null}
          <Button size="sm" variant="ghost" onClick={exportCsv} disabled={!bars.data?.items.length} title="Kerzen als CSV exportieren">
            <Download className="size-4" aria-hidden /> CSV
          </Button>
        </span>
      </div>
      {bars.data?.note ? <p className="text-xs text-warn">{bars.data.note}</p> : null}
      {bars.isLoading ? (
        <Loading rows={8} label="Kurse werden geladen …" />
      ) : bars.error ? (
        <ErrorState error={bars.error} retry={() => bars.refetch()} />
      ) : !data.length ? (
        <Empty title="Keine Kursdaten" hint="Für dieses Instrument liegen noch keine Kerzen vor. Datenquellen unter Einstellungen › Datenquellen prüfen." />
      ) : (
        <PriceChart
          data={data}
          overlays={overlays}
          lowerPanes={panes}
          levels={levels}
          markers={markers}
          comparison={comparison}
          currency={currency ?? undefined}
          label={ticker}
          exportName={`${ticker}_${range}`}
          height={360}
          showVolume
          typeSwitch
          live={liveTick}
          liveInterval={bars.data?.interval ?? null}
          ariaLabel={`Kursdiagramm ${ticker}, Zeitraum ${range}`}
        />
      )}
      <div className="flex flex-wrap gap-x-5 gap-y-2 border-t border-line pt-3">
        {(Object.keys(OVERLAY_LABELS) as OverlayKey[])
          .filter((k) => k !== "vwap" || intraday)
          .map((k) => (
            <Toggle key={k} checked={on[k]} onChange={(v) => setOn((o) => ({ ...o, [k]: v }))} label={OVERLAY_LABELS[k]} />
          ))}
        <Toggle checked={rsiOn} onChange={setRsiOn} label="RSI-Fenster" />
        <Toggle checked={macdOn} onChange={setMacdOn} label="MACD-Fenster" />
        <Toggle checked={levelsOn} onChange={setLevelsOn} label="Unterstützung/Widerstand" />
        <Toggle checked={signalsOn} onChange={setSignalsOn} label="Signale" />
        <Toggle checked={adjusted} onChange={setAdjusted} label="Dividenden-/splitbereinigt" />
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted">Vergleich:</span>
        {cmp ? (
          <Badge tone="info">
            {cmp.ticker}
            <button type="button" className="ml-1" aria-label={`Vergleich mit ${cmp.ticker} entfernen`} onClick={() => { setCmp(null); setQ(""); }}>
              <X className="size-3" aria-hidden />
            </button>
          </Badge>
        ) : (
          <div className="relative w-64">
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Instrument suchen …" aria-label="Vergleichsinstrument suchen" />
            {search.data?.items.length ? (
              <ul className="absolute z-10 mt-1 w-full border border-line bg-surface text-sm shadow-lg" role="listbox">
                {search.data.items.filter((i) => i.id !== instrumentId).map((i) => (
                  <li key={i.id}>
                    <button type="button" className="w-full px-3 py-1.5 text-left hover:bg-surface-2" onClick={() => setCmp({ id: i.id, ticker: i.ticker })}>
                      <span className="font-medium">{i.ticker}</span> <span className="text-muted">{i.name}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        )}
        {cmp ? <span className="text-xs text-faint">Normiert in % ab gemeinsamem Start (Total Return, bereinigt).</span> : null}
      </div>
      {tech.data?.snapshot?.lib_version ? (
        <p className="text-xs text-faint">
          Indikatoren: Bibliothek {tech.data.snapshot.lib_version}; unvollständige Kerzen werden nicht als bestätigte Signale gewertet.
        </p>
      ) : null}
    </div>
  );
}
