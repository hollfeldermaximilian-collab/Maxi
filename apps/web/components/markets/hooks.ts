"use client";
import { useApi } from "@/lib/api";
import type {
  AssetList,
  Breadth,
  CryptoGlobal,
  FxMatrix,
  Heatmap,
  Hours,
  MarketAnalysis,
  Movers,
  Overview,
  Rotation,
} from "@/lib/types/markets";

export const useOverview = () => useApi<Overview>("/v1/markets", { refetchInterval: 30_000 });
export const useUniverses = () => useApi<{ items: string[]; default: string }>("/v1/markets/universes");
export const useHeatmap = (universe: string, period: string, weight: string) =>
  useApi<Heatmap>("/v1/markets/heatmap", { query: { universe, period, weight }, refetchInterval: 60_000 });
export const useBreadth = (universe: string, days = 60) =>
  useApi<Breadth>("/v1/markets/breadth", { query: { universe, days }, refetchInterval: 120_000 });
export const useRotation = (universe: string) =>
  useApi<Rotation>("/v1/markets/sectors", { query: { universe }, refetchInterval: 300_000 });
export const useMovers = (universe: string, minVolume?: number | null, limit = 10) =>
  useApi<Movers>("/v1/markets/movers", { query: { universe, min_volume: minVolume ?? undefined, limit }, refetchInterval: 60_000 });
export const useHours = () => useApi<Hours>("/v1/markets/hours", { refetchInterval: 60_000 });
export const useAssets = (assetClass: string) =>
  useApi<AssetList>(`/v1/markets/assets/${assetClass}`, { refetchInterval: 60_000 });
export const useCryptoGlobal = () => useApi<CryptoGlobal>("/v1/markets/crypto/global", { refetchInterval: 120_000 });
export const useFxMatrix = (currencies?: string) =>
  useApi<FxMatrix>("/v1/markets/fx/matrix", { query: { currencies }, refetchInterval: 60_000 });
export const useMarketAnalysis = () => useApi<MarketAnalysis>("/v1/markets/analysis", { refetchInterval: 120_000 });
