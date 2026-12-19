"""Einstellungen und Stammdefinitionen des Bereichs Märkte (F-MARKETS)."""
from __future__ import annotations

from .. import settings_store

DEFAULTS = {
    # Mindestliquidität für Top-Bewegungen: Ø-Tagesumsatz (20 Tage) in EUR
    "movers_min_turnover_eur": 1_000_000,
    "movers_limit": 10,
    "heatmap_default_universe": "DAX",
    # Universen (Index-Mitgliedschaften) für Breite/Heatmap/Rotation
    "universes": ["DAX", "MDAX", "EURO STOXX 50", "S&P 500", "NASDAQ 100"],
    # Rotation: Fenster in Handelstagen
    "rotation_window": 50,
    "rotation_momentum_lag": 10,
    "rotation_min_members": 3,
    # Sektorfaktor: Vergleichszeitraum in Handelstagen (~3 Monate)
    "sector_factor_window": 63,
}

try:
    settings_store.register_defaults("markets", DEFAULTS)
except ValueError:  # bereits (identisch) registriert
    pass


def cfg() -> dict:
    return settings_store.get("markets") or dict(DEFAULTS)


# Leitindizes (Kap. 03): Code, Anzeigename, mögliche Ticker (anbieterunabhängig), Heimat-MIC.
# Es werden ausschließlich Instrumente der Anlageklasse "index" verwendet – niemals ETF-Proxys.
HEADLINE_INDICES = [
    ("DAX", "DAX", ["^GDAXI", "DAX", "GDAXI", "DE40"], "XETR"),
    ("MDAX", "MDAX", ["^MDAXI", "MDAX", "MDAXI"], "XETR"),
    ("SPX", "S&P 500", ["^GSPC", "SPX", "GSPC", "S&P 500", "SP500"], "XNYS"),
    ("NDX", "NASDAQ 100", ["^NDX", "NDX", "NASDAQ 100"], "XNAS"),
    ("DJI", "Dow Jones", ["^DJI", "DJI", "DJIA", "INDU"], "XNYS"),
    ("MSCIW", "MSCI World", ["^990100-USD-STRD", "MSCI WORLD", "MSCIWORLD", "MXWO"], "XNYS"),
    ("SX5E", "EURO STOXX 50", ["^STOXX50E", "SX5E", "STOXX50E", "EURO STOXX 50"], "XETR"),
    ("UKX", "FTSE 100", ["^FTSE", "UKX", "FTSE", "FTSE 100"], "XLON"),
    ("N225", "Nikkei 225", ["^N225", "N225", "NKY", "NIKKEI 225"], "XTKS"),
    ("HSI", "Hang Seng", ["^HSI", "HSI", "HANG SENG"], "XHKG"),
]

# Handelsplätze für die Handelszeitenübersicht
VENUES = [
    ("XETR", "Xetra (Frankfurt)"),
    ("XNYS", "NYSE / Nasdaq (New York)"),
    ("XLON", "London Stock Exchange"),
    ("XPAR", "Euronext Paris"),
    ("XAMS", "Euronext Amsterdam"),
    ("XSWX", "SIX Swiss Exchange"),
    ("XTKS", "Tokyo Stock Exchange"),
    ("XHKG", "Hong Kong Exchanges"),
    ("XSHG", "Shanghai Stock Exchange"),
    ("XBOM", "BSE (Mumbai)"),
    ("CMES", "CME (Futures)"),
    ("FX", "Devisen (24/5)"),
    ("CRYPTO", "Krypto (24/7)"),
]

VENUE_NAMES = dict(VENUES)

ASSET_CLASS_LABELS = {
    "stock": "Aktien", "etf": "ETFs", "fund": "Fonds", "index": "Indizes", "crypto": "Kryptowährungen",
    "commodity": "Rohstoffe", "fx": "Devisen", "bond": "Anleihen", "rate": "Zinsen", "volatility": "Volatilität",
}

PERIODS = {"1d": "1 Tag", "1w": "1 Woche", "1m": "1 Monat", "3m": "3 Monate", "ytd": "seit Jahresbeginn", "1y": "1 Jahr"}
