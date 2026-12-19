"""Listen je Anlageklasse (ETFs/Fonds, Krypto, Rohstoffe, Devisen, Anleihen/Zinsen)."""
from __future__ import annotations

from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..data import licensing, read
from ..models import AppSetting, Instrument, utcnow
from ..util import num
from .common import load_quotes, period_return, row_view
from .config import ASSET_CLASS_LABELS

ALLOWED = {"etf", "fund", "crypto", "commodity", "fx", "bond", "rate", "volatility", "index", "stock"}
RETURN_PERIODS = ("1w", "1m", "ytd", "1y")
FX_CURRENCIES = ["EUR", "USD", "GBP", "CHF", "JPY", "CNY", "AUD"]


def _is_yield(inst: Instrument) -> bool:
    unit = str((inst.meta or {}).get("unit") or "").lower()
    return inst.asset_class in {"bond", "rate"} and ("rendite" in unit or "%" in unit or inst.currency == "%")


def asset_list(db: Session, asset_classes: list[str], now: datetime | None = None, spark_days: int = 30) -> dict:
    now = now or utcnow()
    bad = [a for a in asset_classes if a not in ALLOWED]
    if bad:
        raise ValueError(f"Unbekannte Anlageklasse: {', '.join(bad)}")
    insts: list[Instrument] = []
    for a in asset_classes:
        insts += read.instruments(db, asset_class=a)
    quotes = load_quotes(db, insts)
    start = min(datetime(now.year, 1, 1), now - timedelta(days=365)) - timedelta(days=12)
    rows = []
    for inst in insts:
        q = quotes.get(inst.id)
        view = row_view(db, inst, q, now)
        df = read.bars(db, inst.id, "1d", start=start, adjusted=True)
        closes = df["close"] if not df.empty else None
        view["returns"] = {p: period_return(closes, p, now, view.get("price")) for p in RETURN_PERIODS}
        view["sparkline"] = [num(v) for v in closes.tail(spark_days).tolist()] if closes is not None else []
        view["category"] = (inst.meta or {}).get("category")
        view["sector"] = inst.sector
        view["country"] = inst.country
        view["region"] = inst.region
        if inst.asset_class == "commodity":
            meta = inst.meta or {}
            view["instrument_type"] = "Future"
            view["contract"] = meta.get("contract") or "Front-Month-Future (rollierend)"
            view["unit"] = meta.get("unit")
        if _is_yield(inst):
            view["is_yield"] = True
            view["change_bp"] = view["change"] * 100.0 if view.get("change") is not None else None
        if inst.asset_class == "crypto":
            meta = inst.meta or {}
            view["rank"] = meta.get("rank") or meta.get("market_cap_rank")
            view["provider_changes"] = meta.get("changes")
        rows.append(view)
    groups: dict[str, list[int]] = {}
    for r in rows:
        key = r.get("category") or ASSET_CLASS_LABELS.get(r.get("asset_class") or "", r.get("asset_class") or "Sonstige")
        groups.setdefault(key, []).append(r["instrument_id"])
    if "crypto" in asset_classes:
        rows.sort(key=lambda r: -(num(r.get("market_cap")) or -1))
    return {"asset_classes": asset_classes, "labels": [ASSET_CLASS_LABELS.get(a, a) for a in asset_classes],
            "as_of": now, "items": rows, "groups": groups, "count": len(rows)}


def _normalize_global(raw: dict, currency: str = "usd") -> dict:
    """CoinGecko-/global-Antwort (roh oder bereits normalisiert) in die Darstellung dieses Bereichs bringen."""
    data = raw.get("data") if isinstance(raw.get("data"), dict) else raw
    if isinstance(data.get("total_market_cap"), (int, float)):
        return dict(data)  # bereits normalisiert
    ccy = currency.lower()
    caps = data.get("total_market_cap") or {}
    vols = data.get("total_volume") or {}
    shares = data.get("market_cap_percentage") or {}
    ts = data.get("updated_at") or data.get("as_of")
    as_of = datetime.fromtimestamp(ts, tz=UTC) if isinstance(ts, (int, float)) else ts
    return {
        "total_market_cap": num(caps.get(ccy)) if isinstance(caps, dict) else None,
        "total_volume": num(vols.get(ccy)) if isinstance(vols, dict) else None,
        "currency": ccy.upper(),
        "market_cap_change_pct_24h": num(data.get(f"market_cap_change_percentage_24h_{ccy}")),
        "active_cryptocurrencies": data.get("active_cryptocurrencies"),
        "markets": data.get("markets"),
        "dominance": [{"ticker": k.upper(), "name": k.upper(), "share_pct": num(v)}
                      for k, v in sorted(shares.items(), key=lambda kv: -(num(kv[1]) or 0)) if num(v) is not None],
        "as_of": as_of,
    }


def crypto_global(db: Session) -> dict:
    """Globale Krypto-Kennzahlen. Bevorzugt die von F-DATA gespeicherte CoinGecko-/global-Antwort;
    sonst aus den erfassten Coins berechnet (klar als Teilmenge gekennzeichnet)."""
    fn = getattr(read, "crypto_global", None)
    if callable(fn):
        try:
            res = fn(db)
            if res and res.get("status") == licensing.STATUS:  # Quelle ohne Anzeigerecht: keine Werte
                return {"source": "anbieter", **res}
            if res:
                return {"source": "anbieter", **_normalize_global(res)}
        except Exception:  # noqa: S110 - Fallback auf eigene Berechnung
            pass
    row = db.scalar(select(AppSetting).where(AppSetting.key == "data:crypto_global"))
    if row is not None and isinstance(row.value, dict) and row.value:
        return {"source": "anbieter", **_normalize_global(row.value)}
    coins = read.instruments(db, asset_class="crypto")
    quotes = load_quotes(db, coins)
    caps = []
    for c in coins:
        q = quotes.get(c.id)
        cap = num(q.market_cap) if q else None
        if cap and cap > 0:
            caps.append((c, cap, q))
    if not caps:
        return {"source": None, "status": "keine_quelle", "reason": "Keine Krypto-Marktkapitalisierungen vorhanden"}
    total = sum(cap for _, cap, _ in caps)
    dom = []
    for c, cap, _q in sorted(caps, key=lambda x: -x[1])[:5]:
        dom.append({"instrument_id": c.id, "ticker": c.ticker, "name": c.name, "share_pct": cap / total * 100.0})
    newest = max((q.event_time for _, _, q in caps if q.event_time), default=None)
    ccy = {q.currency for _, _, q in caps if q.currency}
    return {"source": "berechnet", "scope": f"Summe der {len(caps)} erfassten Coins (nicht der Gesamtmarkt)",
            "total_market_cap": total, "currency": ccy.pop() if len(ccy) == 1 else None,
            "dominance": dom, "as_of": newest}


def fx_matrix(db: Session, currencies: list[str] | None = None, now: datetime | None = None) -> dict:
    now = now or utcnow()
    ccys = [c.upper() for c in (currencies or FX_CURRENCIES)]
    matrix = []
    for base in ccys:
        row = []
        for quote in ccys:
            row.append(1.0 if base == quote else read.fx_rate(db, base, quote))
        matrix.append(row)
    pairs = asset_list(db, ["fx"], now)["items"]
    return {"as_of": now, "currencies": ccys, "matrix": matrix, "pairs": pairs,
            "note": "Kreuzkurse aus direkten oder invertierten Währungspaaren; fehlende Paare bleiben leer."}
