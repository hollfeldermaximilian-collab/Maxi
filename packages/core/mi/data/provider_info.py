"""Anzeigenamen und Verweise der Datenquellen (für sichtbare Quellenangaben in der Oberfläche).

Nur öffentliche Angaben (Name, Startseite, Quellenvermerk) – niemals Schlüssel oder Tarife.
Einzelne Reihen verlinken direkt auf die Originalseite (EZB-Data-Portal, FRED).
"""
from __future__ import annotations

from . import licensing

_INFO: dict[str, tuple[str, str | None]] = {
    "ecb": ("Europäische Zentralbank (EZB)", "https://data.ecb.europa.eu"),
    "bundesbank": ("Deutsche Bundesbank", "https://www.bundesbank.de/de/statistiken"),
    "sec": ("U.S. SEC (EDGAR)", "https://www.sec.gov/edgar/search/"),
    "fred": ("FRED, Federal Reserve Bank of St. Louis", "https://fred.stlouisfed.org"),
    "coingecko": ("CoinGecko", "https://www.coingecko.com"),
    "twelvedata": ("Twelve Data", "https://twelvedata.com"),
    "polygon": ("Massive (ehem. Polygon.io)", "https://massive.com"),
    "massive": ("Massive (ehem. Polygon.io)", "https://massive.com"),
    "finnhub": ("Finnhub", "https://finnhub.io"),
    "fmp": ("Financial Modeling Prep", "https://site.financialmodelingprep.com"),
    "alphavantage": ("Alpha Vantage", "https://www.alphavantage.co"),
    "yahoo_public": ("Yahoo Finance (inoffiziell)", "https://finance.yahoo.com"),
    "synthetic": ("Demo-Daten (synthetisch)", None),
    "rss": ("Nachrichten-Feeds der Herausgeber", None),
    "berechnet": ("Eigene Berechnung aus den genannten Daten", None),
}


def name(provider: str | None) -> str:
    p = (provider or "").lower()
    if not p:
        return "Keine Quelle"
    return _INFO.get(p, (provider or "", None))[0]


def homepage(provider: str | None) -> str | None:
    return _INFO.get((provider or "").lower(), ("", None))[1]


def series_url(provider: str | None, key: str | None) -> str | None:
    """Direkter Verweis auf eine Makroreihe beim Herausgeber (sonst Startseite)."""
    p = (provider or "").lower()
    if p == "ecb" and key and "/" in key:
        flow, rest = key.split("/", 1)
        return f"https://data.ecb.europa.eu/data/datasets/{flow}/{flow}.{rest}"
    if p == "fred" and key:
        return f"https://fred.stlouisfed.org/series/{key}"
    return homepage(p)


def describe(provider: str | None) -> dict:
    """Öffentliche Beschreibung einer Quelle für die Oberfläche."""
    return {"provider": provider, "name": name(provider), "url": homepage(provider),
            "attribution": licensing.attribution(provider)}
