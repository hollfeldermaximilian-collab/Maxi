"""Feldkatalog des Screeners (Whitelist). Nur diese Felder und Operatoren sind zulässig.

Einheiten: "pct" = Prozentpunkte (3,0 = 3 %), "EUR" = in Euro umgerechnet, "ratio" = Verhältniszahl,
"score" = 0–100, "Stück" = Anzahl.
"""
from __future__ import annotations

from dataclasses import asdict, dataclass

from ..scoring.types import FACTOR_LABELS

NUM_OPS = ["<", "<=", ">", ">=", "=", "!=", "between"]
TEXT_OPS = ["=", "!=", "in", "contains"]
ENUM_OPS = ["=", "!=", "in"]


@dataclass(frozen=True)
class Field:
    key: str
    label: str
    type: str  # number | text | enum
    unit: str | None
    source: str  # instrument | quote | score | technical | fundamental
    description: str
    ops: tuple[str, ...]
    options: tuple[str, ...] = ()
    synonyms: tuple[str, ...] = ()

    def as_dict(self) -> dict:
        d = asdict(self)
        d["ops"] = list(self.ops)
        d["options"] = list(self.options)
        d.pop("synonyms", None)
        return d


ASSET_CLASSES = ("stock", "etf", "fund", "crypto", "commodity", "fx", "bond", "index")
MEMBERSHIPS = ("DAX", "MDAX", "SDAX", "TecDAX", "EURO STOXX 50", "S&P 500", "NASDAQ 100", "Dow Jones")
SECTORS = ("Technologie", "Finanzen", "Gesundheit", "Industrie", "Zyklischer Konsum", "Basiskonsum", "Energie",
           "Versorger", "Grundstoffe", "Immobilien", "Kommunikation")
RATINGS = ("sehr_positiv", "positiv", "neutral", "negativ", "sehr_negativ")

_F: list[Field] = [
    # Stammdaten
    Field("asset_class", "Anlageklasse", "enum", None, "instrument", "Aktie, ETF, Krypto …", ENUM_OPS, ASSET_CLASSES),
    Field("membership", "Indexmitgliedschaft", "enum", None, "instrument",
          "Aktuelle Indexzugehörigkeit (kuratiert)", ("contains", "in"), MEMBERSHIPS),
    Field("sector", "Sektor", "enum", None, "instrument", "Sektor laut Stammdaten", ENUM_OPS, SECTORS,
          ("sektor", "branche", "sector")),
    Field("country", "Land", "text", None, "instrument", "Sitzland", TEXT_OPS, (), ("land", "country")),
    Field("currency", "Währung", "text", None, "instrument", "Handelswährung", TEXT_OPS, (), ("währung", "currency")),
    Field("name", "Name/Ticker", "text", None, "instrument", "Name oder Ticker enthält", ("contains",)),
    # Kurse
    Field("price", "Kurs", "number", "Währung", "quote", "Letzter Kurs in Handelswährung", NUM_OPS, (),
          ("kurs", "preis", "aktienkurs", "price", "share price")),
    Field("change_pct", "Veränderung heute", "number", "pct", "quote", "Veränderung zum Referenzschluss in %",
          NUM_OPS, (), ("tagesveränderung", "veränderung heute", "tagesperformance", "change today", "daily change")),
    Field("market_cap", "Marktkapitalisierung", "number", "EUR", "quote",
          "Börsenwert in EUR (umgerechnet zum aktuellen Devisenkurs)", NUM_OPS, (),
          ("marktkapitalisierung", "börsenwert", "marktwert", "market cap", "market capitalization", "mcap")),
    Field("avg_volume_20d", "Ø Volumen 20 T.", "number", "Stück", "quote", "Durchschnittliches Tagesvolumen",
          NUM_OPS, (), ("volumen", "handelsvolumen", "volume", "average volume")),
    Field("turnover_eur", "Ø Tagesumsatz", "number", "EUR", "quote", "Ø Volumen × Kurs in EUR", NUM_OPS, (),
          ("umsatz pro tag", "tagesumsatz", "liquidität", "liquidity", "dollar volume")),
    Field("dist_52w_high_pct", "Abstand 52-W-Hoch", "number", "pct", "quote", "Kurs relativ zum 52-Wochen-Hoch laut Kursquelle in % (≤ 0)",
          NUM_OPS, (), ("abstand zum 52-wochen-hoch", "abstand zum hoch", "52-wochen-hoch", "distance to 52w high")),
    # Score
    Field("score_total", "Gesamtscore", "number", "score", "score", "Gesamtscore 0–100 (keine Erfolgswahrscheinlichkeit)",
          NUM_OPS, (), ("score", "gesamtscore", "gesamt-score", "total score", "bewertung score")),
    Field("score_coverage", "Datenabdeckung", "number", "pct", "score", "Anteil verfügbarer Faktorgewichte in %",
          NUM_OPS, (), ("abdeckung", "datenabdeckung", "coverage")),
    Field("score_rating", "Bewertungsklasse", "enum", None, "score", "sehr positiv … sehr negativ", ENUM_OPS, RATINGS,
          ("bewertungsklasse", "rating")),
    Field("score_risk", "Risiko (Score)", "number", None, "score", "Separates Risikomaß aus der Scoreberechnung",
          NUM_OPS, (), ("risiko", "risk")),
]
for _k, _lbl in FACTOR_LABELS.items():
    _F.append(Field(f"score_{_k}", f"Faktor {_lbl}", "number", "score", "score", f"Teilscore {_lbl} (0–100)",
                    NUM_OPS, (), (f"{_lbl.lower()}-score", f"{_lbl.lower()} score", f"{_k} score")))
_F += [
    # Technik (aus Tageskerzen, bereinigt)
    Field("rsi14", "RSI (14)", "number", None, "technical", "Relative Strength Index nach Wilder", NUM_OPS, (),
          ("rsi", "rsi14", "rsi(14)", "relative stärke")),
    Field("sma50_dist_pct", "Abstand SMA 50", "number", "pct", "technical", "Kurs relativ zum 50-Tage-Durchschnitt in %",
          NUM_OPS, (), ("abstand sma50", "abstand zum 50-tage-durchschnitt", "sma50", "50-tage-linie")),
    Field("sma200_dist_pct", "Abstand SMA 200", "number", "pct", "technical",
          "Kurs relativ zum 200-Tage-Durchschnitt in %", NUM_OPS, (),
          ("abstand sma200", "abstand zur 200-tage-linie", "sma200", "200-tage-linie", "200-day")),
    Field("momentum_1m", "Performance 1 M", "number", "pct", "technical", "Rendite 21 Handelstage", NUM_OPS, (),
          ("performance 1 monat", "1m performance", "1-monats-performance", "1 month return", "momentum 1m")),
    Field("momentum_3m", "Performance 3 M", "number", "pct", "technical", "Rendite 63 Handelstage", NUM_OPS, (),
          ("performance 3 monate", "3m performance", "3-monats-performance", "3 month return", "momentum 3m")),
    Field("momentum_6m", "Performance 6 M", "number", "pct", "technical", "Rendite 126 Handelstage", NUM_OPS, (),
          ("performance 6 monate", "6m performance", "6-monats-performance", "6 month return", "momentum 6m")),
    Field("momentum_12m", "Performance 12 M", "number", "pct", "technical", "Rendite 252 Handelstage", NUM_OPS, (),
          ("performance 1 jahr", "performance 12 monate", "jahresperformance", "1y return", "12 month return",
           "momentum 12m", "momentum")),
    Field("volatility_1y", "Volatilität 1 J", "number", "pct", "technical", "Annualisierte Volatilität", NUM_OPS, (),
          ("volatilität", "schwankung", "volatility")),
    Field("drawdown_52w", "Abstand Jahreshoch", "number", "pct", "technical",
          "Abstand zum höchsten Schlusskurs der letzten 252 Tage in % (≤ 0)", NUM_OPS, (),
          ("drawdown", "rückgang vom hoch")),
    # Fundamental (point-in-time aktuellster veröffentlichter Wert)
    Field("pe", "KGV", "number", "ratio", "fundamental", "Kurs-Gewinn-Verhältnis (bei Verlust nicht sinnvoll)", NUM_OPS,
          (), ("kgv", "kurs-gewinn-verhältnis", "kurs gewinn verhältnis", "p/e", "pe", "pe ratio", "price earnings")),
    Field("pb", "KBV", "number", "ratio", "fundamental", "Kurs-Buchwert-Verhältnis", NUM_OPS, (),
          ("kbv", "kurs-buchwert-verhältnis", "p/b", "price to book")),
    Field("ps", "KUV", "number", "ratio", "fundamental", "Kurs-Umsatz-Verhältnis", NUM_OPS, (),
          ("kuv", "kurs-umsatz-verhältnis", "p/s", "price to sales")),
    Field("ev_ebitda", "EV/EBITDA", "number", "ratio", "fundamental", "Unternehmenswert zu EBITDA", NUM_OPS, (),
          ("ev/ebitda", "ev ebitda")),
    Field("dividend_yield", "Dividendenrendite", "number", "pct", "fundamental", "Dividendenrendite in %", NUM_OPS, (),
          ("dividendenrendite", "dividende", "dividend yield", "dividend")),
    Field("payout_ratio", "Ausschüttungsquote", "number", "pct", "fundamental", "Anteil des Gewinns als Dividende",
          NUM_OPS, (), ("ausschüttungsquote", "payout ratio", "payout")),
    Field("roe", "Eigenkapitalrendite", "number", "pct", "fundamental", "Return on Equity in %", NUM_OPS, (),
          ("eigenkapitalrendite", "roe", "return on equity")),
    Field("roic", "ROIC", "number", "pct", "fundamental", "Rendite auf investiertes Kapital in %", NUM_OPS, (),
          ("roic", "kapitalrendite", "return on invested capital")),
    Field("gross_margin", "Bruttomarge", "number", "pct", "fundamental", "Bruttomarge in %", NUM_OPS, (),
          ("bruttomarge", "gross margin")),
    Field("operating_margin", "Operative Marge", "number", "pct", "fundamental", "EBIT-Marge in %", NUM_OPS, (),
          ("operative marge", "ebit-marge", "operating margin")),
    Field("net_margin", "Nettomarge", "number", "pct", "fundamental", "Nettomarge in %", NUM_OPS, (),
          ("nettomarge", "net margin", "profit margin")),
    Field("revenue_growth", "Umsatzwachstum", "number", "pct", "fundamental", "Umsatzwachstum ggü. Vorjahr in %",
          NUM_OPS, (), ("umsatzwachstum", "revenue growth", "sales growth")),
    Field("eps_growth", "Gewinnwachstum", "number", "pct", "fundamental", "Wachstum Gewinn je Aktie in %", NUM_OPS, (),
          ("gewinnwachstum", "eps-wachstum", "eps growth", "earnings growth")),
    Field("debt_to_equity", "Verschuldungsgrad", "number", "ratio", "fundamental", "Fremdkapital zu Eigenkapital",
          NUM_OPS, (), ("verschuldungsgrad", "debt to equity", "debt/equity", "d/e")),
]

FIELDS: dict[str, Field] = {f.key: f for f in _F}
TECHNICAL_FIELDS = {k for k, f in FIELDS.items() if f.source == "technical"}
FUNDAMENTAL_FIELDS = {k for k, f in FIELDS.items() if f.source == "fundamental"}
DEFAULT_COLUMNS = ["price", "change_pct", "market_cap", "score_total"]


def catalog() -> list[dict]:
    return [f.as_dict() for f in _F]
