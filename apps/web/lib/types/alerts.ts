/** Typen des Bereichs Alerts/Watchlists (F-ALERTS). */
import type { QuoteView } from "./core";

export type AlertCategory = "markt" | "daten" | "system";
export type AlertPriority = "niedrig" | "normal" | "hoch" | "kritisch";
export type DeliveryStatus = "offen" | "gesendet" | "fehler" | "unterdrueckt";
export type Channel = "intern" | "email" | "push";
export type RuleKind =
  | "price_cross"
  | "pct_move"
  | "volume_spike"
  | "news"
  | "score_change"
  | "technical_signal"
  | "earnings_reminder"
  | "data_quality";
export type Direction = "above" | "below" | "both";

export type DeliveryView = {
  id: number;
  channel: Channel;
  status: DeliveryStatus;
  attempts: number;
  last_error: string | null;
  sent_at: string | null;
  next_attempt_at: string | null;
};

export type AlertSource = {
  label: string;
  url?: string | null;
  as_of?: string | null;
  kind?: string | null;
  credibility?: number | null;
  credibility_label?: string | null;
  media_type?: string | null;
};

export type ObservationTrace = {
  value?: number | null;
  change_pct?: number | null;
  condition?: boolean;
  situation?: string | null;
  data_time?: string | null;
  provider?: string | null;
  license?: string | null;
  freshness?: string | null;
  issue?: string | null;
  details?: Record<string, unknown> & { sources?: AlertSource[] };
};

export type AlertView = {
  id: number;
  category: AlertCategory;
  kind: string;
  priority: AlertPriority;
  title: string;
  message: string;
  created_at: string;
  read_at: string | null;
  rule_id: number | null;
  instrument_id: number | null;
  ticker: string | null;
  name: string | null;
  deliveries: DeliveryView[];
  data_time: string | null;
  freshness: string | null;
};

export type RuleState = {
  armed: boolean;
  last_eval_at: string | null;
  last_value: number | null;
  data_issue: string | null;
  fired: number;
  suppressed: number;
  last_fired_at: string | null;
  note: string | null;
  last_error: string | null;
};

export type RuleView = {
  id: number;
  kind: RuleKind;
  kind_label: string;
  instrument_id: number | null;
  ticker: string | null;
  name: string | null;
  currency: string | null;
  threshold: number | null;
  direction: Direction | null;
  window_minutes: number | null;
  hysteresis: number | null;
  cooldown_minutes: number;
  priority: AlertPriority;
  channels: Channel[];
  params: Record<string, unknown> & { managed_by?: string; role?: string; fire_if_already_met?: boolean; kinds?: string[] };
  active: boolean;
  note: string | null;
  created_at: string | null;
  last_triggered_at: string | null;
  managed_by: string | null;
  state: RuleState;
};

export type RuleObservation = {
  ok: boolean;
  value: number | null;
  condition: boolean;
  issue: string | null;
  freshness: string | null;
  data_time: string | null;
  hint: string | null;
};

export type AlertDetail = AlertView & {
  dedupe_key: string;
  data: {
    rule?: Partial<RuleView>;
    observation?: ObservationTrace;
    evaluated_at?: string;
    test?: boolean;
    [key: string]: unknown;
  };
  rule: RuleView | null;
  rule_deleted: boolean;
};

export type RuleKindMeta = {
  label: string;
  threshold_label: string | null;
  unit: "price" | "pct" | "ratio" | "points" | "days" | null;
  default_threshold: number | null;
  directions: Direction[];
  window: boolean;
  hysteresis: boolean;
  category: AlertCategory;
  mode: "threshold" | "event";
};

export type RulesMeta = { kinds: Record<RuleKind, RuleKindMeta>; priorities: AlertPriority[]; channels: Channel[] };

export type DeliverySettings = {
  email: {
    enabled: boolean;
    to: string | null;
    min_priority: AlertPriority;
    smtp_host: string | null;
    smtp_port: number | null;
    smtp_user: string | null;
    smtp_from: string | null;
    smtp_starttls: boolean | null;
  };
  push: { enabled: boolean; min_priority: AlertPriority };
  quiet_hours: { enabled: boolean; start: string; end: string; timezone: string; allow_critical: boolean };
  retry: { max_attempts: number; base_seconds: number; max_seconds: number };
  default_channels: Channel[];
};

export type EarlyWarningSettings = {
  enabled: boolean;
  index_drop_pct: number;
  volatility_level: number;
  volatility_jump_pct: number;
  breadth_decline_pct: number;
  breadth_min_count: number;
  yield_jump_bp: number;
  position_move_pct: number;
  stale_check: boolean;
  dead_jobs: boolean;
};

export type ChannelState = { enabled: boolean; ready: boolean; reason: string | null };

export type AlertSettings = {
  delivery: DeliverySettings;
  early_warning: EarlyWarningSettings;
  channels: {
    intern: ChannelState;
    email: ChannelState & { password_set: boolean; to: string | null; min_priority: AlertPriority };
    push: ChannelState & { subscriptions: number; min_priority: AlertPriority };
  };
  smtp: { host: string | null; port: number; user: string | null; from: string | null; starttls: boolean };
  quiet_now: boolean;
  vapid_public_key: string | null;
};

export type WatchlistOptions = {
  notify_target: boolean;
  notify_news: boolean;
  news_min_relevance: number;
  notify_score: boolean;
  score_points: number;
  notify_signals: boolean;
  earnings_reminder_days: number | null;
  auto_analysis: boolean;
  priority: AlertPriority;
  channels: Channel[];
};

export type WatchlistSummary = {
  id: number;
  name: string;
  position: number;
  created_at: string | null;
  description: string | null;
  item_count: number;
  options: WatchlistOptions;
};

export type WatchlistItemView = {
  id: number;
  instrument_id: number;
  note: string | null;
  target_price: number | null;
  added_price: number | null;
  added_at: string | null;
  since_added_pct: number | null;
  to_target_pct: number | null;
  quote: QuoteView | null;
  next_earnings: { date: string; title?: string | null; time_known?: boolean; starts_at?: string | null } | null;
  score: { total: number | null; rating?: string | null; as_of?: string | null; coverage?: number | null } | null;
  rules: RuleView[];
};

export type WatchlistDetail = Omit<WatchlistSummary, "item_count"> & { items: WatchlistItemView[] };

export type ContainingItem = { watchlist_id: number; name: string; item_id: number; target_price: number | null; note: string | null };
