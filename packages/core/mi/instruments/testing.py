"""SYNTHETISCHE Fundamentaldaten für Tests (provider="synthetic"; nie im Normalbetrieb verwenden)."""
from __future__ import annotations

from datetime import date, datetime

from sqlalchemy.orm import Session

from ..models import Fundamental, Instrument

SYNTH = "synthetic"


def make_fundamentals(db: Session, inst: Instrument, *, years: int = 5, last_year: int = 2025, currency: str = "EUR",
                      revenue: float = 1_000.0, growth: float = 0.08, net_margin: float = 0.12,
                      fcf_margin: float = 0.10, shares: float = 100.0, debt: float = 300.0, cash: float = 100.0,
                      equity: float = 800.0, ebitda_margin: float = 0.22, op_margin: float = 0.16,
                      overrides: dict | None = None, revisions: dict | None = None) -> list[Fundamental]:
    """Geschäftsjahre FY(last_year-years+1)…FY(last_year) in Millionen; Werte deterministisch.

    overrides: {(metric, period): value}; revisions: {(metric, period): value} legt Revision 1 an (Restatement).
    """
    rows: list[Fundamental] = []
    overrides = overrides or {}
    for k in range(years):
        fy = last_year - years + 1 + k
        rev = revenue * (1 + growth) ** k
        ni = rev * net_margin
        vals = {
            "revenue": rev, "gross_profit": rev * 0.45, "operating_income": rev * op_margin, "ebitda": rev * ebitda_margin,
            "net_income": ni, "eps_diluted": ni / shares, "eps_basic": ni / shares, "shares_diluted": shares,
            "operating_cash_flow": rev * (fcf_margin + 0.05), "capex": rev * 0.05, "fcf": rev * fcf_margin,
            "total_debt": debt, "cash": cash, "total_equity": equity + 20 * k, "total_assets": 2_000.0,
            "total_liabilities": 1_200.0, "dividends_paid": ni * 0.4, "interest_expense": debt * 0.04,
            "income_tax": ni * 0.3, "pretax_income": ni * 1.3,
        }
        for m, v in vals.items():
            period = f"FY{fy}"
            v = overrides.get((m, period), v)
            if v is None:
                continue
            unit = "shares" if m.startswith("shares") else currency
            rows.append(Fundamental(instrument_id=inst.id, metric=m, period=period, period_end=date(fy, 12, 31),
                                    value=float(v), unit=unit, filed_at=datetime(fy + 1, 3, 1), provider=SYNTH,
                                    revision=0))
    for (m, period), v in (revisions or {}).items():
        fy = int(period[2:6])
        rows.append(Fundamental(instrument_id=inst.id, metric=m, period=period, period_end=date(fy, 12, 31),
                                value=float(v), unit=currency, filed_at=datetime(fy + 1, 6, 1), provider=SYNTH, revision=1))
    db.add_all(rows)
    db.flush()
    return rows
