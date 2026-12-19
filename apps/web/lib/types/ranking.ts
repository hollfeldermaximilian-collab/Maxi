/** Typen des Bereichs Ranking, Ideen und Erfolgsbilanz (F-RANKING, API /v1/rankings, /v1/scores, /v1/ideas, /v1/predictions). */
import type { Freshness, QuoteView } from "./core";

export type Rating = "sehr_positiv" | "positiv" | "neutral" | "negativ" | "sehr_negativ";
export type ListKind =
  | "top10"
  | "tag"
  | "woche"
  | "langfrist"
  | "value"
  | "growth"
  | "dividende"
  | "qualitaet"
  | "turnaround"
  | "defensiv"
  | "etf"
  | "spekulativ"
  | "verschlechterung";
export type Horizon = "1d" | "1w" | "1m" | "3m" | "6m" | "1y" | "5y";
export type IdeaStatus = "aktiv" | "in_pruefung" | "zurueckgezogen" | "abgelaufen";
export type PredictionStatus = "offen" | "treffer" | "fehler" | "neutral";

export const HORIZON_LABELS: Record<Horizon, string> = {
  "1d": "1 Tag",
  "1w": "1 Woche",
  "1m": "1 Monat",
  "3m": "3 Monate",
  "6m": "6 Monate",
  "1y": "1 Jahr",
  "5y": "5 Jahre",
};

export const IDEA_STATUS_LABELS: Record<IdeaStatus, string> = {
  aktiv: "aktiv",
  in_pruefung: "in Prüfung",
  zurueckgezogen: "zurückgezogen",
  abgelaufen: "abgelaufen",
};

export const PREDICTION_STATUS_LABELS: Record<PredictionStatus, string> = {
  offen: "offen",
  treffer: "Treffer",
  fehler: "Fehlschlag",
  neutral: "neutral",
};

export type FactorMetric = { name: string; value: number | string | null; unit?: string | null; source?: string | null; as_of?: string | null };

export type FactorComponent = {
  label: string;
  score: number | null;
  weight: number;
  available: boolean;
  reason: string;
  metrics: FactorMetric[];
  confidence: number | null;
  as_of: string | null;
  contribution: number | null;
};

export type ScoreView = {
  id: number;
  instrument_id: number;
  as_of: string;
  total: number | null;
  rating: Rating | null;
  rating_label: string | null;
  coverage: number;
  eligible: boolean;
  ineligible_reasons: string[];
  risk: number | null;
  risk_basis: string | null;
  confidence: number | null;
  data_quality: number | null;
  data_quality_notes: string[];
  score_version: string;
  components: Record<string, FactorComponent>;
  factor_labels: Record<string, string>;
  metrics: Record<string, unknown>;
  missing: string[];
  provider_errors: Record<string, string>;
  quote: { price: number | null; freshness: Freshness } | null;
  disclaimer: string;
};

export type ScoreResponse = {
  instrument_id: number;
  ticker: string;
  name: string;
  score: ScoreView | null;
  history: { as_of: string; total: number | null; coverage: number | null; score_version: string | null; rating: Rating | null }[];
  scorable: boolean;
  disclaimer: string;
  note: string | null;
};

export type RankingEntry = {
  rank: number;
  prev_rank: number | null;
  instrument_id: number;
  ticker: string | null;
  name: string | null;
  asset_class: string | null;
  sector: string | null;
  rank_score: number;
  reasons: string[];
  idea_id: number | null;
  score: { total: number | null; rating: Rating | null; coverage: number; risk: number | null; confidence: number | null } | null;
  quote: QuoteView | null;
};

export type MarketContext = {
  weak_market?: boolean;
  weak_reasons?: string[];
  stale_share?: number;
  candidates?: number;
  eligible?: number;
  technical_breadth?: number | null;
  regime?: { regime: string; probabilities?: Record<string, number>; uncertainty?: number | null } | null;
  rule?: string;
  threshold?: number;
  notes?: string[];
  excluded?: Record<string, number>;
  dropped?: number[];
  score_version?: string;
};

export type RankingView = {
  id: number | null;
  kind: ListKind;
  label: string;
  description: string | null;
  horizon: Horizon | null;
  as_of: string | null;
  model_version: string | null;
  locked: boolean;
  lock_reason: string | null;
  market_context: MarketContext;
  entries: RankingEntry[];
  disclaimer: string;
  note?: string;
  last_valid?: { id: number; as_of: string } | null;
};

export type RankingSummaryItem = {
  kind: ListKind;
  label: string;
  description: string;
  horizon: Horizon;
  ranking_id: number | null;
  as_of: string | null;
  entries: number;
  locked: boolean;
  lock_reason: string | null;
  model_version: string | null;
};

export type RankingSummary = {
  items: RankingSummaryItem[];
  disclaimer: string;
  rules: Record<string, { label: string; description: string; horizon: Horizon }>;
};

export type Range = { low: number | null; high: number | null; basis?: string[] };

export type Scenario = {
  name: "bull" | "base" | "bear";
  label: string;
  assumptions: string[];
  return_low: number;
  return_high: number;
  price_low: number | null;
  price_high: number | null;
};

export type IdeaSource = {
  label: string;
  url?: string | null;
  as_of?: string | null;
  kind?: string | null;
  credibility?: number | null;
  credibility_label?: string | null;
  media_type?: string | null;
};

export type Probability = {
  status: "kalibriert" | "nicht_kalibriert" | string;
  probability?: number | null;
  ci95?: [number, number] | null;
  n?: number;
  min_samples?: number;
  hint?: string;
};

export type CalculatorResult = {
  shares: number;
  shares_before_costs: number;
  limiting_factor: "kapital" | "risiko";
  risk_budget: string;
  position_value: string;
  position_value_base: string;
  position_share_of_capital: string;
  loss_at_stop: string;
  loss_at_stop_after_costs: string;
  fees_total: string;
  slippage_total: string;
  leverage: string;
  fx_rate: string;
  notes: string[];
  target_gain: string | null;
  target_gain_after_costs: string | null;
  crv: string | null;
  crv_after_costs: string | null;
  disclaimer?: string;
};

export type IdeaData = {
  instrument: { id: number; ticker: string; name: string; currency: string | null; asset_class: string; sector: string | null };
  as_of: string;
  price: number;
  price_time: string | null;
  freshness: Freshness;
  thesis: string;
  thesis_basis: string;
  entry_zone: Range;
  entry_status: string | null;
  target_range: Range;
  stop_range: Range;
  horizon: Horizon;
  horizon_label: string;
  expires_at: string | null;
  crv: number;
  crv_worst_case: number;
  crv_note: string;
  risk: number | null;
  risk_class: string;
  drivers_pos: string[];
  drivers_neg: string[];
  sources: IdeaSource[];
  evidence_ids: number[];
  invalidation: string[];
  scenarios: Scenario[];
  probability: Probability | null;
  volatility: { daily: number; horizon: number; atr14: number };
  score: { id: number; total: number | null; rating: Rating | null; coverage: number; confidence: number | null; data_quality: number | null; score_version: string };
  list_kind: ListKind;
  list_label: string;
  ranking: { id: number | null; rank: number | null };
  reference_position: CalculatorResult;
  risk_check: { performed: boolean; issues: { severity?: string; message?: string }[] };
  disclaimer: string;
};

export type Idea = {
  id: number;
  instrument_id: number;
  list_kind: ListKind;
  list_label: string;
  horizon: Horizon;
  horizon_label: string;
  status: IdeaStatus;
  status_reason: string | null;
  created_at: string;
  updated_at: string;
  current_version: number;
  current: (IdeaData & { version: number; created_at: string }) | null;
};

export type Prediction = {
  id: number;
  source: string;
  ref_id: number | null;
  instrument_id: number;
  ticker: string | null;
  name: string | null;
  created_at: string;
  horizon: Horizon | string;
  due_at: string;
  start_price: number;
  expectation: Record<string, unknown>;
  benchmark_instrument_id: number | null;
  model_version: string | null;
  status: PredictionStatus;
  evaluated_at: string | null;
  outcome: {
    return_pct?: number;
    benchmark_return_pct?: number | null;
    excess_pct?: number | null;
    hit?: "ziel" | "stop" | null;
    hit_date?: string | null;
    evaluable?: boolean;
    reason?: string;
    notes?: string[];
  };
};

export type IdeaDetail = Idea & {
  versions: { version: number; created_at: string; price: number; data: IdeaData }[];
  status_events: { ts: string; from: IdeaStatus | null; to: IdeaStatus; reason: string | null; actor: string }[];
  predictions: Prediction[];
  calibration: Probability;
  disclaimer: string;
};

export type RadarPoint = {
  idea_id: number;
  instrument_id: number;
  ticker: string | null;
  name: string | null;
  list_kind: ListKind;
  horizon: Horizon;
  status: IdeaStatus;
  x: number;
  y: number;
  size: number | null;
  confidence: number | null;
  crv: number | null;
  score: number | null;
};

export type RadarResponse = { items: RadarPoint[]; skipped: number; axes: { x: string; y: string; size: string }; disclaimer: string };

export type StatsGroup = {
  source: string;
  group: string;
  label: string;
  n: number;
  offen: number;
  treffer: number;
  fehler: number;
  neutral: number;
  hit_rate: number | null;
  hit_rate_ci95: [number, number] | null;
  avg_return_pct: number | null;
  median_return_pct: number | null;
  avg_excess_pct: number | null;
  evaluated: number;
};

export type PredictionStats = {
  items: StatsGroup[];
  reliability: { bucket: string; n: number; hit_rate: number | null }[];
  recent_failures: Prediction[];
  totals: { n: number; offen: number; treffer: number; fehler: number; neutral: number; hit_rate: number | null };
  method: string;
  sources: string[];
  calibration: Probability[] | null;
};

export type WeightsResponse = {
  weights: Record<string, number>;
  min_coverage: number;
  factors: { key: string; label: string }[];
  version: string | null;
  version_in_sync: boolean;
  params: Record<string, unknown>;
  lock_on_critical_staleness: boolean;
  note: string;
};

export type ScoreVersion = {
  id: number;
  version: string;
  status: string;
  params: { weights: Record<string, number>; min_coverage: number; [k: string]: unknown };
  created_at: string;
  note: string | null;
  comparison: { previous_version: string | null; changes: { param: string; old: unknown; new: unknown }[] } | null;
};

export const SOURCE_LABELS: Record<string, string> = {
  idea: "Ideen",
  ranking: "Ranglisten",
  quelle: "Quellen (Kursaussagen)",
  forecast: "KI-Prognosen",
  score: "Scores",
};
