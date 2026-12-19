/** Kurznamen der Datenquellen für sichtbare Quellenangaben (Anbieter-Kennung → Anzeigename). */
const NAMES: Record<string, string> = {
  ecb: "EZB",
  bundesbank: "Bundesbank",
  sec: "SEC EDGAR",
  fred: "FRED",
  coingecko: "CoinGecko",
  twelvedata: "Twelve Data",
  polygon: "Massive",
  massive: "Massive",
  finnhub: "Finnhub",
  fmp: "FMP",
  alphavantage: "Alpha Vantage",
  yahoo_public: "Yahoo (inoffiziell)",
  synthetic: "Demo-Daten",
  rss: "Nachrichten-Feeds",
};

export function providerName(provider: string | null | undefined): string | null {
  if (!provider) return null;
  return NAMES[provider.toLowerCase()] ?? provider;
}
