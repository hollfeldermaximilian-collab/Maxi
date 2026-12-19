"""Makro-Serienkatalog (Kap. 12).

Jede Serie nennt Quelle, Schlüssel, Einheit, Frequenz, Region und Kategorie. Die
Schlüssel wurden gegen die offiziellen Schnittstellen geprüft (FRED-Serien-IDs,
EZB-Data-API-Schlüssel). Serien ohne frei nutzbare Quelle (z. B. PMI) stehen als
„nicht verfügbar“ im Katalog – es wird nichts geschätzt.

Weitere Serien kann der Betreiber über `settings_store` Schlüssel `macro.custom_series`
ergänzen (gleiche Felder wie `SeriesDef`, z. B. Bundesbank-Zeitreihen).
"""
from __future__ import annotations

from dataclasses import asdict, dataclass, field

CATEGORIES = {
    "inflation": "Inflation",
    "labor": "Arbeitsmarkt",
    "growth": "Wachstum",
    "rates": "Leitzinsen",
    "confidence": "Stimmung & Vertrauen",
    "debt": "Verschuldung",
    "recession": "Rezessionsindikatoren",
    "curve": "Zinskurve",
    "financial": "Finanzierungsbedingungen",
    "fx": "Devisen",
    "commodities": "Rohstoffe",
    "pmi": "Einkaufsmanager",
}

FREQ_LABELS = {"d": "täglich", "w": "wöchentlich", "m": "monatlich", "q": "quartalsweise"}
# Maximales Alter der jüngsten Bezugsperiode, bevor die Serie als veraltet gilt (Tage)
# Bezugsperiode = Periodenbeginn; Monatswerte erscheinen ca. 1–2 Monate nach Monatsende (z. B. Arbeitslosenquote
# Oktober Anfang Dezember, November Anfang Januar), BIP-Schnellschätzung ca. 30 Tage nach Quartalsende.
FREQ_MAX_AGE_DAYS = {"d": 7, "w": 21, "m": 105, "q": 230}
# Perioden pro Jahr für Vorjahresvergleich
PERIODS_PER_YEAR = {"m": 12, "q": 4, "w": 52}


@dataclass(frozen=True)
class SeriesDef:
    series_id: str  # intern, z. B. "FRED:CPIAUCSL"
    provider: str  # fred | ecb | bundesbank | none
    key: str  # Anbieter-Schlüssel
    name: str
    unit: str  # Einheit der Rohwerte
    frequency: str  # d w m q
    region: str  # US EA DE
    category: str
    transform: str = "level"  # level | yoy | diff
    display_unit: str | None = None  # Einheit nach Transformation
    license: str = "public"  # public | copyright
    note: str | None = None
    tenor_months: int | None = None  # nur Zinskurve
    available: bool = True
    tags: tuple[str, ...] = field(default_factory=tuple)

    def as_dict(self) -> dict:
        d = asdict(self)
        d["tags"] = list(self.tags)
        d["category_label"] = CATEGORIES.get(self.category, self.category)
        d["frequency_label"] = FREQ_LABELS.get(self.frequency, self.frequency)
        return d


def _fred(key, name, unit, freq, cat, transform="level", display_unit=None, **kw) -> SeriesDef:
    return SeriesDef(f"FRED:{key}", "fred", key, name, unit, freq, "US", cat, transform, display_unit, **kw)


def _ecb(key, name, unit, freq, cat, transform="level", display_unit=None, region="EA", **kw) -> SeriesDef:
    return SeriesDef(f"ECB:{key}", "ecb", key, name, unit, freq, region, cat, transform, display_unit, **kw)


SERIES: list[SeriesDef] = [
    # Inflation
    _fred("CPIAUCSL", "Verbraucherpreise USA (CPI)", "Index 1982–84=100", "m", "inflation", "yoy", "% ggü. Vorjahr",
          tags=("headline",)),
    _fred("CPILFESL", "Kerninflation USA (CPI ohne Energie und Nahrung)", "Index 1982–84=100", "m", "inflation", "yoy",
          "% ggü. Vorjahr"),
    _fred("PCEPILFE", "Kern-PCE-Preisindex USA", "Index 2017=100", "m", "inflation", "yoy", "% ggü. Vorjahr"),
    _ecb("HICP/M.U2.N.000000.4D0.ANR", "Verbraucherpreise Euroraum (HVPI)", "% ggü. Vorjahr", "m", "inflation",
         tags=("headline",)),
    _ecb("HICP/M.U2.N.XEF000.4D0.ANR", "Kerninflation Euroraum (HVPI ohne Energie, Nahrung, Alkohol, Tabak)",
         "% ggü. Vorjahr", "m", "inflation"),
    _ecb("HICP/M.DE.N.000000.4D0.ANR", "Verbraucherpreise Deutschland (HVPI)", "% ggü. Vorjahr", "m", "inflation",
         region="DE"),
    # Arbeitsmarkt
    _fred("UNRATE", "Arbeitslosenquote USA", "%", "m", "labor", tags=("headline",)),
    _fred("PAYEMS", "Beschäftigte außerhalb der Landwirtschaft USA", "Tsd. Personen", "m", "labor", "diff",
          "Tsd. ggü. Vormonat"),
    _fred("ICSA", "Erstanträge auf Arbeitslosenhilfe USA", "Anzahl", "w", "labor"),
    _ecb("LFSI/M.I10.S.UNEHRT.TOTAL0.15_74.T", "Arbeitslosenquote Euroraum", "%", "m", "labor", tags=("headline",)),
    _ecb("LFSI/M.DE.S.UNEHRT.TOTAL0.15_74.T", "Arbeitslosenquote Deutschland", "%", "m", "labor", region="DE"),
    # Wachstum
    _fred("GDPC1", "Reales BIP USA", "Mrd. USD (verkettet 2017)", "q", "growth", "yoy", "% ggü. Vorjahr",
          tags=("headline",)),
    _ecb("MNA/Q.Y.I10.W2.S1.S1.B.B1GQ._Z._Z._Z.EUR.LR.GY", "Reales BIP Euroraum", "% ggü. Vorjahr", "q", "growth",
         tags=("headline",)),
    _ecb("MNA/Q.Y.DE.W2.S1.S1.B.B1GQ._Z._Z._Z.XDC.LR.GY", "Reales BIP Deutschland", "% ggü. Vorjahr", "q", "growth",
         region="DE"),
    # Leitzinsen
    _fred("DFEDTARU", "Leitzins Fed (Obergrenze Zielspanne)", "%", "d", "rates", tags=("headline",)),
    _ecb("FM/B.U2.EUR.4F.KR.DFR.LEV", "EZB-Einlagesatz", "%", "d", "rates", tags=("headline",)),
    _ecb("FM/B.U2.EUR.4F.KR.MRR_FR.LEV", "EZB-Hauptrefinanzierungssatz", "%", "d", "rates"),
    _ecb("EST/B.EU000A2X2A25.WT", "Euro-Kurzfristzins €STR (Tagesgeld unter Banken)", "%", "d", "rates",
         note="Von der EZB selbst berechnet und veröffentlicht"),
    # Stimmung & Vertrauen
    _fred("UMCSENT", "Verbraucherstimmung USA (Uni Michigan)", "Index 1966:Q1=100", "m", "confidence",
          license="copyright", note="Urheberrecht University of Michigan – nur private Anzeige"),
    # Verschuldung
    _fred("GFDEGDQ188S", "Staatsverschuldung USA in % des BIP", "% des BIP", "q", "debt"),
    # Rezessionsindikatoren
    _fred("T10Y2Y", "Zinsdifferenz US 10 J. – 2 J.", "Prozentpunkte", "d", "recession", tags=("headline",)),
    _fred("T10Y3M", "Zinsdifferenz US 10 J. – 3 M.", "Prozentpunkte", "d", "recession"),
    _fred("SAHMREALTIME", "Sahm-Regel (Echtzeit)", "Prozentpunkte", "m", "recession", license="copyright",
          note="Signal ab 0,50 Prozentpunkten; Rechte der Urheberin (Claudia Sahm) – vorsorglich nur private Anzeige"),
    _fred("USREC", "NBER-Rezessionsindikator USA", "1 = Rezession", "m", "recession",
          note="Wird vom NBER rückwirkend festgelegt"),
    # Finanzierungsbedingungen
    _fred("BAA10Y", "Kreditrisikoaufschlag Baa – 10 J. Staatsanleihen", "Prozentpunkte", "d", "financial",
          license="copyright", note="Urheberrecht Moody's – nur private Anzeige"),
    _fred("NFCI", "Finanzierungsbedingungen (Chicago Fed NFCI)", "Index (>0 = straffer als Durchschnitt)", "w",
          "financial"),
    _fred("VIXCLS", "Volatilitätsindex VIX (Schluss)", "Indexpunkte", "d", "financial",
          license="copyright", note="Urheberrecht Cboe Global Markets – nur private Anzeige"),
    _fred("M2SL", "Geldmenge M2 USA", "Mrd. USD", "m", "financial", "yoy", "% ggü. Vorjahr"),
    # Devisen
    _fred("DTWEXBGS", "Breiter US-Dollar-Index (Fed)", "Index Jan 2006=100", "d", "fx"),
    _ecb("EXR/D.USD.EUR.SP00.A", "EUR/USD Referenzkurs der EZB", "USD je EUR", "d", "fx"),
    # Rohstoffe: Spotpreise der U.S. Energy Information Administration (gemeinfrei, über FRED) –
    # KEINE Terminkontrakte (CL=F/BZ=F/NG=F sind Futures und brauchen eine Börsenlizenz)
    _fred("DCOILBRENTEU", "Rohöl Brent – Spotpreis Europa (EIA)", "USD/Barrel", "d", "commodities"),
    _fred("DCOILWTICO", "Rohöl WTI – Spotpreis Cushing (EIA)", "USD/Barrel", "d", "commodities"),
    _fred("DHHNGSP", "Erdgas Henry Hub – Spotpreis (EIA)", "USD/MMBtu", "d", "commodities"),
    # Rendite deutscher Staatsanleihen (Konvergenzkriterium, Monatsdurchschnitt; EZB)
    _ecb("IRS/M.DE.L.L40.CI.0000.EUR.N.Z", "Rendite Bundesanleihen 10 Jahre (Monatsdurchschnitt)", "%", "m",
         "financial", region="DE"),
    # Zinskurve USA
    *[_fred(k, f"US-Staatsanleihen {lbl}", "%", "d", "curve", tenor_months=m)
      for k, lbl, m in [("DGS1MO", "1 Monat", 1), ("DGS3MO", "3 Monate", 3), ("DGS6MO", "6 Monate", 6),
                         ("DGS1", "1 Jahr", 12), ("DGS2", "2 Jahre", 24), ("DGS5", "5 Jahre", 60),
                         ("DGS10", "10 Jahre", 120), ("DGS30", "30 Jahre", 360)]],
    # Zinskurve Euroraum (AAA-Staatsanleihen, Svensson-Kassazinskurve der EZB)
    *[_ecb(f"YC/B.U2.EUR.4F.G_N_A.SV_C_YM.SR_{t}", f"Euro-Staatsanleihen AAA {lbl}", "%", "d", "curve",
           tenor_months=m)
      for t, lbl, m in [("3M", "3 Monate", 3), ("1Y", "1 Jahr", 12), ("2Y", "2 Jahre", 24), ("5Y", "5 Jahre", 60),
                         ("10Y", "10 Jahre", 120), ("30Y", "30 Jahre", 360)]],
    # Nicht verfügbar (keine frei nutzbare, lizenzierte Quelle angebunden)
    SeriesDef("NA:PMI_US", "none", "", "Einkaufsmanagerindex USA (ISM/S&P Global)", "Index", "m", "US", "pmi",
              available=False, note="Keine frei nutzbare Lizenzquelle angebunden – wird nicht geschätzt"),
    SeriesDef("NA:PMI_EA", "none", "", "Einkaufsmanagerindex Euroraum (HCOB/S&P Global)", "Index", "m", "EA", "pmi",
              available=False, note="Keine frei nutzbare Lizenzquelle angebunden – wird nicht geschätzt"),
    SeriesDef("NA:IFO", "none", "", "ifo Geschäftsklima Deutschland", "Index", "m", "DE", "confidence",
              available=False, note="Keine API-Quelle angebunden – wird nicht geschätzt"),
]


def all_series() -> list[SeriesDef]:
    """Standardkatalog plus vom Betreiber ergänzte Serien."""
    out = list(SERIES)
    try:
        from .. import settings_store

        custom = (settings_store.get("macro") or {}).get("custom_series") or []
    except Exception:  # pragma: no cover - DB nicht verfügbar
        custom = []
    known = {s.series_id for s in out}
    for c in custom:
        try:
            sd = SeriesDef(
                series_id=str(c["series_id"]), provider=str(c["provider"]), key=str(c["key"]), name=str(c["name"]),
                unit=str(c.get("unit") or ""), frequency=str(c.get("frequency") or "m"),
                region=str(c.get("region") or "DE"), category=str(c.get("category") or "growth"),
                transform=str(c.get("transform") or "level"), display_unit=c.get("display_unit"),
                license=str(c.get("license") or "public"), note=c.get("note"),
                tenor_months=c.get("tenor_months"),
            )
        except (KeyError, TypeError):
            continue
        if sd.series_id not in known:
            out.append(sd)
            known.add(sd.series_id)
    return out


def get(series_id: str) -> SeriesDef | None:
    return next((s for s in all_series() if s.series_id == series_id), None)


def curve(region: str) -> list[SeriesDef]:
    return sorted([s for s in all_series() if s.category == "curve" and s.region == region and s.available],
                  key=lambda s: s.tenor_months or 0)
