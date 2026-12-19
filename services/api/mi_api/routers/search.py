"""Suche (F-DATA): GET /v1/search?q= – Ticker, ISIN, Name (Präfix, enthält, unscharf).

Optional `remote=true`: zusätzlich Anbietersuche (nur aktive, konfigurierte Anbieter); Treffer, die noch nicht
im Bestand sind, tragen `in_db=false` und können über POST /v1/data/instruments aufgenommen werden.
"""
from __future__ import annotations

import difflib
import re

from fastapi import APIRouter, Depends, Query
from mi.data import read
from mi.data.licensing import viewer_privileged
from mi.data.validate import valid_isin
from mi.models import Instrument
from mi.providers import registry
from mi.util import clean
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..deps import get_db, optional_user, rate_limit
from ..errors import ApiError

router = APIRouter(prefix="/search", tags=["Suche"], dependencies=[Depends(optional_user)])

ASSET_CLASSES = {"stock", "etf", "fund", "index", "crypto", "commodity", "fx", "bond", "rate", "volatility"}


def _norm(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", (s or "").lower())


def score(inst: Instrument, q: str) -> float:
    """Relevanz 0..100: exakter Ticker > ISIN > Tickerpräfix > Namenspräfix > enthält > unscharf."""
    qu, qn = q.upper(), _norm(q)
    t = inst.ticker.upper()
    base = t.split(".")[0].lstrip("^")
    name = _norm(inst.name)
    if t == qu or base == qu:
        return 100.0
    if inst.isin and inst.isin == qu:
        return 98.0
    if t.startswith(qu) or base.startswith(qu):
        return 90.0 - min(10, len(t) - len(qu))
    if qn and name.startswith(qn):
        return 80.0
    if qn and qn in name:
        return 70.0
    words = [_norm(w) for w in re.split(r"\s+", inst.name or "") if w]
    best = max((difflib.SequenceMatcher(None, qn, w).ratio() for w in words + [name] if w), default=0.0)
    return round(best * 60.0, 1) if best >= 0.75 else 0.0


@router.get("", dependencies=[Depends(rate_limit("search", 120, 60))])
def search(q: str = Query(..., min_length=1, max_length=64), limit: int = Query(20, ge=1, le=50),
           asset_class: str | None = Query(None), remote: bool = Query(False), db: Session = Depends(get_db)):
    q = q.strip()
    if not q:
        raise ApiError(400, "ungueltig", "Suchbegriff fehlt")
    if asset_class and asset_class not in ASSET_CLASSES:
        raise ApiError(400, "ungueltig", f"Unbekannte Anlageklasse: {asset_class}")
    stmt = select(Instrument).where(Instrument.active.is_(True))
    if asset_class:
        stmt = stmt.where(Instrument.asset_class == asset_class)
    scored = [(score(i, q), i) for i in db.scalars(stmt)]
    hits = sorted([x for x in scored if x[0] > 0], key=lambda x: (-x[0], x[1].ticker))[:limit]
    quotes = read.quotes(db, [i.id for _, i in hits])
    items = []
    for s, i in hits:
        qv = quotes.get(i.id) or {}
        items.append({"instrument_id": i.id, "ticker": i.ticker, "name": i.name, "isin": i.isin,
                      "asset_class": i.asset_class, "mic": i.mic, "currency": i.currency, "sector": i.sector,
                      "memberships": i.memberships or [], "score": s, "in_db": True,
                      "price": qv.get("price"), "change_pct": qv.get("change_pct"),
                      "freshness": (qv.get("freshness") or {}).get("status"),
                      "demo": bool((i.meta or {}).get("demo"))})
    result = {"query": q, "items": items, "isin_valid": valid_isin(q.upper()) if len(q) == 12 else None}
    if remote and viewer_privileged():  # Anbietersuche kostet Kontingent → nur Eigentümer/Admin
        result["remote"] = remote_search(db, q, {i.ticker.upper() for _, i in hits})
    return clean(result)


def remote_search(db: Session, q: str, known: set[str]) -> dict:
    """Anbietersuche über den ersten aktiven Anbieter mit Suchfunktion."""
    errors: dict[str, str] = {}
    for provider in ("fmp", "finnhub", "twelvedata", "yahoo_public"):
        if not registry.active(provider):
            continue
        try:
            rows = _provider_search(provider, q)
        except Exception as exc:  # noqa: BLE001 – Anbieterfehler werden angezeigt, nicht verschluckt
            errors[provider] = str(exc)[:200]
            continue
        items = []
        for r in rows[:15]:
            sym = (r.get("symbol") or "").upper()
            if not sym:
                continue
            existing = read.instrument(db, sym)
            items.append({**r, "provider": provider, "in_db": existing is not None,
                          "instrument_id": existing.id if existing else None,
                          "unofficial": registry.license_for(provider) == "unofficial"})
        return {"provider": provider, "items": items, "errors": errors}
    return {"provider": None, "items": [], "errors": errors,
            "message": "Keine Suchquelle aktiv – Anbieterschlüssel in Einstellungen › Datenquellen hinterlegen"}


def _provider_search(provider: str, q: str) -> list[dict]:
    if provider == "yahoo_public":
        from mi.providers import yahoo_public

        return [{"symbol": r["symbol"], "name": r["name"], "exchange": r.get("exchange"), "type": r.get("type")}
                for r in yahoo_public.search(q, quotes=10).get("quotes") or []]
    import importlib

    mod = importlib.import_module(f"mi.providers.{provider}")
    out = []
    for r in mod.search(q) or []:
        out.append({"symbol": r.get("symbol"), "name": r.get("name") or r.get("description"),
                    "exchange": r.get("exchange") or r.get("mic"), "type": r.get("type"),
                    "currency": r.get("currency")})
    return out
