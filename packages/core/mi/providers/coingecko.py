"""CoinGecko – Kryptowährungen (öffentliche API, optional mit Demo-Schlüssel).

Preise sind über Handelsplätze aggregiert und ca. 1 Minute gecacht – keine Börsenkurse.
Nutzungsbedingung: Quellenangabe „Data provided by CoinGecko“.
"""
from __future__ import annotations

from datetime import datetime

from .. import settings_store
from ..util import from_ts, num
from .base import HttpProvider

BASE = "https://api.coingecko.com/api/v3"
NAME = "coingecko"


def _parse_iso(v: str | None) -> datetime | None:
    if not v:
        return None
    try:
        return datetime.fromisoformat(v.replace("Z", "+00:00")).replace(tzinfo=None)
    except ValueError:
        return None


class CoinGecko(HttpProvider):
    name = NAME
    per_minute = 12.0  # öffentliches Limit ist knapp – lieber konservativ
    key_secret = "COINGECKO_API_KEY"

    def headers(self) -> dict[str, str]:
        key = settings_store.get_secret("COINGECKO_API_KEY")
        return {"x-cg-demo-api-key": key} if key else {}

    def markets(self, vs: str = "eur", per_page: int = 50, ids: list[str] | None = None) -> list[dict]:
        params = {"vs_currency": vs, "order": "market_cap_desc", "per_page": per_page, "page": 1,
                  "sparkline": "true", "price_change_percentage": "1h,24h,7d,30d,1y"}
        if ids:
            params["ids"] = ",".join(ids)
        return parse_markets(self.get(f"{BASE}/coins/markets", params))

    def global_stats(self) -> dict:
        return parse_global(self.get(f"{BASE}/global"))

    def global_raw(self) -> dict:
        """Rohes `data`-Objekt von /global (für `data:crypto_global`)."""
        return (self.get(f"{BASE}/global") or {}).get("data") or {}

    def market_chart(self, coin_id: str, days: str | int = 365, vs: str = "eur") -> list[dict]:
        return parse_market_chart(self.get(f"{BASE}/coins/{coin_id}/market_chart", {"vs_currency": vs, "days": days}))


def parse_markets(rows) -> list[dict]:
    out = []
    for r in rows or []:
        price = num(r.get("current_price"))
        # Veränderung 24 h: Prozentwert in der Zielwährung ist maßgeblich. Das absolute Feld price_change_24h ist
        # bei vs_currency ≠ usd die umgerechnete USD-Veränderung und passt nicht zum Prozentwert (gemessen:
        # BTC/EUR 7,60 % aus price_change_24h vs. 7,98 % laut Prozentfeld, Yahoo BTC-EUR 7,96 %).
        pct = num(r.get("price_change_percentage_24h_in_currency"))
        if pct is None:
            pct = num(r.get("price_change_percentage_24h"))
        chg = num(r.get("price_change_24h"))
        ref = None
        if price is not None and pct is not None and pct > -100.0:
            ref = price / (1.0 + pct / 100.0)
            chg = price - ref
        elif price is not None and chg is not None:
            ref = price - chg
        if price is None or not r.get("id"):
            continue
        out.append({
            "id": r.get("id"),
            "symbol": (r.get("symbol") or "").upper(),
            "name": r.get("name"),
            "image": r.get("image"),
            "price": price,
            "change": chg,
            "change_pct": pct,
            # Referenz = Kurs vor 24 h (Kryptomärkte haben keinen Börsenschluss)
            "reference_close": ref,
            "change_1h": num(r.get("price_change_percentage_1h_in_currency")),
            "change_7d": num(r.get("price_change_percentage_7d_in_currency")),
            "change_30d": num(r.get("price_change_percentage_30d_in_currency")),
            "change_1y": num(r.get("price_change_percentage_1y_in_currency")),
            "market_cap": num(r.get("market_cap")),
            "rank": r.get("market_cap_rank"),
            "volume": num(r.get("total_volume")),
            "day_high": num(r.get("high_24h")),
            "day_low": num(r.get("low_24h")),
            "ath": num(r.get("ath")),
            "ath_change_pct": num(r.get("ath_change_percentage")),
            "circulating_supply": num(r.get("circulating_supply")),
            "max_supply": num(r.get("max_supply")),
            "sparkline_7d": [v for v in (num(x) for x in ((r.get("sparkline_in_7d") or {}).get("price") or [])) if v is not None],
            "event_time": _parse_iso(r.get("last_updated")),
        })
    return out


def parse_global(d) -> dict:
    d = (d or {}).get("data") or {}
    return {
        "total_market_cap_eur": num((d.get("total_market_cap") or {}).get("eur")),
        "total_volume_eur": num((d.get("total_volume") or {}).get("eur")),
        "market_cap_change_24h_pct": num(d.get("market_cap_change_percentage_24h_usd")),
        "btc_dominance": num((d.get("market_cap_percentage") or {}).get("btc")),
        "eth_dominance": num((d.get("market_cap_percentage") or {}).get("eth")),
        "active_coins": d.get("active_cryptocurrencies"),
        "updated_at": from_ts(d.get("updated_at")),
    }


def parse_market_chart(d) -> list[dict]:
    """Tagespunkte (bei days > 90) → Schlusskurse je Tag (00:00 UTC), ohne OHLC."""
    prices = (d or {}).get("prices") or []
    vols = {int(t): v for t, v in ((d or {}).get("total_volumes") or [])}
    out = []
    for t, p in prices:
        c = num(p)
        if c is None:
            continue
        out.append({"ts": from_ts(t / 1000.0), "open": None, "high": None, "low": None, "close": c,
                    "adj_close": None, "volume": num(vols.get(int(t)))})
    return out


coingecko = CoinGecko()


def markets(vs: str = "eur", per_page: int = 50, ids: list[str] | None = None) -> list[dict]:
    return coingecko.markets(vs, per_page, ids)


def global_stats() -> dict:
    return coingecko.global_stats()


def global_raw() -> dict:
    return coingecko.global_raw()


def market_chart(coin_id: str, days: str | int = 365, vs: str = "eur") -> list[dict]:
    return coingecko.market_chart(coin_id, days, vs)
