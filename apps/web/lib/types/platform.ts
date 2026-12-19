/** Typen des Plattform-Bereichs (F-PLATFORM): Anmeldung, Einstellungen, Admin. */

export type LoginResponse = {
  authenticated: boolean;
  mfa_required: boolean;
  csrf_token?: string | null;
  recovery_codes_remaining?: number;
};

export type TotpStatus = {
  enabled: boolean;
  required: boolean;
  recovery_codes_remaining: number;
  recovery_generated_at: string | null;
  pending_setup: boolean;
};

export type TotpSetup = { otpauth_uri: string; qr_data_uri: string; secret: string; issuer: string };

export type PasswordPolicy = { min_length: number; rules: string[] };

export type SessionRow = {
  id: number;
  current: boolean;
  created_at: string | null;
  last_seen_at: string | null;
  expires_at: string | null;
  idle_expires_at: string | null;
  ip: string | null;
  user_agent: string | null;
  mfa_passed: boolean;
};

export type Profile = {
  id: number;
  username: string;
  email: string | null;
  role: string;
  totp_enabled: boolean;
  created_at: string | null;
  last_login_at: string | null;
  password_changed_at: string | null;
  email_verified?: boolean;
  email_verified_at?: string | null;
  terms_version?: string | null;
  privacy_version?: string | null;
  consented_at?: string | null;
};

export type SecretStatus = { name: string; set: boolean; origin: "oberflaeche" | "umgebung" | null; hint: string | null };

export type SettingResponse<T> = { key: string; value: T; default?: T; read_only?: boolean };

export type LegalInfo = {
  operator_name: string;
  address: string;
  email: string;
  phone: string;
  responsible: string;
  note: string;
};

export type BudgetStatus = {
  state: "ok" | "soft" | "hard";
  spent_usd: number;
  soft_usd: number;
  hard_usd: number;
  month: string;
  breakdown: Record<string, number>;
  limits: Record<string, number>;
};

export type BudgetSettings = {
  monthly_soft_usd: number;
  monthly_hard_usd: number;
  categories: Record<string, number>;
  fixed_costs?: { hosting_usd?: number; speicher_usd?: number };
};

export type LlmSettings = {
  enabled: boolean;
  model: string;
  effort_analysis: string;
  effort_assistant: string;
  daily_budget_usd: number;
  classify_news: boolean;
  narratives: boolean;
};

export type YoutubeChannel = { channel_id: string; name: string; note: string };
export type PodcastFeed = { name: string; url: string; lang: string };

export type SocialSources = {
  enabled?: boolean;
  youtube_channels: YoutubeChannel[];
  youtube_queries: string[];
  podcast_feeds: PodcastFeed[];
  reddit_subreddits: string[];
  reddit_enabled?: boolean;
};

export type CredibilitySettings = {
  overrides: Record<string, number | { score: number; note: string }>;
  min_score_for_signals: number;
  min_score_for_feed: number;
};

export type AdminSource = {
  provider: string;
  enabled: boolean;
  state: "bereit" | "deaktiviert" | "nicht_konfiguriert" | "fehler" | string;
  key_name: string | null;
  key_set: boolean;
  key_required: boolean;
  unofficial: boolean;
  today: { calls: number; errors: number; rate_limited: number; cost_usd: number; last_error: string | null };
  month: { calls_month: number; errors_month: number; rate_limited_month: number; cost_month_usd: number; last_call_at: string | null } | null;
};

export type DataAgeRow = {
  asset_class: string;
  instruments: number;
  with_quote: number;
  status: Record<string, number>;
  age_seconds: { min: number; median: number; max: number } | null;
};

export type BackupStatus = {
  status: string;
  message?: string;
  finished_at?: string;
  started_at?: string;
  file?: string;
  size_bytes?: number;
  encrypted?: boolean;
  duration_s?: number;
  restore_test_at?: string;
  restore_test_ok?: boolean;
  retention_days?: number;
  error?: string;
};

export type ModelVersionRow = { id: number; kind: string; version: string; status: string; created_at: string | null; note: string | null };

export type AdminOverview = {
  generated_at: string;
  app: { version: string; env: string; demo_mode: boolean; require_2fa: boolean; broker_orders: boolean; worker_in_api: boolean };
  sources: AdminSource[];
  budget: BudgetStatus;
  jobs: {
    counts: Record<string, number>;
    queue_lag_seconds: number;
    last_finished_at: string | null;
    last_heartbeat_at: string | null;
    failed_24h: number;
    dead_letter: number;
  };
  backup: BackupStatus;
  errors_24h: number;
  quarantine_open: number;
  data_age: DataAgeRow[];
  analysis_quality: {
    window_days: number;
    by_status: Record<string, number>;
    by_component: { component: string; count: number; blocked: number; cost_usd: number; avg_latency_ms: number | null }[];
    recent_blocked: { id: number; component: string; instrument_id: number | null; as_of: string | null; reason: string; model_version: string | null }[];
  };
  alerts: {
    "24h": { category: string; priority: string; count: number }[];
    "7d": { category: string; priority: string; count: number }[];
    deliveries: { channel: string; status: string; count: number }[];
    unread: number;
  };
  models: ModelVersionRow[];
  intervals: Record<string, number>;
};

export type DbStats = {
  dialect: string;
  size_bytes: number | null;
  tables: { table: string; rows: number }[];
  missing_tables: string[];
  timescale: boolean;
};

export type ErrorLogRow = { id: number; ts: string; source: string; level: string; message: string; detail: string | null };
export type AuditRow = { id: number; ts: string; user_id: number | null; action: string; target: string | null; ip: string | null; details: unknown };
