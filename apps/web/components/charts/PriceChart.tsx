"use client";
/**
 * Kursdiagramm auf Basis von lightweight-charts 5.4 (TradingView, Apache-2.0 – Attributionslogo bleibt sichtbar).
 * Kerzen/Linie/Fläche, Volumen im eigenen Unterfenster (keine Doppelachse), Overlays (Linie/Band/Histogramm,
 * ein-/ausblendbar), synchronisierte Unterfenster (RSI, MACD …) mit gemeinsamer Zeitachse und Crosshair,
 * Vergleichsmodus (normiert in % ab gemeinsamem Start), Levels als Preislinien, Marker, Zoom/Scroll,
 * Crosshair-Tooltip mit OHLCV, PNG-Export, Theme-Wechsel über CSS-Variablen.
 * Die Bibliothek wird erst im Browser geladen (SSR-sicher).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type {
  IChartApi,
  ISeriesApi,
  ISeriesMarkersPluginApi,
  MouseEventParams,
  SeriesType,
  Time,
  UTCTimestamp,
} from "lightweight-charts";

import { BandFill } from "./lib/bandPrimitive";
import { applyLiveTick, inferIntervalSeconds, intervalSeconds, type LiveBar, type LiveTick } from "./lib/live";
import { ChartEmpty, ChartFrame, ToolButton } from "./lib/ChartFrame";
import { withAlpha } from "./lib/color";
import { DASH, fmtCompact, fmtDateSec, fmtDateTimeSec, fmtNum, fmtPct, fmtPrice } from "./lib/format";
import { ChartLegend } from "./lib/Legend";
import { useChartTheme, type ChartTheme } from "./lib/theme";
import { isIntraday, normalizeToPct, sortUnique, toUnix, type TimeInput } from "./lib/time";
import { ChartTooltip, TooltipRow, TooltipTitle } from "./lib/Tooltip";

type LW = typeof import("lightweight-charts");

export type Tone = "positive" | "negative" | "neutral" | "warning" | "up" | "down" | "support" | "resistance";

export interface OHLCV {
  time: TimeInput;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number | null;
  volume?: number | null;
}

/** Punkt eines Overlays: `value` für line/histogram; `upper`/`lower` (+ optional `middle`) für band. */
export interface OverlayPoint {
  time: TimeInput;
  value?: number | null;
  upper?: number | null;
  lower?: number | null;
  middle?: number | null;
  /** nur histogram: Farbe je Balken überschreiben */
  color?: string;
}

export interface Overlay {
  id: string;
  label: string;
  kind: "line" | "band" | "histogram";
  data: OverlayPoint[];
  visible?: boolean;
  /** optionale feste Farbe (sonst kategoriale Palette in fester Reihenfolge) */
  color?: string;
  dashed?: boolean;
}

export interface Pane {
  id: string;
  label: string;
  height?: number;
  series: Overlay[];
  /** Hilfslinien im Unterfenster, z. B. RSI 30/70 oder MACD 0 */
  levels?: { price: number; label?: string }[];
  /** feste Skala, z. B. RSI [0, 100] */
  range?: [number, number];
  valueFormat?: (v: number) => string;
}

export interface PriceLevel {
  price: number;
  label: string;
  tone?: Tone;
}

export interface PriceMarker {
  time: TimeInput;
  position: "above" | "below";
  text: string;
  tone?: Tone;
}

export interface PriceChartProps {
  data: OHLCV[];
  type?: "candle" | "line" | "area";
  overlays?: Overlay[];
  lowerPanes?: Pane[];
  comparison?: { label: string; data: { time: TimeInput; value: number | null }[] }[];
  levels?: PriceLevel[];
  markers?: PriceMarker[];
  /** Höhe des Hauptfensters in px (Volumen und Unterfenster kommen hinzu) */
  height?: number;
  showVolume?: boolean;
  currency?: string;
  exportName?: string;
  /** Bezeichnung der Hauptserie, z. B. Ticker */
  label?: string;
  ariaLabel?: string;
  /** Umschalter Kerze/Linie/Fläche anzeigen */
  typeSwitch?: boolean;
  /** Live-Kurs: aktualisiert die letzte Kerze per series.update (ohne Neuaufbau) */
  live?: LiveTick | null;
  /** Kerzenintervall der Daten (z. B. "1m", "1d"); sonst aus den Zeitabständen geschätzt */
  liveInterval?: string | null;
}

const VOLUME_H = 72;
const PANE_H = 120;

function toneColor(theme: ChartTheme, tone: Tone | undefined): string {
  if (tone === "positive" || tone === "up" || tone === "support") return theme.up;
  if (tone === "negative" || tone === "down" || tone === "resistance") return theme.down;
  if (tone === "warning") return theme.warn;
  return theme.muted;
}

function precisionFor(v: number | undefined): number {
  const a = Math.abs(v ?? 1);
  if (a >= 1) return 2;
  if (a >= 0.01) return 4;
  return 6;
}

/** Kurze Signatur statt Objektidentität, damit Inline-Arrays keine Neuaufbauten auslösen. */
function sig(arr: unknown[] | undefined): string {
  if (!arr || !arr.length) return "0";
  const first = arr[0];
  const last = arr[arr.length - 1];
  return `${arr.length}|${JSON.stringify(first)}|${JSON.stringify(last)}`;
}

interface Row {
  t: number;
  o: number | null;
  h: number | null;
  l: number | null;
  c: number | null;
  v: number | null;
}

interface Hover {
  x: number;
  y: number;
  t: number;
}

type TrackedMeta = Omit<Tracked, "series">;

interface Tracked {
  id: string;
  label: string;
  color: string;
  pane: number;
  kind: "line" | "band" | "histogram" | "main" | "volume" | "comparison";
  series: ISeriesApi<SeriesType>[];
  /** Werte nach Zeit für Tooltip */
  values: Map<number, string>;
  togglable: boolean;
  dashed?: boolean;
}

export function PriceChart({
  data,
  type = "candle",
  overlays = [],
  lowerPanes = [],
  comparison = [],
  levels = [],
  markers = [],
  height = 360,
  showVolume = true,
  currency,
  exportName = "kursdiagramm",
  label = "Kurs",
  ariaLabel,
  typeSwitch = true,
  live = null,
  liveInterval = null,
}: PriceChartProps) {
  const theme = useChartTheme();
  const hostRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const libRef = useRef<LW | null>(null);
  const trackedRef = useRef<Tracked[]>([]);
  const markersRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const mainRef = useRef<ISeriesApi<SeriesType> | null>(null);
  const lastBarRef = useRef<LiveBar | null>(null);
  const [liveBar, setLiveBar] = useState<LiveBar | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [kind, setKind] = useState(type);
  const [hidden, setHidden] = useState<Set<string>>(
    () =>
      new Set([
        ...overlays.filter((o) => o.visible === false).map((o) => o.id),
        ...lowerPanes.flatMap((p) => p.series.filter((o) => o.visible === false).map((o) => `${p.id}:${o.id}`)),
      ]),
  );
  const [hover, setHover] = useState<Hover | null>(null);
  const [meta, setMeta] = useState<TrackedMeta[]>([]);
  const [paneLabels, setPaneLabels] = useState<{ id: string; label: string; top: number }[]>([]);
  const [width, setWidth] = useState(0);

  // Prop-Wechsel übernimmt die Darstellung (abgeleiteter Zustand ohne Effekt)
  const [prevType, setPrevType] = useState(type);
  if (type !== prevType) {
    setPrevType(type);
    setKind(type);
  }

  // ---------------------------------------------------------------- Daten
  const rows: Row[] = useMemo(
    () =>
      sortUnique(data, (r) => r.time)
        .filter((r) => Number.isFinite(r.t))
        .map(({ t, row }) => ({
          t,
          o: row.open ?? null,
          h: row.high ?? null,
          l: row.low ?? null,
          c: row.close ?? null,
          v: row.volume ?? null,
        })),
    [data],
  );
  const valid = rows.filter((r) => r.c !== null);
  const intraday = useMemo(() => isIntraday(rows.map((r) => r.t)), [rows]);
  const compareMode = comparison.length > 0;
  const hasVolume = showVolume && !compareMode && rows.some((r) => (r.v ?? 0) > 0);
  const digits = precisionFor(valid[valid.length - 1]?.c ?? undefined);
  const priceFmt = useCallback((v: number) => fmtPrice(v, digits), [digits]);
  const fmtTime = useCallback((t: number) => (intraday ? fmtDateTimeSec(t) : fmtDateSec(t)), [intraday]);
  const totalHeight =
    height + (hasVolume ? VOLUME_H : 0) + lowerPanes.reduce((s, p) => s + (p.height ?? PANE_H), 0);

  // Signaturen statt Objektidentität steuern den Neuaufbau (Inline-Arrays lösen keinen aus)
  const buildKey = [
    sig(data),
    kind,
    hasVolume,
    overlays.map((o) => `${o.id}:${o.kind}:${sig(o.data)}`).join(","),
    lowerPanes.map((p) => `${p.id}:${p.height}:${p.series.map((s) => `${s.id}:${sig(s.data)}`).join(";")}`).join(","),
    comparison.map((c) => `${c.label}:${sig(c.data)}`).join(","),
    levels.map((l) => `${l.price}:${l.label}:${l.tone}`).join(","),
    markers.map((m) => `${String(m.time)}:${m.text}`).join(","),
    theme.mode,
    theme.fg,
    theme.up,
    theme.down,
    digits,
  ].join("#");

  // ---------------------------------------------------------------- Chart anlegen (sobald Daten da sind)
  const hasData = valid.length > 0;
  useEffect(() => {
    if (!hasData) return;
    let alive = true;
    import("lightweight-charts")
      .then((lw) => {
        if (!alive || !hostRef.current) return;
        libRef.current = lw;
        chartRef.current = lw.createChart(hostRef.current, { autoSize: true });
        setReady(true);
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
      chartRef.current?.remove();
      chartRef.current = null;
      trackedRef.current = [];
      markersRef.current = null;
      mainRef.current = null;
      lastBarRef.current = null;
      setReady(false);
    };
  }, [hasData]);

  // ---------------------------------------------------------------- Optik (Theme, Zeitformat)
  useEffect(() => {
    const chart = chartRef.current;
    const lw = libRef.current;
    if (!ready || !chart || !lw) return;
    chart.applyOptions({
      layout: {
        background: { type: lw.ColorType.Solid, color: "transparent" },
        textColor: theme.muted,
        fontFamily: theme.fontFamily,
        fontSize: 11,
        attributionLogo: true,
        panes: { separatorColor: theme.line, separatorHoverColor: withAlpha(theme.fg, 0.12), enableResize: true },
      },
      grid: {
        vertLines: { visible: false },
        horzLines: { color: theme.grid, style: lw.LineStyle.Solid },
      },
      crosshair: {
        mode: kind === "candle" ? lw.CrosshairMode.Normal : lw.CrosshairMode.Magnet,
        vertLine: { color: theme.faint, width: 1, style: lw.LineStyle.Dashed, labelBackgroundColor: theme.surface2 },
        horzLine: { color: theme.faint, width: 1, style: lw.LineStyle.Dashed, labelBackgroundColor: theme.surface2 },
      },
      rightPriceScale: { borderColor: theme.line, scaleMargins: { top: 0.08, bottom: 0.06 } },
      timeScale: {
        borderColor: theme.line,
        timeVisible: intraday,
        secondsVisible: false,
        rightOffset: 4,
        minBarSpacing: 0.5,
        tickMarkFormatter: (time: Time, tick: number) => {
          const d = new Date((time as number) * 1000);
          const tz = intraday ? undefined : "UTC";
          if (tick === lw.TickMarkType.Year) return d.toLocaleDateString("de-DE", { year: "numeric", timeZone: tz });
          if (tick === lw.TickMarkType.Month) return d.toLocaleDateString("de-DE", { month: "short", timeZone: tz });
          if (tick === lw.TickMarkType.DayOfMonth) return d.toLocaleDateString("de-DE", { day: "numeric", month: "short", timeZone: tz });
          return d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
        },
      },
      localization: {
        locale: "de-DE",
        timeFormatter: (time: Time) => fmtTime(time as number),
      },
      handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
      handleScale: { mouseWheel: true, pinch: true, axisPressedMouseMove: true },
    });
  }, [ready, theme, intraday, kind, fmtTime]);

  // ---------------------------------------------------------------- Serien (neu) aufbauen
  useEffect(() => {
    const chart = chartRef.current;
    const lw = libRef.current;
    if (!ready || !chart || !lw) return;
    const keepRange = chart.timeScale().getVisibleLogicalRange();
    const hadSeries = trackedRef.current.length > 0;

    // Alles entfernen
    markersRef.current?.detach();
    markersRef.current = null;
    for (const t of trackedRef.current) for (const s of t.series) chart.removeSeries(s);
    trackedRef.current = [];
    if (!valid.length) return;

    const tracked: Tracked[] = [];
    const T = (t: number) => t as UTCTimestamp;
    const lineBase = {
      lineWidth: 2 as const,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerRadius: 4,
      crosshairMarkerBorderWidth: 2,
      crosshairMarkerBorderColor: theme.bg,
    };
    const numFmt = (v: number) => fmtNum(v, Math.abs(v) >= 100 ? 1 : 2);
    let colorIdx = 0;
    const nextColor = () => theme.categorical[colorIdx++ % theme.categorical.length];

    // --- Hauptserie
    let main: ISeriesApi<SeriesType>;
    const mainValues = new Map<number, string>();
    if (compareMode) {
      const base = rows.map((r) => ({ t: r.t, v: r.c }));
      const others = comparison.map((c) =>
        sortUnique(c.data, (d) => d.time).map(({ t, row }) => ({ t, v: row.value ?? null })),
      );
      const norm = normalizeToPct([base, ...others]);
      const pctFormat = { type: "custom" as const, formatter: (v: number) => fmtPct(v, 1, true), minMove: 0.01 };
      main = chart.addSeries(lw.LineSeries, { ...lineBase, color: theme.primary, lastValueVisible: true, priceFormat: pctFormat }, 0);
      main.setData(norm[0].map((p) => (p.v === null ? { time: T(p.t) } : { time: T(p.t), value: p.v })));
      norm[0].forEach((p) => p.v !== null && mainValues.set(p.t, fmtPct(p.v, 2, true)));
      tracked.push({ id: "__main", label, color: theme.primary, pane: 0, kind: "main", series: [main], values: mainValues, togglable: false });
      comparison.forEach((c, i) => {
        const color = nextColor();
        const s = chart.addSeries(lw.LineSeries, { ...lineBase, color, lastValueVisible: true, priceFormat: pctFormat }, 0);
        const pts = norm[i + 1];
        s.setData(pts.map((p) => (p.v === null ? { time: T(p.t) } : { time: T(p.t), value: p.v })));
        const vals = new Map<number, string>();
        pts.forEach((p) => p.v !== null && vals.set(p.t, fmtPct(p.v, 2, true)));
        tracked.push({ id: `cmp:${c.label}`, label: c.label, color, pane: 0, kind: "comparison", series: [s], values: vals, togglable: true });
      });
      main.createPriceLine({ price: 0, color: theme.muted, lineWidth: 1 as const, lineStyle: lw.LineStyle.Dashed, axisLabelVisible: false, title: "" });
    } else {
      const priceFormat = { type: "custom" as const, formatter: priceFmt, minMove: Math.pow(10, -digits) };
      if (kind === "candle") {
        main = chart.addSeries(
          lw.CandlestickSeries,
          {
            upColor: theme.up,
            downColor: theme.down,
            wickUpColor: theme.up,
            wickDownColor: theme.down,
            borderVisible: false,
            priceLineVisible: true,
            priceLineColor: theme.faint,
            priceLineStyle: lw.LineStyle.Dotted,
            priceFormat,
          },
          0,
        );
        main.setData(
          rows.map((r) =>
            r.c === null || r.o === null || r.h === null || r.l === null
              ? { time: T(r.t) }
              : { time: T(r.t), open: r.o, high: r.h, low: r.l, close: r.c },
          ),
        );
      } else {
        const opts = {
          ...lineBase,
          color: theme.primary,
          lastValueVisible: true,
          priceLineVisible: true,
          priceLineColor: theme.faint,
          priceLineStyle: lw.LineStyle.Dotted,
          priceFormat,
        };
        main =
          kind === "area"
            ? chart.addSeries(
                lw.AreaSeries,
                { ...opts, lineColor: theme.primary, topColor: withAlpha(theme.primary, 0.12), bottomColor: withAlpha(theme.primary, 0.0) },
                0,
              )
            : chart.addSeries(lw.LineSeries, opts, 0);
        main.setData(rows.map((r) => (r.c === null ? { time: T(r.t) } : { time: T(r.t), value: r.c })));
      }
      tracked.push({ id: "__main", label, color: theme.primary, pane: 0, kind: "main", series: [main], values: mainValues, togglable: false });

      // --- Levels (Unterstützung/Widerstand/Fibonacci)
      for (const lv of levels) {
        if (!Number.isFinite(lv.price)) continue;
        main.createPriceLine({
          price: lv.price,
          color: toneColor(theme, lv.tone),
          lineWidth: 1 as const,
          lineStyle: lw.LineStyle.Dashed,
          axisLabelVisible: true,
          axisLabelColor: theme.surface2,
          axisLabelTextColor: theme.fg,
          title: lv.label,
        });
      }

      // --- Overlays im Hauptfenster
      for (const ov of overlays) {
        const color = ov.color ?? nextColor();
        const pts = sortUnique(ov.data, (d) => d.time);
        const vals = new Map<number, string>();
        const series: ISeriesApi<SeriesType>[] = [];
        if (ov.kind === "band") {
          const up = chart.addSeries(lw.LineSeries, { ...lineBase, lineWidth: 1 as const, color: withAlpha(color, 0.9), crosshairMarkerVisible: false }, 0);
          const lo = chart.addSeries(lw.LineSeries, { ...lineBase, lineWidth: 1 as const, color: withAlpha(color, 0.9), crosshairMarkerVisible: false }, 0);
          up.setData(pts.map(({ t, row }) => (row.upper == null ? { time: T(t) } : { time: T(t), value: row.upper })));
          lo.setData(pts.map(({ t, row }) => (row.lower == null ? { time: T(t) } : { time: T(t), value: row.lower })));
          up.attachPrimitive(new BandFill(pts.map(({ t, row }) => ({ t, upper: row.upper ?? null, lower: row.lower ?? null })), withAlpha(color, 0.08)));
          series.push(up, lo);
          const hasMid = pts.some(({ row }) => (row.middle ?? row.value) != null);
          if (hasMid) {
            const mid = chart.addSeries(lw.LineSeries, { ...lineBase, lineWidth: 1 as const, lineStyle: lw.LineStyle.Dashed, color, crosshairMarkerVisible: false }, 0);
            mid.setData(pts.map(({ t, row }) => { const m = row.middle ?? row.value; return m == null ? { time: T(t) } : { time: T(t), value: m }; }));
            series.push(mid);
          }
          pts.forEach(({ t, row }) => {
            if (row.upper != null && row.lower != null) vals.set(t, `${priceFmt(row.lower)} – ${priceFmt(row.upper)}`);
          });
        } else if (ov.kind === "histogram") {
          const s = chart.addSeries(lw.HistogramSeries, { priceLineVisible: false, lastValueVisible: false, priceScaleId: `ov:${ov.id}` }, 0);
          s.priceScale().applyOptions({ scaleMargins: { top: 0.8, bottom: 0 }, visible: false });
          s.setData(pts.map(({ t, row }) => (row.value == null ? { time: T(t) } : { time: T(t), value: row.value, color: row.color ?? withAlpha(row.value >= 0 ? theme.up : theme.down, 0.5) })));
          series.push(s);
          pts.forEach(({ t, row }) => row.value != null && vals.set(t, numFmt(row.value)));
        } else {
          const s = chart.addSeries(lw.LineSeries, { ...lineBase, color, lineStyle: ov.dashed ? lw.LineStyle.Dashed : lw.LineStyle.Solid, priceFormat }, 0);
          s.setData(pts.map(({ t, row }) => (row.value == null ? { time: T(t) } : { time: T(t), value: row.value })));
          series.push(s);
          pts.forEach(({ t, row }) => row.value != null && vals.set(t, priceFmt(row.value)));
        }
        tracked.push({ id: ov.id, label: ov.label, color, pane: 0, kind: ov.kind, series, values: vals, togglable: true, dashed: ov.dashed });
      }
    }

    // Werte der Hauptserie für den Tooltip
    if (!compareMode) rows.forEach((r) => r.c !== null && mainValues.set(r.t, priceFmt(r.c)));

    // --- Marker
    const ms = markers
      .map((m) => ({ m, t: toUnix(m.time) }))
      .filter((x) => Number.isFinite(x.t))
      .sort((a, b) => a.t - b.t)
      .map(({ m, t }) => ({
        time: T(t),
        position: m.position === "above" ? ("aboveBar" as const) : ("belowBar" as const),
        shape: m.position === "above" ? ("arrowDown" as const) : ("arrowUp" as const),
        color: toneColor(theme, m.tone),
        text: m.text,
        size: 1,
      }));
    if (ms.length) markersRef.current = lw.createSeriesMarkers(main, ms);

    // --- Volumen (eigenes Fenster)
    let paneIdx = 1;
    if (hasVolume) {
      const vol = chart.addSeries(
        lw.HistogramSeries,
        {
          priceLineVisible: false,
          lastValueVisible: false,
          priceFormat: { type: "custom", formatter: (v: number) => fmtCompact(v, 1), minMove: 1 },
        },
        paneIdx,
      );
      vol.setData(
        rows.map((r) =>
          r.v === null
            ? { time: T(r.t) }
            : { time: T(r.t), value: r.v, color: withAlpha(r.c !== null && r.o !== null && r.c < r.o ? theme.down : theme.up, 0.4) },
        ),
      );
      const vals = new Map<number, string>();
      rows.forEach((r) => r.v !== null && vals.set(r.t, fmtCompact(r.v, 2)));
      tracked.push({ id: "__volume", label: "Volumen", color: theme.faint, pane: paneIdx, kind: "volume", series: [vol], values: vals, togglable: false });
      paneIdx++;
    }

    // --- Unterfenster
    for (const pane of lowerPanes) {
      let pc = 0;
      const fmt = pane.valueFormat ?? numFmt;
      let firstSeries: ISeriesApi<SeriesType> | null = null;
      for (const ov of pane.series) {
        const pts = sortUnique(ov.data, (d) => d.time);
        const vals = new Map<number, string>();
        const series: ISeriesApi<SeriesType>[] = [];
        const color = ov.color ?? (ov.kind === "histogram" ? theme.faint : theme.categorical[pc++ % theme.categorical.length]);
        const customFmt = { type: "custom" as const, formatter: fmt, minMove: 0.0001 };
        if (ov.kind === "histogram") {
          const s = chart.addSeries(lw.HistogramSeries, { priceLineVisible: false, lastValueVisible: false, priceFormat: customFmt }, paneIdx);
          s.setData(pts.map(({ t, row }) => (row.value == null ? { time: T(t) } : { time: T(t), value: row.value, color: row.color ?? withAlpha(row.value >= 0 ? theme.up : theme.down, 0.55) })));
          series.push(s);
        } else if (ov.kind === "band") {
          const up = chart.addSeries(lw.LineSeries, { ...lineBase, lineWidth: 1 as const, color, priceFormat: customFmt, crosshairMarkerVisible: false }, paneIdx);
          const lo = chart.addSeries(lw.LineSeries, { ...lineBase, lineWidth: 1 as const, color, priceFormat: customFmt, crosshairMarkerVisible: false }, paneIdx);
          up.setData(pts.map(({ t, row }) => (row.upper == null ? { time: T(t) } : { time: T(t), value: row.upper })));
          lo.setData(pts.map(({ t, row }) => (row.lower == null ? { time: T(t) } : { time: T(t), value: row.lower })));
          up.attachPrimitive(new BandFill(pts.map(({ t, row }) => ({ t, upper: row.upper ?? null, lower: row.lower ?? null })), withAlpha(color, 0.08)));
          series.push(up, lo);
        } else {
          const s = chart.addSeries(lw.LineSeries, { ...lineBase, color, lineStyle: ov.dashed ? lw.LineStyle.Dashed : lw.LineStyle.Solid, priceFormat: customFmt, lastValueVisible: true }, paneIdx);
          s.setData(pts.map(({ t, row }) => (row.value == null ? { time: T(t) } : { time: T(t), value: row.value })));
          series.push(s);
        }
        pts.forEach(({ t, row }) => {
          if (ov.kind === "band") {
            if (row.upper != null && row.lower != null) vals.set(t, `${fmt(row.lower)} – ${fmt(row.upper)}`);
          } else if (row.value != null) vals.set(t, fmt(row.value));
        });
        firstSeries = firstSeries ?? series[0];
        tracked.push({ id: `${pane.id}:${ov.id}`, label: ov.label, color, pane: paneIdx, kind: ov.kind, series, values: vals, togglable: pane.series.length > 1, dashed: ov.dashed });
      }
      if (firstSeries) {
        for (const lv of pane.levels ?? []) {
          firstSeries.createPriceLine({ price: lv.price, color: theme.muted, lineWidth: 1 as const, lineStyle: lw.LineStyle.Dashed, axisLabelVisible: false, title: lv.label ?? "" });
        }
        if (pane.range) {
          const [lo, hi] = pane.range;
          for (const s of tracked.filter((t) => t.pane === paneIdx).flatMap((t) => t.series)) {
            s.applyOptions({ autoscaleInfoProvider: () => ({ priceRange: { minValue: lo, maxValue: hi } }) });
          }
        }
      }
      paneIdx++;
    }

    // --- Fensterhöhen über Streckfaktoren
    const panes = chart.panes();
    const heights = [height, ...(hasVolume ? [VOLUME_H] : []), ...lowerPanes.map((p) => p.height ?? PANE_H)];
    panes.forEach((p, i) => p.setStretchFactor(heights[i] ?? PANE_H));

    // Anfangszustand ein-/ausgeblendeter Serien (spätere Wechsel: eigener Effekt)
    for (const t of tracked) if (t.togglable && hidden.has(t.id)) for (const s of t.series) s.applyOptions({ visible: false });
    trackedRef.current = tracked;
    setMeta(tracked.map(({ series: _s, ...m }) => m));
    mainRef.current = compareMode ? null : main;
    const lastValid = valid[valid.length - 1];
    lastBarRef.current = lastValid ? { t: lastValid.t, o: lastValid.o, h: lastValid.h, l: lastValid.l, c: lastValid.c, v: lastValid.v } : null;
    setLiveBar(null);

    if (hadSeries && keepRange) chart.timeScale().setVisibleLogicalRange(keepRange);
    else chart.timeScale().fitContent();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, buildKey]);

  // ---------------------------------------------------------------- Live-Kerze (series.update)
  const liveSec = useMemo(() => intervalSeconds(liveInterval) ?? inferIntervalSeconds(rows.map((r) => r.t)), [liveInterval, rows]);
  useEffect(() => {
    const main = mainRef.current;
    if (!ready || !main || !live || compareMode) return;
    const res = applyLiveTick(lastBarRef.current, liveSec, live);
    const b = res.bar;
    if (res.op === "none" || !b || b.c === null) return;
    try {
      if (kind === "candle") {
        if (b.o === null || b.h === null || b.l === null) return;
        main.update({ time: b.t as UTCTimestamp, open: b.o, high: b.h, low: b.l, close: b.c });
      } else {
        main.update({ time: b.t as UTCTimestamp, value: b.c });
      }
      lastBarRef.current = b;
      setLiveBar(b);
    } catch {
      /* Zeitpunkt vor der letzten Kerze – lightweight-charts lehnt ab, Darstellung bleibt unverändert */
    }
  }, [live, ready, kind, compareMode, liveSec, buildKey]);

  // ---------------------------------------------------------------- Ein-/Ausblenden
  useEffect(() => {
    for (const t of trackedRef.current) {
      if (!t.togglable) continue;
      for (const s of t.series) s.applyOptions({ visible: !hidden.has(t.id) });
    }
  }, [hidden, buildKey]);

  // ---------------------------------------------------------------- Crosshair + Pane-Beschriftungen
  useEffect(() => {
    const chart = chartRef.current;
    const host = hostRef.current;
    if (!ready || !chart || !host) return;
    // Beschriftungen der Unterfenster an deren tatsächliche Lage setzen
    const layoutLabels = () => {
      const hr = host.getBoundingClientRect();
      setWidth(hr.width);
      const names = [...(hasVolume ? [{ id: "__volume", label: "Volumen" }] : []), ...lowerPanes.map((p) => ({ id: p.id, label: p.label }))];
      const panes = chart.panes();
      const next = names
        .map((n, i) => {
          const el = panes[i + 1]?.getHTMLElement();
          return el ? { ...n, top: el.getBoundingClientRect().top - hr.top } : null;
        })
        .filter((x): x is { id: string; label: string; top: number } => x !== null);
      setPaneLabels((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
    };
    let raf = 0;
    const onMove = (p: MouseEventParams<Time>) => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        if (!p.point || p.time === undefined || p.point.x < 0) {
          setHover(null);
          return;
        }
        let offset = 0;
        if (p.paneIndex) {
          const el = chart.panes()[p.paneIndex]?.getHTMLElement();
          if (el) offset = el.getBoundingClientRect().top - host.getBoundingClientRect().top;
        }
        setHover({ x: p.point.x, y: p.point.y + offset, t: p.time as number });
      });
    };
    chart.subscribeCrosshairMove(onMove);
    const ro = new ResizeObserver(() => requestAnimationFrame(layoutLabels));
    ro.observe(host);
    const id = window.setTimeout(layoutLabels, 50);
    return () => {
      cancelAnimationFrame(raf);
      chart.unsubscribeCrosshairMove(onMove);
      ro.disconnect();
      window.clearTimeout(id);
    };
    // lowerPanes/hasVolume stecken in buildKey
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, buildKey]);

  // ---------------------------------------------------------------- Werkzeuge
  const zoom = (factor: number) => {
    const ts = chartRef.current?.timeScale();
    const r = ts?.getVisibleLogicalRange();
    if (!ts || !r) return;
    const mid = (r.from + r.to) / 2;
    const half = Math.max(5, ((r.to - r.from) / 2) * factor);
    ts.setVisibleLogicalRange({ from: mid - half, to: mid + half });
  };
  const pan = (bars: number) => {
    const ts = chartRef.current?.timeScale();
    if (ts) ts.scrollToPosition(ts.scrollPosition() + bars, false);
  };
  const reset = () => chartRef.current?.timeScale().fitContent();
  const exportPng = () => {
    const chart = chartRef.current;
    const lw = libRef.current;
    if (!chart || !lw) return;
    chart.applyOptions({ layout: { background: { type: lw.ColorType.Solid, color: theme.bg } } });
    const canvas = chart.takeScreenshot(true, false);
    chart.applyOptions({ layout: { background: { type: lw.ColorType.Solid, color: "transparent" } } });
    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${exportName.replace(/[^\w.-]+/g, "_")}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, "image/png");
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "+" || e.key === "=") zoom(0.7);
    else if (e.key === "-") zoom(1.4);
    else if (e.key === "ArrowLeft") pan(-5);
    else if (e.key === "ArrowRight") pan(5);
    else if (e.key === "Home" || e.key === "0") reset();
    else return;
    e.preventDefault();
  };

  // ---------------------------------------------------------------- Zusammenfassung, Tabelle
  const first = valid[0];
  const last = valid[valid.length - 1];
  const prevOf = (t: number) => {
    let lo = 0;
    let hi = valid.length - 1;
    let ans = -1;
    while (lo <= hi) {
      const m = (lo + hi) >> 1;
      if (valid[m].t < t) {
        ans = m;
        lo = m + 1;
      } else hi = m - 1;
    }
    return ans >= 0 ? valid[ans] : null;
  };
  const cur = currency ? ` ${currency}` : "";
  const summary = (() => {
    if (!first || !last) return "Keine Kursdaten";
    const closes = valid.map((r) => r.c as number);
    const chg = first.c ? ((last.c! - first.c) / first.c) * 100 : null;
    return `${label} von ${fmtTime(first.t)} bis ${fmtTime(last.t)}: Schluss ${priceFmt(last.c!)}${cur}, Veränderung ${fmtPct(chg, 2, true)}, Hoch ${priceFmt(Math.max(...closes))}, Tief ${priceFmt(Math.min(...closes))}`;
  })();
  const tableRows = rows.slice(-250);

  if (failed) return <ChartEmpty height={height} text="Diagrammbibliothek konnte nicht geladen werden" />;
  if (!valid.length) return <ChartEmpty height={height} />;

  const liveRow: Row | null = liveBar ? { t: liveBar.t, o: liveBar.o, h: liveBar.h, l: liveBar.l, c: liveBar.c, v: liveBar.v } : null;
  const hoverRow = hover ? (liveRow && liveRow.t === hover.t ? liveRow : (rows.find((r) => r.t === hover.t) ?? null)) : null;
  const prev = hoverRow ? prevOf(hoverRow.t) : null;
  const chgAbs = hoverRow?.c != null && prev?.c != null ? hoverRow.c - prev.c : null;
  const chgPct = chgAbs !== null && prev?.c ? (chgAbs / prev.c) * 100 : null;

  const toggle = (id: string) =>
    setHidden((h) => {
      const n = new Set(h);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const toolbar = (
    <>
      {typeSwitch && !compareMode && (
        <div role="group" aria-label="Darstellung" className="mr-1 inline-flex rounded border border-line p-0.5 text-[11px]">
          {(
            [
              ["candle", "Kerzen"],
              ["line", "Linie"],
              ["area", "Fläche"],
            ] as const
          ).map(([k, l]) => (
            <button
              key={k}
              type="button"
              aria-pressed={kind === k}
              onClick={() => setKind(k)}
              className={`min-h-6 rounded-sm px-2 ${kind === k ? "bg-surface-2 text-fg" : "text-muted hover:text-fg"} focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent`}
            >
              {l}
            </button>
          ))}
        </div>
      )}
      <ToolButton label="Hineinzoomen" onClick={() => zoom(0.7)}>
        +
      </ToolButton>
      <ToolButton label="Herauszoomen" onClick={() => zoom(1.4)}>
        −
      </ToolButton>
      <ToolButton label="Ansicht zurücksetzen" onClick={reset}>
        ⟲
      </ToolButton>
      <ToolButton label="Als PNG exportieren" onClick={exportPng}>
        PNG
      </ToolButton>
    </>
  );

  return (
    <ChartFrame
      label={ariaLabel ?? `Kursdiagramm ${label}`}
      summary={summary}
      legend={
        <ChartLegend
          items={meta
            .filter((t) => t.kind !== "volume")
            .map((t) => ({
              id: t.id,
              label: t.label,
              color: t.kind === "main" && !compareMode && kind === "candle" ? theme.muted : t.color,
              kind: t.kind === "histogram" ? ("rect" as const) : ("line" as const),
              dashed: t.dashed,
              fixed: !t.togglable,
              active: !hidden.has(t.id),
            }))}
          onToggle={toggle}
        />
      }
      toolbar={toolbar}
      footer={
        compareMode
          ? `Normiert: Veränderung in % ab gemeinsamem Startdatum${overlays.length ? "; Overlays und Levels im Vergleichsmodus ausgeblendet" : ""}`
          : `Zoom: Mausrad/Ziehen oder Tasten + − ← →${currency ? ` · Preise in ${currency}` : ""}`
      }
      table={{
        columns: compareMode ? ["Datum", label] : ["Datum", "Eröffnung", "Hoch", "Tief", "Schluss", "Volumen"],
        rows: tableRows.map((r) =>
          compareMode
            ? [fmtTime(r.t), r.c === null ? DASH : priceFmt(r.c)]
            : [fmtTime(r.t), r.o === null ? DASH : priceFmt(r.o), r.h === null ? DASH : priceFmt(r.h), r.l === null ? DASH : priceFmt(r.l), r.c === null ? DASH : priceFmt(r.c), r.v === null ? DASH : fmtCompact(r.v, 2)],
        ),
        note: rows.length > tableRows.length ? `letzte ${tableRows.length} von ${rows.length} Zeilen` : undefined,
        numericFrom: 1,
      }}
    >
      <div
        className="relative w-full rounded outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]"
        tabIndex={0}
        onKeyDown={onKey}
        aria-label="Diagrammfläche: Tasten + und − zoomen, Pfeiltasten verschieben, 0 setzt zurück"
        onMouseLeave={() => setHover(null)}
      >
        <div ref={hostRef} style={{ height: totalHeight }} className="w-full" />
        {paneLabels.map((p) => (
          <span key={p.id} className="pointer-events-none absolute left-1.5 z-10 rounded-sm bg-bg/70 px-1 text-[11px] text-muted" style={{ top: p.top + 3 }}>
            {p.label}
          </span>
        ))}
        {hover && (
          <ChartTooltip x={hover.x} y={hover.y} width={width || 600} height={totalHeight} estWidth={210} estHeight={140 + meta.length * 18}>
            <TooltipTitle>{fmtTime(hover.t)}</TooltipTitle>
            {!compareMode && hoverRow ? (
              hoverRow.c === null ? (
                <div className="text-muted">keine Kursdaten</div>
              ) : (
                <>
                  <div className="grid grid-cols-[auto_1fr] gap-x-2 tabular-nums">
                    <span className="text-muted">Eröffnung</span>
                    <span className="text-right text-fg">{hoverRow.o === null ? DASH : priceFmt(hoverRow.o)}</span>
                    <span className="text-muted">Hoch</span>
                    <span className="text-right text-fg">{hoverRow.h === null ? DASH : priceFmt(hoverRow.h)}</span>
                    <span className="text-muted">Tief</span>
                    <span className="text-right text-fg">{hoverRow.l === null ? DASH : priceFmt(hoverRow.l)}</span>
                    <span className="text-muted">Schluss</span>
                    <span className="text-right font-medium text-fg">{priceFmt(hoverRow.c)}{cur}</span>
                    {chgPct !== null && (
                      <>
                        <span className="text-muted">ggü. Vortag</span>
                        <span className={`text-right ${chgPct >= 0 ? "text-up" : "text-down"}`}>
                          {chgPct >= 0 ? "▲" : "▼"} {fmtPct(chgPct, 2, true)}
                        </span>
                      </>
                    )}
                    {hasVolume && (
                      <>
                        <span className="text-muted">Volumen</span>
                        <span className="text-right text-fg">{hoverRow.v === null ? DASH : fmtCompact(hoverRow.v, 2)}</span>
                      </>
                    )}
                  </div>
                  {meta
                    .filter((t) => t.kind !== "main" && t.kind !== "volume" && !hidden.has(t.id))
                    .map((t) => (
                      <TooltipRow key={t.id} color={t.color} kind={t.kind === "histogram" ? "rect" : "line"} dashed={t.dashed} value={t.values.get(hover.t) ?? DASH} label={t.label} />
                    ))}
                </>
              )
            ) : (
              meta
                .filter((t) => !hidden.has(t.id))
                .map((t) => <TooltipRow key={t.id} color={t.color} value={t.values.get(hover.t) ?? DASH} label={t.label} />)
            )}
          </ChartTooltip>
        )}
      </div>
    </ChartFrame>
  );
}
