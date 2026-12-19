/** Typen des Bereichs Wirtschaft/Kalender/Berichte (F-MACRO). Spiegeln die Antworten von /v1/macro, /v1/calendar, /v1/reports. */
import type { Freshness, QuoteView } from "./core";

export type SeriesStatus = "ok" | "keine_daten" | "fehler" | "nicht_verfuegbar";

export type MacroSeriesSummary = {
  series_id: string;
  provider: string;
  key: string;
  name: string;
  unit: string;
  display_unit: string | null;
  frequency: "d" | "w" | "m" | "q";
  region: string;
  category: string;
  transform: "level" | "yoy" | "diff";
  license: string;
  note: string | null;
  available: boolean;
  tags: string[];
  status: SeriesStatus;
  latest: { ref_date: string; value: number; vintage: string; first_seen: string | null; released_at: string | null } | null;
  previous: { ref_date: string; value: number } | null;
  change: number | null;
  revisions: number;
  last_revised_latest?: boolean;
  last_error?: string | null;
  freshness: Freshness;
};

export type MacroSeriesDetail = MacroSeriesSummary & {
  as_of: string | null;
  points: { ref_date: string; value: number; vintage: string }[];
  raw_points: { ref_date: string; value: number }[];
  revision_history: { ref_date: string; vintages: { vintage: string; value: number }[] }[];
};

export type CurvePoint = { tenor_months: number; label: string; series_id: string; value: number; date: string };

export type YieldCurve = {
  region: string;
  label: string;
  curves: Record<"aktuell" | "vor_1_monat" | "vor_1_jahr", CurvePoint[]>;
  as_of: Record<string, string | null>;
  spread_10y_2y: number | null;
  inverted: boolean;
  status: string;
};

export type RegimeDriver = { name: string; value: number | null; unit: string | null; effect: string; text: string; source: string | null };

export type Regime = {
  regime: string | null;
  status?: string;
  label?: string;
  probabilities: Record<string, number> | null;
  overlays?: Record<string, number | null>;
  uncertainty?: number;
  uncertainty_label?: string;
  coverage?: number;
  drivers?: RegimeDriver[];
  labels?: Record<string, string>;
  model_version?: string;
  note?: string;
  reason?: string | null;
  as_of?: string;
};

export type SentimentComponent = {
  score: number | null;
  value: number | null;
  unit: string;
  text: string;
  source: string | null;
  status: "ok" | "keine_daten" | "nicht_verfuegbar";
  label: string;
};

export type Sentiment = {
  status?: string;
  reason?: string;
  index: {
    value: number | null;
    label: string | null;
    label_text: string;
    coverage: number;
    components: Record<string, SentimentComponent>;
    model_version: string;
    note: string;
  } | null;
  breadth?: { members?: number; pct_above_sma50?: number; pct_above_sma200?: number; advancers?: number; decliners?: number } | null;
  volatility?: { vix: number | null; vix_source: string | null; realized_vol_20d: number | null } | null;
  risk_appetite?: {
    spread_1m: number | null;
    state: string | null;
    state_text: string;
    rotation: { ticker: string; group: string; ret_1m: number; rel_1m: number | null }[];
    status: string;
  } | null;
  history?: { date: string; value: number; label: string | null }[];
  as_of?: string;
};

export type MacroDashboard = {
  groups: { category: string; label: string; series: MacroSeriesSummary[] }[];
  curves: { US: YieldCurve; EA: YieldCurve };
  regime: Regime;
  sentiment: Sentiment;
  markets: { asset_class: string; label: string; quotes: QuoteView[] }[];
  status_counts: Record<string, number>;
  as_of: string;
};

export type InsiderView = {
  id: number;
  instrument_id: number | null;
  symbol: string | null;
  insider_name: string;
  role: string | null;
  transaction_date: string | null;
  filed_at: string | null;
  code: string | null;
  code_label: string | null;
  shares: number | null;
  price: number | null;
  value: number | null;
  currency: string | null;
  provider: string;
};

export type FilerOverview = {
  filer_cik: string;
  filer_name: string | null;
  report_period?: string;
  previous_period?: string | null;
  filed_at?: string | null;
  total_value_usd?: number;
  positions?: number;
  top?: { issuer: string; instrument_id: number | null; shares: number; value_usd: number; weight: number | null; change_shares: number | null; status: string | null }[];
  status?: string;
  provider?: string;
};

export type Institutional = {
  disclaimer_13f: string;
  unavailable: { key: string; label: string; reason: string }[];
  holders?: { filer_cik: string; filer_name: string; report_period: string; filed_at: string | null; shares: number; change_shares: number | null; value_usd: number }[];
  insiders?: InsiderView[];
  insider_summary?: { buy_value: number; sell_value: number; net_value: number; count: number; window_days: number; note: string };
  filers: FilerOverview[];
  recent_insiders: InsiderView[];
  counts: { holdings: number; insiders: number };
  as_of: string;
};

export type CalendarEvent = {
  id: number;
  uid: string;
  kind: string;
  kind_label: string;
  title: string;
  date: string;
  time_known: boolean;
  starts_at: string | null;
  local_date: string;
  local_time: string | null;
  display_timezone: string;
  source_timezone: string | null;
  session: string | null;
  instrument_id: number | null;
  instrument?: { id: number; ticker: string; name: string } | null;
  country: string | null;
  consensus: number | null;
  actual: number | null;
  previous: number | null;
  unit: string | null;
  surprise: number | null;
  relevance: number;
  relevance_reason: string | null;
  provider: string;
  received_at: string | null;
  late: boolean;
  late_reason: string | null;
  pending: boolean;
  source_url: string | null;
};

export type CalendarResponse = { items: CalendarEvent[]; from: string; to: string; timezone: string; kinds: Record<string, string> };

export type ReportColumn = { key: string; label: string; format: "text" | "number" | "pct" | "date" | "datetime" | "badge" };

export type ReportSection = {
  key: string;
  title: string;
  status: "ok" | "keine_daten" | "nicht_verfuegbar" | "fehler";
  text: string | null;
  facts: { label: string; value: unknown; unit: string | null; hint: string | null }[];
  columns: ReportColumn[];
  rows: Record<string, unknown>[];
  note: string | null;
  source_ids: string[];
};

export type ReportSource = {
  id: string;
  kind?: string;
  label?: string;
  url?: string;
  provider?: string;
  as_of?: string;
  published_at?: string;
  credibility_score?: number;
  credibility_label?: string;
  media_type?: string;
  info?: string;
};

export type ReportSummary = {
  id: number;
  kind: string;
  kind_label: string;
  title: string;
  idem_key: string;
  period_start: string;
  period_end: string;
  created_at: string;
  as_of: string;
  summary: string | null;
  model_version: string;
  has_narrative: boolean;
  source_count: number;
};

export type Report = ReportSummary & {
  sections: ReportSection[];
  sources: ReportSource[];
  narrative: string | null;
  narrative_meta: { status?: string; label?: string; reason?: string; model?: string };
  data: Record<string, unknown>;
  show_sources: boolean;
};

export type ReportList = { items: ReportSummary[]; next_cursor: string | null; total: number | null; kinds: Record<string, string> };
