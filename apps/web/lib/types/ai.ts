/** Typen des KI-Bereichs (F-AI): /v1/analyses/* und /v1/assistant/*. */

export type FactKind = "fakt" | "geruecht" | "meinung" | "prognose";
export type AnalysisMode = "ki" | "regelbasiert";
export type AnalysisStatus = "veroeffentlicht" | "blockiert";

export type AnalysisFact = {
  id: string;
  text: string;
  kind: FactKind;
  evidence_ids: number[];
  values?: number[];
  flags: string[];
  component?: string;
  credibility?: number | null;
};

export type Evidence = {
  id: number;
  kind: string;
  ref: string | null;
  source: string;
  url: string | null;
  as_of: string | null;
  created_at: string | null;
  title?: string | null;
  credibility?: number | null;
  credibility_label?: string | null;
  media_type?: string | null;
  provider?: string | null;
  injection_flags: string[];
};

export type Scenario = {
  name: string;
  horizon: string;
  return_band_pct?: [number, number] | null;
  price_range?: [number, number] | null;
  assumptions: string[];
  probability: number | null;
  probability_note?: string | null;
  method?: string | null;
};

export type Conflict = {
  type: "komponenten" | "quellen" | string;
  text: string;
  components?: string[];
  positive?: string[];
  negative?: string[];
};

export type ComponentRef = {
  component: string;
  label?: string;
  direction?: number;
  stance?: string;
  coverage?: number;
  confidence?: number;
  analysis_id: number | null;
};

export type AnalysisSummary = {
  id: number;
  component: string;
  component_label: string;
  instrument_id: number | null;
  instrument: { id: number; ticker: string; name: string } | null;
  scope: string | null;
  as_of: string;
  horizon: string | null;
  thesis: string | null;
  stance: string | null;
  mode: AnalysisMode;
  status: AnalysisStatus;
  blocked_reason: string | null;
  confidence: number | null;
  coverage: number | null;
  conflict_count: number;
  missing_count: number;
  fact_count: number;
  model_version: string | null;
  prompt_version: string | null;
  cost_usd: number | null;
};

export type AnalysisDetail = AnalysisSummary & {
  facts: AnalysisFact[];
  evidence_ids: number[];
  evidence: Evidence[];
  assumptions: string[];
  scenarios: Scenario[];
  risks: string[];
  invalidation: string[];
  conflicts: Conflict[];
  missing_data: string[];
  score_version: string | null;
  latency_ms: number | null;
  components: ComponentRef[];
  blocked_llm_analysis_id: number | null;
  data: Record<string, unknown>;
  disclaimer: string;
};

export type AnalysisList = { items: AnalysisSummary[]; next_cursor: string | null; total: number | null };

export type LlmStatus = {
  available: boolean;
  reason: "nicht_konfiguriert" | "deaktiviert" | "budget" | null | string;
  reason_text: string | null;
  model?: string;
  effort_analysis?: string;
  effort_assistant?: string;
  daily_budget_usd?: number;
  spent_today_usd?: number;
  fallbacks?: string;
};

export type MarketAnalysis = {
  analysis: AnalysisDetail | null;
  components: AnalysisSummary[];
  rule_based: AnalysisSummary | null;
  llm: { available: boolean; reason: string | null; reason_text: string | null };
  note: string | null;
};

export type AiQuality = {
  days: number;
  calls: {
    total: number;
    by_status: Record<string, number>;
    cost_usd: number;
    latency_p50_ms: number | null;
    latency_p95_ms: number | null;
    fallback_used: number;
    refusals: number;
    by_task: { task: string; calls: number; cost_usd: number; errors: number; latency_p50_ms: number | null; latency_p95_ms: number | null }[];
    prompt_versions: Record<string, number>;
    models: Record<string, number>;
  };
  analyses: {
    total: number;
    by_mode: Record<string, number>;
    blocked: number;
    block_rate: number | null;
    block_reasons: Record<string, number>;
    by_component: Record<string, number>;
    prompt_versions: Record<string, number>;
  };
  recent_blocked: AnalysisSummary[];
  status: LlmStatus;
};

export type ChatSource = {
  id: string;
  kind: string;
  title: string;
  provider?: string | null;
  as_of?: string | null;
  url?: string | null;
  credibility?: number | null;
  credibility_label?: string | null;
  media_type?: string | null;
};

export type ToolCall = { name: string; input: Record<string, unknown>; ok: boolean; summary: string; source_ids: string[] };

export type ChatMessage = {
  id: number;
  thread_id: number;
  role: "user" | "assistant";
  content: string;
  tool_calls: ToolCall[];
  sources: ChatSource[];
  status: string;
  model: string | null;
  cost_usd: number | null;
  created_at: string;
};

export type ChatThread = { id: number; title: string; created_at: string; updated_at: string; message_count: number | null };
export type ChatThreadDetail = ChatThread & { messages: ChatMessage[] };
export type AssistantStatus = LlmStatus & { tools: string[]; read_only: boolean; explanation: string | null };

export const COMPONENT_OPTIONS: { value: string; label: string }[] = [
  { value: "chief", label: "Chefanalyst" },
  { value: "technical", label: "Technische Analyse" },
  { value: "fundamental", label: "Fundamentalanalyse" },
  { value: "macro", label: "Makroanalyse" },
  { value: "news", label: "Nachrichtenanalyse" },
  { value: "sentiment", label: "Stimmungsanalyse" },
  { value: "risk", label: "Risikoanalyse" },
  { value: "trend_scout", label: "Trend Scout" },
  { value: "quant", label: "Quant-Analyse" },
  { value: "portfolio", label: "Portfolioanalyse" },
  { value: "devils_advocate", label: "Advocatus Diaboli" },
];

export const FACT_KIND_LABEL: Record<string, string> = {
  fakt: "Fakt",
  geruecht: "Gerücht",
  meinung: "Meinung",
  prognose: "Prognose",
};
