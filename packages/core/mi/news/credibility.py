"""Seriosität von Quellen und Beiträgen (docs/CONTRACTS.md §10).

    rate(db, *, source_key, media_type, source, author=None, text=None, url=None,
         cluster_confirmed=None) -> {"score": 0..100, "label": hoch|mittel|niedrig|unbekannt, "factors": [...]}

Faktoren (jeder mit Wirkung in Punkten, nachvollziehbar in `factors`):
* Quellentyp: offiziell/Behörde > Agentur > Pressemitteilung > etabliertes Medium > Fachmedium >
  Blog/Newsletter > Podcast > Video > Forum > Social; bekannte Domains verfeinern.
* Transparenz: genannter Autor/Kanal.
* Interessenkonflikte: Werbung, Sponsoring, Affiliate-/Partnerlinks, Eigenwerbung für Kurse/Signale/Depots.
* Reißerischkeit: Clickbait-Sprache, Kursversprechen, Großbuchstaben/Ausrufezeichen.
* Bestätigung durch seriöse Quellen im selben Ereigniscluster.
* Trefferbilanz der Quelle aus ausgewerteten Kursaussagen (predictions, source="quelle").
* Manuelle Übersteuerung (`settings_store["credibility"]["overrides"][source_key]`).
Seriosität ist eine Einordnung, kein Wahrheitsurteil.
"""
from __future__ import annotations

import re
from urllib.parse import urlsplit

from sqlalchemy.orm import Session

from .. import settings_store
from . import lexicon
from .text import fold

MEDIA_TYPES = ("offiziell", "pressemitteilung", "agentur", "artikel", "fachmedium", "blog", "newsletter", "podcast",
               "video", "forum", "social")
MEDIA_TYPE_LABELS = {
    "offiziell": "Offizielle Stelle", "pressemitteilung": "Pressemitteilung", "agentur": "Nachrichtenagentur",
    "artikel": "Artikel", "fachmedium": "Fachmedium", "blog": "Blog", "newsletter": "Newsletter",
    "podcast": "Podcast", "video": "Video", "forum": "Forum", "social": "Social Media",
}
BASE_BY_TYPE = {"offiziell": 95, "agentur": 85, "pressemitteilung": 78, "artikel": 65, "fachmedium": 62,
                "blog": 45, "newsletter": 45, "podcast": 40, "video": 35, "forum": 25, "social": 20}
# Inhalte dieser Typen gelten als Meinung/Gerücht, bis eine seriöse Quelle bestätigt
OPINION_TYPES = {"video", "forum", "social", "podcast", "blog", "newsletter"}
OFFICIAL_DOMAINS = {"ecb.europa.eu", "federalreserve.gov", "bundesbank.de", "sec.gov", "destatis.de", "bls.gov",
                    "bea.gov", "eurostat.ec.europa.eu", "bafin.de", "bundesfinanzministerium.de", "imf.org",
                    "worldbank.org", "oecd.org", "europa.eu"}
AGENCY_DOMAINS = {"reuters.com", "apnews.com", "dpa.com", "afp.com", "dpa-afx.de"}
PR_DOMAINS = {"businesswire.com", "prnewswire.com", "globenewswire.com", "dgap.de", "eqs-news.com"}

HIGH, MEDIUM = 70.0, 45.0
# Quellenschlüssel von Aggregatoren für Herausgeber, die (noch) keiner Domain zugeordnet sind
AGGREGATOR_KEYS = {"yahoo_public": "Yahoo Finance"}

_CONFLICT = re.compile(
    r"\b(anzeige|werbung|werbelink|sponsored|gesponsert|sponsor\w*|in kooperation mit|paid partnership|affiliate\w*|"
    r"partnerlink\w*|provisionslink|\*?provision|rabattcode|gutscheincode|promo ?code|discount code|use code|"
    r"link in (der|meiner) (beschreibung|bio)|link in (the )?description|depot eröffnen|depot eroeffnen|kostenloses depot|"
    r"free stocks?|mein (trading-?)?kurs|meinen kurs|coaching|mentoring|signalgruppe|trading-?signale|telegram|"
    r"discord|patreon|onlyfans|abonniere|subscribe for|kanalmitglied|membership)\b", re.I)
_CLICKBAIT = re.compile(
    r"(explodier\w*|raketen?|rocket|🚀|to the moon|moon ?shot|\b\d{2,4}x\b|verzehnfach\w*|vervielfach\w*|"
    r"sichere gewinne|garantiert\w*|guaranteed|geheimtipp|secret|nicht verpassen|don.?t miss|jetzt kaufen|buy now|"
    r"letzte chance|last chance|schockierend|shocking|you won.?t believe|unglaublich|insane|crazy|massive?r? crash|"
    r"crash kommt|millionär|millionaire|reich werden|get rich|skyrocket\w*|next tesla|nächste[rn]? tesla|"
    r"must[- ]buy|all[- ]in|alles verlieren|lose everything|bombe|kursexplosion|vervielfacher)", re.I)


def label_for(score: float | None, known: bool = True) -> str:
    if score is None or not known:
        return "unbekannt"
    if score >= HIGH:
        return "hoch"
    if score >= MEDIUM:
        return "mittel"
    return "niedrig"


def _host(url: str | None) -> str:
    if not url:
        return ""
    try:
        h = (urlsplit(url).hostname or "").lower()
    except ValueError:
        return ""
    return h[4:] if h.startswith("www.") else h


def _in(host: str, domains: set[str]) -> bool:
    return any(host == d or host.endswith("." + d) for d in domains)


def source_key_for(*, provider: str | None, url: str | None = None, channel_id: str | None = None,
                   source: str | None = None, feed_url: str | None = None) -> str | None:
    """Stabiler Schlüssel einer Quelle: youtube:<Kanal>, reddit:r/<sub>, podcast:<Feed-Host> oder domain:<Host>."""
    p = (provider or "").lower()
    if p == "youtube" and channel_id:
        return f"youtube:{channel_id}"
    if p == "reddit" and source:
        return f"reddit:{source.lower()}"
    if p == "podcasts" and (feed_url or url):
        return f"podcast:{_host(feed_url or url) or fold(source or '')}"
    host = _host(url)
    if host:
        return f"domain:{host}"
    if source:
        return f"{p or 'quelle'}:{fold(source)[:120]}"
    return None


def infer_media_type(*, provider: str | None, url: str | None, declared: str | None = None) -> str:
    if declared in MEDIA_TYPES:
        return declared
    p = (provider or "").lower()
    if p == "youtube":
        return "video"
    if p == "reddit":
        return "forum"
    if p == "podcasts":
        return "podcast"
    host = _host(url)
    if _in(host, OFFICIAL_DOMAINS):
        return "offiziell"
    if _in(host, AGENCY_DOMAINS):
        return "agentur"
    if _in(host, PR_DOMAINS):
        return "pressemitteilung"
    if host.endswith(("youtube.com", "youtu.be")):
        return "video"
    if host.endswith(("reddit.com",)):
        return "forum"
    if host.endswith(("x.com", "twitter.com", "facebook.com", "instagram.com", "tiktok.com", "threads.net")):
        return "social"
    if host.endswith(("substack.com", "medium.com", "wordpress.com", "blogspot.com")):
        return "blog"
    return "artikel"


def _registry(db: Session, source_key: str | None):
    if not source_key:
        return None
    from ..models_news import NewsSource

    return db.get(NewsSource, source_key)


def rate(db: Session, *, source_key: str | None, media_type: str | None, source: str | None,
         author: str | None = None, text: str | None = None, url: str | None = None,
         cluster_confirmed: bool | None = None) -> dict:
    cfg = settings_store.get("credibility") or {}
    factors: list[dict] = []
    mt = media_type if media_type in MEDIA_TYPES else None
    known = mt is not None
    # Herausgeber-Domain aus dem Quellenschlüssel zuerst: Bei Aggregatoren (Yahoo Finance) zeigt der Link auf den
    # Aggregator, bewertet wird aber der eigentliche Herausgeber (z. B. domain:reuters.com).
    # Unbekannter Herausgeber über einen Aggregator (z. B. "yahoo_public:<Name>"): weder die Aggregator-Domain noch
    # ein vermuteter Medientyp dürfen ihm Seriosität leihen.
    via = next((name for p, name in AGGREGATOR_KEYS.items() if source_key and source_key.startswith(p + ":")), None)
    host = "" if via else ((source_key[7:] if source_key and source_key.startswith("domain:") else "") or _host(url))

    # 1) Quellentyp (+ bekannte Domains)
    base = float(BASE_BY_TYPE.get(mt or "", 50))
    domain_val = None
    if host:
        for table in (lexicon.CREDIBILITY_BY_DOMAIN,):
            for dom, val in table.items():
                if host == dom or host.endswith("." + dom):
                    domain_val = val * 100
                    break
    if domain_val is not None and mt in (None, "artikel", "fachmedium", "agentur", "offiziell", "pressemitteilung"):
        base = domain_val
        known = True
    elif domain_val is not None and mt in ("blog", "newsletter"):
        base = min(base, domain_val)  # bekannte Meinungsportale nie besser als ein Blog, schwache schlechter
    if via:
        base, known = min(base, 50.0), False
    channel = lexicon.NEWS_CHANNELS.get(source_key[8:]) if source_key and source_key.startswith("youtube:") else None
    if channel is not None and mt == "video":
        base = max(base, channel[1] * 100)
        known = True
    factors.append({"name": "quellentyp", "effect": round(base, 1),
                    "text": f"Quellentyp: {MEDIA_TYPE_LABELS.get(mt or '', 'unbekannt')}"
                            + (f" ({host})" if domain_val is not None else "")
                            + (f" – Kanal des Nachrichtensenders {channel[0]}" if channel else "")
                            + (f" – Herausgeber unbekannt (gefunden über {via})" if via else "")})
    score = base

    # 2) Transparenz
    if author and author.strip():
        score += 5
        factors.append({"name": "transparenz", "effect": 5, "text": "Autor bzw. Kanal genannt"})
    elif mt in OPINION_TYPES:
        score -= 5
        factors.append({"name": "transparenz", "effect": -5, "text": "Kein Autor erkennbar"})

    if text:
        # 3) Interessenkonflikte
        conflicts = sorted({fold(m.group(0)).strip() for m in _CONFLICT.finditer(text)})
        if conflicts:
            eff = -min(30, 15 * len(conflicts))
            score += eff
            factors.append({"name": "interessenkonflikt", "effect": eff,
                            "text": "Hinweise auf Werbung/Eigenwerbung: " + ", ".join(conflicts[:4])})
        # 4) Reißerischkeit
        bait = sorted({fold(m.group(0)).strip() for m in _CLICKBAIT.finditer(text)})
        letters = [c for c in text[:200] if c.isalpha()]
        caps = (sum(1 for c in letters if c.isupper()) / len(letters)) if len(letters) >= 20 else 0.0
        excl = text[:300].count("!")
        n_bait = len(bait) + (1 if caps > 0.5 else 0) + (1 if excl >= 3 else 0)
        if n_bait:
            eff = -min(30, 10 * n_bait)
            score += eff
            detail = bait[:4] + (["GROSSBUCHSTABEN"] if caps > 0.5 else []) + (["!!!"] if excl >= 3 else [])
            factors.append({"name": "reisserisch", "effect": eff, "text": "Reißerische Sprache: " + ", ".join(detail)})

    # 5) Bestätigung durch seriöse Quelle im selben Ereignis
    if cluster_confirmed:
        score += 10
        factors.append({"name": "bestaetigung", "effect": 10, "text": "Inhalt von seriöser Quelle bestätigt"})

    # 6) Trefferbilanz der Quelle
    reg = _registry(db, source_key)
    if reg is not None and (reg.predictions_total or 0) >= 5 and reg.hit_rate is not None:
        eff = round((reg.hit_rate - 0.5) * 40)
        score += eff
        factors.append({"name": "trefferbilanz", "effect": eff,
                        "text": f"Trefferquote {reg.hit_rate * 100:.0f} % aus {reg.predictions_total} ausgewerteten "
                                f"Kursaussagen"})
        known = True

    # 7) Manuelle Übersteuerung
    ov = (cfg.get("overrides") or {}).get(source_key or "")
    if isinstance(ov, (int, float)) and not isinstance(ov, bool):
        ov = {"score": ov}  # Einstellungen erlauben auch eine reine Zahl
    if isinstance(ov, dict) and ov.get("score") is not None:
        try:
            forced = max(0.0, min(100.0, float(ov["score"])))
            factors.append({"name": "uebersteuerung", "effect": round(forced - score, 1),
                            "text": "Manuell festgelegt" + (f": {ov.get('note')}" if ov.get("note") else "")})
            score = forced
            known = True
        except (TypeError, ValueError):
            pass

    score = round(max(0.0, min(100.0, score)), 1)
    return {"score": score, "label": label_for(score, known), "factors": factors, "media_type": mt}


def min_score_for_signals() -> float:
    cfg = settings_store.get("credibility") or {}
    try:
        return float(cfg.get("min_score_for_signals", 40))
    except (TypeError, ValueError):
        return 40.0


def signal_eligible(score: float | None) -> bool:
    """Nur Beiträge ab der Mindestseriosität fließen in Scores, Alarme und Ideen ein."""
    return score is not None and score >= min_score_for_signals()
