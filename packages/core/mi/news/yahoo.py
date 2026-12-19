"""Yahoo-Finance-Nachrichten je Wertpapier (private Seite).

Quelle ist der öffentliche Such-Endpunkt von Yahoo Finance (ohne Crumb/Cookie, siehe
`mi.providers.yahoo_public.search`). Yahoo bündelt dort Meldungen vieler Herausgeber – Reuters,
Pressemitteilungsdienste, Fachportale, Börsenblogs. Die Links führen auf finance.yahoo.com; bewertet
wird aber der **eigentliche Herausgeber**: `source_key` = dessen Domain, damit die Seriosität
(`mi.news.credibility`) zwischen Nachrichtenagentur, Pressemitteilung und Meinungsblog unterscheidet.

Abgelegt werden nur Metadaten (Titel, Herausgeber, Zeit, Link) – kein Artikeltext.
"""
from __future__ import annotations

import logging
import re
from datetime import datetime, timedelta

from sqlalchemy.orm import Session

from ..models import Instrument, utcnow
from ..models_news import NewsFeedState
from .text import fold

log = logging.getLogger("mi.news.yahoo")

PROVIDER = "yahoo_public"
LICENSE = "unofficial"
INTERVAL = 1800  # je Wert höchstens alle 30 Minuten
MAX_CALLS = 20  # je Lauf (Yahoo-Limiter erlaubt 90/min)
NEWS_PER_CALL = 20  # mehr Treffer bringen auch Agenturen/Fachmedien (Barron's, MT Newswires …)

# Herausgeber (wie Yahoo sie nennt, Kleinbuchstaben ohne Akzente) → (Domain, Medientyp)
PUBLISHERS: dict[str, tuple[str, str]] = {
    "reuters": ("reuters.com", "agentur"),
    "associated press": ("apnews.com", "agentur"),
    "ap": ("apnews.com", "agentur"),
    "afp": ("afp.com", "agentur"),
    "dpa-afx": ("dpa-afx.de", "agentur"),
    "bloomberg": ("bloomberg.com", "artikel"),
    "financial times": ("ft.com", "artikel"),
    "the wall street journal": ("wsj.com", "artikel"),
    "wsj": ("wsj.com", "artikel"),
    "barron's": ("barrons.com", "artikel"),
    "barrons": ("barrons.com", "artikel"),
    "barrons.com": ("barrons.com", "artikel"),
    "mt newswires": ("mtnewswires.com", "agentur"),
    "power magazine": ("powermag.com", "fachmedium"),
    "cnbc": ("cnbc.com", "artikel"),
    "marketwatch": ("marketwatch.com", "artikel"),
    "fortune": ("fortune.com", "artikel"),
    "business insider": ("businessinsider.com", "artikel"),
    "quartz": ("qz.com", "artikel"),
    "the new york times": ("nytimes.com", "artikel"),
    "cnn business": ("cnn.com", "artikel"),
    "morningstar": ("morningstar.com", "fachmedium"),
    "investopedia": ("investopedia.com", "fachmedium"),
    "kiplinger": ("kiplinger.com", "fachmedium"),
    "investor's business daily": ("investors.com", "fachmedium"),
    "yahoo finance": ("yahoo.com", "artikel"),
    "yahoo finance video": ("yahoo.com", "video"),
    "coindesk": ("coindesk.com", "fachmedium"),
    "decrypt": ("decrypt.co", "fachmedium"),
    "thestreet": ("thestreet.com", "fachmedium"),
    "benzinga": ("benzinga.com", "fachmedium"),
    "zacks": ("zacks.com", "blog"),
    "motley fool": ("fool.com", "blog"),
    "the motley fool": ("fool.com", "blog"),
    "seeking alpha": ("seekingalpha.com", "blog"),
    "simply wall st.": ("simplywall.st", "blog"),
    "simply wall st": ("simplywall.st", "blog"),
    "tipranks": ("tipranks.com", "blog"),
    "gurufocus.com": ("gurufocus.com", "blog"),
    "gurufocus": ("gurufocus.com", "blog"),
    "insider monkey": ("insidermonkey.com", "blog"),
    "24/7 wall st.": ("247wallst.com", "blog"),
    "tikr": ("tikr.com", "blog"),
    "barchart": ("barchart.com", "blog"),
    "marketbeat": ("marketbeat.com", "blog"),
    "stocktwits": ("stocktwits.com", "blog"),
    "investor's business daily video": ("investors.com", "video"),
    "the telegraph": ("telegraph.co.uk", "artikel"),
    "the guardian": ("theguardian.com", "artikel"),
    "bbc": ("bbc.com", "artikel"),
    "handelsblatt": ("handelsblatt.com", "artikel"),
    "investorplace": ("investorplace.com", "blog"),
    "the globe and mail": ("theglobeandmail.com", "artikel"),
    "fox business": ("foxbusiness.com", "artikel"),
    "sherwood news": ("sherwood.news", "artikel"),
    "the information": ("theinformation.com", "artikel"),
    "axios": ("axios.com", "artikel"),
    "investing.com": ("investing.com", "artikel"),
    "pr newswire": ("prnewswire.com", "pressemitteilung"),
    "globenewswire": ("globenewswire.com", "pressemitteilung"),
    "business wire": ("businesswire.com", "pressemitteilung"),
    "accesswire": ("accesswire.com", "pressemitteilung"),
    "access newswire": ("accesswire.com", "pressemitteilung"),
    "newsfile": ("newsfilecorp.com", "pressemitteilung"),
    "eqs": ("eqs-news.com", "pressemitteilung"),
}

_LEGAL = re.compile(r"\b(ag|se|kgaa|co|inc|corp|corporation|plc|n\.?v|s\.?a|ltd|limited|holding|holdings|group|"
                    r"class [a-c]|vz|st|& co\.?)\b\.?", re.I)


def publisher_info(publisher: str | None) -> tuple[str | None, str | None]:
    """(Domain, Medientyp) des Herausgebers – (None, None), wenn unbekannt."""
    key = fold(publisher or "").strip()
    return PUBLISHERS.get(key, (None, None))


def short_name(name: str | None) -> str:
    """„Siemens Aktiengesellschaft“ → „Siemens“; für die Suche nach Nachrichten."""
    s = re.sub(r"aktiengesellschaft", "", name or "", flags=re.I)
    s = _LEGAL.sub(" ", s)
    s = re.sub(r"[^\w&.\- ]+", " ", s)
    return re.sub(r"\s+", " ", s).strip(" .-")


def query_for(inst: Instrument, yahoo_symbol: str | None) -> str:
    """Suchbegriff: US-Ticker direkt (liefert die meisten Treffer), sonst der Firmenname."""
    sym = (yahoo_symbol or inst.ticker or "").strip()
    if sym and "." not in sym and not sym.startswith("^") and "=" not in sym:
        return sym
    return short_name(inst.name) or sym


def symbols_for(inst: Instrument, yahoo_symbol: str | None) -> set[str]:
    out = {s.upper() for s in (yahoo_symbol, inst.ticker) if s}
    out |= {s.split(".")[0] for s in list(out) if "." in s}
    return out


def is_relevant(item: dict, symbols: set[str], name: str) -> bool:
    """Gehört die Meldung zu diesem Wert? Yahoo nennt betroffene Ticker; sonst muss der Name im Titel stehen."""
    related = {str(t).upper() for t in (item.get("related") or [])}
    if related & symbols:
        return True
    n = fold(name)
    return len(n) >= 4 and n in fold(item.get("title") or "")


def to_item(raw: dict, instrument_id: int) -> dict:
    publisher = (raw.get("source") or "").strip() or "Yahoo Finance"
    domain, mtype = publisher_info(publisher)
    published = raw.get("published_at")
    return {
        "url": raw.get("url"),
        "title": raw.get("title"),
        "source": publisher,
        "author": publisher,
        "published_at": published.isoformat() if isinstance(published, datetime) else published,
        "instrument_ids": [instrument_id],
        "media_type": mtype,
        # Bewertet wird der Herausgeber, nicht der Yahoo-Link
        "source_key": f"domain:{domain}" if domain else f"{PROVIDER}:{fold(publisher)[:100]}",
        "language": "en",
    }


def company_news(db: Session, instrument_ids: list[int], *, priority: set[int] | None = None,
                 now: datetime | None = None, max_calls: int = MAX_CALLS) -> dict:
    """Yahoo-Nachrichten für die angegebenen Werte – rotierend, zuerst `priority` (Watchlist/Portfolio)."""
    from ..data import read as dread
    from ..providers import yahoo_public as y
    from .pipeline import ingest_items

    now = now or utcnow()
    if not y.enabled():
        return {"status": "nicht_verfuegbar", "calls": 0, "new": 0}
    priority = priority or set()
    last: dict[int, datetime] = {}
    for iid in instrument_ids:
        st = db.get(NewsFeedState, f"yahoo:company:{iid}")
        last[iid] = st.last_fetch_at if st and st.last_fetch_at else datetime.min
    order = sorted(instrument_ids, key=lambda i: (i not in priority, last[i]))
    calls, new_ids, errors = 0, [], 0
    for iid in order:
        if calls >= max_calls:
            break
        if last[iid] > now - timedelta(seconds=INTERVAL):
            continue
        inst = db.get(Instrument, iid)
        if inst is None:
            continue
        ysym = dread.provider_symbol(db, iid, PROVIDER)
        q = query_for(inst, ysym)
        if not q:
            continue
        key = f"yahoo:company:{iid}"
        st = db.get(NewsFeedState, key)
        if st is None:
            st = NewsFeedState(key=key, name=f"Yahoo Finance: {inst.ticker}", provider=PROVIDER, license=LICENSE)
            db.add(st)
        st.last_fetch_at = now
        calls += 1
        try:
            res = y.search(q, quotes=0, news=NEWS_PER_CALL)
        except Exception as exc:  # noqa: BLE001 – eine Quelle darf den Lauf nicht abbrechen
            errors += 1
            st.consecutive_errors = (st.consecutive_errors or 0) + 1
            st.error = type(exc).__name__
            continue
        syms = symbols_for(inst, ysym)
        items = [to_item(n, iid) for n in res.get("news") or [] if is_relevant(n, syms, short_name(inst.name))]
        with db.begin_nested():
            stats = ingest_items(db, items, provider=PROVIDER, license=LICENSE, now=now)
        st.last_ok_at, st.error, st.consecutive_errors = now, None, 0
        st.items_last, st.items_new_last = len(items), stats.new
        new_ids.extend(stats.new_ids)
    db.flush()
    return {"status": "ok", "calls": calls, "new": len(new_ids), "errors": errors, "new_ids": new_ids[:500]}


def default_universe(db: Session, limit: int = 400) -> list[int]:
    """Aktien des Instrumentenstamms (aktiv) – Grundlage, wenn niemand eine Watchlist pflegt."""
    from sqlalchemy import select

    return [int(i) for i in db.scalars(select(Instrument.id).where(Instrument.active.is_(True),
                                                                   Instrument.asset_class == "stock")
                                       .order_by(Instrument.id).limit(limit))]
