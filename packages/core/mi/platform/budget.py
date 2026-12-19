"""Monatsbudget mit weicher und harter Grenze (Kap. 18).

Vertrag (stabil, Eigentümer F-PLATFORM erweitert):
    status(db, category=None) -> {"state": "ok"|"soft"|"hard", "spent_usd", "soft_usd", "hard_usd", ...}
    allow(db, category, expensive=False) -> bool
        - "hard": nichts Kostenpflichtiges mehr (False)
        - "soft": nur nicht-teure Aufgaben (expensive=False) erlaubt
    record(db, provider, cost_usd, *, input_tokens=0, output_tokens=0, latency_ms=0, error=None)
Kosten werden in api_usage je Anbieter und Tag verbucht. Kategorie "ki" = Anbieter
"anthropic"; "daten" = alle übrigen Datenanbieter. "hosting" und "speicher" sind
monatliche Fixkosten, die der Betreiber in den Einstellungen einträgt
(`budget.fixed_costs.hosting_usd`, `budget.fixed_costs.speicher_usd`).
Bei Erreichen der Grenze werden teure Analysen reduziert – Aktualität wird nie vorgetäuscht.
"""
from __future__ import annotations

from datetime import date

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import settings_store
from ..models import ApiUsage, utcnow

KI_PROVIDERS = {"anthropic"}


def _month_start(today: date | None = None) -> date:
    d = today or utcnow().date()
    return d.replace(day=1)


CATEGORIES = ("daten", "ki", "hosting", "speicher")


def fixed_costs() -> dict[str, float]:
    cfg = settings_store.get("budget") or {}
    fc = cfg.get("fixed_costs") or {}
    out = {}
    for cat in ("hosting", "speicher"):
        try:
            out[cat] = max(0.0, float(fc.get(f"{cat}_usd", 0.0) or 0.0))
        except (TypeError, ValueError):
            out[cat] = 0.0
    return out


def spent(db: Session, category: str | None = None, today: date | None = None) -> float:
    """Monatsausgaben (USD). Ohne Kategorie: Summe aus variablen Kosten und Fixkosten."""
    fixed = fixed_costs()
    if category in ("hosting", "speicher"):
        return fixed[category]
    q = select(func.coalesce(func.sum(ApiUsage.est_cost), 0.0)).where(ApiUsage.day >= _month_start(today))
    if category == "ki":
        q = q.where(ApiUsage.provider.in_(KI_PROVIDERS))
    elif category == "daten":
        q = q.where(ApiUsage.provider.not_in(KI_PROVIDERS))
    variable = float(db.scalar(q) or 0.0)
    if category is None:
        return variable + sum(fixed.values())
    return variable


def breakdown(db: Session) -> dict[str, float]:
    return {cat: round(spent(db, cat), 4) for cat in CATEGORIES}


def status(db: Session, category: str | None = None) -> dict:
    cfg = settings_store.get("budget")
    total = spent(db)
    soft, hard = float(cfg["monthly_soft_usd"]), float(cfg["monthly_hard_usd"])
    state = "hard" if total >= hard else ("soft" if total >= soft else "ok")
    out = {"state": state, "spent_usd": round(total, 4), "soft_usd": soft, "hard_usd": hard,
           "month": _month_start().isoformat(), "breakdown": breakdown(db),
           "limits": {k: float(v) for k, v in (cfg.get("categories") or {}).items()}}
    if category:
        cat_limit = float(cfg.get("categories", {}).get(category, hard) or hard)
        cat_spent = spent(db, category)
        out["category"] = {"name": category, "spent_usd": round(cat_spent, 4), "limit_usd": cat_limit}
        if cat_spent >= cat_limit:
            out["state"] = "hard"
    return out


def allow(db: Session, category: str, expensive: bool = False) -> bool:
    st = status(db, category)["state"]
    if st == "hard":
        return False
    if st == "soft" and expensive:
        return False
    return True


def record(db: Session, provider: str, cost_usd: float = 0.0, *, input_tokens: int = 0, output_tokens: int = 0,
           latency_ms: int = 0, error: str | None = None, rate_limited: bool = False, calls: int = 1) -> None:
    today = utcnow().date()
    row = db.get(ApiUsage, (provider, today))
    if row is None:
        row = ApiUsage(provider=provider, day=today, calls=0, errors=0, rate_limited=0, est_cost=0.0,
                       input_tokens=0, output_tokens=0, latency_ms_sum=0)
        db.add(row)
    row.calls = (row.calls or 0) + calls
    row.est_cost = (row.est_cost or 0.0) + float(cost_usd or 0.0)
    row.input_tokens = (row.input_tokens or 0) + input_tokens
    row.output_tokens = (row.output_tokens or 0) + output_tokens
    row.latency_ms_sum = (row.latency_ms_sum or 0) + latency_ms
    row.last_call_at = utcnow()
    if error:
        row.errors = (row.errors or 0) + 1
        row.last_error = error[:500]
    if rate_limited:
        row.rate_limited = (row.rate_limited or 0) + 1
    db.flush()
