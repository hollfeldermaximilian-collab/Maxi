"use client";
import { useInfiniteQuery } from "@tanstack/react-query";

import { api, useApi, type QueryParams } from "@/lib/api";
import type {
  FeedsResponse,
  GraphResponse,
  NewsClusterDetail,
  NewsCluster,
  NewsPage,
  SentimentResponse,
  SourcesPage,
  Theme,
  ThemeDetail,
} from "@/lib/types/news";
import type { Page } from "@/lib/types/core";

export type NewsFilters = {
  instrument_id?: number | null;
  sector?: string | null;
  topic?: string | null;
  info_type?: string | null;
  media_type?: string | null;
  min_relevance?: number | null;
  min_credibility?: number | null;
  q?: string | null;
  hours?: number | null;
  collapse?: boolean;
  limit?: number;
};

function clean(f: Record<string, unknown>): QueryParams {
  const out: QueryParams = {};
  for (const [k, v] of Object.entries(f)) {
    if (v === null || v === undefined || v === "" || v === false) continue;
    out[k] = v as string | number | boolean;
  }
  return out;
}

/** Nachrichtenliste mit Cursor-Paginierung („Mehr laden“). */
export function useNewsInfinite(filters: NewsFilters) {
  const query = clean({ limit: 30, ...filters });
  return useInfiniteQuery<NewsPage>({
    queryKey: ["/v1/news", query, "infinite"],
    queryFn: ({ pageParam, signal }) =>
      api<NewsPage>("/v1/news", { query: { ...query, cursor: (pageParam as string | null) ?? undefined }, signal }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_cursor,
    refetchInterval: 120_000,
  });
}

export function useNews(filters: NewsFilters, refetchInterval = 120_000) {
  return useApi<NewsPage>("/v1/news", { query: clean(filters), refetchInterval });
}

export function useClusters(params: { hours?: number; min_size?: number; instrument_id?: number | null; limit?: number }) {
  return useApi<Page<NewsCluster>>("/v1/news/clusters", { query: clean(params), refetchInterval: 180_000 });
}

export function useCluster(id: number | null) {
  return useApi<NewsClusterDetail>(id ? `/v1/news/clusters/${id}` : null);
}

export function useTrends(params: { include_inactive?: boolean } = {}) {
  return useApi<{ items: Theme[]; updated_at: string | null; note: string }>("/v1/trends", {
    query: clean(params),
    refetchInterval: 300_000,
  });
}

export function useTrend(id: number | null) {
  return useApi<ThemeDetail>(id ? `/v1/trends/${id}` : null);
}

export function useGraph(instrumentId: number | null, depth: number, includeUnconfirmed: boolean) {
  return useApi<GraphResponse>(instrumentId ? `/v1/graph/${instrumentId}` : null, {
    query: { depth, include_unconfirmed: includeUnconfirmed },
  });
}

export function useSentiment(params: { instrument_id?: number | null; days?: number }) {
  return useApi<SentimentResponse>("/v1/news/sentiment", { query: clean(params), refetchInterval: 300_000 });
}

export function useSources(params: { media_type?: string | null; q?: string | null; sort?: string; limit?: number; cursor?: string | null }) {
  return useApi<SourcesPage>("/v1/news/sources", { query: clean(params) });
}

export function useFeeds() {
  return useApi<FeedsResponse>("/v1/news/sources/feeds", { refetchInterval: 120_000 });
}
