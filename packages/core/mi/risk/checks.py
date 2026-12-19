"""Risikomanager-Prüfungen vor Veröffentlichung einer Idee (Kap. 15) – Vertrag für F-RANKING.

    pre_publication(db, instrument_id, position_value, portfolio_id=None) -> list[dict]
Jeder Befund: {"code", "severity": "blocker" | "warnung", "message", "value", "limit"}.
Ein Blocker bedeutet: Idee nicht veröffentlichen bzw. nur „in Prüfung“.
"""
from __future__ import annotations

from datetime import timedelta

from sqlalchemy.orm import Session

from ..data import read
from ..models import Instrument, Portfolio, Quote, utcnow
from ..portfolio import config as pconfig


def pre_publication(db: Session, instrument_id: int, position_value: float, portfolio_id: int | None = None) -> list[dict]:
    cfg = pconfig.get()["pre_publication"]
    issues: list[dict] = []
    inst = db.get(Instrument, instrument_id)
    if inst is None:
        return [{"code": "instrument_unbekannt", "severity": "blocker", "message": "Instrument unbekannt",
                 "value": None, "limit": None}]
    q = db.get(Quote, instrument_id)
    qv = read.quote_view(q, inst)
    status = qv["freshness"]["status"]
    if status in ("keine_quelle", "veraltet"):
        issues.append({"code": "daten_veraltet", "severity": "blocker",
                       "message": f"Kursdaten {qv['freshness']['label'].lower()} – keine Veröffentlichung",
                       "value": status, "limit": None})
    # Liquidität: Ø Tagesumsatz (20 Tage) in EUR
    turnover = None
    df = read.bars(db, instrument_id, "1d", start=utcnow() - timedelta(days=45), adjusted=False)
    if not df.empty:
        sub = df.tail(20)
        tv = (sub["close"] * sub["volume"]).dropna()
        if len(tv):
            fx = read.fx_rate(db, inst.currency or "EUR", "EUR") if (inst.currency or "EUR") != "EUR" else 1.0
            turnover = float(tv.mean()) * fx if fx else None
    if turnover is None and inst.asset_class in ("stock", "etf", "fund", "crypto"):
        issues.append({"code": "liquiditaet_unbekannt", "severity": "warnung",
                       "message": "Handelsumsatz unbekannt – Liquidität nicht prüfbar", "value": None, "limit": None})
    elif turnover is not None:
        if turnover < cfg["min_turnover_eur"]:
            issues.append({"code": "illiquide", "severity": "blocker",
                           "message": f"Ø Tagesumsatz {turnover:,.0f} EUR unter Mindestumsatz",
                           "value": turnover, "limit": cfg["min_turnover_eur"]})
        part = position_value / turnover if turnover else None
        if part is not None and part > cfg["max_adv_participation"]:
            issues.append({"code": "position_zu_gross_fuer_liquiditaet", "severity": "blocker",
                           "message": f"Position entspricht {part * 100:.1f} % des Tagesumsatzes",
                           "value": part, "limit": cfg["max_adv_participation"]})
        elif part is not None and part > cfg["warn_adv_participation"]:
            issues.append({"code": "liquiditaet_eng", "severity": "warnung",
                           "message": f"Position entspricht {part * 100:.1f} % des Tagesumsatzes",
                           "value": part, "limit": cfg["warn_adv_participation"]})
    if portfolio_id is not None:
        p = db.get(Portfolio, portfolio_id)
        if p is not None:
            from ..portfolio import service

            summ, rows, _ = service.summary(db, p)
            value = float(summ["value"])
            existing = next((float(r["market_value"] or 0) for r in rows if r["instrument_id"] == instrument_id), 0.0)
            if value > 0:
                share = (existing + position_value) / (value + position_value)
                limit = cfg["max_position_pct"] / 100
                if share > limit:
                    issues.append({"code": "positionslimit", "severity": "blocker",
                                   "message": f"Position wäre {share * 100:.1f} % des Depots (Limit {limit * 100:.0f} %)",
                                   "value": share, "limit": limit})
    return issues
