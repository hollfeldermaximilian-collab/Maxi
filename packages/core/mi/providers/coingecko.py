"""CoinGecko – Kryptowährungen (öffentliche API, optional mit Demo-Schlüssel)."""
from __future__ import annotations

from .. import settings_store
from ..util import from_ts, num
from .base import HttpProvider

BASE = "https://api.coingecko.com/api/v3"


class CoinGecko(HttpProvider):
    name = "coingecko"
    per_minute = 12.0  # öffentliches Limit ist knapp – lieber konservativ

    def headers(self) -> dict[str, str]:
        key = settings_store.get_secret("COINGECKO_API_KEY")
        return {"x-cg-demo-api-key": key} if key else {}

    def markets(self, vs: str = "eur", per_page: int = 50) -> list[dict]:
        rows = self.get(f"{BASE}/coins/markets", {
            "vs_currency": vs, "order": "market_cap_desc", "per_page": per_page, "page": 1,
            "sparkline": "true", "price_change_percentage": "1h,24h,7d,30d,1y",
        })
        out = []
        for r in rows or []:
            price = num(r.get("current_price"))
            chg = num(r.get("price_change_24h"))
            out.append({
                "id": r.get("id"),
                "symbol": (r.get("symbol") or "").upper(),
                "name": r.get("name"),
                "image": r.get("image"),
                "price": price,
                "change": chg,
                "change_pct": num(r.get("price_change_percentage_24h")),
                "prev_close": (price - chg) if price is not None and chg is not None else None,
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
                "sparkline_7d": [num(v) for v in ((r.get("sparkline_in_7d") or {}).get("price") or [])],
                "last_updated": r.get("last_updated"),
            })
        return out

    def global_stats(self) -> dict:
        d = (self.get(f"{BASE}/global") or {}).get("data") or {}
        return {
            "total_market_cap_eur": num((d.get("total_market_cap") or {}).get("eur")),
            "total_volume_eur": num((d.get("total_volume") or {}).get("eur")),
            "market_cap_change_24h_pct": num(d.get("market_cap_change_percentage_24h_usd")),
            "btc_dominance": num((d.get("market_cap_percentage") or {}).get("btc")),
            "eth_dominance": num((d.get("market_cap_percentage") or {}).get("eth")),
            "active_coins": d.get("active_cryptocurrencies"),
            "updated_at": from_ts(d.get("updated_at")),
        }

    def market_chart(self, coin_id: str, days: str | int = 365, vs: str = "eur") -> list[dict]:
        d = self.get(f"{BASE}/coins/{coin_id}/market_chart", {"vs_currency": vs, "days": days})
        prices = d.get("prices") or []
        vols = {int(t): v for t, v in (d.get("total_volumes") or [])}
        out = []
        for t, p in prices:
            out.append({"ts": from_ts(t / 1000.0), "close": num(p), "volume": num(vols.get(int(t)))})
        return out


coingecko = CoinGecko()
