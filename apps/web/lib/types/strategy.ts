/** Typen für Strategien, Backtests, Paper-Trading und Screener (F-STRATEGY; Backend: mi.strategy, mi.screener). */

export type Operand = { ind: string; params?: Record<string, number> } | { value: number };
export type Condition = { left: Operand; op: string; right: Operand };
export type ConditionBlock = { mode: "all" | "any"; conditions: Condition[] };

export type StrategyConfig = {
  universe: { membership: string | null; asset_class: string | null; instrument_ids: number[] | null; include_inactive: boolean };
  start: string | null;
  end: string | null;
  benchmark_instrument_id: number | null;
  rebalance: "daily" | "weekly" | "monthly";
  entry: ConditionBlock;
  exit: ConditionBlock;
  ranking: { by: "momentum"; lookback: number; top_n: number } | null;
  filters: { min_score: number | null; fundamental: { metric: string; op: string; value: number }[] };
  max_positions: number;
  initial_capital: number;
  base_currency: string;
  costs: { fee_bps: number; fee_fixed: number; slippage_bps: number; spread_bps: number };
  max_adv_pct: number;
  require_volume: boolean;
  risk_free_rate: number;
  grid: Record<string, number[]> | null;
};

export type IndicatorMeta = { key: string; label: string; params: { name: string; default: number; min: number; max: number }[] };

export type StrategyMeta = {
  indicators: IndicatorMeta[];
  ops: { key: string; label: string }[];
  rebalance: { key: string; label: string }[];
  memberships: string[];
  asset_classes: string[];
  fundamental_metrics: string[];
  defaults: StrategyConfig;
  sync_limit: number;
  execution: string;
  disclaimer: string;
};

export type Metrics = Partial<{
  start_value: number;
  end_value: number;
  total_return_pct: number;
  cagr_pct: number;
  volatility_pct: number;
  sharpe: number;
  sortino: number;
  max_drawdown_pct: number;
  calmar: number;
  best_day_pct: number;
  worst_day_pct: number;
  days: number;
  sharpe_daily: number;
  beta: number;
  alpha_pct: number;
  correlation: number;
  excess_return_pct: number;
  tracking_error_pct: number;
  information_ratio: number;
  executions: number;
  closed_trades: number;
  hit_rate_pct: number;
  avg_win: number;
  avg_loss: number;
  profit_factor: number;
  avg_holding_days: number;
  turnover_pct_pa: number;
  exposure_avg_pct: number;
  fees_total: number;
  open_positions_end: number;
}>;

export type SeriesPoint = { x: string; y: number | null };

export type Trade = {
  date: string;
  signal_date: string | null;
  instrument_id: number;
  ticker: string;
  side: "buy" | "sell";
  quantity: number;
  price: number;
  notional: number;
  fees: number;
  reason: string;
};

export type SlimMetrics = Pick<Metrics, "total_return_pct" | "cagr_pct" | "sharpe" | "max_drawdown_pct" | "volatility_pct" | "turnover_pct_pa" | "days"> & Record<string, number | null | undefined>;

export type ValidationResult = {
  warnings?: string[];
  sensitivity?: { params: string[]; rows: { params: Record<string, number>; metrics: SlimMetrics }[] };
  split?: {
    chosen_params: Record<string, number>;
    segments: Record<"train" | "validierung" | "test", { start: string; end: string; metrics: SlimMetrics }>;
  };
  walk_forward?: {
    folds: { fold: number; train: [string, string]; test: [string, string]; params: Record<string, number>; metrics: SlimMetrics }[];
    out_of_sample: SlimMetrics | null;
  };
  walk_forward_curve?: SeriesPoint[];
  multiple_testing?: {
    variants_in_run: number;
    prior_runs: number;
    n_trials: number;
    sr0_daily: number | null;
    dsr: number | null;
    psr: number | null;
    interpretation?: string;
  };
};

export type BacktestResult = {
  metrics: Metrics;
  baselines: { benchmark: Metrics | null; equal_weight: Metrics | null };
  warnings: string[];
  counters: Record<string, number>;
  period: { start: string | null; end: string | null; days: number };
  series?: { equity: SeriesPoint[]; benchmark: SeriesPoint[] | null; equal_weight: SeriesPoint[] | null; drawdown: SeriesPoint[] };
  trades?: Trade[];
  closed_trades?: { instrument_id: number; ticker: string; entry_date: string; exit_date: string; pnl: number; holding_days: number }[];
  open_positions?: { instrument_id: number; ticker: string; quantity: number; cost: number }[];
  excluded?: { instrument_id: number; ticker: string; reason: string }[];
  validation?: ValidationResult;
  indicator_lib?: string;
  digest?: string;
  reproduction?: { run_id: number; identical: boolean };
};

export type BacktestRun = {
  id: number;
  strategy_id: number | null;
  model_version_id: number | null;
  kind: "einzel" | "validierung";
  status: "queued" | "running" | "done" | "failed";
  created_at: string;
  finished_at: string | null;
  duration_ms: number | null;
  config_hash: string;
  data_fingerprint: string | null;
  engine_version: string;
  variants_tested: number;
  metrics: Metrics;
  warnings: string[];
  error: string | null;
  job_id: number | null;
  period: BacktestResult["period"] | null;
  comparison_key: string;
  config?: StrategyConfig;
  result?: BacktestResult;
  description?: StrategyDescription;
  disclaimer?: string;
};

export type BacktestAccepted = { job_id: number | null; run_id: number; status: "queued"; estimated_work: number };

export type StrategyDescription = {
  universe: string;
  entry: string[];
  entry_mode: string;
  exit: string[];
  exit_mode: string;
  ranking: string | null;
  rebalance: string;
  execution: string;
};

export type StrategyVersion = {
  id: number;
  version: string;
  n: number;
  status: "champion" | "challenger" | "retired";
  is_champion: boolean;
  created_at: string;
  note: string | null;
  config_hash: string;
  config: StrategyConfig;
  comparison: {
    decided_at?: string;
    note?: string | null;
    previous_champion_id?: number | null;
    candidate_run_id?: number;
    champion_run_id?: number | null;
    metrics_candidate?: Metrics;
    metrics_champion?: Metrics | null;
    diff?: Record<string, number | null>;
    rolled_back_at?: string;
    rollback_note?: string | null;
  };
};

export type Strategy = {
  id: number;
  name: string;
  description: string | null;
  archived: boolean;
  created_at: string;
  updated_at: string;
  latest_version_id: number | null;
  champion_version_id: number | null;
  summary: StrategyDescription;
  last_run: BacktestRun | null;
  runs_total: number;
  config?: StrategyConfig;
  versions?: StrategyVersion[];
  new_version_id?: number | null;
};

export type Paged<T> = { items: T[]; next_cursor: string | null; total: number | null };

// --------------------------------------------------------------- Paper-Trading
export type PaperOrder = {
  id: number;
  portfolio_id: number;
  instrument_id: number;
  ticker: string | null;
  name: string | null;
  side: "buy" | "sell";
  quantity: string;
  order_type: "market" | "limit";
  limit_price: string | null;
  status: "offen" | "wartend" | "ausgefuehrt" | "abgelehnt" | "storniert";
  reason: string | null;
  source: "manuell" | "ideen" | "strategie";
  idea_id: number | null;
  created_at: string;
  filled_at: string | null;
  fill_price: string | null;
  quote_price: string | null;
  fees: string | null;
};

export type PaperPosition = {
  instrument_id: number;
  ticker: string | null;
  name: string | null;
  quantity: string;
  cost_base: string;
  price: number | null;
  currency: string | null;
  value_base: string | null;
  pnl_base: string | null;
  freshness: { status: string; label: string } | null;
};

export type PaperConfig = {
  spread_bps: number;
  slippage_bps: number;
  fee_fixed: number;
  fee_bps: number;
  order_ttl_days: number;
  risk_fraction: number;
  max_positions: number;
  list_kinds: string[];
};

export type PaperAccountSummary = {
  id: number;
  name: string;
  base_currency: string;
  follow_ideas: boolean;
  cash: string;
  invested: string;
  equity: string;
  return_pct: number | null;
  valuation_complete: boolean;
  starting_cash: string;
  created_at: string;
};

export type PaperAccount = PaperAccountSummary & {
  config: PaperConfig;
  positions: PaperPosition[];
  orders: PaperOrder[];
  disclaimer: string;
};

// --------------------------------------------------------------- Screener
export type ScreenerField = {
  key: string;
  label: string;
  type: "number" | "text" | "enum";
  unit: string | null;
  source: "instrument" | "quote" | "score" | "technical" | "fundamental";
  description: string;
  ops: string[];
  options: string[];
};

export type ScreenerFilter = { field: string; op: string; value: number | string | (number | string)[] };

export type ScreenerDefinition = {
  universe: { membership: string | null; asset_class: string | null };
  filters: ScreenerFilter[];
  sort: { field: string; dir: "asc" | "desc" } | null;
  columns: string[];
};

export type ScreenerFieldsResponse = {
  fields: ScreenerField[];
  memberships: string[];
  asset_classes: string[];
  sectors: string[];
  default_columns: string[];
  examples: string[];
  notes: string[];
};

export type ScreenerParse = {
  query: string;
  source: "regelbasiert" | "ki";
  definition: ScreenerDefinition;
  description: string[];
  interpretation: { text: string; kind: string; label: string }[];
  unrecognized: string[];
  warnings: string[];
  problems: string[];
  valid: boolean;
  confirm_required: boolean;
  limit?: number | null;
  ai?: { used: boolean; reason?: string | null; model?: string };
};

export type ScreenerRow = {
  instrument_id: number;
  ticker: string;
  name: string;
  asset_class: string;
  currency: string | null;
  active: boolean;
  freshness: { status: string; label: string | null; provider: string | null };
  score_as_of: string | null;
  values: Record<string, number | string | string[] | null>;
  notes: Record<string, string>;
};

export type ScreenerRunResponse = Paged<ScreenerRow> & {
  definition: ScreenerDefinition;
  description: string[];
  columns: string[];
  sort: { field: string; dir: "asc" | "desc" };
  universe_size: number;
  matched: number;
  excluded_missing: Record<string, number>;
  excluded_by_filter: Record<string, number>;
  warnings: string[];
  as_of: string;
};

export type SavedScreen = {
  id: number;
  name: string;
  definition: ScreenerDefinition;
  nl_query: string | null;
  description: string[];
  created_at: string;
  updated_at: string;
};
