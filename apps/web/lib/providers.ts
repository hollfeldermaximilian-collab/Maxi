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

/** Pflicht-Quellenangaben einzelner Anbieter (Wortlaut und Link laut deren Bedingungen). */
const ATTRIBUTION: Record<string, { text: string; href: string }> = {
  coingecko: { text: "Data provided by CoinGecko", href: "https://www.coingecko.com/" },
};

export function providerAttribution(provider: string | null | undefined): { text: string; href: string } | null {
  if (!provider) return null;
  return ATTRIBUTION[provider.toLowerCase()] ?? null;
}
