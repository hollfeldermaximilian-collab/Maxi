"""Datenquellen, Entitlements, Quarantäne und Provenienz (F-DATA, Kap. 04/17).

Schlüsselwerte werden NIE ausgeliefert – nur, ob ein Schlüssel gesetzt ist und woher (Oberfläche/Umgebung).
"""
from __future__ import annotations

from datetime import timedelta
from typing import Any, Literal

from fastapi import APIRouter, Depends, Query, Request
from mi import settings_store
from mi.data import read, store
from mi.data.settings import DEFAULTS as DATA_DEFAULTS
from mi.data.settings import cfg as data_cfg
from mi.data.universe import SUFFIX_MIC, ensure_instrument, ensure_venues
from mi.models import ApiUsage, Instrument, Quarantine, Quote
from mi.platform.audit import audit
from mi.providers import registry
from mi.providers.base import ProviderError
from mi.util import clean, utcnow
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..deps import client_ip, current_user, get_db, rate_limit, require_admin
from ..errors import ApiError, not_found
from ..pagination import Page

router = APIRouter(prefix="/data", tags=["Daten"], dependencies=[Depends(current_user)])

DATA_TYPE_LABELS = {
    registry.QUOTES: "Kurse", registry.BARS_DAILY: "Tageskerzen", registry.BARS_INTRADAY: "Intraday",
    registry.FUNDAMENTALS: "Fundamentaldaten", registry.PROFILE: "Profil", registry.CORP_ACTIONS: "Kapitalmaßnahmen",
    registry.NEWS: "Nachrichten", registry.CALENDAR: "Termine", registry.MACRO: "Makro", registry.FILINGS: "Meldungen",
    registry.INSIDER: "Insider", registry.HOLDINGS: "13F-Bestände", registry.FX_REF: "Referenzkurse",
    registry.SEARCH: "Suche",
}


# ------------------------------------------------------------------ Quellen
def _usage(db: Session, days: int = 7) -> dict[str, dict]:
    since = utcnow().date() - timedelta(days=days - 1)
    rows = db.execute(select(ApiUsage.provider, func.sum(ApiUsage.calls), func.sum(ApiUsage.errors),
                             func.sum(ApiUsage.rate_limited), func.sum(ApiUsage.est_cost),
                             func.sum(ApiUsage.input_tokens), func.sum(ApiUsage.latency_ms_sum),
                             func.max(ApiUsage.last_call_at))
                      .where(ApiUsage.day >= since).group_by(ApiUsage.provider)).all()
    today = {r.provider: r for r in db.scalars(select(ApiUsage).where(ApiUsage.day == utcnow().date()))}
    out = {}
    for prov, calls, errors, rl, cost, units, lat, last in rows:
        t = today.get(prov)
        out[prov] = {"calls_7d": int(calls or 0), "errors_7d": int(errors or 0), "rate_limited_7d": int(rl or 0),
                     "cost_7d": float(cost or 0.0), "units_7d": int(units or 0),
                     "avg_latency_ms": round((lat or 0) / calls) if calls else None, "last_call_at": last,
                     "calls_today": int(t.calls) if t else 0, "units_today": int(t.input_tokens or 0) if t else 0,
                     "last_error": t.last_error if t else None}
    # noch nicht gespeicherte Zähler des laufenden Prozesses
    from mi.providers.base import usage

    for (prov, day), b in usage.snapshot().items():
        if day == utcnow().date():
            o = out.setdefault(prov, {"calls_7d": 0, "errors_7d": 0, "rate_limited_7d": 0, "cost_7d": 0.0,
                                      "units_7d": 0, "avg_latency_ms": None, "last_call_at": None, "calls_today": 0,
                                      "units_today": 0, "last_error": None})
            o["calls_today"] += b["calls"]
            o["units_today"] += b["in"]
    return out


def _circuit(provider: str) -> dict | None:
    try:
        from mi.ops.circuit import breaker

        cb = breaker(provider)
        snap = getattr(cb, "snapshot", None)
        s = snap() if callable(snap) else None
        if s is None:
            return {"state": getattr(cb, "state", None)}
        return {"state": s.state, "failures": s.failures, "next_attempt_at": s.next_attempt_at,
                "last_error": s.last_error}
    except Exception:  # noqa: BLE001 – F-OPS optional
        return None


def _key_status(info: registry.ProviderInfo) -> dict:
    names = list(info.extra.get("secrets") or ([info.key_secret] if info.key_secret else []))
    st = settings_store.secret_status()
    return {n: {"set": bool((st.get(n) or {}).get("set")), "origin": (st.get(n) or {}).get("origin")} for n in names}


def _source_row(name: str, usage: dict) -> dict:
    d = registry.as_dict(name)
    info = registry.info(name)
    d["keys"] = _key_status(info)
    d["usage"] = usage.get(name)
    d["circuit"] = _circuit(name)
    d["data_type_labels"] = [DATA_TYPE_LABELS.get(t, t) for t in info.data_types]
    if name == "youtube":
        from mi.providers.youtube import quota

        d["quota"] = quota.snapshot()
    return d


@router.get("/sources")
def sources(db: Session = Depends(get_db)):
    """Alle Anbieter mit Entitlements, Konfigurations-/Aktivzustand, Nutzung und Circuit-Breaker."""
    usage = _usage(db)
    return clean({"items": [_source_row(n, usage) for n in registry.PROVIDERS], "demo_mode": data_cfg().get("demo_mode"),
                  "conservative_delay_minutes": registry.CONSERVATIVE_DELAY})


@router.get("/entitlements")
def entitlements():
    """Matrix Anbieter × Datenart mit Verzögerung je Segment (für die Admin-Ansicht)."""
    types = list(DATA_TYPE_LABELS)
    rows = []
    for n, p in registry.PROVIDERS.items():
        rows.append({"provider": n, "label": p.label, "license": p.license, "active": registry.active(n),
                     "types": {t: (t in p.data_types) for t in types}, "delays": p.delays,
                     "asset_classes": list(p.asset_classes), "regions": list(p.regions), "tested": p.tested})
    return clean({"data_types": [{"key": t, "label": DATA_TYPE_LABELS[t]} for t in types], "rows": rows})


class SourceToggle(BaseModel):
    model_config = ConfigDict(extra="forbid")
    enabled: bool


@router.put("/sources/{name}")
def toggle_source(name: str, body: SourceToggle, request: Request, db: Session = Depends(get_db),
                  user=Depends(require_admin)):
    if name not in registry.PROVIDERS:
        raise not_found("Datenquelle")
    if not registry.implemented(name):
        raise ApiError(409, "nicht_implementiert", "Diese Quelle ist nicht implementiert (kostenpflichtige API)")
    provs = dict(settings_store.get("providers") or {})
    provs[name] = bool(body.enabled)
    settings_store.put("providers", provs)
    audit(db, "data.source_toggle", user_id=user.id, target=name, ip=client_ip(request), enabled=body.enabled)
    db.commit()
    return clean(_source_row(name, _usage(db)))


class DataConfig(BaseModel):
    model_config = ConfigDict(extra="forbid")
    entitlement_overrides: dict[str, dict[str, Any]] | None = None
    quote_priority: dict[str, list[str]] | None = None
    bars_priority: dict[str, list[str]] | None = None
    fundamentals_priority: list[str] | None = None
    crypto_top_n: int | None = Field(default=None, ge=1, le=250)
    crypto_vs: Literal["eur", "usd"] | None = None
    backfill_years: int | None = Field(default=None, ge=1, le=30)
    youtube_daily_units: int | None = Field(default=None, ge=100, le=1_000_000)
    universe_quote_batch: int | None = Field(default=None, ge=5, le=500)
    demo_mode: bool | None = None


@router.get("/config")
def get_config():
    return clean({"value": data_cfg(), "defaults": DATA_DEFAULTS})


@router.put("/config")
def put_config(body: DataConfig, request: Request, db: Session = Depends(get_db), user=Depends(require_admin)):
    patch = body.model_dump(exclude_none=True)
    for key in ("quote_priority", "bars_priority"):
        for seg, lst in (patch.get(key) or {}).items():
            bad = [p for p in lst if p not in registry.PROVIDERS]
            if bad:
                raise ApiError(422, "validierung", f"Unbekannte Anbieter in {key}.{seg}: {', '.join(bad)}")
    for p in patch.get("fundamentals_priority") or []:
        if p not in registry.PROVIDERS:
            raise ApiError(422, "validierung", f"Unbekannter Anbieter: {p}")
    for p, ov in (patch.get("entitlement_overrides") or {}).items():
        if p not in registry.PROVIDERS:
            raise ApiError(422, "validierung", f"Unbekannter Anbieter: {p}")
        for seg, v in (ov.get("delays") or {}).items():
            if v is not None and (not isinstance(v, int) or isinstance(v, bool) or not 0 <= v <= 1440):
                raise ApiError(422, "validierung", f"Verzögerung {p}.{seg}: Minuten 0–1440 oder null (Tagesende)")
    current = data_cfg()
    current.update(patch)
    settings_store.put("data", current)
    if "demo_mode" in patch:
        from mi.data import demo

        if patch["demo_mode"]:
            demo.ensure(db)
        else:
            demo.deactivate(db)
    audit(db, "data.config", user_id=user.id, target="data", ip=client_ip(request), keys=sorted(patch))
    db.commit()
    return clean({"value": data_cfg()})


# ------------------------------------------------------------------ Quarantäne
@router.get("/quarantine")
def quarantine_list(status: Literal["open", "resolved", "all"] = "open", instrument_id: int | None = None,
                    kind: str | None = None, page: Page = Depends(), db: Session = Depends(get_db)):
    stmt = select(Quarantine)
    cnt = select(func.count()).select_from(Quarantine)
    conds = []
    if status == "open":
        conds.append(Quarantine.resolved_at.is_(None))
    elif status == "resolved":
        conds.append(Quarantine.resolved_at.is_not(None))
    if instrument_id is not None:
        conds.append(Quarantine.instrument_id == instrument_id)
    if kind:
        conds.append(Quarantine.kind == kind)
    for c in conds:
        stmt, cnt = stmt.where(c), cnt.where(c)
    rows = list(db.scalars(stmt.order_by(Quarantine.id.desc()).offset(page.offset).limit(page.limit + 1)))
    tickers = {i.id: i.ticker for i in db.scalars(select(Instrument).where(
        Instrument.id.in_({r.instrument_id for r in rows if r.instrument_id})))}
    items = [{"id": r.id, "created_at": r.created_at, "instrument_id": r.instrument_id,
              "ticker": tickers.get(r.instrument_id), "kind": r.kind, "provider": r.provider, "reason": r.reason,
              "code": r.reason.split(":")[0], "payload": r.payload, "resolved_at": r.resolved_at,
              "resolution": r.resolution} for r in rows]
    return clean(page.result(items, int(db.scalar(cnt) or 0)))


class Resolve(BaseModel):
    model_config = ConfigDict(extra="forbid")
    action: Literal["accept", "reject"]
    note: str | None = Field(default=None, max_length=200)


@router.post("/quarantine/{qid}/resolve")
def quarantine_resolve(qid: int, body: Resolve, request: Request, db: Session = Depends(get_db),
                       user=Depends(require_admin)):
    try:
        res = store.resolve_quarantine(db, qid, body.action, body.note, user=getattr(user, "username", None))
    except KeyError:
        raise not_found("Quarantäne-Eintrag") from None
    audit(db, "data.quarantine_resolve", user_id=user.id, target=str(qid), ip=client_ip(request),
          decision=body.action)
    db.commit()
    return clean(res)


# ------------------------------------------------------------------ Provenienz / Status
@router.get("/instruments/{instrument_id}/provenance")
def provenance(instrument_id: int, db: Session = Depends(get_db)):
    inst = db.get(Instrument, instrument_id)
    if inst is None:
        raise not_found("Instrument")
    return store.provenance(db, inst)


@router.get("/status")
def status(db: Session = Depends(get_db)):
    """Kurzüberblick: Instrumente, Kursstatus-Verteilung, offene Quarantäne, Demo-Modus."""
    insts = read.instruments(db)
    qs = read.quotes(db, [i.id for i in insts])
    dist: dict[str, int] = {}
    for i in insts:
        st = ((qs.get(i.id) or {}).get("freshness") or {}).get("status", "keine_quelle")
        dist[st] = dist.get(st, 0) + 1
    by_class: dict[str, int] = {}
    for i in insts:
        by_class[i.asset_class] = by_class.get(i.asset_class, 0) + 1
    return clean({"instruments": len(insts), "by_asset_class": by_class, "freshness": dist,
                  "open_quarantine": store.open_quarantine_count(db), "demo_mode": data_cfg().get("demo_mode"),
                  "active_sources": [n for n in registry.PROVIDERS if registry.active(n)]})


# ------------------------------------------------------------------ Instrument hinzufügen / Backfill
YAHOO_EXCHANGE_MIC = {"GER": "XETR", "XETRA": "XETR", "FRA": "XFRA", "NMS": "XNAS", "NGM": "XNAS", "NCM": "XNAS",
                      "NASDAQ": "XNAS", "NYQ": "XNYS", "NYSE": "XNYS", "PCX": "ARCX", "ASE": "XNYS", "LSE": "XLON",
                      "PAR": "XPAR", "AMS": "XAMS", "BRU": "XBRU", "MIL": "XMIL", "MCE": "XMAD", "HEL": "XHEL",
                      "EBS": "XSWX", "JPX": "XTKS", "HKG": "XHKG", "SHH": "XSHG", "BSE": "XBOM", "CME": "CMES",
                      "NYM": "CMES", "CMX": "CMES", "CBT": "CMES"}
EXCHANGE_WORDS = (("NASDAQ", "XNAS"), ("NEW YORK STOCK EXCHANGE", "XNYS"), ("NYSE ARCA", "ARCX"), ("NYSE", "XNYS"),
                  ("AMEX", "XNYS"), ("XETRA", "XETR"), ("FRANKFURT", "XFRA"), ("LONDON", "XLON"), ("LSE", "XLON"),
                  ("EURONEXT PARIS", "XPAR"), ("EURONEXT AMSTERDAM", "XAMS"), ("EURONEXT BRUSSELS", "XBRU"),
                  ("SIX", "XSWX"), ("SWISS", "XSWX"), ("MILAN", "XMIL"), ("MADRID", "XMAD"), ("TOKYO", "XTKS"),
                  ("HONG KONG", "XHKG"))
TYPE_MAP = {"equity": "stock", "etf": "etf", "index": "index", "currency": "fx", "cryptocurrency": "crypto",
            "future": "commodity", "mutualfund": "fund", "common stock": "stock", "stock": "stock"}


class AddInstrument(BaseModel):
    model_config = ConfigDict(extra="forbid")
    symbol: str = Field(min_length=1, max_length=32, pattern=r"^[A-Za-z0-9.^=\-/:]+$")
    provider: str | None = None
    asset_class: str | None = None
    backfill: bool = True


def mic_for_exchange(name: str | None) -> str | None:
    """Börsenname/-kürzel eines Anbieters → MIC (nur eindeutige Fälle, sonst None)."""
    if not name:
        return None
    up = str(name).strip().upper()
    if up in YAHOO_EXCHANGE_MIC:
        return YAHOO_EXCHANGE_MIC[up]
    for word, mic in EXCHANGE_WORDS:
        if word in up:
            return mic
    return None


def lookup(symbol: str, provider: str | None = None) -> dict | None:
    """Bestätigt ein Symbol bei einer aktiven Quelle und liefert Stammdaten. Ohne Bestätigung: None."""
    order = [provider] if provider else ["fmp", "finnhub", "twelvedata", "yahoo_public", "coingecko"]
    errors = {}
    for p in order:
        if not p or p not in registry.PROVIDERS or not registry.active(p):
            continue
        try:
            found = _lookup_one(p, symbol)
        except ProviderError as exc:
            errors[p] = str(exc)
            continue
        if found:
            found["provider"] = p
            return found
    return {"errors": errors} if errors else None


def _lookup_one(p: str, symbol: str) -> dict | None:
    sym = symbol.strip()
    if p == "yahoo_public":
        from mi.providers import yahoo_public

        res = yahoo_public.chart(sym, range_="5d", interval="1d", events=False)
        meta = res.get("meta") or {}
        if not meta.get("symbol"):
            return None
        ac = TYPE_MAP.get(str(meta.get("instrumentType") or "").lower(), "stock")
        return {"ticker": meta["symbol"].upper().replace("=X", "") if ac == "fx" else meta["symbol"].upper(),
                "name": meta.get("longName") or meta.get("shortName") or meta["symbol"], "asset_class": ac,
                "mic": mic_for_exchange(meta.get("exchangeName")),
                "currency": meta.get("currency"), "symbols": {"yahoo_public": meta["symbol"]}}
    if p == "fmp":
        from mi.providers import fmp

        prof = fmp.profile(sym)
        if not prof or not prof.get("name"):
            return None
        return {"ticker": sym.upper(), "name": prof["name"], "asset_class": "etf" if prof.get("is_etf") else "stock",
                "mic": mic_for_exchange(prof.get("exchange")), "currency": prof.get("currency"),
                "sector": prof.get("sector"), "country": prof.get("country"), "symbols": {"fmp": sym.upper()},
                "profile": prof}
    if p == "finnhub":
        from mi.providers import finnhub

        prof = finnhub.profile(sym)
        if not prof:
            return None
        return {"ticker": sym.upper().replace(".", "-"), "name": prof["name"], "asset_class": "stock",
                "mic": mic_for_exchange(prof.get("exchange")), "currency": prof.get("currency"),
                "country": prof.get("country"), "symbols": {"finnhub": sym.upper()}, "profile": prof}
    if p == "twelvedata":
        from mi.providers import twelvedata

        q = twelvedata.quote(sym)
        if not q:
            return None
        return {"ticker": sym.upper(), "name": q.get("name") or sym, "asset_class": "stock", "mic": q.get("mic"),
                "currency": q.get("currency"), "symbols": {"twelvedata": sym}}
    if p == "coingecko":
        from mi.providers import coingecko

        rows = coingecko.markets("eur", 1, ids=[sym.lower()])
        if not rows:
            return None
        c = rows[0]
        return {"ticker": f"{c['symbol']}-EUR", "name": c["name"], "asset_class": "crypto", "mic": "CRYPTO",
                "currency": "EUR", "symbols": {"coingecko": c["id"]}}
    return None


@router.post("/instruments", dependencies=[Depends(rate_limit("data_add", 20, 60))])
def add_instrument(body: AddInstrument, request: Request, db: Session = Depends(get_db), user=Depends(require_admin)):
    existing = read.instrument(db, body.symbol)
    if existing is not None:
        return clean({"status": "vorhanden", "instrument_id": existing.id, "ticker": existing.ticker})
    found = lookup(body.symbol, body.provider)
    if not found or "ticker" not in found:
        raise ApiError(422, "nicht_gefunden_bei_quelle",
                       "Das Symbol wurde bei keiner aktiven Datenquelle gefunden – es wird nichts angelegt.",
                       (found or {}).get("errors"))
    ticker = found["ticker"]
    ac = body.asset_class or found["asset_class"]
    mic = found.get("mic")
    if not mic and ac in ("stock", "etf"):
        for suf, (m, _ccy) in SUFFIX_MIC.items():
            if ticker.endswith(suf):
                mic = m
    if ac == "fx":
        mic = "FX"
    elif ac == "crypto":
        mic = "CRYPTO"
    from mi.models import Venue

    if mic and db.get(Venue, mic) is None:
        ensure_venues(db, {mic})
        if db.get(Venue, mic) is None:  # kein Börsenkalender für diese MIC
            mic = None
    spec = {"ticker": ticker, "name": found["name"], "asset_class": ac, "mic": mic,
            "currency": (found.get("currency") or "").upper() or None, "country": found.get("country"),
            "region": None, "sector": found.get("sector"), "memberships": ["Eigene"],
            "meta": {"custom": True, "added_via": found["provider"]}, "symbols": found.get("symbols") or {}}
    if spec["currency"] in ("GBP", "GBX") and found.get("currency") in ("GBp", "GBX"):
        spec["currency"] = "GBP"
    inst, _ = ensure_instrument(db, spec)
    if found.get("profile"):
        store.upsert_profile(db, inst, found["profile"], found["provider"])
    job = None
    if body.backfill:
        from mi.data.jobs import request_backfill

        job = request_backfill(db, inst.id)
    audit(db, "data.instrument_add", user_id=user.id, target=ticker, ip=client_ip(request), provider=found["provider"])
    db.commit()
    # erst nach dem Commit: settings_store schreibt über eine eigene Verbindung (SQLite-Sperre)
    uni = dict(settings_store.get("universe") or {})
    custom = [c for c in (uni.get("custom") or []) if isinstance(c, dict) and c.get("ticker") != ticker]
    custom.append({k: spec[k] for k in ("ticker", "name", "asset_class", "mic", "currency", "symbols")})
    uni["custom"] = custom
    settings_store.put("universe", uni)
    return clean({"status": "angelegt", "instrument_id": inst.id, "ticker": inst.ticker, "asset_class": ac,
                  "mic": mic, "source": found["provider"], "backfill_job_id": job.id if job else None,
                  "unofficial": registry.license_for(found["provider"]) == "unofficial"})


@router.post("/backfill/{instrument_id}", dependencies=[Depends(rate_limit("data_backfill", 30, 60))])
def backfill(instrument_id: int, request: Request, years: int = Query(5, ge=1, le=30), db: Session = Depends(get_db),
             user=Depends(require_admin)):
    inst = db.get(Instrument, instrument_id)
    if inst is None:
        raise not_found("Instrument")
    from mi.jobs import enqueue

    job = enqueue(db, "data.backfill_instrument", {"instrument_id": inst.id, "years": years},
                  idem_key=f"data.backfill_instrument:{inst.id}:{utcnow().strftime('%Y-%m-%dT%H:%M')}")
    audit(db, "data.backfill", user_id=user.id, target=inst.ticker, ip=client_ip(request), years=years)
    db.commit()
    return {"status": "eingereiht", "job_id": job.id if job else None, "instrument_id": inst.id}


# ------------------------------------------------------------------ Weitere Quellen (§10)
@router.get("/social/youtube/channels", dependencies=[Depends(rate_limit("yt_search", 10, 60))])
def youtube_channels(q: str = Query(..., min_length=2, max_length=120)):
    """Kanal per @Handle, Kanal-ID/URL (1 Einheit) oder Freitext (Suche, 100 Einheiten)."""
    from mi.providers import youtube

    if not registry.enabled("youtube"):
        raise ApiError(409, "deaktiviert", "YouTube ist in den Einstellungen deaktiviert")
    try:
        items = youtube.find_channel(q)
    except ProviderError as exc:
        raise ApiError(424 if exc.status != 429 else 429, "quelle_fehler", str(exc)) from None
    return clean({"items": items, "quota": youtube.quota.snapshot()})


class SocialTest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    kind: Literal["youtube_channel", "podcast_feed", "reddit_subreddit", "rss_feed"]
    value: str = Field(min_length=2, max_length=500)


@router.post("/social/test", dependencies=[Depends(rate_limit("social_test", 20, 60))])
def social_test(body: SocialTest):
    """Prüft eine Quelle (liefert bis zu 5 Einträge), bevor sie gespeichert wird."""
    try:
        if body.kind == "youtube_channel":
            from mi.providers import youtube

            if youtube.client.api_key():
                items = youtube.channel_videos(body.value, 5)
            else:
                items = youtube.channel_rss(body.value)
        elif body.kind == "podcast_feed":
            from mi.providers import podcasts

            items = podcasts.fetch(body.value)
        elif body.kind == "rss_feed":
            from mi.providers import rss

            items = rss.fetch(body.value, "Test")
        else:
            from mi.providers import reddit

            items = reddit.subreddit_posts(body.value, 5)
    except ProviderError as exc:
        raise ApiError(424, "quelle_fehler", str(exc)) from None
    except Exception as exc:  # noqa: BLE001 – z. B. Netzwerkfehler
        raise ApiError(424, "quelle_fehler", f"Abruf fehlgeschlagen: {type(exc).__name__}") from None
    return clean({"ok": True, "count": len(items), "items": items[:5]})


@router.get("/quotes/{instrument_id}/raw")
def quote_raw(instrument_id: int, db: Session = Depends(get_db)):
    """Gespeicherter Kurs mit vollständiger Provenienz (Diagnose)."""
    q = db.get(Quote, instrument_id)
    inst = db.get(Instrument, instrument_id)
    if inst is None:
        raise not_found("Instrument")
    return clean({"view": read.quote_view(q, inst), "provider": q.provider if q else None,
                  "license": q.license if q else None, "quality_flags": q.quality_flags if q else [],
                  "received_at": q.received_at if q else None})
