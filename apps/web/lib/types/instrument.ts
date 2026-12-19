/** Typen des Instrument-Bereichs (F-INSTRUMENT, Kap. 06/07). Spiegeln die API-Antworten unter /v1/instruments und /v1/analytics. */
import type { Freshness, QuoteView } from "./core";

export type EntryStatus = "attraktiv" | "ruecksetzer_abwarten" | "bestaetigung_abwarten" | "beobachten" | "keine_gelegenheit";
export type SignalStatus = "provisorisch" | "bestaetigt" | "aufwaermphase";
export type Range = "1D" | "1W" | "1M" | "3M" | "6M" | "YTD" | "1Y" | "5Y" | "MAX";
export type Timeframe = "1m" | "5m" | "15m" | "1h" | "4h" | "1d" | "1w" | "1mo";

export type InstrumentListItem = {
  id: number;
  ticker: string;
  name: string;
  asset_class: string;
  isin: string | null;
  mic: string | null;
  currency: string | null;
  country: string | null;
  sector: string | null;
  industry: string | null;
  memberships: string[];
  price: number | null;
  change: number | null;
  change_pct: number | null;
  market_cap: number | null;
  volume: number | null;
  freshness: Freshness | null;
  score: { total: number | null; rating: string | null; as_of: string | null } | null;
};

export type Facets = {
  memberships: [string, number][];
  sectors: [string, number][];
  asset_classes: [string, number][];
};

export type MarketStateView = {
  mic: string;
  state: string;
  is_open: boolean;
  session_date: string | null;
  last_close_utc: string | null;
  next_open_utc: string | null;
  next_close_utc: string | null;
  timezone: string | null;
};

export type Profile = {
  description: string | null;
  website: string | null;
  employees: number | null;
  ipo_date: string | null;
  management: { name?: string; title?: string; since?: string }[];
  provider: string | null;
  received_at: string | null;
  data?: Record<string, unknown>;
};

export type InstrumentDetail = {
  id: number;
  ticker: string;
  name: string;
  asset_class: string;
  isin: string | null;
  mic: string | null;
  currency: string | null;
  country: string | null;
  region: string | null;
  sector: string | null;
  industry: string | null;
  memberships: string[];
  meta: Record<string, unknown>;
  quote: QuoteView;
  venue: { mic: string; name: string; timezone: string; open_time: string; close_time: string } | null;
  market_state: MarketStateView;
  profile: Profile | null;
  bar_intervals: Record<string, number>;
  has_fundamentals: boolean;
};

export type BarItem = {
  time: number;
  ts: string;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number | null;
  adj_close: number | null;
  volume: number | null;
  complete: boolean;
};

export type BarsResponse = {
  instrument_id: number;
  range: Range;
  interval: string;
  source_interval?: string | null;
  aggregated?: boolean;
  fallback?: boolean;
  adjusted: boolean;
  currency: string | null;
  items: BarItem[];
  note: string | null;
  freshness: Freshness | null;
  intraday?: boolean;
};

export type TechnicalSignal = {
  kind: string;
  label: string;
  direction: number;
  strength: number;
  status: SignalStatus;
  bar_ts: string;
  explanation: string;
  details?: Record<string, unknown>;
};

export type Level = { price: number; touches: number; last_touch: string | null; strength: number };

export type IndicatorValues = {
  ts: string;
  close: number | null;
  rsi: number | null;
  macd: number | null;
  macd_signal: number | null;
  macd_hist: number | null;
  bb_upper: number | null;
  bb_mid: number | null;
  bb_lower: number | null;
  bb_pct_b: number | null;
  bb_width: number | null;
  atr: number | null;
  atr_pct?: number | null;
  momentum: number | null;
  vwap?: number | null;
  [key: string]: number | string | null | undefined;
};

export type Trendline = {
  kind: "support" | "resistance";
  label: string;
  slope_per_bar: number;
  slope_pct_per_bar: number | null;
  start: { ts: string; price: number };
  end: { ts: string; price: number };
  value_now: number;
  touches: number;
  points: { ts: string; price: number; i: number }[];
};

export type TechnicalSnapshot = {
  available: boolean;
  reason?: string;
  instrument_id: number;
  timeframe: Timeframe;
  lib_version: string;
  params: Record<string, number | number[]>;
  source_interval: string | null;
  aggregated: boolean;
  note: string | null;
  disclaimer: string;
  bars?: number;
  as_of?: string | null;
  last_bar_complete?: boolean;
  latest?: IndicatorValues | null;
  current?: IndicatorValues | null;
  warmed_up?: Record<string, boolean>;
  trend?: { direction: "aufwaerts" | "abwaerts" | "seitwaerts" | "unbekannt"; label: string; sma50_slope?: number | null } | null;
  levels?: { support: Level[]; resistance: Level[] };
  fibonacci?: {
    direction: "aufwaerts" | "abwaerts";
    swing_high: { ts: string; price: number };
    swing_low: { ts: string; price: number };
    levels: { ratio: number; label: string; price: number }[];
  } | null;
  trendlines?: Trendline[];
  volume_profile?: { available: boolean; reason?: string; poc?: number; value_area_low?: number; value_area_high?: number; bins?: { low: number; high: number; volume: number }[] };
  signals?: TechnicalSignal[];
  entry?: { status: EntryStatus; label: string; reasons: string[]; data_sufficient: boolean };
};

export type SeriesPoint = { time: number; value: number | null };
export type OverlaysResponse = {
  timeframe: Timeframe;
  available: boolean;
  lib_version?: string;
  series: {
    rsi?: SeriesPoint[];
    atr?: SeriesPoint[];
    momentum?: SeriesPoint[];
    vwap?: SeriesPoint[];
    bollinger?: { time: number; upper: number | null; mid: number | null; lower: number | null }[];
    macd?: { time: number; macd: number | null; signal: number | null; hist: number | null }[];
    [key: string]: unknown;
  };
};

export type TechnicalsResponse = {
  snapshot: TechnicalSnapshot;
  overlays?: OverlaysResponse;
  defaults: Record<string, number | number[]>;
};

export type SignalRow = TechnicalSignal & { id: number; timeframe: string; detected_at: string; lib_version: string };

export type MetricPoint = {
  metric: string;
  label: string;
  value: number;
  unit: string | null;
  period: string;
  period_end: string | null;
  filed_at: string | null;
  provider: string | null;
  source_ref: string | null;
  revision: number;
  restated: boolean;
  derived: boolean;
  note: string | null;
};

export type Ratio = { name: string; value: number | null; unit: string; note: string | null; inputs: string[]; source: string | null };

export type FactorScoreView = { score: number; reason: string; metrics: Record<string, unknown>[]; confidence: number; as_of: string | null };

export type FundamentalsResponse = {
  available: boolean;
  reason?: string;
  status?: "nicht_konfiguriert" | "keine_daten";
  instrument_id: number;
  ticker: string;
  asset_class: string;
  as_of: string;
  currency: string | null;
  kind?: string;
  kind_label?: string;
  price_context?: { price: number | null; price_basis?: string; price_currency: string | null; reporting_currency: string | null; fx: number | null; fx_note: string | null };
  metrics?: Record<string, MetricPoint>;
  ratios?: Record<string, Ratio>;
  sector_specific?: Record<string, Ratio>;
  history?: Record<string, MetricPoint[]>;
  restated_metrics?: string[];
  latest_filing?: string | null;
  providers?: string[];
  profile?: Profile | null;
  notes?: string[];
  dcf?: { available: boolean; reason?: string; per_share?: number | null; currency?: string | null; upside_pct?: number | null; wacc?: number; terminal_growth?: number; warnings?: string[]; basis?: string };
  factor_scores?: Record<"fundamental" | "growth" | "valuation" | "stability", FactorScoreView | null>;
};

export type DcfInputs = {
  instrument_id?: number | null;
  years: number;
  growth: number | number[];
  base_revenue: number | null;
  fcf_margin: number | null;
  margin_target: number | null;
  base_fcf: number | null;
  wacc: number;
  terminal_growth: number;
  net_debt: number;
  adjustments: { label: string; amount: number }[];
  shares_diluted: number;
  currency: string | null;
  price: number | null;
  price_currency: string | null;
  fx_rate: number | null;
};

export type DcfResult = {
  inputs: DcfInputs;
  projection: { year: number; revenue: number | null; growth: number; fcf_margin: number | null; fcf: number; discount_factor: number; pv: number }[];
  pv_fcf_sum: number;
  terminal: { fcf_next: number; value: number; pv: number; share_of_ev_pct: number | null };
  enterprise_value: number;
  net_debt: number;
  adjustments_total: number;
  equity_value: number;
  per_share: number;
  currency: string | null;
  per_share_price_ccy: number | null;
  price_currency: string | null;
  price: number | null;
  upside_pct: number | null;
  sensitivity: { wacc: number[]; terminal_growth: number[]; values: (number | null)[][]; unit: string | null };
  warnings: string[];
  formula: string;
  comparison?: string[];
};

export type DcfDefaults = {
  defaults: {
    available: boolean;
    reason?: string | null;
    inputs?: DcfInputs;
    derivation?: { name: string; value: number; explanation: string }[];
    missing?: string[];
    note?: string | null;
    sources?: Record<string, MetricPoint | null>;
  };
  result?: DcfResult;
  error?: string;
};

export type Multiples = {
  available: boolean;
  reason?: string;
  currency: string | null;
  price: number | null;
  current: Record<"pe" | "pb" | "ps" | "ev_ebitda", number | null>;
  current_notes: Record<string, string>;
  historical: { series: { period: string; period_end: string; price: number; eps: number; pe: number }[]; median_pe: number | null; note: string };
  peers: {
    basis: string;
    count: number;
    rows: { instrument_id: number; ticker: string; name: string; pe: number | null; ev_ebitda: number | null; ps: number | null; pb: number | null }[];
    median: Record<"pe" | "ev_ebitda" | "ps" | "pb", number | null>;
  };
  implied_per_share: Partial<Record<"peer_pe" | "historical_pe" | "peer_ev_ebitda" | "peer_ps", number>>;
  comparison?: string[];
};

export type DcfModelRow = { id: number; instrument_id: number; name: string; note: string | null; inputs: DcfInputs; result: Omit<DcfResult, "inputs">; created_at: string };

export type CompareResponse = {
  range: string;
  as_of: string;
  lines: { instrument_id: number; ticker: string; name: string; points: { time: number; value: number }[] }[];
  table: {
    instrument_id: number;
    ticker: string;
    name: string;
    asset_class: string;
    currency: string | null;
    sector: string | null;
    price: number | null;
    change_pct: number | null;
    freshness: Freshness | null;
    perf_1m: number | null;
    perf_3m: number | null;
    perf_1y: number | null;
    perf_ytd: number | null;
    volatility_1y: number | null;
    max_drawdown_1y: number | null;
    pe?: number | null;
    market_cap?: number | null;
    dividend_yield?: number | null;
    ev_ebitda?: number | null;
  }[];
  radar: { axes: { key: string; label: string }[]; series: { instrument_id: number; ticker: string; source: string; values: Record<string, number | null> }[] };
  notes: string[];
  method: string;
};
