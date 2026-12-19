"use client";
import { useApi } from "@/lib/api";
import type { Page } from "@/lib/types/core";
import type {
  BarsResponse,
  CompareResponse,
  DcfDefaults,
  DcfModelRow,
  Facets,
  FundamentalsResponse,
  InstrumentDetail,
  InstrumentListItem,
  Multiples,
  Range,
  SignalRow,
  TechnicalsResponse,
} from "@/lib/types/instrument";

export function useInstruments(query: Record<string, string | number | undefined>) {
  return useApi<Page<InstrumentListItem>>("/v1/instruments", { query, refetchInterval: 60_000 });
}

export function useFacets() {
  return useApi<Facets>("/v1/instruments/facets");
}

export function useInstrument(id: number) {
  return useApi<InstrumentDetail>(Number.isFinite(id) ? `/v1/instruments/${id}` : null, { refetchInterval: 30_000 });
}

export function useBars(id: number | null, range: Range, adjusted = true, interval?: string) {
  return useApi<BarsResponse>(id ? `/v1/instruments/${id}/bars` : null, {
    query: { range, adjusted, interval },
    refetchInterval: range === "1D" || range === "1W" ? 60_000 : 300_000,
  });
}

export function useTechnicals(id: number, timeframe: string | null, params: Record<string, string | number>, range?: Range, overlays = true) {
  return useApi<TechnicalsResponse>(timeframe ? `/v1/instruments/${id}/technicals` : null, {
    query: { timeframe: timeframe ?? undefined, range, overlays, ...params },
    refetchInterval: 300_000,
  });
}

export function useSignals(id: number, timeframe?: string) {
  return useApi<Page<SignalRow>>(`/v1/instruments/${id}/signals`, { query: { timeframe, limit: 50 } });
}

export function useFundamentals(id: number, enabled = true) {
  return useApi<FundamentalsResponse>(enabled ? `/v1/instruments/${id}/fundamentals` : null);
}

export function useDcfDefaults(id: number, enabled = true) {
  return useApi<DcfDefaults>(enabled ? `/v1/analytics/dcf/defaults/${id}` : null);
}

export function useMultiples(id: number, enabled = true) {
  return useApi<Multiples>(enabled ? `/v1/analytics/multiples/${id}` : null);
}

export function useDcfModels(id: number, enabled = true) {
  return useApi<Page<DcfModelRow>>("/v1/analytics/dcf/models", { query: { instrument_id: id }, enabled });
}

export function useCompare(ids: number[], range: string) {
  return useApi<CompareResponse>(ids.length ? "/v1/analytics/compare" : null, { query: { ids: ids.join(","), range } });
}
