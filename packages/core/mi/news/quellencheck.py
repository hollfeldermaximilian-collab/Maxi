"""Quellen-Check je Wert: bis zu drei seriöse, unabhängige Quellen zum Nachlesen.

Grundlage sind die gespeicherten Meldungen (Yahoo Finance, RSS-Feeds, Internetberichte, YouTube …) der letzten
Tage mit ihrer Seriositätseinordnung aus `mi.news.credibility`. Ausgewählt wird streng:

* **unabhängig** – Nachrichtenagentur, Zeitung/Artikel, Fachmedium, offizielle Stelle. Pressemitteilungen sind
  Angaben des Unternehmens selbst (wichtig, aber nicht unabhängig); Blogs, Videos, Podcasts, Foren und
  Social Media sind Meinung.
* **seriös** – Einordnung „hoch“ oder „mittel“, kein Verdacht auf eingeschleuste Anweisungen.
* **verschieden** – höchstens eine Meldung je Herausgeber; drei Artikel derselben Zeitung sind keine drei Quellen.

Die Einordnung ist eine Hilfe zum Hinterfragen, kein Wahrheitsurteil. Es werden keine Inhalte erfunden: Fehlen
Quellen, sagt der Check das.
"""
from __future__ import annotations

from datetime import datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Instrument, News, utcnow
from ..util import iso
from . import read as nread
from .credibility import MEDIA_TYPE_LABELS, OPINION_TYPES
from .text import fold

WINDOW_DAYS = 14
MAX_ROWS = 400
TOP = 3
OTHERS = 4
INDEPENDENT_TYPES = ("agentur", "artikel", "fachmedium", "offiziell")
COMPANY_TYPES = ("pressemitteilung",)
SERIOUS_LABELS = ("hoch", "mittel")

AGGREGATORS = {"yahoo_public": "Yahoo Finance", "google_news": "Google News"}

VERDICTS = {
    3: ("gut", "Gut belegt: drei seriöse, voneinander unabhängige Quellen."),
    2: ("teilweise", "Teilweise belegt: zwei seriöse, unabhängige Quellen – eine dritte fehlt noch."),
    1: ("duenn", "Dünn belegt: nur eine seriöse, unabhängige Quelle – mit Vorsicht lesen."),
    0: ("keine", "Keine seriöse, unabhängige Quelle in den letzten 14 Tagen – Meldungen nur mit großer Vorsicht "
                 "lesen."),
}


def kind_of(media_type: str | None) -> str:
    """unabhaengig | firma | meinung | unbekannt"""
    if media_type in INDEPENDENT_TYPES:
        return "unabhaengig"
    if media_type in COMPANY_TYPES:
        return "firma"
    if media_type in OPINION_TYPES:
        return "meinung"
    return "unbekannt"


def publisher_key(n: News) -> str:
    return (n.source_key or fold(n.source or "") or n.url or str(n.id)).lower()


def _flags(n: News) -> dict:
    return dict(n.relevance_factors or {})


def is_serious(n: News) -> bool:
    if kind_of(n.media_type) != "unabhaengig":
        return False
    if (n.credibility_label or "unbekannt") not in SERIOUS_LABELS:
        return False
    return not _flags(n).get("injection_verdacht")


def names_for(inst: Instrument) -> list[str]:
    from .yahoo import short_name

    out = []
    for s in (inst.ticker, short_name(inst.name)):
        s = fold(s or "").strip()
        if len(s) >= 3 and s not in out:
            out.append(s)
    return out


def named_in_title(n: News, names: list[str]) -> bool:
    title = f" {fold(n.title or '')} "
    for s in names:
        if len(s) <= 4:  # kurze Ticker nur als ganzes Wort
            if f" {s} " in title or f"({s})" in title or f" {s}:" in title or f" {s}'" in title:
                return True
        elif s in title:
            return True
    return False


def _ts(n: News) -> datetime:
    return n.published_at or n.received_at or datetime.min


def rank(n: News, names: list[str], now: datetime) -> float:
    """Reihenfolge innerhalb der seriösen Quellen: Seriosität, Bezug zum Wert, Bestätigung, Aktualität."""
    score = float(n.credibility or 0)
    if named_in_title(n, names):
        score += 15
    if (n.credibility_factors or {}).get("cluster_confirmed"):
        score += 10
    age_days = max(0.0, (now - _ts(n)).total_seconds() / 86400)
    return score - min(age_days, WINDOW_DAYS)


def pick(rows: list[News], names: list[str], now: datetime, limit: int, pred) -> list[News]:
    seen: set[str] = set()
    out: list[News] = []
    for n in sorted((r for r in rows if pred(r)), key=lambda r: (-rank(r, names, now), -r.id)):
        key = publisher_key(n)
        if key in seen:
            continue
        seen.add(key)
        out.append(n)
        if len(out) >= limit:
            break
    return out


def _confirmations(n: News, rows: list[News]) -> list[str]:
    """Andere unabhängige Herausgeber, die über dasselbe Ereignis (Cluster) berichten."""
    if not n.cluster_id:
        return []
    own = publisher_key(n)
    names: dict[str, str] = {}
    for r in rows:
        if r.cluster_id == n.cluster_id and r.id != n.id and kind_of(r.media_type) == "unabhaengig":
            k = publisher_key(r)
            if k != own:
                names.setdefault(k, r.source or k)
    return sorted(names.values())[:5]


def questions(n: News, names: list[str], now: datetime, confirmations: list[str]) -> list[str]:
    """Worauf man bei dieser Quelle achten sollte – die Seriosität hinterfragen."""
    out: list[str] = []
    agg = AGGREGATORS.get(n.provider or "")
    if agg:
        out.append(f"Gefunden über {agg}; der Link führt dorthin, Herausgeber ist {n.source or 'unbekannt'}.")
    if n.published_at is None:
        out.append("Veröffentlichungszeit unbekannt.")
    elif now - n.published_at > timedelta(days=7):
        out.append("Älter als eine Woche – auf neuere Entwicklungen prüfen.")
    if not named_in_title(n, names):
        out.append("Der Wert steht nicht in der Überschrift – eventuell nur am Rande erwähnt.")
    if not confirmations:
        out.append("Noch keine zweite unabhängige Quelle zum selben Ereignis gefunden.")
    if (n.language or "").lower() not in ("", "de"):
        out.append(f"Sprache: {n.language.upper()}.")
    if n.info_type in ("geruecht", "prognose", "meinung"):
        out.append({"geruecht": "Enthält Gerüchte – nicht bestätigt.", "prognose": "Enthält Prognosen – kein Fakt.",
                    "meinung": "Überwiegend Meinung."}[n.info_type])
    return out


def item(n: News, names: list[str], now: datetime, rows: list[News], *, with_questions: bool) -> dict:
    cf = n.credibility_factors or {}
    conf = _confirmations(n, rows)
    out = {
        "id": n.id,
        "title": n.title,
        "url": n.url,
        "source": n.source,
        "source_key": n.source_key,
        "provider": n.provider,
        "via": AGGREGATORS.get(n.provider or ""),
        "media_type": n.media_type,
        "media_type_label": MEDIA_TYPE_LABELS.get(n.media_type or "", "unbekannt"),
        "kind": kind_of(n.media_type),
        "language": n.language,
        "published_at": iso(n.published_at),
        "received_at": iso(n.received_at),
        "credibility": {"score": n.credibility, "label": n.credibility_label or "unbekannt",
                        "factors": [f.get("text") for f in cf.get("factors", []) if f.get("text")][:6]},
        "named_in_title": named_in_title(n, names),
        "confirmed_by": conf,
    }
    if with_questions:
        out["questions"] = questions(n, names, now, conf)
    return out


def price_source(db: Session, inst: Instrument) -> dict:
    """Woher der Kurs stammt (Anbieter, Zeitpunkt, Status) und wo man ihn nachprüfen kann."""
    from ..data import ingest
    from ..data import read as dread

    q = dread.quotes(db, [inst.id]).get(inst.id) or {}
    fr = q.get("freshness") or {}
    ysym = ingest.symbol(db, inst, "yahoo_public") if inst.asset_class != "crypto" else None
    out = {"provider": fr.get("provider"), "attribution": q.get("attribution"), "as_of": fr.get("event_time"),
           "status": fr.get("status"), "label": fr.get("label"), "unofficial": bool(fr.get("unofficial")),
           "delay_minutes": fr.get("delay_minutes"), "check_links": []}
    if ysym:
        out["check_links"].append({"label": f"Yahoo Finance: {ysym}",
                                   "url": f"https://finance.yahoo.com/quote/{ysym}",
                                   "note": "inoffizielle Quelle, Kurse teils verzögert"})
    return out


def check(db: Session, inst: Instrument, now: datetime | None = None, days: int = WINDOW_DAYS) -> dict:
    now = now or utcnow()
    since = now - timedelta(days=days)
    stmt = nread.instrument_filter(select(News), inst.id).where(nread.ts_expr() >= since)
    rows = list(db.scalars(stmt.order_by(nread.ts_expr().desc(), News.id.desc()).limit(MAX_ROWS)))
    names = names_for(inst)

    top = pick(rows, names, now, TOP, is_serious)
    taken = {publisher_key(n) for n in top}
    company = pick(rows, names, now, OTHERS, lambda n: kind_of(n.media_type) == "firma")
    opinion = pick(rows, names, now, OTHERS,
                   lambda n: kind_of(n.media_type) == "meinung" and not _flags(n).get("injection_verdacht"))
    weaker = pick(rows, names, now, OTHERS,
                  lambda n: kind_of(n.media_type) in ("unabhaengig", "unbekannt") and not is_serious(n)
                  and publisher_key(n) not in taken)

    level, text = VERDICTS[len(top)]
    counts = {"gesamt": len(rows), "unabhaengig": sum(kind_of(n.media_type) == "unabhaengig" for n in rows),
              "firma": sum(kind_of(n.media_type) == "firma" for n in rows),
              "meinung": sum(kind_of(n.media_type) == "meinung" for n in rows),
              "videos": sum(n.media_type == "video" for n in rows),
              "herausgeber": len({publisher_key(n) for n in rows})}
    return {
        "instrument": {"id": inst.id, "ticker": inst.ticker, "name": inst.name},
        "window_days": days,
        "as_of": iso(now),
        "verdict": {"level": level, "text": text, "count": len(top)},
        "sources": [item(n, names, now, rows, with_questions=True) for n in top],
        "company": [item(n, names, now, rows, with_questions=False) for n in company],
        "opinion": [item(n, names, now, rows, with_questions=False) for n in opinion],
        "weaker": [item(n, names, now, rows, with_questions=False) for n in weaker],
        "counts": counts,
        "price": price_source(db, inst),
        "method": [
            "Gezählt werden nur unabhängige Quellen: Nachrichtenagenturen, Zeitungen, Fachmedien, offizielle Stellen.",
            "Seriosität „hoch“ oder „mittel“ nach Quellentyp, bekanntem Herausgeber, Autor, Interessenkonflikten, "
            "reißerischer Sprache und Bestätigung durch andere Quellen.",
            "Höchstens eine Meldung je Herausgeber.",
            "Pressemitteilungen sind Angaben des Unternehmens; Blogs, Videos und Foren sind Meinung – beides wird "
            "getrennt gezeigt und zählt nicht als unabhängige Quelle.",
            "Eine Einordnung zum Hinterfragen, kein Wahrheitsurteil und keine Anlageberatung.",
        ],
    }
