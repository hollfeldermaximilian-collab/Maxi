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
  yahoo_public: "Yahoo Finance",
  synthetic: "Demo-Daten",
  rss: "Nachrichten-Feeds",
};

export function providerName(provider: string | null | undefined): string | null {
  if (!provider) return null;
  return NAMES[provider.toLowerCase()] ?? provider;
}

/** Lesbare Datenhinweise (Qualitäts-Flags). `null` = intern, wird nicht angezeigt. */
const FLAGS: Record<string, string | null> = {
  konflikt: "Quellen weichen voneinander ab",
  ausreisser: "möglicher Ausreißer",
  revidiert: "nachträglich korrigiert",
  quelle_gewechselt: "Quelle gewechselt",
  referenzkurs: "Referenzkurs",
  split_bereinigt: "split-bereinigt",
  adj_anbieter: "bereinigt (Anbieter)",
  adj_berechnet: "bereinigt (berechnet)",
  untereinheit_umgerechnet: "in Hauptwährung umgerechnet",
  unvollstaendig: "unvollständig",
  tageswert: "Tagesschlusswert",
  manuell_freigegeben: "manuell freigegeben",
  demo: "Demo-Daten",
  market_cap_anbieter: null,
  inoffiziell: null,
};

export function qualityFlagLabels(flags: readonly string[] | null | undefined): string[] {
  const out: string[] = [];
  for (const f of flags ?? []) {
    const key = f.split(":")[0].toLowerCase();
    const label = key in FLAGS ? FLAGS[key] : f.replaceAll("_", " ");
    if (label && !out.includes(label)) out.push(label);
  }
  return out;
}

/** Pflicht-Quellenangaben einzelner Anbieter (Wortlaut und Link laut deren Bedingungen). */
const ATTRIBUTION: Record<string, { text: string; href: string }> = {
  coingecko: { text: "Data provided by CoinGecko", href: "https://www.coingecko.com/" },
};

export function providerAttribution(provider: string | null | undefined): { text: string; href: string } | null {
  if (!provider) return null;
  return ATTRIBUTION[provider.toLowerCase()] ?? null;
}
