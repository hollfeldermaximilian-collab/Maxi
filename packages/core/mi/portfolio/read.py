"""Lesender Vertrag für andere Bereiche (docs/CONTRACTS.md §5).

    holdings(db, portfolio_id) -> list[dict]
Jede Zeile: instrument_id, ticker, name, asset_class, sector, currency, quantity (float),
price, market_value (Basiswährung, None ohne Kurs), cost_basis, weight (%), unrealized.
"""
from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Portfolio
from . import service


def _f(x):
    return float(x) if x is not None else None


def holdings(db: Session, portfolio_id: int) -> list[dict]:
    p = db.get(Portfolio, portfolio_id)
    if p is None:
        return []
    out = []
    for r in service.holdings(db, p):
        out.append({k: (_f(v) if k in {"quantity", "price", "market_value", "cost_basis", "avg_cost", "unrealized",
                                       "unrealized_pct", "weight", "day_change", "realized", "dividends", "fx_rate"} else v)
                    for k, v in r.items() if k not in ("lots", "quote")})
    return out


def held_instrument_ids(db: Session, user_id: int | None = None, kind: str = "real") -> set[int]:
    """Alle aktuell gehaltenen Instrumente (z. B. für Alarme/Analysen)."""
    q = select(Portfolio).where(Portfolio.kind == kind)
    if user_id is not None:
        q = q.where(Portfolio.user_id == user_id)
    ids: set[int] = set()
    for p in db.scalars(q):
        ids |= set(service.ledger(db, p.id).open_positions())
    return ids
