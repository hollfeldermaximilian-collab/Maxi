"""Aufbereitung der Fundamentaldaten (Langformat aus `mi.data.read.fundamentals`).

Kanonische Kennzahlen (Namen wie von F-DATA geliefert; Aliase werden normalisiert):
revenue gross_profit operating_income ebit ebitda net_income eps_basic eps_diluted pretax_income income_tax
interest_expense operating_cash_flow capex(+) fcf dividends_paid(+) dividends_per_share depreciation
total_assets total_liabilities total_equity total_debt cash net_debt shares_diluted shares_outstanding
Bank/Versicherung/REIT: net_interest_income cet1_ratio cost_income_ratio npl_ratio combined_ratio solvency_ratio ffo affo
Anbieterkennzahlen (Periode TTM): pe_ttm pb ps ev_ebitda roe roic gross_margin operating_margin net_margin
revenue_growth_yoy eps_growth_yoy dividend_yield payout_ratio debt_to_equity beta market_cap current_ratio
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import date, datetime

import pandas as pd
from sqlalchemy.orm import Session

from ...data import read

ALIASES = {
    "total_revenue": "revenue", "revenues": "revenue", "sales": "revenue", "net_sales": "revenue",
    "net_income_loss": "net_income", "profit": "net_income",
    "free_cash_flow": "fcf", "free_cashflow": "fcf",
    "cash_and_equivalents": "cash", "cash_and_cash_equivalents": "cash",
    "debt": "total_debt", "shares_outstanding_diluted": "shares_diluted", "diluted_shares": "shares_diluted",
    "weighted_average_shares_diluted": "shares_diluted", "weighted_average_shs_out_dil": "shares_diluted",
    "eps": "eps_basic", "dividend_per_share": "dividends_per_share", "dps": "dividends_per_share",
    "capital_expenditure": "capex", "operating_cashflow": "operating_cash_flow", "cfo": "operating_cash_flow",
    "stockholders_equity": "total_equity", "shareholders_equity": "total_equity", "equity": "total_equity",
    "total_stockholders_equity": "total_equity", "income_tax_expense": "income_tax", "tax_expense": "income_tax",
    "income_before_tax": "pretax_income", "depreciation_amortization": "depreciation",
    "depreciation_and_amortization": "depreciation", "pe": "pe_ttm", "pe_ratio": "pe_ttm",
}
FLOW = {"revenue", "gross_profit", "operating_income", "ebit", "ebitda", "net_income", "eps_basic", "eps_diluted",
        "pretax_income", "income_tax", "interest_expense", "operating_cash_flow", "capex", "fcf", "dividends_paid",
        "dividends_per_share", "depreciation", "net_interest_income", "ffo", "affo"}
STOCK = {"total_assets", "total_liabilities", "total_equity", "total_debt", "cash", "net_debt", "shares_diluted",
         "shares_outstanding", "cet1_ratio", "cost_income_ratio", "npl_ratio", "combined_ratio", "solvency_ratio"}
PROVIDER_RATIOS = {"pe_ttm", "pb", "ps", "ev_ebitda", "roe", "roic", "gross_margin", "operating_margin", "net_margin",
                   "revenue_growth_yoy", "eps_growth_yoy", "dividend_yield", "payout_ratio", "debt_to_equity", "beta",
                   "market_cap", "current_ratio"}
LABELS = {
    "revenue": "Umsatz", "gross_profit": "Bruttoergebnis", "operating_income": "Operatives Ergebnis (EBIT)",
    "ebit": "EBIT", "ebitda": "EBITDA", "net_income": "Nettoergebnis", "eps_basic": "EPS (unverwässert)",
    "eps_diluted": "EPS (verwässert)", "pretax_income": "Ergebnis vor Steuern", "income_tax": "Steueraufwand",
    "interest_expense": "Zinsaufwand", "operating_cash_flow": "Operativer Cashflow", "capex": "Investitionen (Capex)",
    "fcf": "Free Cashflow", "dividends_paid": "Gezahlte Dividenden", "dividends_per_share": "Dividende je Aktie",
    "depreciation": "Abschreibungen", "total_assets": "Bilanzsumme", "total_liabilities": "Verbindlichkeiten",
    "total_equity": "Eigenkapital", "total_debt": "Finanzschulden", "cash": "Liquide Mittel",
    "net_debt": "Nettoverschuldung", "shares_diluted": "Aktien (verwässert)", "shares_outstanding": "Aktien im Umlauf",
    "net_interest_income": "Zinsüberschuss", "cet1_ratio": "Harte Kernkapitalquote (CET1)",
    "cost_income_ratio": "Cost-Income-Ratio", "npl_ratio": "NPL-Quote", "combined_ratio": "Schaden-Kosten-Quote",
    "solvency_ratio": "Solvenzquote", "ffo": "FFO", "affo": "AFFO",
}


def canonical(name: str) -> str:
    s = re.sub(r"(?<!^)(?=[A-Z])", "_", str(name)).lower().replace("-", "_").replace(" ", "_")
    s = re.sub(r"_+", "_", s)
    return ALIASES.get(s, s)


@dataclass
class Point:
    metric: str
    value: float
    unit: str | None
    period: str
    period_end: date | None
    filed_at: datetime | None
    provider: str | None
    source_ref: str | None
    revision: int = 0
    derived: bool = False
    note: str | None = None

    def as_dict(self) -> dict:
        return {
            "metric": self.metric, "label": LABELS.get(self.metric, self.metric), "value": self.value,
            "unit": self.unit, "period": self.period, "period_end": self.period_end, "filed_at": self.filed_at,
            "provider": self.provider, "source_ref": self.source_ref, "revision": self.revision,
            "restated": self.revision > 0, "derived": self.derived, "note": self.note,
        }


@dataclass
class FundamentalData:
    annual: dict[str, list[Point]] = field(default_factory=dict)  # aufsteigend nach period_end
    quarterly: dict[str, list[Point]] = field(default_factory=dict)
    ttm: dict[str, Point] = field(default_factory=dict)
    currency: str | None = None

    def latest(self, metric: str) -> Point | None:
        """TTM/LATEST, sonst Summe der letzten 4 Quartale (Flussgrößen), sonst jüngster Wert."""
        if metric in self.ttm:
            return self.ttm[metric]
        q = self.quarterly.get(metric) or []
        if metric in FLOW and len(q) >= 4:
            last4 = q[-4:]
            ends = [p.period_end for p in last4]
            if all(ends) and (ends[-1] - ends[0]).days <= 300:
                return Point(metric, float(sum(p.value for p in last4)), last4[-1].unit, "TTM(Σ4Q)", ends[-1],
                             max((p.filed_at for p in last4 if p.filed_at), default=None), last4[-1].provider,
                             last4[-1].source_ref, max(p.revision for p in last4), True,
                             "Summe der letzten vier Quartale")
        a = self.annual.get(metric) or []
        if metric in STOCK and q and (not a or (q[-1].period_end or date.min) > (a[-1].period_end or date.min)):
            return q[-1]
        return a[-1] if a else (q[-1] if q else None)

    def series(self, metric: str) -> list[Point]:
        return self.annual.get(metric) or []

    def value(self, metric: str) -> float | None:
        p = self.latest(metric)
        return p.value if p else None


def _is_ccy(u: str | None) -> bool:
    return bool(u) and len(u) == 3 and u.isalpha() and u.isupper()


def load(db: Session, instrument_id: int, as_of: datetime | None = None) -> FundamentalData:
    df = read.fundamentals(db, instrument_id, as_of=as_of)
    fd = FundamentalData()
    if df.empty:
        return fd
    ccys: dict[str, int] = {}
    for row in df.to_dict("records"):
        if row.get("value") is None or pd.isna(row["value"]):
            continue
        m = canonical(row["metric"])
        pe = row.get("period_end")
        pe = pe.date() if isinstance(pe, (datetime, pd.Timestamp)) else (pe if isinstance(pe, date) else None)
        fa = row.get("filed_at")
        fa = None if fa is None or (isinstance(fa, float) and pd.isna(fa)) or pd.isna(fa) else pd.Timestamp(fa).to_pydatetime()
        pt = Point(m, float(row["value"]), row.get("unit"), str(row["period"]), pe, fa, row.get("provider"),
                   row.get("source_ref"), int(row.get("revision") or 0))
        if _is_ccy(pt.unit) and m in FLOW | STOCK:
            ccys[pt.unit] = ccys.get(pt.unit, 0) + 1
        per = pt.period.upper()
        if per in ("TTM", "LATEST"):
            prev = fd.ttm.get(m)
            if prev is None or (pt.period_end or date.min) >= (prev.period_end or date.min):
                fd.ttm[m] = pt
        elif per.startswith("FY"):
            fd.annual.setdefault(m, []).append(pt)
        elif per.startswith("Q"):
            fd.quarterly.setdefault(m, []).append(pt)
    for d in (fd.annual, fd.quarterly):
        for m in d:
            # je Periode nur ein Wert (bei mehreren Anbietern: höchste Revision, dann jüngste Einreichung)
            best: dict[str, Point] = {}
            for p in d[m]:
                cur = best.get(p.period)
                if cur is None or (p.revision, p.filed_at or datetime.min) > (cur.revision, cur.filed_at or datetime.min):
                    best[p.period] = p
            d[m] = sorted(best.values(), key=lambda p: (p.period_end or date.min, p.period))
    fd.currency = max(ccys, key=ccys.get) if ccys else None
    # Abgeleiteter Free Cashflow, falls nicht geliefert
    if "fcf" not in fd.annual and "operating_cash_flow" in fd.annual and "capex" in fd.annual:
        capex = {p.period: p for p in fd.annual["capex"]}
        fd.annual["fcf"] = [
            Point("fcf", p.value - abs(capex[p.period].value), p.unit, p.period, p.period_end, p.filed_at, p.provider,
                  p.source_ref, max(p.revision, capex[p.period].revision), True, "Operativer Cashflow − Capex")
            for p in fd.annual["operating_cash_flow"] if p.period in capex]
    if "fcf" not in fd.ttm and "operating_cash_flow" in fd.ttm and "capex" in fd.ttm:
        o, c = fd.ttm["operating_cash_flow"], fd.ttm["capex"]
        fd.ttm["fcf"] = Point("fcf", o.value - abs(c.value), o.unit, o.period, o.period_end, o.filed_at, o.provider,
                              o.source_ref, max(o.revision, c.revision), True, "Operativer Cashflow − Capex")
    return fd
