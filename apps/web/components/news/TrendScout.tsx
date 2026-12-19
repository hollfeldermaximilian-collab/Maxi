"use client";
import { Sparkles, TrendingDown, TrendingUp } from "lucide-react";
import { useState } from "react";

import { LineChart } from "@/components/charts/LineChart";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { InstrumentLink } from "@/components/ui/InstrumentLink";
import { Panel } from "@/components/ui/Panel";
import { Empty, ErrorState, Loading } from "@/components/ui/States";
import { Toggle } from "@/components/ui/Toggle";
import { cn } from "@/lib/cn";
import { fmtDate, fmtNumber, fmtRelative } from "@/lib/format";
import { useSourcePrefs } from "@/lib/prefs";
import type { Theme, ThemeArticleRef } from "@/lib/types/news";

import { useTrend, useTrends } from "./hooks";
import { NewsItemRow, sentimentText } from "./NewsItem";

export const STATUS_META: Record<Theme["status"], { label: string; tone: BadgeTone }> = {
  aufkommend: { label: "aufkommend", tone: "info" },
  wachsend: { label: "wachsend", tone: "positive" },
  stabil: { label: "stabil", tone: "neutral" },
  abklingend: { label: "abklingend", tone: "warning" },
  ruhend: { label: "ruhend", tone: "neutral" },
};

export function GrowthText({ t }: { t: Pick<Theme, "growth" | "article_count_prev_7d" | "article_count_7d"> }) {
  if (t.growth === null || t.growth === undefined) {
    return <span className="text-muted">{t.article_count_7d ? "neu" : "–"}</span>;
  }
  const up = t.growth >= 1;
  const Icon = up ? TrendingUp : TrendingDown;
  return (
    <span className={cn("num inline-flex items-center gap-1", up ? "text-up" : "text-down")}>
      <Icon className="size-3.5" aria-hidden />×{fmtNumber(t.growth, 1)}
    </span>
  );
}

function ArticleRefList({ items, empty }: { items: ThemeArticleRef[]; empty: string }) {
  const { showSources } = useSourcePrefs();
  if (!items.length) return <p className="text-xs text-faint">{empty}</p>;
  return (
    <ul className="space-y-1.5 text-sm">
      {items.map((a) => {
        const s = sentimentText(a.sentiment);
        return (
          <li key={a.news_id}>
            <span className="text-fg">{a.title}</span>
            <span className="ml-2 text-xs text-muted">{fmtRelative(a.published_at)}</span>
            {a.sentiment !== undefined && a.sentiment !== null ? <span className={cn("ml-2 text-xs", s.cls)}>{s.text}</span> : null}
            {showSources && (a.source || a.url) ? (
              <span className="ml-2 text-xs">
                {a.url ? (
                  <a href={a.url} target="_blank" rel="noopener noreferrer nofollow" className="text-muted underline-offset-2 hover:underline">
                    {a.source ?? "Quelle"}
                  </a>
                ) : (
                  <span className="text-muted">{a.source}</span>
                )}
              </span>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function ThemeDetailView({ id }: { id: number }) {
  const q = useTrend(id);
  if (q.isLoading) return <Loading rows={6} />;
  if (q.error) return <ErrorState error={q.error} retry={() => q.refetch()} />;
  const t = q.data;
  if (!t) return null;
  const sent = sentimentText(t.sentiment_avg);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <h3 className="text-base font-semibold text-fg">{t.label}</h3>
        <Badge tone={STATUS_META[t.status].tone}>{STATUS_META[t.status].label}</Badge>
        <Badge tone={t.seed ? "neutral" : "info"} icon={t.seed ? undefined : <Sparkles />}>
          {t.origin}
        </Badge>
        <span className="text-muted">
          7 Tage: <span className="num text-fg">{t.article_count_7d}</span> · davor <span className="num">{t.article_count_prev_7d}</span>
        </span>
        <GrowthText t={t} />
        <span className={sent.cls}>{sent.text}</span>
      </div>
      {t.discovery ? (
        <p className="text-xs text-muted">
          Automatisch erkannt am {fmtDate(String(t.discovery.entdeckt_am ?? ""))} aus gehäuften Begriffen:{" "}
          <span className="text-fg">{((t.discovery.begriffe as string[] | undefined) ?? t.terms).join(", ")}</span>.{" "}
          {String(t.discovery.hinweis ?? "")}
        </p>
      ) : (
        <p className="text-xs text-muted">Suchbegriffe: {t.terms.join(", ")}</p>
      )}
      <LineChart
        height={180}
        ariaLabel={`Meldungen pro Tag zum Thema ${t.label}`}
        series={[{ label: "Meldungen pro Tag", data: t.series.map((p) => ({ x: p.date, y: p.count })) }]}
        yFormat={(v) => fmtNumber(v, 0)}
      />
      <div className="grid gap-6 md:grid-cols-2">
        <Panel title="Beteiligte Unternehmen">
          {t.companies.length ? (
            <ul className="space-y-1 text-sm">
              {t.companies.map((c) => (
                <li key={c.instrument_id} className="flex items-center justify-between gap-2">
                  {c.ticker ? <InstrumentLink id={c.instrument_id} ticker={c.ticker} name={c.name} /> : <span>#{c.instrument_id}</span>}
                  <span className="num text-xs text-muted">{c.articles} Meldungen</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-faint">Noch keine Unternehmen eindeutig zugeordnet.</p>
          )}
        </Panel>
        <Panel title="Gegenargumente">
          <ArticleRefList items={t.counterarguments} empty="Keine Meldungen mit gegenläufiger Stimmung im Zeitraum." />
          <p className="mt-2 text-xs text-faint">Meldungen, deren Stimmung der vorherrschenden Richtung des Themas widerspricht.</p>
        </Panel>
      </div>
      <Panel title="Wichtige Meldungen">
        <div className="divide-y divide-line">
          {t.articles.slice(0, 8).map((n) => (
            <NewsItemRow key={n.id} n={n} dense />
          ))}
        </div>
      </Panel>
    </div>
  );
}

export function TrendScout() {
  const [inactive, setInactive] = useState(false);
  const q = useTrends({ include_inactive: inactive });
  const [sel, setSel] = useState<number | null>(null);
  const items = q.data?.items ?? [];
  const current = sel ?? items[0]?.id ?? null;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-2xl text-xs text-muted">{q.data?.note}</p>
        <Toggle checked={inactive} onChange={setInactive} label="Ruhende Themen zeigen" />
      </div>
      {q.isLoading ? (
        <Loading rows={6} />
      ) : q.error ? (
        <ErrorState error={q.error} retry={() => q.refetch()} />
      ) : !items.length ? (
        <Empty title="Noch keine Themen" hint="Themen entstehen, sobald Nachrichten vorliegen und der Trend Scout gelaufen ist." />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
          <ul className="divide-y divide-line border-y border-line" aria-label="Themen">
            {items.map((t) => {
              const active = t.id === current;
              return (
                <li key={t.id}>
                  <button
                    type="button"
                    onClick={() => setSel(t.id)}
                    aria-current={active ? "true" : undefined}
                    className={cn("flex w-full flex-col gap-1 px-2 py-2 text-left", active ? "bg-surface-2" : "hover:bg-surface-2")}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="flex min-w-0 items-center gap-1.5 text-sm font-medium text-fg">
                        {!t.seed ? <Sparkles className="size-3.5 shrink-0 text-accent" aria-label="automatisch erkannt" /> : null}
                        <span className="truncate">{t.label}</span>
                      </span>
                      <GrowthText t={t} />
                    </span>
                    <span className="flex flex-wrap items-center gap-2 text-xs text-muted">
                      <Badge tone={STATUS_META[t.status].tone}>{STATUS_META[t.status].label}</Badge>
                      <span className="num">{t.article_count_7d} / 7 T.</span>
                      {t.companies.slice(0, 3).map((c) => (
                        <span key={c.instrument_id}>{c.ticker ?? `#${c.instrument_id}`}</span>
                      ))}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="min-w-0">{current ? <ThemeDetailView id={current} /> : null}</div>
        </div>
      )}
    </div>
  );
}
