"""Laufzeit-Einstellungen (in der DB) und verschlüsselte API-Schlüssel.

API-Schlüssel werden nur serverseitig gespeichert (Fernet-verschlüsselt mit dem
SECRET_KEY) und niemals an das Frontend zurückgegeben – die Oberfläche sieht
nur, ob ein Schlüssel gesetzt ist, und die letzten vier Zeichen.
"""
from __future__ import annotations

import base64
import copy
import hashlib
import threading
import time
from typing import Any

from cryptography.fernet import Fernet, InvalidToken

from .config import get_settings
from .db import session_scope
from .models import AppSetting

settings = get_settings()

SECRET_NAMES = [
    "ANTHROPIC_API_KEY",
    "FINNHUB_API_KEY",
    "ALPHAVANTAGE_API_KEY",
    "TWELVEDATA_API_KEY",
    "FMP_API_KEY",
    "POLYGON_API_KEY",
    "FRED_API_KEY",
    "COINGECKO_API_KEY",
    "YOUTUBE_API_KEY",
    "REDDIT_CLIENT_ID",
    "REDDIT_CLIENT_SECRET",
    "SEC_USER_AGENT",
    "SMTP_PASSWORD",
    "VAPID_PRIVATE_KEY",
]

DEFAULT_RSS_FEEDS = [
    {"name": "tagesschau Wirtschaft", "url": "https://www.tagesschau.de/wirtschaft/index~rss2.xml", "lang": "de"},
    {"name": "CNBC Top News", "url": "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=100003114", "lang": "en"},
    {"name": "CNBC Economy", "url": "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=20910258", "lang": "en"},
    {"name": "MarketWatch", "url": "https://feeds.content.dowjones.io/public/rss/mw_topstories", "lang": "en"},
    {"name": "EZB Pressemitteilungen", "url": "https://www.ecb.europa.eu/rss/press.html", "lang": "en"},
    {"name": "Federal Reserve", "url": "https://www.federalreserve.gov/feeds/press_all.xml", "lang": "en"},
    # Wirtschaftsredaktionen (Internetberichte; Titel, Anriss, Link – Herausgeber-RSS)
    {"name": "FAZ Wirtschaft", "url": "https://www.faz.net/rss/aktuell/wirtschaft/", "lang": "de"},
    {"name": "SPIEGEL Wirtschaft", "url": "https://www.spiegel.de/wirtschaft/index.rss", "lang": "de"},
    {"name": "n-tv Wirtschaft", "url": "https://www.n-tv.de/wirtschaft/rss", "lang": "de"},
]

DEFAULTS: dict[str, Any] = {
    # Intervalle in Sekunden – an API-Limits und Lizenzen anpassbar
    "intervals": {
        "quotes_core": 30,  # Indizes, Devisen, Rohstoffe, Anleihen, Watchlist/Portfolio
        "quotes_universe": 180,  # alle Aktien des Universums
        "crypto": 30,
        "news": 180,
        "news_analysis": 300,
        "intraday_bars": 300,
        "daily_bars": 3600,
        "technical": 300,
        "market_analysis": 900,
        "scores": 3600,
        "fundamentals": 150,  # je Durchlauf ein Teil des Universums
        "macro": 21600,
        "calendar": 21600,
        "alerts": 60,
        "tracking": 3600,
    },
    # Kap. 09: Gewichte (Summe 100), editierbar; jede Änderung erzeugt eine neue ModelVersion(kind="score").
    "score_weights": {
        "fundamental": 15,  # Fundament
        "technical": 15,  # Technik
        "growth": 15,  # Wachstum
        "valuation": 15,  # Bewertung
        "stability": 10,  # Stabilität
        "sentiment": 8,  # Stimmung
        "sector": 7,  # Branche
        "risk_quality": 10,  # Risikoqualität (höher = geringeres Risiko)
        "news": 5,  # Nachrichten
    },
    "ranking": {
        "min_coverage": 0.70,  # unter 70 % Abdeckung keine Ranglistenfreigabe
        "max_entries": 10,  # weniger als zehn Einträge sind zulässig
        "min_avg_volume_eur": 1_000_000,  # Mindestliquidität (Ø Tagesumsatz)
        "max_data_age_hours": 36,  # ältere Daten -> nicht ranglistenfähig
        "lock_on_critical_staleness": True,
    },
    "llm": {
        "enabled": True,
        "model": "claude-opus-5-5",
        "effort_analysis": "low",
        "effort_assistant": "medium",
        "daily_budget_usd": 3.0,
        "classify_news": True,
        "narratives": True,
    },
    # Aktiv-Schalter je Anbieter; ein Anbieter arbeitet nur, wenn er aktiv UND konfiguriert ist.
    "providers": {
        "finnhub": True,
        "alphavantage": True,
        "twelvedata": True,
        "fmp": True,
        "polygon": True,
        "coingecko": True,
        "fred": True,
        "ecb": True,
        "bundesbank": True,
        "sec": True,
        "rss": True,
        "youtube": True,  # YouTube Data API v3 + Kanal-RSS (nur Metadaten/Beschreibungen)
        "podcasts": True,  # Podcast-/Blog-/Newsletter-RSS
        "reddit": False,  # optional, eigene API-Zugangsdaten nötig
        # inoffiziell: öffentlich standardmäßig aus; auf der privaten Seite (PRIVATE_MODE) die Hauptquelle
        "yahoo_public": bool(settings.ENABLE_YAHOO_PUBLIC or settings.PRIVATE_MODE),
    },
    # Monatsbudget in USD; bei "soft" werden teure Analysen reduziert, bei "hard" gestoppt.
    "budget": {
        "monthly_soft_usd": settings.BUDGET_MONTHLY_SOFT_USD,
        "monthly_hard_usd": settings.BUDGET_MONTHLY_HARD_USD,
        "categories": {"daten": 20.0, "ki": 30.0, "hosting": 10.0, "speicher": 0.0},
    },
    "rss_feeds": DEFAULT_RSS_FEEDS,
    # Weitere Quellen (vom Nutzer gepflegt; nichts vorbelegt, was nicht geprüft ist)
    "social_sources": {
        "youtube_channels": [],  # [{"channel_id", "name", "note"}] – per Suche hinzufügbar
        "youtube_queries": [],  # Suchbegriffe, z. B. ["DAX Analyse"]
        "podcast_feeds": [],  # [{"name", "url", "lang"}]
        "reddit_subreddits": [],  # ["wallstreetbetsGER", …] – nur mit Reddit-Zugang
    },
    # Seriosität: Schwellen und manuelle Übersteuerungen je Quelle
    "credibility": {
        "overrides": {},  # {"<source_key>": {"score": 0..100, "note": "..."}}
        "min_score_for_signals": 40,  # darunter: nie in Scores/Alarme, nur sichtbar als Meinung
        "min_score_for_feed": 0,
    },
    "valuation": {"risk_free_rate": 0.025, "equity_risk_premium": 0.05, "terminal_growth": 0.02},
    "alerts": {
        "price_move_pct": 5.0,
        "volume_ratio": 3.0,
        "vix_level": 30.0,
        "dedup_hours": 12,
        "watchlist_only": False,
        "min_severity_push": "warnung",
        "min_severity_email": "kritisch",
    },
    "ideas": {"top_n": 10, "per_category": 6, "min_coverage": 0.70, "default_risk_fraction": 0.01},
    "universe": {"include": ["DAX", "MDAX", "EURO STOXX 50", "S&P 500", "NASDAQ 100"], "custom": []},
}



def register_defaults(key: str, value: Any) -> None:
    """Fachbereiche registrieren eigene Standardwerte (nur neue Schlüssel)."""
    if key in DEFAULTS and DEFAULTS[key] != value:
        raise ValueError(f"Einstellungsschlüssel {key!r} ist bereits vergeben")
    DEFAULTS[key] = value


_cache: dict[str, tuple[float, Any]] = {}
_lock = threading.Lock()
_TTL = 10.0


def _fernet() -> Fernet:
    key = hashlib.sha256(("bt-secrets:" + settings.secret_key).encode()).digest()
    return Fernet(base64.urlsafe_b64encode(key))


def encrypt(value: str) -> str:
    return _fernet().encrypt(value.encode()).decode()


def decrypt(token: str) -> str | None:
    try:
        return _fernet().decrypt(token.encode()).decode()
    except (InvalidToken, ValueError):
        return None


def _deep_merge(base: Any, override: Any) -> Any:
    if isinstance(base, dict) and isinstance(override, dict):
        out = copy.deepcopy(base)
        for k, v in override.items():
            out[k] = _deep_merge(base.get(k), v) if k in base else v
        return out
    return copy.deepcopy(override) if override is not None else copy.deepcopy(base)


def get(key: str) -> Any:
    now = time.monotonic()
    with _lock:
        hit = _cache.get(key)
        if hit and now - hit[0] < _TTL:
            return copy.deepcopy(hit[1])
    with session_scope() as s:
        row = s.get(AppSetting, key)
        stored = row.value if row else None
    default = DEFAULTS.get(key)
    value = _deep_merge(default, stored) if stored is not None else copy.deepcopy(default)
    with _lock:
        _cache[key] = (now, value)
    return copy.deepcopy(value)


def clear_cache() -> None:
    with _lock:
        _cache.clear()


def put(key: str, value: Any) -> None:
    with session_scope() as s:
        row = s.get(AppSetting, key)
        if row is None:
            s.add(AppSetting(key=key, value=value))
        else:
            row.value = value
    with _lock:
        _cache.pop(key, None)


def get_secret(name: str) -> str | None:
    """Schlüssel aus der DB (verschlüsselt) oder aus der Umgebung."""
    raw = get(f"secret:{name}")
    if isinstance(raw, str) and raw:
        val = decrypt(raw)
        if val:
            return val
    env = getattr(settings, name, None)
    return env or None


def set_secret(name: str, value: str | None) -> None:
    if name not in SECRET_NAMES:
        raise ValueError("unbekannter Schlüssel")
    put(f"secret:{name}", encrypt(value) if value else None)


def secret_status() -> dict[str, dict]:
    out = {}
    for name in SECRET_NAMES:
        raw = get(f"secret:{name}")
        in_db = bool(isinstance(raw, str) and raw and decrypt(raw))
        val = get_secret(name)
        out[name] = {
            "set": bool(val),
            "origin": "oberflaeche" if in_db else ("umgebung" if val else None),
            "hint": ("…" + val[-4:]) if val and name != "SEC_USER_AGENT" else (val if name == "SEC_USER_AGENT" else None),
        }
    return out


def provider_enabled(name: str) -> bool:
    return bool(get("providers").get(name, True))
