/** Typen der Portfolio-/Risiko-API (F-PORTFOLIO). Geldbeträge sind Dezimal-Strings ("1234.56"). */
import type { QuoteView } from "./core";

export type Money = string;
export type TxKind = "buy" | "sell" | "dividend" | "deposit" | "withdrawal" | "fee" | "interest" | "split" | "tax" | "fx";

export const TX_KIND_LABELS: Record<TxKind, string> = {
  buy: "Kauf",
  sell: "Verkauf",
  dividend: "Dividende",
  deposit: "Einzahlung",
  withdrawal: "Auszahlung",
  fee: "Gebühr",
  interest: "Zinsen",
  split: "Split",
  tax: "Steuer",
  fx: "Devisen",
};

export type TaxProfile = {
  joint?: boolean;
  church_tax_rate?: "0" | "0.08" | "0.09";
  allowance_used_elsewhere?: string | null;
  loss_carryforward_stocks?: string | null;
  loss_carryforward_general?: string | null;
  fund_types?: Record<string, FundType>;
};

export type FundType = "aktienfonds" | "mischfonds" | "immobilienfonds" | "immobilienfonds_ausland" | "sonstige";
export const FUND_TYPE_LABELS: Record<FundType, string> = {
  aktienfonds: "Aktienfonds (30 %)",
  mischfonds: "Mischfonds (15 %)",
  immobilienfonds: "Immobilienfonds (60 %)",
  immobilienfonds_ausland: "Immobilienfonds Ausland (80 %)",
  sonstige: "Sonstiger Fonds (0 %)",
};

export type PortfolioBase = {
  id: number;
  name: string;
  kind: "real" | "paper";
  base_currency: string;
  benchmark_instrument_id: number | null;
  note: string | null;
  created_at: string;
  tax_profile: TaxProfile;
};

export type PortfolioSummary = {
  value: Money;
  securities_value: Money;
  cash: Money;
  invested: Money;
  implicit_deposits: Money;
  cost_basis_open: Money;
  unrealized: Money;
  realized: Money;
  dividends: Money;
  interest: Money;
  fees: Money;
  taxes: Money;
  total_gain: Money;
  total_gain_pct: number | null;
  day_change: Money;
  day_change_pct: number | null;
  complete: boolean;
  positions: number;
  warnings: string[];
  as_of: string;
};

export type PortfolioListItem = PortfolioBase & {
  summary: Pick<
    PortfolioSummary,
    "value" | "cash" | "invested" | "total_gain" | "total_gain_pct" | "day_change" | "day_change_pct" | "complete" | "positions"
  >;
};

export type Lot = { quantity: string; cost_basis: Money; acquired_at: string; price: string; fx_rate: string };

export type Holding = {
  instrument_id: number;
  ticker: string | null;
  name: string | null;
  asset_class: string | null;
  sector: string | null;
  region: string | null;
  country: string | null;
  currency: string;
  quantity: string;
  price: string | null;
  fx_rate: string | null;
  market_value: Money | null;
  cost_basis: Money;
  avg_cost: string | null;
  unrealized: Money | null;
  unrealized_pct: number | null;
  realized: Money;
  dividends: Money;
  day_change: Money | null;
  first_buy: string | null;
  lots?: Lot[];
  quote?: QuoteView | null;
  warnings: string[];
  weight: number | null;
};

export type Insight = {
  code: "einzelposition" | "sektor" | "waehrung" | "korrelation" | string;
  severity: "hoch" | "mittel" | "niedrig" | string;
  title: string;
  message: string;
  value?: number | null;
  instrument_ids?: number[];
  wording?: string | null;
};

export type PortfolioDetail = PortfolioBase & {
  summary: PortfolioSummary;
  holdings: Holding[];
  insights: Insight[];
  benchmark: QuoteView | null;
};

export type Transaction = {
  id: number;
  portfolio_id: number;
  instrument_id: number | null;
  ticker: string | null;
  name: string | null;
  kind: TxKind;
  executed_at: string;
  quantity: string;
  price: string;
  amount: Money | null;
  fees: Money;
  taxes: Money;
  currency: string;
  fx_rate: string;
  split_ratio: string | null;
  note: string | null;
  source: "manuell" | "csv" | "paper" | "broker" | string;
  import_batch_id: number | null;
  created_at: string;
  warnings?: string[];
};

export type TxInput = {
  portfolio_id: number;
  kind: TxKind;
  executed_at: string;
  instrument_id?: number | null;
  quantity?: string | null;
  price?: string | null;
  amount?: string | null;
  fees?: string | null;
  taxes?: string | null;
  currency?: string | null;
  fx_rate?: string | null;
  split_ratio?: string | null;
  note?: string | null;
  allow_duplicate?: boolean;
};

export type PerfPoint = { date: string; value: number; invested: number; twr: number; flow: number };
export type Performance = {
  range: string;
  series: PerfPoint[];
  twr_total: number | null;
  twr_annualized: number | null;
  xirr: number | null;
  benchmark: {
    instrument_id: number;
    ticker?: string;
    name?: string;
    series: { date: string; return: number | null }[];
    note: string | null;
  } | null;
  benchmark_total: number | null;
  excess: number | null;
  warnings: string[];
  method: string;
};

export type AllocItem = { label: string; value: Money; pct: number | null };
export type Allocations = {
  total: Money;
  asset_class: AllocItem[];
  sector: AllocItem[];
  region: AllocItem[];
  currency: AllocItem[];
  positions: (AllocItem & { instrument_id: number })[];
  unvalued: string[];
  correlation: { labels: string[]; matrix: (number | null)[][]; observations: number; note?: string | null };
};

export type ImportRow = {
  line: number;
  date: string | null;
  kind: TxKind | null;
  instrument_id: number | null;
  ticker: string | null;
  isin: string | null;
  quantity: string;
  price: string;
  amount: Money | null;
  fees: Money;
  taxes: Money;
  currency: string;
  fx_rate: string;
  fx_source: string | null;
  split_ratio: string | null;
  note: string | null;
  errors: string[];
  duplicate: boolean;
};

export type ImportPreview = {
  batch_id: number;
  filename: string;
  encoding: string;
  delimiter: string;
  decimal: string | null;
  date_format: string | null;
  headers: string[];
  mapping: Record<string, string>;
  fields: { key: string; label: string }[];
  rows: ImportRow[];
  counts: { total: number; valid: number; invalid: number; duplicates: number };
  errors: string[];
  already_imported: { batch_id: number; created_at: string } | null;
};

export type ImportBatch = {
  id: number;
  created_at: string;
  filename: string;
  status: "vorschau" | "importiert" | "zurueckgerollt";
  rows_total: number;
  rows_imported: number;
  rows_duplicate: number;
};

export type TaxAmounts = { kapest: Money; soli: Money; kirchensteuer: Money; total: Money };
export type TaxRealization = {
  instrument_id: number;
  ticker: string | null;
  date: string;
  acquired_at: string;
  quantity: string;
  proceeds: Money;
  cost: Money;
  gain: Money;
  category: "aktie" | "fonds" | "sonstige" | "krypto" | string;
  taxable?: Money;
  teilfreistellung?: string;
  fund_type?: string;
  vorabpauschale_abzug?: Money;
};
export type TaxEstimate = {
  year: number;
  empty?: boolean;
  reason?: string;
  stock_gains?: Money;
  stock_losses?: Money;
  general_positive?: Money;
  general_negative?: Money;
  dividends_taxable?: Money;
  interest?: Money;
  vorabpauschale?: Money;
  carry_in?: { aktien: Money; allgemein: Money };
  carry_out?: { aktien: Money; allgemein: Money };
  income_after_netting?: Money;
  allowance?: Money;
  allowance_used?: Money;
  taxable?: Money;
  tax?: TaxAmounts;
  withheld_recorded?: Money;
  difference?: Money;
  realizations?: TaxRealization[];
  vorabpauschale_detail?: {
    instrument_id: number;
    ticker: string;
    year: number;
    vorabpauschale: Money;
    teilfreistellung: string;
    taxable: Money;
    complete: boolean;
  }[];
  crypto?: (TaxRealization & { held_days: number; steuerfrei_nach_haltefrist: boolean })[];
  rules?: Record<string, string | boolean | null>;
  warnings: string[];
  assumptions: string[];
  disclaimer: string;
  history?: { year: number; taxable: Money; tax_total: Money; carry_out: { aktien: Money; allgemein: Money } }[];
  tax_profile?: TaxProfile;
};

export type TaxRule = {
  id: number;
  key: string;
  valid_from: string;
  valid_to: string | null;
  value: string;
  source: string | null;
  note: string | null;
  updated_at: string | null;
};

export type JournalEntry = {
  id: number;
  portfolio_id: number | null;
  transaction_id: number | null;
  instrument_id: number | null;
  ticker: string | null;
  name: string | null;
  created_at: string;
  kind: "kauf" | "verkauf" | "notiz" | "review";
  thesis: string | null;
  reason: string | null;
  outcome: string | null;
  analysis_snapshot: {
    quote?: Partial<QuoteView> | null;
    score?: Record<string, unknown> | null;
    technical?: Record<string, unknown> | null;
    captured_at?: string;
  };
};

export type VarBlock = {
  alpha: number;
  historical_var: number | null;
  historical_cvar: number | null;
  parametric_var: number | null;
  parametric_cvar: number | null;
  observations: number;
};

export type ReturnsStats = {
  observations: number;
  volatility: number | null;
  mean_return: number | null;
  cagr: number | null;
  sharpe: number | null;
  sortino: number | null;
  max_drawdown: number | null;
  skew?: number | null;
  kurtosis?: number | null;
  var_95: VarBlock;
  var_99: VarBlock;
  beta?: number;
  correlation?: number;
};

export type HistoricalEvent = {
  key: string;
  label: string;
  start: string;
  end: string;
  available: boolean;
  coverage: number;
  return: number | null;
  pnl_if_repeated: number | null;
  note: string | null;
  positions: { ticker: string | null; return: number | null }[];
};

export type PortfolioRisk =
  | { available: false; reason: string; warnings: string[]; historical_events?: HistoricalEvent[] }
  | {
      available: true;
      as_of: string;
      value: number;
      securities_value: number;
      cash: number;
      base_currency: string;
      stats: ReturnsStats | null;
      var_amounts: {
        var_95_1d: number;
        cvar_95_1d: number;
        var_99_1d: number;
        param_var_95_1d: number;
        var_95_10d: number;
      } | null;
      concentration: { hhi: number | null; effective_positions: number | null; largest: string | null; largest_pct: number | null };
      risk_contributions: { instrument_id: number; ticker: string; weight: number; risk_contribution: number }[];
      liquidity: { participation: number; positions: { instrument_id: number; ticker: string; value: number; days_to_liquidate: number | null }[] };
      fx_exposure: { currency: string; value: number; pct: number | null; foreign: boolean }[];
      warnings: string[];
      method: string;
      historical_events: HistoricalEvent[];
    };

export type Scenario = {
  key: string;
  label: string;
  description: string | null;
  asset_class: Record<string, number>;
  sector: Record<string, number>;
  currency: Record<string, number>;
  param: string | null;
};

export type StressResult = {
  scenarios: {
    key: string;
    label: string;
    description: string | null;
    pnl: number;
    pnl_pct: number | null;
    portfolio_value: number;
    positions: { label: string; instrument_id: number; value: number; shock: number; pnl: number }[];
    sector_param: string | null;
  }[];
  unvalued: string[];
  note: string;
  sectors: string[];
};

export type MonteCarloResult = {
  paths: number;
  horizon_days: number;
  seed: number;
  method: string;
  rebalancing: string;
  initial_value: number;
  invested: number;
  quantiles: { p5: number; p25: number; p50: number; p75: number; p95: number };
  mean: number;
  loss_probability: number;
  fan: { day: number; p5: number; p25: number; p50: number; p75: number; p95: number }[];
  final_sample: number[];
  histogram: { counts: number[]; edges: number[] };
  limits: string[];
  assumptions?: string;
  excluded?: string[];
  cash_excluded?: number;
  history_days?: number;
  history_from?: string;
  history_to?: string;
};

export type InstrumentPositionResponse = {
  instrument_id: number;
  items: { portfolio: PortfolioBase; holding: Holding | null; realized: Money; dividends: Money; transactions: number }[];
};
