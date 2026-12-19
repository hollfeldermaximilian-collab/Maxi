"""Standardeinstellungen des Bereichs Makro/Kalender/Berichte (settings_store Schlüssel "macro")."""
from __future__ import annotations

from .. import settings_store

DEFAULTS = {
    # Ergänzende Serien (z. B. Bundesbank): [{series_id, provider, key, name, unit, frequency, region, category, …}]
    "custom_series": [],
    # Instrumente (Ticker des Instrumentenstamms) als Eingaben für Regime und Stimmungsradar
    "benchmarks": ["^GSPC", "^990100-USD-STRD", "^GDAXI", "^STOXX50E"],
    "vix": ["^VIX"],
    "gold": ["GC=F"],
    "breadth_memberships": ["S&P 500", "DAX"],
    "cyclical_etfs": ["XLK", "XLY", "XLI", "XLF"],
    "defensive_etfs": ["XLP", "XLU", "XLV"],
    # 13F-Melder (SEC CIK). Weitere Investoren können ergänzt werden.
    "institutional_filers": [{"cik": "0001067983", "name": "Berkshire Hathaway Inc"}],
    "insider_max_instruments": 25,
    "calendar_days_ahead": 30,
    "timezone": "Europe/Berlin",
    # Verspätungsschwellen (Stunden nach Termin, ab der eine Meldung als verspätet gilt)
    "late_after_hours": {"earnings": 24, "inflation": 2, "labor": 2, "macro": 6, "central_bank": 2},
    "reports": {
        "enabled": {"morgen": True, "mittag": True, "schluss": True, "woche": True, "monat": True,
                    "quartal": True, "portfolio": True},
        "narrative": True,
        # Morgenideen: Ranglisten, aus denen das Morgenbriefing Ideen übernimmt (Abendvergleich)
        "idea_lists": ["tag", "top10"],
        "max_ideas": 10,
        "max_news": 8,
        "max_events": 25,
    },
}

settings_store.register_defaults("macro", DEFAULTS)


def cfg() -> dict:
    return settings_store.get("macro") or dict(DEFAULTS)
