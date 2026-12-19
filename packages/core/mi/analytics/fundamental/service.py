"""Fundamentalanalyse (Kap. 06): Kennzahlen mit Provenienz, Verhältniszahlen, Faktor-Scores."""
from __future__ import annotations

import math
from datetime import datetime

import numpy as np
from sqlalchemy.orm import Session

from ...data import read
from ...models import CompanyProfile, utcnow
from ...scoring.types import FactorScore
from ...util import clean
from ..fmt import de, pc  # noqa: F401
from .data import LABELS, PROVIDER_RATIOS, FundamentalData, Point, load

BANK_WORDS = ("bank", "banken", "kreditinstitut")
INSURER_WORDS = ("versicher", "insurance", "rück", "reinsurance")
REIT_WORDS = ("reit", "immobilien", "real estate")


def _f(x) -> float | None:
    try:
        v = float(x)
    except (TypeError, ValueError):
        return None
    return None if math.isnan(v) or math.isinf(v) else v


def _ratio(name: str, value: float | None, unit: str, *, note: str | None = None, inputs: list | None = None,
           source: str = "berechnet") -> dict:
    return {"name": name, "value": _f(value), "unit": unit, "note": note, "inputs": inputs or [], "source": source}


def _cagr(series: list[Point], years: int) -> float | None:
    if len(series) < years + 1:
        return None
    a, b = series[-(years + 1)].value, series[-1].value
    if a is None or b is None or a <= 0 or b <= 0:
        return None
    return ((b / a) ** (1.0 / years) - 1.0) * 100.0


def _yoy(series: list[Point]) -> float | None:
    if len(series) < 2:
        return None
    a, b = series[-2].value, series[-1].value
    if not a or a <= 0:
        return None
    return (b / a - 1.0) * 100.0


def classify(inst) -> str:
    text = " ".join(filter(None, [inst.sector or "", inst.industry or "", (inst.meta or {}).get("category", "")])).lower()
    if any(w in text for w in REIT_WORDS) and "reit" in text:
        return "reit"
    if any(w in text for w in INSURER_WORDS):
        return "insurer"
    if any(w in text for w in BANK_WORDS):
        return "bank"
    return "general"


def _price_context(db: Session, inst, fd: FundamentalData) -> dict:
    q = read.quotes(db, [inst.id]).get(inst.id) or {}
    price, pccy = q.get("price"), q.get("currency") or inst.currency
    price_basis = "Kurs"
    if price is None:  # ohne aktuellen Kurs: letzter abgeschlossener Tagesschluss (gekennzeichnet)
        b = read.bars(db, inst.id, "1d", limit=1, complete_only=True, adjusted=False)
        if not b.empty:
            price, price_basis = float(b["close"].iloc[-1]), f"Schlusskurs vom {b.index[-1]:%d.%m.%Y}"
    rccy = fd.currency or pccy
    fx = 1.0
    fx_note = None
    if rccy and pccy and rccy != pccy:
        fx = read.fx_rate(db, rccy, pccy)
        if fx is None:
            fx_note = f"Kein Devisenkurs {rccy}→{pccy} verfügbar – bewertungsbezogene Kennzahlen entfallen."
    return {"price": _f(price), "price_basis": price_basis, "price_currency": pccy, "reporting_currency": rccy,
            "fx": fx, "fx_note": fx_note,
            "market_cap_quote": _f(q.get("market_cap")), "freshness": q.get("freshness")}


def compute_ratios(fd: FundamentalData, ctx: dict, kind: str = "general") -> dict:
    """Verhältniszahlen; nicht sinnvolle Werte werden mit Begründung als None geliefert."""
    v = fd.value
    out: dict[str, dict] = {}
    price, fx = ctx.get("price"), ctx.get("fx")
    shares = v("shares_diluted") or v("shares_outstanding")
    mcap = ctx.get("market_cap_quote")
    if mcap is None and price is not None and shares:
        mcap = price * shares
    out["market_cap"] = _ratio("Marktkapitalisierung", mcap, ctx.get("price_currency") or "",
                               note=None if mcap else "Kurs oder Aktienzahl fehlt")
    rev, ni, ebitda, eq = v("revenue"), v("net_income"), v("ebitda"), v("total_equity")
    debt, cash, fcf, opi = v("total_debt"), v("cash"), v("fcf"), v("operating_income")
    eps = v("eps_diluted") or v("eps_basic")
    pr = fd.ttm  # Anbieterkennzahlen

    def prov(metric: str, name: str, unit: str):
        p = pr.get(metric)
        if p is None:
            return None
        return _ratio(name, p.value, unit, source=f"laut Anbieter {p.provider or ''}".strip())

    valuation_ok = price is not None and fx is not None
    # KGV
    if eps is not None and valuation_ok:
        if eps <= 0:
            out["pe"] = _ratio("KGV", None, "x", note="KGV nicht sinnvoll (negatives oder kein Ergebnis je Aktie)")
        else:
            out["pe"] = _ratio("KGV", price / (eps * fx), "x", inputs=["Kurs", "EPS verwässert (TTM)"])
    elif "pe_ttm" in pr:
        val = pr["pe_ttm"].value
        out["pe"] = _ratio("KGV", val if val and val > 0 else None, "x",
                           note=None if val and val > 0 else "KGV nicht sinnvoll (negatives Ergebnis)",
                           source=f"laut Anbieter {pr['pe_ttm'].provider or ''}".strip())
    elif ni is not None and ni <= 0:
        out["pe"] = _ratio("KGV", None, "x", note="KGV nicht sinnvoll (negatives Ergebnis)")
    elif mcap and fx is not None and ni:
        # ohne Ergebnis je Aktie (z. B. Yahoo ohne Anmeldung): gleichwertig Marktkapitalisierung / Jahresüberschuss
        out["pe"] = _ratio("KGV", mcap / (ni * fx), "x", inputs=["Marktkapitalisierung", "Jahresüberschuss (TTM)"],
                           note="berechnet aus Marktkapitalisierung und Jahresüberschuss")
    else:
        out["pe"] = _ratio("KGV", None, "x", note=ctx.get("fx_note") or "EPS oder Kurs fehlt")
    # KBV, KUV, EV/EBITDA, FCF-Rendite
    if mcap and fx is not None and eq is not None:
        out["pb"] = _ratio("KBV", mcap / (eq * fx) if eq > 0 else None, "x",
                           note=None if eq > 0 else "KBV nicht sinnvoll (negatives Eigenkapital)")
    else:
        out["pb"] = prov("pb", "KBV", "x") or _ratio("KBV", None, "x", note="Eigenkapital oder Marktwert fehlt")
    if mcap and fx is not None and rev:
        out["ps"] = _ratio("KUV", mcap / (rev * fx), "x")
    else:
        out["ps"] = prov("ps", "KUV", "x") or _ratio("KUV", None, "x", note="Umsatz oder Marktwert fehlt")
    net_debt = (debt - cash) if debt is not None and cash is not None else v("net_debt")
    out["net_debt"] = _ratio("Nettoverschuldung", net_debt, fd.currency or "",
                             note=None if net_debt is not None else "Schulden oder liquide Mittel fehlen")
    if kind in ("bank", "insurer"):
        out["ev_ebitda"] = _ratio("EV/EBITDA", None, "x", note="Für Banken/Versicherer nicht aussagekräftig")
    elif mcap and fx is not None and net_debt is not None and ebitda is not None:
        ev = mcap + net_debt * fx
        out["ev"] = _ratio("Unternehmenswert (EV)", ev, ctx.get("price_currency") or "")
        out["ev_ebitda"] = _ratio("EV/EBITDA", ev / (ebitda * fx) if ebitda > 0 else None, "x",
                                  note=None if ebitda > 0 else "EV/EBITDA nicht sinnvoll (negatives EBITDA)")
    else:
        out["ev_ebitda"] = prov("ev_ebitda", "EV/EBITDA", "x") or _ratio("EV/EBITDA", None, "x", note="Daten fehlen")
    out["fcf_yield"] = _ratio("FCF-Rendite", fcf * fx / mcap * 100 if fcf is not None and mcap and fx is not None else None,
                              "%", note=None if fcf is not None else "Free Cashflow fehlt")
    # Margen
    for key, num_, name in (("gross_margin", v("gross_profit"), "Bruttomarge"), ("operating_margin", opi, "Operative Marge"),
                            ("net_margin", ni, "Nettomarge"), ("fcf_margin", fcf, "FCF-Marge")):
        if num_ is not None and rev:
            out[key] = _ratio(name, num_ / rev * 100, "%")
        else:
            out[key] = prov(key, name, "%") or _ratio(name, None, "%", note="Daten fehlen")
    # Renditen
    eq_series = fd.series("total_equity")
    avg_eq = float(np.mean([p.value for p in eq_series[-2:]])) if eq_series else eq
    if ni is not None and avg_eq:
        out["roe"] = _ratio("Eigenkapitalrendite (ROE)", ni / avg_eq * 100 if avg_eq > 0 else None, "%",
                            note=None if avg_eq > 0 else "ROE nicht sinnvoll (negatives Eigenkapital)")
    else:
        out["roe"] = prov("roe", "Eigenkapitalrendite (ROE)", "%") or _ratio("Eigenkapitalrendite (ROE)", None, "%", note="Daten fehlen")
    tax, pretax = v("income_tax"), v("pretax_income")
    tax_rate, tax_note = 0.25, "Steuerquote 25 % angenommen (keine Steuerdaten)"
    if tax is not None and pretax and pretax > 0:
        tax_rate, tax_note = min(max(tax / pretax, 0.0), 0.5), "effektive Steuerquote"
    if kind == "bank":
        out["roic"] = _ratio("ROIC", None, "%", note="Für Banken nicht aussagekräftig")
    elif opi is not None and eq is not None and debt is not None:
        ic = eq + debt - (cash or 0.0)
        out["roic"] = _ratio("Kapitalrendite (ROIC)", opi * (1 - tax_rate) / ic * 100 if ic > 0 else None, "%",
                             note=(tax_note if ic > 0 else "Investiertes Kapital ≤ 0"))
    else:
        out["roic"] = prov("roic", "Kapitalrendite (ROIC)", "%") or _ratio("Kapitalrendite (ROIC)", None, "%", note="Daten fehlen")
    # Verschuldung
    if debt is not None and eq:
        out["debt_to_equity"] = _ratio("Verschuldungsgrad (D/E)", debt / eq if eq > 0 else None, "x",
                                       note=None if eq > 0 else "negatives Eigenkapital")
    else:
        out["debt_to_equity"] = prov("debt_to_equity", "Verschuldungsgrad (D/E)", "x") or _ratio("Verschuldungsgrad (D/E)", None, "x", note="Daten fehlen")
    out["net_debt_ebitda"] = _ratio("Nettoverschuldung/EBITDA",
                                    net_debt / ebitda if net_debt is not None and ebitda and ebitda > 0 else None, "x",
                                    note=None if (net_debt is not None and ebitda and ebitda > 0) else "Daten fehlen oder EBITDA ≤ 0")
    ie = v("interest_expense")
    out["interest_coverage"] = _ratio("Zinsdeckung (EBIT/Zinsen)", opi / abs(ie) if opi is not None and ie else None, "x",
                                      note=None if (opi is not None and ie) else "Daten fehlen")
    # Dividende
    dps = v("dividends_per_share")
    if dps is not None and valuation_ok and price:
        out["dividend_yield"] = _ratio("Dividendenrendite", dps * fx / price * 100, "%")
    else:
        out["dividend_yield"] = prov("dividend_yield", "Dividendenrendite", "%") or _ratio("Dividendenrendite", None, "%", note="Daten fehlen")
    divp = v("dividends_paid")
    if divp is not None and ni is not None:
        out["payout_ratio"] = _ratio("Ausschüttungsquote", abs(divp) / ni * 100 if ni > 0 else None, "%",
                                     note=None if ni > 0 else "nicht sinnvoll (negatives Ergebnis)")
    elif dps is not None and eps:
        out["payout_ratio"] = _ratio("Ausschüttungsquote", dps / eps * 100 if eps > 0 else None, "%",
                                     note=None if eps > 0 else "nicht sinnvoll (negatives Ergebnis)")
    else:
        out["payout_ratio"] = prov("payout_ratio", "Ausschüttungsquote", "%") or _ratio("Ausschüttungsquote", None, "%", note="Daten fehlen")
    # Verwässerung
    sh = fd.series("shares_diluted") or fd.series("shares_outstanding")
    out["dilution_yoy"] = _ratio("Verwässerung (Aktienzahl ggü. Vorjahr)", _yoy(sh), "%",
                                 note=None if len(sh) >= 2 else "Historie der Aktienzahl fehlt")
    out["dilution_3y"] = _ratio("Verwässerung p. a. (3 J.)", _cagr(sh, 3), "%",
                                note=None if len(sh) >= 4 else "weniger als 4 Jahre Historie")
    # Wachstum
    for key, metric, name in (("revenue_growth_yoy", "revenue", "Umsatzwachstum (Vorjahr)"),
                              ("eps_growth_yoy", "eps_diluted", "EPS-Wachstum (Vorjahr)"),
                              ("net_income_growth_yoy", "net_income", "Gewinnwachstum (Vorjahr)")):
        val = _yoy(fd.series(metric))
        out[key] = _ratio(name, val, "%") if val is not None else (prov(key, name, "%") or _ratio(name, None, "%", note="Historie fehlt oder Basis ≤ 0"))
    for key, metric, name in (("revenue_cagr_3y", "revenue", "Umsatzwachstum p. a. (3 J.)"),
                              ("eps_cagr_3y", "eps_diluted", "EPS-Wachstum p. a. (3 J.)"),
                              ("fcf_cagr_3y", "fcf", "FCF-Wachstum p. a. (3 J.)")):
        out[key] = _ratio(name, _cagr(fd.series(metric), 3), "%",
                          note=None if _cagr(fd.series(metric), 3) is not None else "weniger als 4 Jahre Historie oder Werte ≤ 0")
    # Stabilität
    nis = fd.series("net_income")
    if nis:
        pos = sum(1 for p in nis[-10:] if p.value > 0)
        out["positive_years"] = _ratio("Jahre mit Gewinn", pos / len(nis[-10:]) * 100, "%",
                                       note=f"{pos} von {len(nis[-10:])} Geschäftsjahren")
    revs = fd.series("revenue")
    if len(revs) >= 4:
        g = [(b.value / a.value - 1) * 100 for a, b in zip(revs[:-1], revs[1:], strict=False) if a.value > 0]
        out["revenue_growth_volatility"] = _ratio("Schwankung des Umsatzwachstums", float(np.std(g)) if len(g) >= 3 else None,
                                                  "Pp.", note=None if len(g) >= 3 else "zu wenig Historie")
    # Branchenspezifisch (nur wenn Daten vorhanden)
    specific = {}
    if kind == "bank":
        for m, name, unit in (("cet1_ratio", "Harte Kernkapitalquote (CET1)", "%"), ("cost_income_ratio", "Cost-Income-Ratio", "%"),
                              ("npl_ratio", "NPL-Quote", "%"), ("net_interest_income", "Zinsüberschuss", fd.currency or "")):
            if v(m) is not None:
                specific[m] = _ratio(name, v(m), unit)
    if kind == "insurer":
        for m, name in (("combined_ratio", "Schaden-Kosten-Quote"), ("solvency_ratio", "Solvenzquote")):
            if v(m) is not None:
                specific[m] = _ratio(name, v(m), "%")
    if kind == "reit":
        ffo = v("ffo")
        if ffo is not None:
            specific["ffo"] = _ratio("FFO", ffo, fd.currency or "")
            if mcap and fx is not None:
                specific["p_ffo"] = _ratio("Kurs/FFO", mcap / (ffo * fx) if ffo > 0 else None, "x")
    return {"ratios": out, "sector_specific": specific, "tax_rate": tax_rate}


def _fundamentals_source_active() -> bool:
    from ...providers import registry

    return any(registry.FUNDAMENTALS in p.data_types and registry.active(name) for name, p in registry.PROVIDERS.items())


def snapshot(db: Session, instrument_id: int, as_of: datetime | None = None) -> dict:
    inst = read.instrument(db, instrument_id)
    if inst is None:
        return {"available": False, "reason": "Instrument unbekannt", "instrument_id": instrument_id}
    fd = load(db, instrument_id, as_of=as_of)
    base = {"instrument_id": inst.id, "ticker": inst.ticker, "asset_class": inst.asset_class,
            "as_of": as_of or utcnow(), "currency": fd.currency}
    profile = _profile(db, inst)
    if not fd.annual and not fd.quarterly and not fd.ttm:
        if inst.asset_class not in ("stock",):
            reason = "Für diese Anlageklasse gibt es keine Unternehmenskennzahlen."
        elif _fundamentals_source_active():
            reason = "Noch keine Fundamentaldaten – sie kommen mit dem nächsten Abruf der Geschäftszahlen."
        else:
            reason = ("Keine Fundamentaldaten vorhanden – Datenquelle mit Fundamentaldaten (z. B. Yahoo, FMP, Finnhub, "
                      "Alpha Vantage, SEC EDGAR) in Einstellungen › Datenquellen konfigurieren.")
        return clean({**base, "available": False, "reason": reason, "profile": profile})
    kind = classify(inst)
    ctx = _price_context(db, inst, fd)
    calc = compute_ratios(fd, ctx, kind)
    metrics = {}
    for m in sorted(set(fd.annual) | set(fd.quarterly) | set(fd.ttm)):
        if m in PROVIDER_RATIOS:
            continue
        p = fd.latest(m)
        if p is not None:
            metrics[m] = p.as_dict()
    history = {m: [p.as_dict() for p in fd.annual[m][-10:]] for m in fd.annual if m not in PROVIDER_RATIOS}
    restated = sorted({m for m, pts in fd.annual.items() for p in pts if p.revision > 0})
    filed = [p.filed_at for pts in fd.annual.values() for p in pts if p.filed_at]
    providers = sorted({p.provider for pts in list(fd.annual.values()) + list(fd.quarterly.values()) for p in pts if p.provider}
                       | {p.provider for p in fd.ttm.values() if p.provider})
    return clean({
        **base, "available": True, "kind": kind,
        "kind_label": {"bank": "Bank", "insurer": "Versicherer", "reit": "REIT", "general": "Allgemein"}[kind],
        "price_context": ctx, "metrics": metrics, "ratios": calc["ratios"], "sector_specific": calc["sector_specific"],
        "history": history, "restated_metrics": restated,
        "latest_filing": max(filed) if filed else None, "providers": providers, "profile": profile,
        "notes": [n for n in [ctx.get("fx_note")] if n],
        "dcf": _dcf_summary(db, inst.id, kind),
    })


def _dcf_summary(db: Session, iid: int, kind: str) -> dict:
    """DCF mit hergeleiteten Standardannahmen (editierbar über POST /analytics/dcf)."""
    if kind in ("bank", "insurer"):
        return {"available": False, "reason": "Free-Cashflow-DCF für Banken/Versicherer nicht sinnvoll."}
    from .dcf import DcfError, compute, defaults

    try:
        d = defaults(db, iid)
        if not d.get("available"):
            return {"available": False, "reason": d.get("reason")}
        r = compute(d["inputs"])
    except (DcfError, ValueError) as exc:
        return {"available": False, "reason": str(exc)}
    return {"available": True, "per_share": r.get("per_share_price_ccy"), "currency": r.get("price_currency"),
            "per_share_reporting": r.get("per_share"), "reporting_currency": r.get("currency"),
            "upside_pct": r.get("upside_pct"), "wacc": d["inputs"]["wacc"],
            "terminal_growth": d["inputs"]["terminal_growth"], "warnings": r.get("warnings", []),
            "basis": "Standardannahmen aus Daten hergeleitet – Modellwert, kein Kursziel."}


def _profile(db: Session, inst) -> dict | None:
    prof = db.get(CompanyProfile, inst.id)
    if prof is None:
        return None
    data = prof.data or {}
    return {
        "description": prof.description, "website": prof.website, "employees": prof.employees,
        "ipo_date": prof.ipo_date, "management": prof.management or [],
        "business_model": data.get("business_model"), "market_position": data.get("market_position"),
        "peers": data.get("peers") or [], "provider": prof.provider, "received_at": prof.received_at,
        "note": "Qualitative Angaben laut Quelle; keine eigene Bewertung der Managementqualität ohne Belege.",
    }


# --------------------------------------------------------------------------- Faktor-Scores
def _lin(x, x0, x1):
    if x is None:
        return None
    t = (x - x0) / (x1 - x0)
    return float(max(0.0, min(100.0, t * 100.0)))


def _factor(parts: list[tuple[str, float | None, float | None, str]], min_parts: int, reason_prefix: str,
            as_of, src: str) -> FactorScore | None:
    """parts: (Name, Rohwert, Teilscore, Einheit)."""
    valid = [(n, raw, s, u) for n, raw, s, u in parts if s is not None]
    if len(valid) < min_parts:
        return None
    score = float(np.mean([s for _, _, s, _ in valid]))
    bits = []
    for n, raw, _, u in valid[:4]:
        bits.append(f"{n} {de(raw, 1)}{(' ' + u) if u else ''}")
    metrics = [{"name": n, "value": raw, "unit": u, "source": src, "as_of": as_of} for n, raw, _, u in valid]
    return FactorScore(score=round(score, 2), reason=f"{reason_prefix}: " + ", ".join(bits) + ".",
                       metrics=clean(metrics), confidence=round(min(1.0, len(valid) / len(parts)), 2), as_of=as_of)


def factor_scores(db: Session, iid: int, as_of: datetime | None = None) -> dict[str, FactorScore | None]:
    """Fundament, Wachstum, Bewertung, Stabilität (0..100) – None bei unzureichender Datenlage.
    Schwellen sind branchenneutral und in docs/bereiche/F-INSTRUMENT.md dokumentiert."""
    empty = {"fundamental": None, "growth": None, "valuation": None, "stability": None}
    inst = read.instrument(db, iid)
    if inst is None or inst.asset_class != "stock":
        return empty
    fd = load(db, iid, as_of=as_of)
    if not fd.annual and not fd.ttm:
        return empty
    kind = classify(inst)
    ctx = _price_context(db, inst, fd)
    r = compute_ratios(fd, ctx, kind)["ratios"]
    rv = lambda k: (r.get(k) or {}).get("value")  # noqa: E731
    filed = [p.filed_at for pts in fd.annual.values() for p in pts if p.filed_at]
    stamp = as_of or (max(filed) if filed else None)
    src = "Fundamentaldaten (" + ", ".join(sorted({p.provider for p in fd.ttm.values() if p.provider} |
                                                  {p.provider for pts in fd.annual.values() for p in pts if p.provider})) + ")"
    de = rv("debt_to_equity")
    fundamental = _factor([
        ("ROE", rv("roe"), _lin(rv("roe"), 0, 25), "%"),
        ("ROIC", rv("roic"), _lin(rv("roic"), 0, 20), "%"),
        ("Operative Marge", rv("operating_margin"), _lin(rv("operating_margin"), 0, 30), "%"),
        ("FCF-Marge", rv("fcf_margin"), _lin(rv("fcf_margin"), -5, 20), "%"),
        ("Verschuldungsgrad", de, _lin(de, 3.0, 0.0) if kind not in ("bank", "insurer") else None, "x"),
    ], 2, "Qualität", stamp, src)
    growth = _factor([
        ("Umsatz p. a. 3 J.", rv("revenue_cagr_3y"), _lin(rv("revenue_cagr_3y"), -5, 20), "%"),
        ("EPS p. a. 3 J.", rv("eps_cagr_3y"), _lin(rv("eps_cagr_3y"), -10, 25), "%"),
        ("Umsatz ggü. Vorjahr", rv("revenue_growth_yoy"), _lin(rv("revenue_growth_yoy"), -10, 25), "%"),
        ("FCF p. a. 3 J.", rv("fcf_cagr_3y"), _lin(rv("fcf_cagr_3y"), -10, 25), "%"),
    ], 2, "Wachstum", stamp, src)
    pe = rv("pe")
    valuation = _factor([
        ("KGV", pe, _lin(pe, 40, 8) if pe and pe > 0 else None, "x"),
        ("EV/EBITDA", rv("ev_ebitda"), _lin(rv("ev_ebitda"), 25, 5) if (rv("ev_ebitda") or 0) > 0 else None, "x"),
        ("KUV", rv("ps"), _lin(rv("ps"), 10, 0.5) if kind != "bank" else None, "x"),
        ("KBV", rv("pb"), _lin(rv("pb"), 8, 0.8), "x"),
        ("FCF-Rendite", rv("fcf_yield"), _lin(rv("fcf_yield"), 0, 10) if kind != "bank" else None, "%"),
    ], 2, "Bewertung", stamp, src)
    nde = rv("net_debt_ebitda")
    stability = _factor([
        ("Gewinnjahre", rv("positive_years"), rv("positive_years"), "%"),
        ("Schwankung Umsatzwachstum", rv("revenue_growth_volatility"), _lin(rv("revenue_growth_volatility"), 30, 0), "Pp."),
        ("Verwässerung p. a.", rv("dilution_3y"), _lin(rv("dilution_3y"), 5, -2), "%"),
        ("Zinsdeckung", rv("interest_coverage"), _lin(rv("interest_coverage"), 1, 15), "x"),
        ("Nettoverschuldung/EBITDA", nde, 100.0 if nde is not None and nde <= 0 else _lin(nde, 5, 0), "x"),
    ], 2, "Stabilität", stamp, src)
    return {"fundamental": fundamental, "growth": growth, "valuation": valuation, "stability": stability}


def metric_label(m: str) -> str:
    return LABELS.get(m, m)
