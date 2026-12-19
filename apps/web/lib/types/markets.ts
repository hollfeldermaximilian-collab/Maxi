/** Typen des Bereichs Märkte (F-MARKETS). Prozentwerte in Prozentpunkten (1.5 = 1,5 %). */
import type { Freshness, QuoteView } from "./core";

export type MarketState = {
  mic: string;
  state: "open" | "closed" | "break" | "holiday" | "weekend" | "unknown" | "always";
  is_open: boolean;
  session_date: string | null;
  last_close_utc: string | null;
  next_open_utc: string | null;
  next_close_utc: string | null;
  timezone: string | null;
};

export type MarketRow = QuoteView & {
  reference_source: "anbieter" | "tageskerze" | null;
  reference_definition: string;
  venue: string | null;
  unit: string | null;
  meta: Record<string, unknown>;
};

export type HeadlineRow = Partial<MarketRow> & {
  code: string;
  name?: string;
  display_name?: string;
  configured: boolean;
  instrument_id: number | null;
  market: MarketState;
  freshness: Freshness;
  note?: string;
};

export type Overview = {
  as_of: string;
  headline: HeadlineRow[];
  other_indices: MarketRow[];
  volatility: MarketRow[];
  freshness_summary: Record<string, number>;
  note: string;
};

export type HeatmapItem = {
  instrument_id: number;
  ticker: string;
  name: string;
  sector: string;
  size: number;
  return_pct: number;
  price: number | null;
  currency: string | null;
  freshness: Freshness;
  stale: boolean;
};

export type Heatmap = {
  universe: string | null;
  period: string;
  weight: "market_cap" | "equal" | "turnover";
  weight_label: string;
  as_of: string;
  total_size: number;
  return_pct: number | null;
  sectors: { sector: string; size: number; count: number; return_pct: number | null; items: HeatmapItem[] }[];
  items: HeatmapItem[];
  excluded: { instrument_id: number; ticker: string; name: string; reason: string }[];
  members: number;
};

export type Breadth = {
  universe: string | null;
  as_of: string;
  members: number;
  advancers: number;
  decliners: number;
  unchanged: number;
  with_quote: number;
  advance_ratio: number | null;
  pct_above_sma50: number | null;
  n_sma50: number;
  pct_above_sma200: number | null;
  n_sma200: number;
  new_highs: number | null;
  new_lows: number | null;
  n_52w: number;
  ad_line: { date: string; advancers: number; decliners: number; value: number; n: number }[];
};

export type RotationItem = {
  sector: string;
  members: number;
  rs_ratio: number;
  rs_momentum: number;
  quadrant: "fuehrend" | "abschwaechend" | "nachlaufend" | "verbessernd";
  quadrant_label: string;
  tail: { date: string; rs_ratio: number; rs_momentum: number }[];
  performance: Record<string, number | null>;
};

export type Rotation = {
  universe: string;
  as_of: string;
  benchmark: string;
  window: number;
  momentum_lag: number;
  items: RotationItem[];
  insufficient: { sector: string; members: number; reason: string }[];
};

export type MoverRow = MarketRow & { turnover_eur: number };

export type Movers = {
  universe: string;
  as_of: string;
  min_turnover_eur: number;
  limit: number;
  gainers: MoverRow[];
  losers: MoverRow[];
  most_active: MoverRow[];
  eligible: number;
  members: number;
  excluded: Record<string, number>;
};

export type Venue = MarketState & {
  name: string;
  state_label: string;
  holidays: { date: string; kind: "geschlossen" | "verkuerzt"; close_utc?: string }[];
  auctions: null;
  auctions_note: string;
};

export type Hours = { as_of: string; venues: Venue[] };

export type AssetRow = MarketRow & {
  returns: Record<"1w" | "1m" | "ytd" | "1y", number | null>;
  sparkline: (number | null)[];
  category: string | null;
  sector: string | null;
  country: string | null;
  region: string | null;
  instrument_type?: string;
  contract?: string;
  is_yield?: boolean;
  change_bp?: number | null;
  rank?: number | null;
};

export type AssetList = {
  asset_classes: string[];
  labels: string[];
  as_of: string;
  items: AssetRow[];
  groups: Record<string, number[]>;
  count: number;
};

export type CryptoGlobal = {
  source: "anbieter" | "berechnet" | null;
  status?: string;
  reason?: string;
  scope?: string;
  total_market_cap?: number;
  currency?: string | null;
  dominance?: { instrument_id?: number; ticker: string; name: string; share_pct: number }[];
  as_of?: string | null;
  [key: string]: unknown;
};

export type FxMatrix = { as_of: string; currencies: string[]; matrix: (number | null)[][]; pairs: AssetRow[]; note: string };

export type AnalysisSource = {
  kind: "quote" | "macro" | "news" | "calc" | string | null;
  provider: string | null;
  provider_name: string;
  label: string | null;
  as_of: string | null;
  url: string | null;
  attribution?: string | null;
};

export type AnalysisFact = {
  text: string;
  kind: string;
  derived?: boolean;
  sources?: AnalysisSource[];
  evidence_ids: number[];
  evidence: { id: number; kind: string; ref: string; source: string; as_of: string | null }[];
};

export type AnalysisSection = {
  key: "aktien" | "etf" | "zinsen" | "konjunktur" | "devisen" | "rohstoffe" | "krypto" | "nachrichten" | string;
  title: string;
  summary: string | null;
  facts: AnalysisFact[];
  hidden: number;
  hidden_reason: string | null;
  missing: string[];
};

export type MarketAnalysis = {
  status: "ok" | "keine_analyse" | "nicht_lizenziert";
  reason?: string;
  analysis: {
    id: number;
    as_of: string;
    thesis: string | null;
    facts: AnalysisFact[];
    sections?: AnalysisSection[];
    sources?: AnalysisSource[];
    hidden?: number;
    missing_data: string[];
    coverage: number | null;
    confidence: number | null;
    model_version: string | null;
    method: string | null;
    assumptions?: string[];
  } | null;
};
