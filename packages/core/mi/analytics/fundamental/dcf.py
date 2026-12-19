"""Discounted-Cashflow-Modell, Multiples und Methodenvergleich (Kap. 06).

Formeln (verbindlich lt. Pflichtenheft):
    EV           = Σ_{t=1..n} FCF_t / (1+WACC)^t + TV / (1+WACC)^n
    TV           = FCF_{n+1} / (WACC − g)        nur wenn WACC > g
    Eigenkapital = EV − Nettoverschuldung ± Anpassungen
    Wert je Aktie = Eigenkapital / verwässerte Aktienzahl
Alle Prozentwerte als Dezimalzahl (0,08 = 8 %).
"""
from __future__ import annotations

from ..fmt import de, pc  # noqa: F401

import math
from datetime import datetime, timedelta

import numpy as np
import pandas as pd
from sqlalchemy import select
from sqlalchemy.orm import Session

from ... import settings_store
from ...data import read
from ...models import CorporateAction, Instrument
from ...util import clean
from .data import load
from .service import _price_context, classify, compute_ratios

WACC_STEPS = [-0.02, -0.01, 0.0, 0.01, 0.02]
G_STEPS = [-0.01, -0.005, 0.0, 0.005, 0.01]
BENCHMARKS = [("DAX", "^GDAXI"), ("MDAX", "^MDAXI"), ("S&P 500", "^GSPC"), ("NASDAQ 100", "^NDX"),
              ("EURO STOXX 50", "^STOXX50E")]
DEFAULT_BENCHMARK = "^990100-USD-STRD"


class DcfError(ValueError):
    pass


def _num(x, name: str, lo: float | None = None, hi: float | None = None, allow_none: bool = False) -> float | None:
    if x is None or x == "":
        if allow_none:
            return None
        raise DcfError(f"{name} fehlt")
    try:
        v = float(x)
    except (TypeError, ValueError) as exc:
        raise DcfError(f"{name} ist keine Zahl") from exc
    if math.isnan(v) or math.isinf(v):
        raise DcfError(f"{name} ist ungültig")
    if lo is not None and v < lo:
        raise DcfError(f"{name} muss ≥ {lo:g} sein")
    if hi is not None and v > hi:
        raise DcfError(f"{name} muss ≤ {hi:g} sein")
    return v


def normalize_inputs(inp: dict) -> dict:
    years = int(_num(inp.get("years", 5), "Prognosejahre", 1, 15))
    g = inp.get("growth", 0.05)
    growth = [float(_num(x, "Wachstum", -0.5, 1.0)) for x in g] if isinstance(g, list) else [float(_num(g, "Wachstum", -0.5, 1.0))] * years
    if len(growth) < years:
        growth = growth + [growth[-1]] * (years - len(growth))
    growth = growth[:years]
    margin = _num(inp.get("fcf_margin"), "FCF-Marge", -1.0, 1.0, allow_none=True)
    margin_target = _num(inp.get("margin_target"), "Ziel-FCF-Marge", -1.0, 1.0, allow_none=True)
    base_rev = _num(inp.get("base_revenue"), "Basisumsatz", 0.0, allow_none=True)
    base_fcf = _num(inp.get("base_fcf"), "Basis-FCF", allow_none=True)
    if margin is not None and base_rev is None:
        raise DcfError("Mit FCF-Marge wird ein Basisumsatz benötigt")
    if margin is None and base_fcf is None:
        raise DcfError("Basis-FCF oder Basisumsatz mit FCF-Marge angeben")
    wacc = float(_num(inp.get("wacc"), "WACC", 0.001, 0.5))
    tg = float(_num(inp.get("terminal_growth", 0.02), "Ewiges Wachstum g", -0.05, 0.10))
    if wacc <= tg:
        raise DcfError(f"WACC ({pc(wacc, 2)}) muss größer als das ewige Wachstum g ({pc(tg, 2)}) sein – sonst ist der Endwert nicht definiert")
    shares = float(_num(inp.get("shares_diluted"), "Verwässerte Aktienzahl", 1.0))
    adjustments = []
    for a in inp.get("adjustments") or []:
        adjustments.append({"label": str(a.get("label") or "Anpassung")[:80], "amount": float(_num(a.get("amount"), "Anpassung"))})
    return {
        "years": years, "growth": growth, "fcf_margin": margin, "margin_target": margin_target,
        "base_revenue": base_rev, "base_fcf": base_fcf, "wacc": wacc, "terminal_growth": tg,
        "net_debt": float(_num(inp.get("net_debt", 0.0), "Nettoverschuldung")),
        "adjustments": adjustments, "shares_diluted": shares,
        "currency": inp.get("currency"), "price": _num(inp.get("price"), "Kurs", 0.0, allow_none=True),
        "price_currency": inp.get("price_currency") or inp.get("currency"),
        "fx_rate": _num(inp.get("fx_rate"), "Devisenkurs", 0.0, allow_none=True),
    }


def _project(n: dict, wacc: float) -> tuple[list[dict], float]:
    rows, pv_sum = [], 0.0
    rev, fcf = n["base_revenue"], n["base_fcf"]
    for t in range(1, n["years"] + 1):
        g = n["growth"][t - 1]
        margin = None
        if n["fcf_margin"] is not None:
            rev = rev * (1 + g)
            target = n["margin_target"] if n["margin_target"] is not None else n["fcf_margin"]
            margin = n["fcf_margin"] + (target - n["fcf_margin"]) * t / n["years"]
            fcf = rev * margin
        else:
            fcf = fcf * (1 + g)
        df = 1.0 / (1.0 + wacc) ** t
        pv = fcf * df
        pv_sum += pv
        rows.append({"year": t, "revenue": rev if n["fcf_margin"] is not None else None, "growth": g,
                     "fcf_margin": margin, "fcf": fcf, "discount_factor": df, "pv": pv})
    return rows, pv_sum


def _value(n: dict, wacc: float, tg: float) -> dict:
    if wacc <= tg:
        raise DcfError("WACC muss größer als g sein")
    rows, pv_sum = _project(n, wacc)
    fcf_n = rows[-1]["fcf"]
    fcf_next = fcf_n * (1 + tg)
    tv = fcf_next / (wacc - tg)
    pv_tv = tv / (1 + wacc) ** n["years"]
    ev = pv_sum + pv_tv
    adj = sum(a["amount"] for a in n["adjustments"])
    equity = ev - n["net_debt"] + adj
    per_share = equity / n["shares_diluted"]
    return {"projection": rows, "pv_fcf_sum": pv_sum, "fcf_next": fcf_next, "tv": tv, "pv_tv": pv_tv, "ev": ev,
            "adjustments_total": adj, "equity": equity, "per_share": per_share}


def compute(inputs: dict) -> dict:
    """Deterministischer DCF inkl. Sensitivitätsmatrix WACC × g."""
    n = normalize_inputs(inputs)
    base = _value(n, n["wacc"], n["terminal_growth"])
    fx = n["fx_rate"] if n["fx_rate"] is not None else (1.0 if (n["price_currency"] in (None, n["currency"])) else None)
    per_share_px = base["per_share"] * fx if fx is not None else None
    upside = (per_share_px / n["price"] - 1) * 100 if per_share_px is not None and n["price"] else None
    waccs = [round(n["wacc"] + d, 6) for d in WACC_STEPS]
    gs = [round(n["terminal_growth"] + d, 6) for d in G_STEPS]
    matrix = []
    for w in waccs:
        row = []
        for g in gs:
            if w <= g or w <= 0:
                row.append(None)
                continue
            v = _value(n, w, g)["per_share"]
            row.append(v * fx if fx is not None else v)
        matrix.append(row)
    share_tv = base["pv_tv"] / base["ev"] * 100 if base["ev"] else None
    warnings = []
    if share_tv is not None and share_tv > 75:
        warnings.append(f"{de(share_tv, 0)} % des Unternehmenswerts stammen aus dem Endwert – Ergebnis reagiert stark auf WACC und g.")
    if n["wacc"] - n["terminal_growth"] < 0.03:
        warnings.append("Abstand zwischen WACC und g unter 3 Prozentpunkten – Endwert sehr empfindlich.")
    if n["terminal_growth"] > 0.03:
        warnings.append("Ewiges Wachstum über 3 % liegt über dem langfristigen nominalen Wirtschaftswachstum vieler Industrieländer.")
    if base["equity"] < 0:
        warnings.append("Negativer Eigenkapitalwert – Verschuldung übersteigt den Unternehmenswert.")
    if fx is None:
        warnings.append("Kein Devisenkurs zur Kurswährung – Wert nur in Berichtswährung.")
    return clean({
        "inputs": n,
        "projection": base["projection"],
        "pv_fcf_sum": base["pv_fcf_sum"],
        "terminal": {"fcf_next": base["fcf_next"], "value": base["tv"], "pv": base["pv_tv"], "share_of_ev_pct": share_tv},
        "enterprise_value": base["ev"], "net_debt": n["net_debt"], "adjustments_total": base["adjustments_total"],
        "equity_value": base["equity"], "per_share": base["per_share"], "currency": n["currency"],
        "per_share_price_ccy": per_share_px, "price_currency": n["price_currency"], "price": n["price"],
        "upside_pct": upside,
        "sensitivity": {"wacc": waccs, "terminal_growth": gs, "values": matrix,
                        "unit": n["price_currency"] if fx is not None else n["currency"]},
        "warnings": warnings,
        "formula": "EV = Σ FCF_t/(1+WACC)^t + TV/(1+WACC)^n; TV = FCF_(n+1)/(WACC−g); "
                   "Eigenkapital = EV − Nettoverschuldung ± Anpassungen; je verwässerter Aktie.",
    })


# --------------------------------------------------------------------------- Standardannahmen je Instrument
def _benchmark(db: Session, inst: Instrument) -> Instrument | None:
    for member, ticker in BENCHMARKS:
        if member in (inst.memberships or []):
            b = read.instrument(db, ticker)
            if b is not None:
                return b
    return read.instrument(db, DEFAULT_BENCHMARK)


def beta(db: Session, inst: Instrument, years: int = 2) -> tuple[float | None, str]:
    bench = _benchmark(db, inst)
    if bench is None:
        return None, "kein Vergleichsindex in der Datenbank"
    start = datetime.utcnow() - timedelta(days=365 * years + 30)
    closes = read.daily_closes(db, [inst.id, bench.id], start=start)
    if closes.empty or inst.id not in closes or bench.id not in closes:
        return None, "keine Kurshistorie"
    wk = closes.resample("W-FRI").last().pct_change().dropna()
    if len(wk) < 52:
        return None, "weniger als 52 Wochenrenditen"
    cov = np.cov(wk[inst.id], wk[bench.id])
    if cov[1, 1] <= 0:
        return None, "Index ohne Schwankung"
    return float(cov[0, 1] / cov[1, 1]), f"Wochenrenditen {len(wk)} Wochen ggü. {bench.ticker}"


def defaults(db: Session, iid: int) -> dict:
    """Herleitung editierbarer Standardannahmen aus den Daten – jede Annahme mit Begründung."""
    inst = read.instrument(db, iid)
    if inst is None:
        return {"available": False, "reason": "Instrument unbekannt"}
    fd = load(db, iid)
    if not fd.annual and not fd.ttm:
        return {"available": False, "reason": "Keine Fundamentaldaten für eine DCF-Bewertung vorhanden."}
    if classify(inst) in ("bank", "insurer"):
        note = "DCF auf Basis Free Cashflow ist für Banken/Versicherer kaum aussagekräftig (Dividendendiskontierung oder Übergewinnmodell wären geeigneter)."
    else:
        note = None
    val = settings_store.get("valuation") or {}
    rf, erp = float(val.get("risk_free_rate", 0.025)), float(val.get("equity_risk_premium", 0.05))
    tg = float(val.get("terminal_growth", 0.02))
    ctx = _price_context(db, inst, fd)
    ratios = compute_ratios(fd, ctx, classify(inst))["ratios"]
    derivation, missing = [], []
    rev, fcf = fd.latest("revenue"), fd.latest("fcf")
    if rev is None and fcf is None:
        missing.append("Umsatz und Free Cashflow")
    fcfs = fd.series("fcf")[-3:]
    revs = {p.period: p.value for p in fd.series("revenue")}
    margins = [p.value / revs[p.period] for p in fcfs if revs.get(p.period)]
    margin = float(np.mean(margins)) if margins else (fcf.value / rev.value if fcf and rev and rev.value else None)
    if margin is not None:
        derivation.append({"name": "FCF-Marge", "value": margin,
                           "explanation": f"Durchschnitt der letzten {len(margins)} Geschäftsjahre" if margins else "aktuelle FCF-Marge"})
    cagr = (ratios.get("revenue_cagr_3y") or {}).get("value")
    growth = 0.05 if cagr is None else float(min(max(cagr / 100.0, -0.05), 0.25))
    derivation.append({"name": "Wachstum p. a.", "value": growth,
                       "explanation": "Umsatzwachstum der letzten 3 Jahre (begrenzt auf −5 … 25 %)" if cagr is not None
                       else "Annahme 5 % (keine 3-Jahres-Historie)"})
    b, b_note = beta(db, inst)
    b_used = b if b is not None else 1.0
    ke = rf + b_used * erp
    derivation.append({"name": "Beta", "value": b_used, "explanation": b_note if b is not None else f"Annahme 1,0 ({b_note})"})
    derivation.append({"name": "Eigenkapitalkosten", "value": ke, "explanation": f"CAPM: risikoloser Zins {pc(rf, 2)} + Beta × Marktrisikoprämie {pc(erp, 2)}"})
    debt, cash = fd.value("total_debt"), fd.value("cash")
    ie = fd.value("interest_expense")
    kd = min(max(abs(ie) / debt, rf), rf + 0.08) if ie and debt else rf + 0.02
    tax_rate = compute_ratios(fd, ctx)["tax_rate"]
    mcap = (ratios.get("market_cap") or {}).get("value")
    fx = ctx.get("fx") or 1.0
    if mcap and debt is not None:
        e_w = mcap / (mcap + debt * fx)
        wacc = e_w * ke + (1 - e_w) * kd * (1 - tax_rate)
        derivation.append({"name": "WACC", "value": wacc,
                           "explanation": f"Gewichtung EK {pc(e_w, 0)} / FK {pc(1 - e_w, 0)}, FK-Kosten {pc(kd, 2)} vor Steuern, Steuerquote {pc(tax_rate, 0)}"})
    else:
        wacc = ke
        derivation.append({"name": "WACC", "value": wacc, "explanation": "Eigenkapitalkosten (keine Angaben zur Verschuldung)"})
    wacc = max(wacc, tg + 0.03)
    shares = fd.value("shares_diluted") or fd.value("shares_outstanding")
    if not shares:
        missing.append("Aktienzahl")
    net_debt = (debt - cash) if debt is not None and cash is not None else fd.value("net_debt")
    if net_debt is None:
        missing.append("Nettoverschuldung (0 angenommen)")
    inputs = {
        "years": 5, "growth": growth,
        "base_revenue": rev.value if rev else None, "fcf_margin": margin if rev and margin is not None else None,
        "margin_target": None, "base_fcf": fcf.value if fcf else None,
        "wacc": round(wacc, 4), "terminal_growth": tg, "net_debt": net_debt or 0.0, "adjustments": [],
        "shares_diluted": shares, "currency": fd.currency, "price": ctx.get("price"),
        "price_currency": ctx.get("price_currency"), "fx_rate": ctx.get("fx"),
    }
    if inputs["fcf_margin"] is None:
        inputs["base_revenue"] = None
    sources = {"revenue": rev.as_dict() if rev else None, "fcf": fcf.as_dict() if fcf else None}
    return clean({"available": not [m for m in missing if "angenommen" not in m], "inputs": inputs,
                  "derivation": derivation, "missing": missing, "note": note, "sources": sources,
                  "reason": ("Es fehlen: " + ", ".join(missing)) if missing else None})


# --------------------------------------------------------------------------- Multiples
def _median(vals):
    v = [x for x in vals if x is not None and not math.isnan(x)]
    return float(np.median(v)) if v else None


def multiples(db: Session, iid: int, max_peers: int = 25) -> dict:
    inst = read.instrument(db, iid)
    if inst is None:
        return {"available": False, "reason": "Instrument unbekannt"}
    fd = load(db, iid)
    ctx = _price_context(db, inst, fd)
    kind = classify(inst)
    r = compute_ratios(fd, ctx, kind)["ratios"]
    fx = ctx.get("fx")
    shares = fd.value("shares_diluted") or fd.value("shares_outstanding")
    eps = fd.value("eps_diluted") or fd.value("eps_basic")
    # Historisches KGV zu Geschäftsjahresenden (unbereinigte Schlusskurse; Perioden vor dem letzten Split entfallen)
    last_split = db.scalar(select(CorporateAction.ex_date).where(CorporateAction.instrument_id == iid,
                                                                 CorporateAction.kind == "split")
                           .order_by(CorporateAction.ex_date.desc()).limit(1))
    hist = []
    eps_series = fd.series("eps_diluted") or fd.series("eps_basic")
    for p in eps_series[-10:]:
        if p.period_end is None or p.value <= 0 or (last_split and p.period_end < last_split):
            continue
        d = datetime.combine(p.period_end, datetime.min.time())
        bars = read.bars(db, iid, "1d", start=d - timedelta(days=7), end=d + timedelta(days=1), adjusted=False)
        if bars.empty:
            continue
        px = float(bars["close"].iloc[-1])
        if fx is None:
            continue
        hist.append({"period": p.period, "period_end": p.period_end, "price": px, "eps": p.value, "pe": px / (p.value * fx)})
    hist_med = _median([h["pe"] for h in hist])
    # Peers: gleiche Branche (sonst Sektor), Aktien
    q = select(Instrument).where(Instrument.asset_class == "stock", Instrument.active.is_(True), Instrument.id != iid)
    if inst.industry:
        peers = list(db.scalars(q.where(Instrument.industry == inst.industry).limit(max_peers)))
        basis = f"Branche {inst.industry}"
        if len(peers) < 3 and inst.sector:
            peers = list(db.scalars(q.where(Instrument.sector == inst.sector).limit(max_peers)))
            basis = f"Sektor {inst.sector}"
    elif inst.sector:
        peers = list(db.scalars(q.where(Instrument.sector == inst.sector).limit(max_peers)))
        basis = f"Sektor {inst.sector}"
    else:
        peers, basis = [], "keine Branchenangabe"
    from ...models_instrument import FundamentalSnapshot

    peer_rows = []
    fresh = datetime.utcnow() - timedelta(days=3)
    for pi in peers:
        cached = db.get(FundamentalSnapshot, pi.id)
        if cached is not None and cached.computed_at and cached.computed_at >= fresh and (cached.data or {}).get("ratios"):
            pr = cached.data["ratios"]  # Cache des Jobs instruments.fundamentals
        else:
            pfd = load(db, pi.id)
            if not pfd.annual and not pfd.ttm:
                continue
            pr = compute_ratios(pfd, _price_context(db, pi, pfd), classify(pi))["ratios"]

        def g(k, pr=pr):
            return (pr.get(k) or {}).get("value")

        peer_rows.append({"instrument_id": pi.id, "ticker": pi.ticker, "name": pi.name,
                          "pe": g("pe"), "ev_ebitda": g("ev_ebitda"), "ps": g("ps"), "pb": g("pb")})
    med = {k: _median([p[k] for p in peer_rows]) for k in ("pe", "ev_ebitda", "ps", "pb")}
    implied = {}
    if fx is not None:
        if med["pe"] and eps and eps > 0:
            implied["peer_pe"] = med["pe"] * eps * fx
        if hist_med and eps and eps > 0:
            implied["historical_pe"] = hist_med * eps * fx
        ebitda, nd = fd.value("ebitda"), (r.get("net_debt") or {}).get("value")
        if med["ev_ebitda"] and ebitda and ebitda > 0 and nd is not None and shares:
            implied["peer_ev_ebitda"] = (med["ev_ebitda"] * ebitda - nd) / shares * fx
        rev = fd.value("revenue")
        if med["ps"] and rev and shares:
            implied["peer_ps"] = med["ps"] * rev / shares * fx
    return clean({
        "available": True, "currency": ctx.get("price_currency"), "price": ctx.get("price"),
        "current": {k: (r.get(k) or {}).get("value") for k in ("pe", "pb", "ps", "ev_ebitda")},
        "current_notes": {k: r[k]["note"] for k in ("pe", "pb", "ps", "ev_ebitda") if k in r and r[k]["note"]},
        "historical": {"series": hist, "median_pe": hist_med,
                       "note": "Unbereinigte Schlusskurse zum Geschäftsjahresende; Perioden vor dem letzten Aktiensplit entfallen."},
        "peers": {"basis": basis, "count": len(peer_rows), "rows": peer_rows, "median": med},
        "implied_per_share": implied,
    })


# --------------------------------------------------------------------------- Methodenvergleich
def explain(dcf_result: dict | None, mult: dict | None, dflt: dict | None = None) -> list[str]:
    """Deterministische Erklärung der Abweichungen zwischen DCF und Multiplikatorverfahren."""
    out: list[str] = []
    if not dcf_result and not mult:
        return ["Keine Bewertungsverfahren berechenbar."]
    price = (dcf_result or {}).get("price") or (mult or {}).get("price")
    values = {}
    if dcf_result and dcf_result.get("per_share_price_ccy") is not None:
        values["DCF"] = dcf_result["per_share_price_ccy"]
    names = {"peer_pe": "Peer-KGV", "historical_pe": "historisches KGV", "peer_ev_ebitda": "Peer-EV/EBITDA", "peer_ps": "Peer-KUV"}
    for k, v in ((mult or {}).get("implied_per_share") or {}).items():
        values[names.get(k, k)] = v
    if not values:
        out.append("Keine Wertermittlung möglich – Daten fehlen (siehe Hinweise der einzelnen Verfahren).")
    if price:
        for name, v in values.items():
            out.append(f"{name}: {de(v, 2)} je Aktie ({de((v / price - 1) * 100, 0, sign=True)} % ggü. Kurs {de(price, 2)}).")
    vals = list(values.values())
    if len(vals) >= 2:
        lo, hi = min(vals), max(vals)
        if lo > 0 and hi / lo > 1.3:
            out.append(f"Die Verfahren liegen weit auseinander (Faktor {de(hi / lo, 1)}) – Ergebnis stark annahmeabhängig.")
    if dcf_result:
        inp = dcf_result.get("inputs") or {}
        share_tv = (dcf_result.get("terminal") or {}).get("share_of_ev_pct")
        if share_tv and share_tv > 75:
            out.append(f"Beim DCF stammen {de(share_tv, 0)} % des Werts aus dem Endwert; kleine Änderungen von WACC oder g verschieben den Wert deutlich.")
        g = (inp.get("growth") or [None])[0]
        hist_g = None
        for d in (dflt or {}).get("derivation") or []:
            if d.get("name") == "Wachstum p. a." and "Historie" not in (d.get("explanation") or "") and "Annahme" not in (d.get("explanation") or ""):
                hist_g = d.get("value")
        if g is not None and hist_g is not None and g - hist_g > 0.03:
            out.append(f"Der DCF unterstellt {pc(g, 1)} Wachstum p. a. gegenüber historisch {pc(hist_g, 1)} – das erhöht den DCF-Wert gegenüber den Multiplikatoren.")
        elif g is not None and hist_g is not None and hist_g - g > 0.03:
            out.append(f"Der DCF unterstellt mit {pc(g, 1)} weniger Wachstum als historisch ({pc(hist_g, 1)}).")
        w = inp.get("wacc")
        if w is not None and w < 0.07:
            out.append(f"Der niedrige Diskontsatz (WACC {pc(w, 1)}) hebt den DCF-Wert an.")
        elif w is not None and w > 0.11:
            out.append(f"Der hohe Diskontsatz (WACC {pc(w, 1)}) drückt den DCF-Wert.")
    if mult:
        pm, hm = (mult.get("peers") or {}).get("median", {}).get("pe"), (mult.get("historical") or {}).get("median_pe")
        if pm and hm and abs(pm / hm - 1) > 0.25:
            out.append(f"Der Branchenvergleich (Median-KGV {de(pm, 1)}) bewertet anders als die eigene Historie ({de(hm, 1)}).")
        cnt = (mult.get("peers") or {}).get("count", 0)
        if cnt < 3:
            out.append(f"Der Peer-Vergleich ist mit {cnt} Vergleichswerten wenig belastbar.")
        if "pe" in (mult.get("current_notes") or {}):
            out.append("KGV-basierte Verfahren entfallen: " + mult["current_notes"]["pe"] + ".")
    return out
