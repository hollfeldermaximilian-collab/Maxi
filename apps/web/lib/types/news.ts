/** Typen des Nachrichtenbereichs (F-NEWS) – entsprechen den Antworten von /v1/news, /v1/trends, /v1/graph. */
import type { CredibilityLabel } from "@/components/ui/CredibilityBadge";

export type InfoType = "bestaetigt" | "geruecht" | "meinung" | "prognose";

export type MediaType =
  | "offiziell"
  | "pressemitteilung"
  | "agentur"
  | "artikel"
  | "fachmedium"
  | "blog"
  | "newsletter"
  | "podcast"
  | "video"
  | "forum"
  | "social";

export const MEDIA_TYPE_OPTIONS: { value: MediaType; label: string }[] = [
  { value: "offiziell", label: "Offiziell / Behörde" },
  { value: "pressemitteilung", label: "Pressemitteilung" },
  { value: "agentur", label: "Nachrichtenagentur" },
  { value: "artikel", label: "Artikel" },
  { value: "fachmedium", label: "Fachmedium" },
  { value: "blog", label: "Blog" },
  { value: "newsletter", label: "Newsletter" },
  { value: "podcast", label: "Podcast" },
  { value: "video", label: "Video" },
  { value: "forum", label: "Forum" },
  { value: "social", label: "Social Media" },
];

export type CredibilityFactor = { name: string; effect: number | null; text: string };

export type NewsCredibility = {
  score: number | null;
  label: CredibilityLabel | string;
  factors: CredibilityFactor[];
  cluster_confirmed: boolean;
  signal_eligible: boolean;
};

export type InstrumentRef = { id: number; ticker: string; name: string | null };

export type NewsItem = {
  id: number;
  title: string;
  url: string;
  summary: string | null;
  summary_kind: string;
  ai_summary: string | null;
  source: string | null;
  source_key: string | null;
  author: string | null;
  provider: string | null;
  license: string | null;
  media_type: MediaType | null;
  media_type_label: string;
  language: string | null;
  published_at: string | null;
  received_at: string | null;
  time_known: boolean;
  instrument_ids: number[];
  instruments: InstrumentRef[];
  sectors: string[];
  topics: string[];
  sentiment: number | null;
  sentiment_label: "positiv" | "neutral" | "negativ" | null;
  relevance: number | null;
  relevance_factors: {
    neuigkeit?: number | null;
    exposition?: number | null;
    glaubwuerdigkeit?: number | null;
    ereignisgroesse?: number | null;
    ereignisbegriffe?: string[] | null;
  };
  info_type: InfoType | null;
  info_type_label: string | null;
  credibility: NewsCredibility;
  impact: string | null;
  analyzed_by: string | null;
  analysis_kind: "modell" | "regel" | "ausstehend";
  cluster_id: number | null;
  cluster_size: number | null;
  flags: { injection_verdacht: boolean; zeitstempel_unplausibel: string | null };
  /** Öffentliche Sicht für Besucher/Nutzer: nur Titel, Quelle, Zeit und Link (keine KI-Felder, Bewertungen). */
  restricted?: boolean;
};

export type NewsDetail = NewsItem & {
  relevance_factors_detail: Record<string, unknown>;
  relevance_formula: string;
  cluster_articles: NewsItem[];
  relations: GraphEdgeView[];
  note: string;
};

export type NewsPage = {
  items: NewsItem[];
  next_cursor: string | null;
  total: number | null;
  filters?: { min_credibility_effective: number; min_score_for_signals: number };
};

export type NewsCluster = {
  id: number;
  title: string;
  summary: string | null;
  article_count: number;
  first_seen: string | null;
  last_seen: string | null;
  instrument_ids: number[];
  instruments: InstrumentRef[];
  event_families: string[];
  sources: string[];
  confirmed_by_reputable: boolean;
  max_relevance: number | null;
  lead?: NewsItem | null;
};

export type NewsClusterDetail = NewsCluster & {
  articles: NewsItem[];
  timeline: { id: number; published_at: string | null; credibility: NewsCredibility; info_type: InfoType | null }[];
};

export type ThemeCompany = { instrument_id: number; articles: number; ticker?: string; name?: string };

export type ThemeArticleRef = {
  news_id: number;
  title: string;
  source: string | null;
  url: string | null;
  published_at: string | null;
  sentiment?: number | null;
};

export type Theme = {
  id: number;
  key: string;
  label: string;
  seed: boolean;
  origin: "vordefiniert" | "automatisch erkannt";
  status: "aufkommend" | "wachsend" | "stabil" | "abklingend" | "ruhend";
  active: boolean;
  terms: string[];
  first_seen: string | null;
  last_seen: string | null;
  article_count_7d: number;
  article_count_prev_7d: number;
  growth: number | null;
  sentiment_avg: number | null;
  companies: ThemeCompany[];
  clusters: number | null;
  source_count: number;
  counterarguments_count: number;
};

export type ThemeDetail = Theme & {
  sources: string[];
  counterarguments: ThemeArticleRef[];
  top_articles: ThemeArticleRef[];
  discovery: Record<string, unknown> | null;
  series: { date: string; count: number; sentiment: number | null }[];
  articles: NewsItem[];
};

export type GraphEdgeView = {
  id: number;
  src: number;
  dst: number | null;
  dst_label: string | null;
  relation: string;
  relation_label: string;
  relation_from_view: string;
  status: "bestaetigt" | "unbestaetigt";
  origin: "anbieter" | "manuell" | "nachrichten";
  source: string | null;
  source_ref: string | null;
  uncertainty: number | null;
  valid_from: string | null;
  valid_to: string | null;
  evidence: string[];
  note: string | null;
  is_fact: boolean;
};

export type GraphNode = { id: number; ticker: string | null; name: string | null; sector: string | null; order: number | null };

export type GraphEffect = {
  instrument_id: number;
  ticker: string | null;
  name: string | null;
  strength: number;
  confirmed_path: boolean;
  path_edge_ids: number[];
  einordnung: string;
};

export type GraphResponse = {
  instrument_id: number;
  depth: number;
  nodes: GraphNode[];
  external_nodes: { label: string }[];
  edges: GraphEdgeView[];
  facts: GraphEdgeView[];
  unconfirmed: GraphEdgeView[];
  effects: Record<"1" | "2" | "3", GraphEffect[]>;
  disclaimer: string;
  counts: Record<string, number>;
};

export type SentimentPoint = { date: string; sentiment: number | null; count: number; positive: number; negative: number };

export type FactorScoreView = { score: number; reason: string; confidence: number; metrics: Record<string, unknown>[] } | null;

export type SentimentResponse = {
  days: number;
  instrument_id: number | null;
  overall: number | null;
  label: "positiv" | "neutral" | "negativ" | null;
  articles: number;
  excluded_low_credibility: number;
  series: SentimentPoint[];
  method: string;
  factor_scores?: { sentiment: FactorScoreView; news: FactorScoreView };
  sectors?: { sector: string; sentiment: number | null; count: number }[];
  most_positive?: { instrument_id: number; ticker: string | null; name: string | null; sentiment: number; count: number }[];
  most_negative?: { instrument_id: number; ticker: string | null; name: string | null; sentiment: number; count: number }[];
  topics?: { topic: string; count: number }[];
};

export type SourceEntry = {
  source_key: string;
  name: string | null;
  media_type: MediaType | null;
  media_type_label: string;
  provider: string | null;
  score: number | null;
  label: CredibilityLabel | string | null;
  factors: CredibilityFactor[];
  avg_article_score: number | null;
  articles: number;
  track_record: { evaluated: number | null; hits: number | null; misses: number | null; open: number | null; hit_rate: number | null };
  override: { score: number; note: string | null } | null;
  note: string | null;
  first_seen: string | null;
  last_seen: string | null;
  signal_eligible: boolean;
};

export type SourcesPage = {
  items: SourceEntry[];
  next_cursor: string | null;
  total: number | null;
  thresholds: { min_score_for_signals: number; min_score_for_feed: number; high: number; medium: number };
  note: string;
};

export type FeedState = {
  key: string;
  name: string;
  provider: string;
  license: string | null;
  interval_seconds: number;
  available: boolean;
  reason: string | null;
  last_fetch_at: string | null;
  last_ok_at: string | null;
  items_last: number | null;
  items_new_last: number | null;
  error: string | null;
  consecutive_errors: number | null;
};

export type FeedsResponse = {
  items: FeedState[];
  company_feeds: number;
  company_errors: number;
  providers: Record<string, boolean>;
  youtube_api_key: boolean;
  settings_endpoint: string;
};

export type SocialSources = {
  youtube_channels: { channel_id: string; name: string; note?: string }[];
  youtube_queries: string[];
  podcast_feeds: { name: string; url: string; lang: string }[];
  reddit_subreddits: string[];
  [key: string]: unknown;
};

export type YoutubeChannelHit = {
  channel_id: string;
  name: string;
  videos: number;
  examples: string[];
  configured: boolean;
  source_key: string;
};
