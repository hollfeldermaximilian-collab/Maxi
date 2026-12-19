"""Instrumentenstamm (Kap. 03/05): kuratiertes Universum → Tabellen `venues`, `instruments`, `instrument_symbols`.

Konventionen (für alle Fachbereiche):
* Aktien/ETFs: Anzeige-Ticker im Yahoo-Stil ("SAP.DE", "AAPL", "BRK-B"); MIC aus Suffix bzw. Notierung.
* Indizes: Ticker "^GDAXI" usw., `asset_class="index"`, `meta.index_code` (DAX, MDAX, SPX, NDX, DJI, MSCIW, SX5E,
  UKX, N225, HSI …), `meta.membership_key` (z. B. "DAX"), `meta.unit="Punkte"`. ETF-Proxys sind eigene
  Instrumente (`asset_class="etf"`, `meta.proxy_for`) und ersetzen nie einen Index.
* Devisen: Ticker "EURUSD" (`asset_class="fx"`, MIC "FX", Währung = Kurswährung).
* Krypto: Ticker "BTC-EUR" (`asset_class="crypto"`, MIC "CRYPTO"), CoinGecko-ID als Anbietersymbol.
* Renditen: `asset_class="rate"`, `meta.unit="Prozent (Rendite)"`. Volatilität: `asset_class="volatility"`.
* Rohstoffe: Front-Month-Futures, `meta.contract`, `meta.unit`, `meta.category`.
* ISIN nur, wenn sicher bekannt – hier keine Vorbelegung; sie wird aus dem Anbieterprofil ergänzt
  (mit Prüfziffernkontrolle).
`ensure_instruments(db)` ist idempotent: legt fehlende Datensätze an, ergänzt Mitgliedschaften/Metadaten,
überschreibt aber keine vom Anbieter ergänzten Felder (ISIN, Branche).
"""
from __future__ import annotations

import logging
from datetime import datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import universe as U
from ..models import Instrument, Venue
from ..util import utcnow
from . import read
from .calendar import venue_info
from .store import set_provider_symbol

log = logging.getLogger(__name__)

VENUE_NAMES = {
    "XETR": "Xetra (Frankfurt)", "XFRA": "Börse Frankfurt", "XNYS": "New York Stock Exchange", "XNAS": "Nasdaq",
    "ARCX": "NYSE Arca", "XLON": "London Stock Exchange", "XPAR": "Euronext Paris", "XAMS": "Euronext Amsterdam",
    "XBRU": "Euronext Brüssel", "XMIL": "Borsa Italiana (Mailand)", "XMAD": "Bolsa de Madrid", "XHEL": "Nasdaq Helsinki",
    "XSWX": "SIX Swiss Exchange", "XTKS": "Tokyo Stock Exchange", "XHKG": "Hong Kong Exchanges",
    "XSHG": "Shanghai Stock Exchange", "XBOM": "BSE (Mumbai)", "CMES": "CME Group (Futures)",
    "XCBF": "Cboe (Indizes/Volatilität)", "FX": "Devisen (24/5)", "CRYPTO": "Krypto (24/7)",
}
SUFFIX_MIC = {".DE": ("XETR", "EUR"), ".PA": ("XPAR", "EUR"), ".AS": ("XAMS", "EUR"), ".BR": ("XBRU", "EUR"),
              ".MI": ("XMIL", "EUR"), ".MC": ("XMAD", "EUR"), ".HE": ("XHEL", "EUR"), ".L": ("XLON", "GBP"),
              ".SW": ("XSWX", "CHF")}
NASDAQ_ETFS = {"QQQ", "TLT", "IEF", "SHY", "SMH"}

# Indizes: Yahoo-Symbol → (index_code, MIC, Währung, membership_key)
INDEX_META = {
    "^GDAXI": ("DAX", "XETR", "EUR", "DAX"), "^MDAXI": ("MDAX", "XETR", "EUR", "MDAX"),
    "^SDAXI": ("SDAX", "XETR", "EUR", None), "^TECDAX": ("TDXP", "XETR", "EUR", None),
    "^GSPC": ("SPX", "XNYS", "USD", "S&P 500"), "^NDX": ("NDX", "XNAS", "USD", "NASDAQ 100"),
    "^IXIC": ("COMP", "XNAS", "USD", None), "^DJI": ("DJI", "XNYS", "USD", None),
    "^RUT": ("RUT", "XNYS", "USD", None), "^990100-USD-STRD": ("MSCIW", "XNYS", "USD", None),
    "^STOXX50E": ("SX5E", "XETR", "EUR", "EURO STOXX 50"), "^STOXX": ("SXXP", "XETR", "EUR", None),
    "^FTSE": ("UKX", "XLON", "GBP", None), "^FCHI": ("CAC", "XPAR", "EUR", None),
    "^N225": ("N225", "XTKS", "JPY", None), "^HSI": ("HSI", "XHKG", "HKD", None),
    "000001.SS": ("SHCOMP", "XSHG", "CNY", None), "^BSESN": ("SENSEX", "XBOM", "INR", None),
}
ETF_PROXY = {"SPY": "SPX", "QQQ": "NDX", "DIA": "DJI", "IWM": "RUT", "EXS1.DE": "DAX", "SXR8.DE": "SPX",
             "EQQQ.DE": "NDX", "EUNL.DE": "MSCIW", "XDWD.DE": "MSCIW"}
COMMODITY_META = {  # Kontrakt, Einheit, Kategorie
    "GC=F": ("Gold-Future (COMEX), Front-Month rollierend", "USD/Feinunze", "Edelmetall"),
    "SI=F": ("Silber-Future (COMEX), Front-Month rollierend", "USD/Feinunze", "Edelmetall"),
    "PL=F": ("Platin-Future (NYMEX), Front-Month rollierend", "USD/Feinunze", "Edelmetall"),
    "HG=F": ("Kupfer-Future (COMEX), Front-Month rollierend", "USD/Pfund", "Industriemetall"),
    "CL=F": ("WTI-Rohöl-Future (NYMEX), Front-Month rollierend", "USD/Barrel", "Energie"),
    "BZ=F": ("Brent-Rohöl-Future (ICE), Front-Month rollierend", "USD/Barrel", "Energie"),
    "NG=F": ("Erdgas-Future Henry Hub (NYMEX), Front-Month rollierend", "USD/MMBtu", "Energie"),
    "ZW=F": ("Weizen-Future (CBOT), Front-Month rollierend", "USD/Scheffel", "Agrar"),
    "ZC=F": ("Mais-Future (CBOT), Front-Month rollierend", "USD/Scheffel", "Agrar"),
    "KC=F": ("Kaffee-Future Arabica (ICE US), Front-Month rollierend", "USD/Pfund", "Agrar"),
    "CC=F": ("Kakao-Future (ICE US), Front-Month rollierend", "USD/Tonne", "Agrar"),
}
# Notierungen in US-Cent ("USX") werden beim Speichern in USD umgerechnet (mi.data.normalize).
RATE_META = {"^IRX": "3M", "^FVX": "5J", "^TNX": "10J", "^TYX": "30J"}
# ECB-Referenzkurse decken diese EUR-Paare ab (neben den Kreuzkursen der Liste)
FX_PAIRS = ["EURUSD", "EURGBP", "EURJPY", "EURCHF", "EURCNY", "EURHKD", "EURINR", "EURCAD", "EURAUD", "EURSEK",
            "EURNOK", "EURDKK", "EURPLN", "GBPUSD", "USDJPY", "USDCHF", "USDCNY", "AUDUSD"]
REGION_BY_COUNTRY = {"USA": "Nordamerika", "Kanada": "Nordamerika", "Japan": "Asien", "Hongkong": "Asien",
                     "China": "Asien", "Indien": "Asien", "Welt": "Welt", "Argentinien": "Lateinamerika"}


def _region(country: str | None, mic: str | None) -> str | None:
    if country in REGION_BY_COUNTRY:
        return REGION_BY_COUNTRY[country]
    if mic in ("XNYS", "XNAS", "ARCX", "XCBF", "CMES"):
        return "Nordamerika"
    if mic in ("XTKS", "XHKG", "XSHG", "XBOM"):
        return "Asien"
    if mic in ("FX", "CRYPTO") or mic is None:
        return None
    return "Europa"


def stock_mic(symbol: str, ndx: bool = False) -> tuple[str, str]:
    for suf, (mic, ccy) in SUFFIX_MIC.items():
        if symbol.endswith(suf):
            return mic, ccy
    return ("XNAS" if ndx else "XNYS"), "USD"


def specs() -> list[dict]:
    """Alle Stamm-Instrumente als Spezifikationen (ohne DB)."""
    out: dict[str, dict] = {}

    def add(ticker: str, **kw):
        cur = out.get(ticker)
        if cur:
            cur["memberships"] = sorted(set(cur["memberships"]) | set(kw.get("memberships") or []))
            return
        kw.setdefault("memberships", [])
        kw.setdefault("meta", {})
        kw.setdefault("symbols", {"yahoo_public": ticker})
        out[ticker] = {"ticker": ticker, **kw}

    for lst, idx in ((U.DAX, "DAX"), (U.MDAX, "MDAX"), (U.EUROSTOXX, "EURO STOXX 50")):
        for sym, name, country, sec in lst:
            mic, ccy = stock_mic(sym)
            add(sym, name=name, asset_class="stock", mic=mic, currency=ccy, country=country,
                region=_region(country, mic), sector=U.SECTORS[sec], memberships=[idx])
    for sym in U.EUROSTOXX_DE:
        if sym in out:
            out[sym]["memberships"] = sorted(set(out[sym]["memberships"]) | {"EURO STOXX 50"})
    for sym, name, sec, idx in U.US:
        mem = ["S&P 500"] + (["NASDAQ 100"] if idx == "ndx" else [])
        if sym in ("PDD", "ARM", "MELI", "SHOP"):
            mem = ["NASDAQ 100"]
        country = {"PDD": "China", "ARM": "Großbritannien", "MELI": "Argentinien", "SHOP": "Kanada"}.get(sym, "USA")
        mic, ccy = stock_mic(sym, ndx=idx == "ndx")
        add(sym, name=name, asset_class="stock", mic=mic, currency=ccy, country=country, region="Nordamerika",
            sector=U.SECTORS[sec], memberships=mem, meta={"mic_source": "kuratiert (Notierung prüfbar über Profil)"})
    for sym, name, country, cat in U.ETFS:
        if "." in sym:
            mic, ccy = stock_mic(sym)
        else:
            mic, ccy = ("XNAS" if sym in NASDAQ_ETFS else "ARCX"), "USD"
        meta = {"category": cat}
        if sym in ETF_PROXY:
            meta["proxy_for"] = ETF_PROXY[sym]
        add(sym, name=name, asset_class="etf", mic=mic, currency=ccy, country=country, region=_region(None, mic),
            sector=None, meta=meta)
    for sym, name, country, _ex, _role in U.INDICES:
        code, mic, ccy, member = INDEX_META[sym]
        meta = {"index_code": code, "unit": "Punkte", "headline": sym in U.HEADLINE_INDICES,
                "license_note": "Indexstände sind lizenzpflichtig; ohne lizenzierte Quelle: keine Quelle"}
        if member:
            meta["membership_key"] = member
        add(sym, name=name, asset_class="index", mic=mic, currency=ccy, country=country,
            region=_region(country, mic), meta=meta)
    for sym, name, country, _ex in U.VOLATILITY:
        add(sym, name=name, asset_class="volatility", mic="XCBF", currency=None, country=country,
            region="Nordamerika", meta={"unit": "Indexpunkte (implizite Volatilität)",
                                        "index_code": sym.lstrip("^")})
    for sym, name, country in U.BONDS:
        add(sym, name=name, asset_class="rate", mic="XCBF", currency=None, country=country, region="Nordamerika",
            meta={"unit": "Prozent (Rendite)", "maturity": RATE_META.get(sym),
                  "category": "Staatsanleihen-Rendite"})
    for pair in FX_PAIRS:
        base, quote = pair[:3], pair[3:]
        add(pair, name=f"{base}/{quote}", asset_class="fx", mic="FX", currency=quote, country=None, region=None,
            meta={"base": base, "quote": quote, "unit": f"{quote} je {base}"},
            symbols={"yahoo_public": f"{pair}=X", "twelvedata": f"{base}/{quote}"})
    add("DXY", name="US-Dollar-Index", asset_class="index", mic="FX", currency=None, country="USA",
        region="Nordamerika", meta={"index_code": "DXY", "unit": "Punkte", "category": "Währungsindex"},
        symbols={"yahoo_public": "DX-Y.NYB"})
    for sym, name, _cat in U.COMMODITIES:
        contract, unit, cat = COMMODITY_META[sym]
        add(sym, name=name, asset_class="commodity", mic="CMES", currency="USD", country=None, region=None,
            meta={"contract": contract, "unit": unit, "category": cat})
    return list(out.values())


# ------------------------------------------------------------------ Handelsplätze
def ensure_venues(db: Session, mics: set[str] | None = None, years: int = 2) -> int:
    """Legt Handelsplätze an bzw. aktualisiert Zeiten/Feiertage aus dem Börsenkalender (idempotent)."""
    wanted = set(VENUE_NAMES) | (mics or set())
    n = 0
    for mic in sorted(wanted):
        info = venue_info(mic, years)
        if info is None:
            continue
        v = db.get(Venue, mic)
        if v is None:
            v = Venue(mic=mic, name=VENUE_NAMES.get(mic, mic), timezone=info["timezone"],
                      open_time=info["open_time"] or "00:00", close_time=info["close_time"] or "00:00")
            db.add(v)
            n += 1
        v.timezone = info["timezone"]
        v.open_time = info["open_time"] or v.open_time
        v.close_time = info["close_time"] or v.close_time
        v.lunch = info["lunch"]
        v.pre_open = info["pre_open"]
        v.post_close = info["post_close"]
        v.holidays = info["holidays"]
        v.meta = {**(v.meta or {}), **info["meta"], "updated_at": utcnow().isoformat()}
    db.flush()
    return n


# ------------------------------------------------------------------ Instrumente
def ensure_instrument(db: Session, spec: dict) -> tuple[Instrument, bool]:
    inst = db.scalar(select(Instrument).where(Instrument.ticker == spec["ticker"]))
    created = inst is None
    if created:
        inst = Instrument(ticker=spec["ticker"], name=spec["name"], asset_class=spec["asset_class"],
                          mic=spec.get("mic"), currency=spec.get("currency"), country=spec.get("country"),
                          region=spec.get("region"), sector=spec.get("sector"), isin=spec.get("isin"),
                          memberships=list(spec.get("memberships") or []), meta=dict(spec.get("meta") or {}),
                          active=True)
        db.add(inst)
        db.flush()
    else:
        # kuratierte Felder aktualisieren, vom Anbieter ergänzte Felder nicht überschreiben
        inst.memberships = sorted(set(inst.memberships or []) | set(spec.get("memberships") or []))
        inst.meta = {**(inst.meta or {}), **(spec.get("meta") or {})}
        for f in ("mic", "currency", "region", "country", "sector"):
            if getattr(inst, f) is None and spec.get(f) is not None:
                setattr(inst, f, spec[f])
        if inst.asset_class != spec["asset_class"]:
            log.warning("Anlageklasse von %s weicht ab (%s → %s)", inst.ticker, inst.asset_class, spec["asset_class"])
            inst.asset_class = spec["asset_class"]
    for prov, sym in (spec.get("symbols") or {}).items():
        set_provider_symbol(db, inst, prov, sym)
    return inst, created


def ensure_instruments(db: Session, include_custom: bool = True) -> dict:
    """Idempotent: Handelsplätze + Stamm-Instrumente + Anbietersymbole. Rückgabe: Zähler."""
    started = datetime.now()
    sp = specs()
    venues = ensure_venues(db, {s["mic"] for s in sp if s.get("mic")})
    created = 0
    for s in sp:
        _, c = ensure_instrument(db, s)
        created += int(c)
    if include_custom:
        created += _ensure_custom(db)
    db.flush()
    return {"venues_created": venues, "instruments": len(sp), "instruments_created": created,
            "seconds": round((datetime.now() - started).total_seconds(), 2)}


def _ensure_custom(db: Session) -> int:
    """Vom Nutzer hinzugefügte Instrumente (settings "universe".custom = [{ticker, name, asset_class, mic, …}])."""
    from .. import settings_store

    try:
        custom = (settings_store.get("universe") or {}).get("custom") or []
    except Exception:  # noqa: BLE001
        return 0
    n = 0
    for c in custom:
        if not isinstance(c, dict) or not c.get("ticker") or not c.get("asset_class"):
            continue
        spec = {"ticker": c["ticker"], "name": c.get("name") or c["ticker"], "asset_class": c["asset_class"],
                "mic": c.get("mic"), "currency": c.get("currency"), "country": c.get("country"),
                "region": _region(c.get("country"), c.get("mic")), "sector": c.get("sector"),
                "memberships": ["Eigene"], "meta": {"custom": True, **(c.get("meta") or {})},
                "symbols": c.get("symbols") or {}}
        if spec["mic"] and db.get(Venue, spec["mic"]) is None:
            ensure_venues(db, {spec["mic"]})
            if db.get(Venue, spec["mic"]) is None:
                spec["mic"] = None
        _, created = ensure_instrument(db, spec)
        n += int(created)
    return n


def ensure_crypto(db: Session, coins: list[dict], vs: str = "EUR") -> list[Instrument]:
    """Krypto-Instrumente aus CoinGecko-Marktdaten anlegen/aktualisieren (Ticker "BTC-EUR")."""
    if db.get(Venue, "CRYPTO") is None:  # Erststart ohne Stammdaten
        ensure_venues(db)
    out = []
    stable = {"USDT", "USDC", "DAI", "FDUSD", "TUSD", "USDE", "PYUSD", "USDS"}
    for c in coins:
        sym = (c.get("symbol") or "").upper()
        if not sym or not c.get("id"):
            continue
        ticker = f"{sym}-{vs.upper()}"
        existing = db.scalar(select(Instrument).where(Instrument.ticker == ticker))
        if existing is not None and existing.asset_class == "crypto":
            current = read.provider_symbol(db, existing.id, "coingecko")
            if current and current != c["id"]:
                continue  # gleiches Kürzel, anderer Coin → nicht vermischen
        meta = {"rank": c.get("rank"), "category": "Stablecoin" if sym in stable else "Kryptowährung"}
        if c.get("image"):
            meta["image"] = c["image"]
        inst, _ = ensure_instrument(db, {"ticker": ticker, "name": c.get("name") or sym, "asset_class": "crypto",
                                         "mic": "CRYPTO", "currency": vs.upper(), "country": None, "region": None,
                                         "meta": meta, "memberships": ["Krypto"],
                                         "symbols": {"coingecko": c["id"], "yahoo_public": ticker}})
        out.append(inst)
    return out
