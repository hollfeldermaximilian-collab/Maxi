/** Gemeinsame Typen (Vertrag docs/CONTRACTS.md §6). */

/** "nicht_lizenziert": Quelle ohne Anzeigelizenz für diesen Nutzer – Werte werden nicht übertragen (Vertrag mit mi.data.licensing). */
export type FreshnessStatus = "live" | "verzoegert" | "schluss" | "veraltet" | "keine_quelle" | "demo" | "nicht_lizenziert";

export type Freshness = {
  status: FreshnessStatus;
  label: string;
  provider: string | null;
  license: string | null;
  event_time: string | null;
  received_at: string | null;
  delay_minutes: number | null;
  age_seconds: number | null;
  unofficial: boolean;
  market_state: string | null;
  /** Erklärung für Besucher, z. B. bei fehlender Anzeigelizenz */
  hint?: string | null;
};

export type QuoteView = {
  instrument_id: number;
  ticker: string;
  name: string;
  asset_class: string;
  mic: string | null;
  currency: string | null;
  price: number | null;
  reference_close: number | null;
  reference_date: string | null;
  change: number | null;
  change_pct: number | null;
  open: number | null;
  day_high: number | null;
  day_low: number | null;
  volume: number | null;
  avg_volume_20d: number | null;
  market_cap: number | null;
  high_52w: number | null;
  low_52w: number | null;
  bid: number | null;
  ask: number | null;
  market_state: string | null;
  seq: number | null;
  quality_flags: string[];
  freshness: Freshness;
  /** true: Werte wegen fehlender Anzeigelizenz entfernt (nie ersetzt oder erfunden) */
  restricted?: boolean;
};

/** Veraltet-Wächter (GET /v1/stream/data-status, Snapshot `data_status`, System-Ereignis `daten_status`). */
export type DataStatus = {
  status: "ok" | "gestoert" | "keine_daten" | "waechter_aus" | "unbekannt";
  message: string;
  checked_at: string | null;
  affected?: string[];
  groups: { group: string; label: string; status: string; market: string | null; freshest: string | null; age_seconds: number | null }[];
};

export type Page<T> = { items: T[]; next_cursor: string | null; total: number | null };

// `data` bleibt laut Vertrag §6 untypisiert (kanalabhängig); Bereiche verengen selbst.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type StreamEvent = { seq: number; channel: string; ts: string; data: any };

export type ApiErrorBody = { error: { code: string; message: string; details?: unknown } };

export type SessionUser = {
  id: number;
  username: string;
  role: "owner" | "admin" | "user" | string;
  totp_enabled: boolean;
  /** Eigentümer/Admin immer true; Nutzer erst nach Bestätigung der E-Mail-Adresse. */
  email_verified?: boolean;
  /** Gast der privaten Seite (per Börsenpass hereingekommen, ohne Passwort und E-Mail). */
  guest?: boolean;
  /** Anzeigename: Name, den der Inhaber dem Börsenpass gegeben hat, sonst der Benutzername. */
  display_name?: string;
};

export type SessionInfo = {
  authenticated: boolean;
  mfa_required?: boolean;
  user: SessionUser | null;
  csrf_token?: string | null;
  app?: {
    name?: string;
    version?: string;
    demo_mode?: boolean;
    require_2fa_setup?: boolean;
    registration_open?: boolean;
    registration_reason?: string | null;
    legal_complete?: boolean;
    private?: boolean;
  };
};

export type NotConfiguredBody = { status: "nicht_konfiguriert"; reason: string; action?: string };

export type SearchItem = {
  id: number;
  ticker: string;
  name: string;
  isin?: string | null;
  asset_class: string;
  mic?: string | null;
  currency?: string | null;
};
