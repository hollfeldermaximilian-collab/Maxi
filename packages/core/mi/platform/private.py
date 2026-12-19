"""Einmalige Grundeinstellungen der privaten Seite (PRIVATE_MODE).

Auf der privaten Seite ist Yahoo Finance die Hauptquelle für Kurse und Nachrichten (öffentliche
Chart-/Such-Endpunkte ohne Crumb, Lizenz "unofficial", nur für den kleinen, eingeladenen Kreis).
Beim ersten Start im privaten Modus wird der Anbieter-Schalter `providers.yahoo_public` deshalb
einmal eingeschaltet – auch wenn er früher (öffentliche Seite) gespeichert aus war. Danach gilt
wieder allein der Schalter in Einstellungen › Datenquellen: Wer Yahoo dort ausschaltet, bleibt aus.

Stufe 2 legt zusätzlich zwei geprüfte YouTube-Kanäle von Nachrichtensendern an (öffentlicher Kanal-Feed,
nur Titel/Beschreibung/Link). Auch sie lassen sich in den Einstellungen wieder entfernen.

Stufe 3: Yahoo liefert jetzt auch Geschäftszahlen (Aktienanzahl → Marktkapitalisierung, Umsatz, Gewinn …).
Wurden die Prioritätslisten früher in den Einstellungen gespeichert, fehlt Yahoo dort – es wird einmal hinten
angefügt (nur in gespeicherten Listen; die Standardwerte enthalten es bereits).
"""
from __future__ import annotations

import logging

from .. import settings_store
from ..models import utcnow
from .policy import private_mode

log = logging.getLogger("mi.platform.private")

KEY = "private_setup"
VERSION = 3

# Geprüfte YouTube-Kanäle von Nachrichtensendern (Kanal-ID nachgeschlagen). `expect`: Der Feed muss zu diesem
# Sender gehören, sonst werden seine Einträge verworfen – eine falsche ID kann so nichts Fremdes einschleusen.
NEWS_CHANNELS = [
    {"channel_id": "UCrp_UI8XtuYfpiqluWLD7Lw", "name": "CNBC Television", "expect": "CNBC", "lang": "en",
     "note": "Nachrichtensender (vorbelegt für die private Seite)"},
    {"channel_id": "UCIALMKvObZNtJ6AmdCLP7Lg", "name": "Bloomberg Television", "expect": "Bloomberg", "lang": "en",
     "note": "Nachrichtensender (vorbelegt für die private Seite)"},
]

# Wirtschaftsredaktionen, die mit Stufe 2 dazukamen (auch bei früher gespeicherter Feed-Liste ergänzen)
NEW_FEEDS = ("https://www.faz.net/rss/aktuell/wirtschaft/", "https://www.spiegel.de/wirtschaft/index.rss",
             "https://www.n-tv.de/wirtschaft/rss")

settings_store.register_defaults(KEY, {})


def apply_private_defaults() -> bool:
    """Idempotent, je Stufe genau einmal. Gibt True zurück, wenn jetzt etwas eingestellt wurde."""
    if not private_mode():
        return False
    try:
        done = settings_store.get(KEY) or {}
        version = int(done.get("version") or 0)
        if version >= VERSION:
            return False
        state = dict(done)
        if version < 1:  # Stufe 1: Yahoo Finance als Hauptquelle
            provs = dict(settings_store.get("providers") or {})
            provs["yahoo_public"] = True
            settings_store.put("providers", provs)
            state["yahoo_public"] = True
            log.info("Private Seite: Yahoo Finance als Hauptquelle eingeschaltet (einmalig)")
        if version < 2:  # Stufe 2: YouTube-Kanäle seriöser Nachrichtensender
            social = dict(settings_store.get("social_sources") or {})
            chans = [c for c in (social.get("youtube_channels") or []) if isinstance(c, dict)]
            have = {c.get("channel_id") for c in chans}
            added = [dict(c) for c in NEWS_CHANNELS if c["channel_id"] not in have]
            social["youtube_channels"] = chans + added
            settings_store.put("social_sources", social)
            state["youtube_channels"] = [c["name"] for c in added]
            feeds = [f for f in (settings_store.get("rss_feeds") or []) if isinstance(f, dict)]
            urls = {f.get("url") for f in feeds}
            new_feeds = [dict(f) for f in settings_store.DEFAULT_RSS_FEEDS
                         if f["url"] in NEW_FEEDS and f["url"] not in urls]
            if new_feeds:
                settings_store.put("rss_feeds", feeds + new_feeds)
            state["rss_feeds"] = [f["name"] for f in new_feeds]
            log.info("Private Seite: %d YouTube-Nachrichtenkanäle, %d Wirtschaftsfeeds vorbelegt (einmalig)",
                     len(added), len(new_feeds))
        if version < 3:  # Stufe 3: Yahoo in gespeicherten Prioritätslisten ergänzen (Kurse, Kerzen, Geschäftszahlen)
            state["priorities_added"] = _add_yahoo_to_stored_priorities()
        state.update({"version": VERSION, "applied_at": utcnow().isoformat(timespec="seconds")})
        settings_store.put(KEY, state)
        return True
    except Exception:  # noqa: BLE001 – DB evtl. noch nicht migriert; nächster Start versucht es erneut
        log.warning("Private Grundeinstellungen nicht angewendet", exc_info=True)
        return False


def _add_yahoo_to_stored_priorities() -> list[str]:
    """Fügt "yahoo_public" hinten an gespeicherte Prioritätslisten an. Nur der gespeicherte Teil wird geändert –
    Standardwerte bleiben Standardwerte (sonst würden spätere Verbesserungen der Vorgaben eingefroren)."""
    from ..db import session_scope
    from ..models import AppSetting

    with session_scope() as db:
        row = db.get(AppSetting, "data")
        stored = dict(row.value) if row is not None and isinstance(row.value, dict) else None
    if not stored:
        return []
    added: list[str] = []
    for key in ("quote_priority", "bars_priority", "fundamentals_priority"):
        val = stored.get(key)
        if isinstance(val, list) and val and "yahoo_public" not in val:
            stored[key] = [*val, "yahoo_public"]
            added.append(key)
        elif isinstance(val, dict):
            segs = dict(val)
            for seg, lst in val.items():
                if isinstance(lst, list) and lst and "yahoo_public" not in lst:
                    segs[seg] = [*lst, "yahoo_public"]
                    added.append(f"{key}.{seg}")
            stored[key] = segs
    if added:
        settings_store.put("data", stored)
        log.info("Private Seite: Yahoo in gespeicherten Prioritätslisten ergänzt: %s", ", ".join(added))
    return added
