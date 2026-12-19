"""Risiko-, Quant- und Portfolioanalyse."""
from __future__ import annotations

from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from ...models import Instrument, Portfolio, Transaction, utcnow
from ...scoring.types import FACTOR_LABELS, RATING_LABELS
from ...util import iso, num
from ..facts import bars_evidence, price_stats
from .base import Collected, Fact, Signal, de, optional, pct, safe_call


def collect_risk(db: Session, inst: Instrument, scope: str | None = None) -> Collected:
    c = Collected("risk", instrument_id=inst.id, scope=scope, horizon="3m", expected_inputs=2)
    fn = optional("mi.risk.metrics", "risk_quality_factor")
    fs = safe_call(fn, db, inst.id) if fn else None
    if fs is not None and getattr(fs, "score", None) is not None:
        c.available_inputs += 1
        c.add(Fact(f"Risikoqualität {de(fs.score, 0)}/100 (höher = geringeres Risiko) – {fs.reason}",
                   evidence={"kind": "calc", "ref": f"risk_quality:{inst.id}:{iso(fs.as_of)}", "source": "Risikomodul",
                             "as_of": fs.as_of, "payload": fs.as_dict() if hasattr(fs, "as_dict") else {"score": fs.score}},
                   values=[fs.score]))
        d = 1 if fs.score >= 60 else (-1 if fs.score <= 40 else 0)
        c.signals.append(Signal("Risikoqualität", d, abs(fs.score - 50) / 50, f"{de(fs.score, 0)}/100"))
    else:
        c.missing_data.append("Risikoqualität (Risikomodul nicht verfügbar)")
    st = price_stats(db, inst.id)
    if st and (st.get("vol_60d") is not None or st.get("max_dd_1y") is not None):
        c.available_inputs += 1
        ev = bars_evidence(inst.id, st, "Tageskerzen (bereinigt)")
        if st.get("vol_60d") is not None:
            v = st["vol_60d"]
            c.add(Fact(f"Historische Volatilität (60 Tage, annualisiert): {de(v, 1)} %", evidence=ev, values=[v]))
            if v > 40:
                c.risks.append(f"Hohe Volatilität ({de(v, 1)} % p. a.) – große Kursschwankungen wahrscheinlich.")
            c.signals.append(Signal("Volatilität", -1 if v > 40 else (1 if v < 20 else 0), 0.4, f"{de(v, 1)} % p. a."))
        if st.get("max_dd_1y") is not None:
            dd = st["max_dd_1y"]
            c.add(Fact(f"Maximaler Rückgang in 12 Monaten: {pct(dd)}", evidence=ev, values=[dd]))
            if dd < -30:
                c.risks.append(f"Tiefer Drawdown von {pct(dd)} in den letzten 12 Monaten.")
        c.data["price_stats"] = st
    else:
        c.missing_data.append("Volatilität/Drawdown (keine Kurshistorie)")
    c.assumptions.append("Historische Schwankung ist kein verlässlicher Maßstab für zukünftige Risiken.")
    return c


def collect_quant(db: Session, inst: Instrument, scope: str | None = None) -> Collected:
    c = Collected("quant", instrument_id=inst.id, scope=scope, horizon="3m", expected_inputs=2)
    fn = optional("mi.scoring.read", "latest_score")
    sc = safe_call(fn, db, inst.id) if fn else None
    total = num(sc.get("total")) if isinstance(sc, dict) else None
    if isinstance(sc, dict) and total is not None:
        c.available_inputs += 1
        cov = num(sc.get("coverage"))
        cov_pct = cov * 100 if cov is not None and cov <= 1 else cov
        rating = RATING_LABELS.get(sc.get("rating") or "", sc.get("rating") or "–")
        sv = sc.get("score_version")
        c.score_version = sv
        txt = f"Gesamtscore {de(total, 0)}/100 ({rating})" + (f", Datenabdeckung {de(cov_pct, 0)} %" if cov_pct is not None else "")
        c.add(Fact(txt, values=[total] + ([cov_pct] if cov_pct is not None else []),
                   evidence={"kind": "score", "ref": f"score:{inst.id}:{sc.get('as_of')}", "source": f"Score-Modell {sv or ''}".strip(),
                             "as_of": sc.get("as_of"), "payload": sc}))
        d = 1 if total >= 70 else (-1 if total < 50 else 0)
        c.signals.append(Signal("Gesamtscore", d, abs(total - 60) / 40, f"{de(total, 0)}/100"))
        comps = sc.get("components") or {}
        ranked = []
        for k, v in comps.items():
            s = num(v.get("score")) if isinstance(v, dict) else num(v)
            if s is not None:
                ranked.append((s, k))
        ranked.sort()
        if ranked:
            lo, hi = ranked[0], ranked[-1]
            c.data["best_factor"], c.data["worst_factor"] = hi[1], lo[1]
            c.add(Fact(f"Stärkster Faktor {FACTOR_LABELS.get(hi[1], hi[1])} ({de(hi[0], 0)}), schwächster "
                       f"{FACTOR_LABELS.get(lo[1], lo[1])} ({de(lo[0], 0)})", values=[hi[0], lo[0]],
                       evidence={"kind": "score", "ref": f"score:{inst.id}:{sc.get('as_of')}:komponenten",
                                 "source": f"Score-Modell {sv or ''}".strip(), "as_of": sc.get("as_of"),
                                 "payload": {"components": comps}}))
        if sc.get("eligible") is False:
            c.risks.append("Nicht ranglistenfähig (Datenabdeckung unter Schwelle oder Daten veraltet).")
        c.assumptions.append("Der Score ist eine relative Einordnung und keine Erfolgswahrscheinlichkeit.")
    else:
        c.missing_data.append("Gesamtscore (noch nicht berechnet)")
    st = price_stats(db, inst.id)
    if st and st.get("mom_12_1") is not None:
        c.available_inputs += 1
        m = st["mom_12_1"]
        c.add(Fact(f"Momentum 12–1 Monate: {pct(m)}", values=[m], evidence=bars_evidence(inst.id, st, "Momentum 12-1")))
        c.signals.append(Signal("Momentum 12–1", 1 if m > 10 else (-1 if m < -10 else 0), min(1.0, abs(m) / 40),
                                f"{pct(m)}"))
    else:
        c.missing_data.append("Momentum 12–1 (weniger als 13 Monate Kurshistorie)")
    return c


def _instrument_position(db: Session, iid: int) -> list[tuple[Portfolio, Decimal]]:
    out = []
    for p in db.scalars(select(Portfolio).where(Portfolio.kind == "real")):
        qty = Decimal(0)
        txs = db.scalars(select(Transaction).where(Transaction.portfolio_id == p.id, Transaction.instrument_id == iid)
                         .order_by(Transaction.executed_at))
        for t in txs:
            if t.kind == "buy":
                qty += Decimal(t.quantity or 0)
            elif t.kind == "sell":
                qty -= Decimal(t.quantity or 0)
            elif t.kind == "split" and t.split_ratio:
                qty *= Decimal(t.split_ratio)
        if qty != 0:
            out.append((p, qty))
    return out


def collect_portfolio(db: Session, inst: Instrument | None = None, scope: str | None = None) -> Collected:
    c = Collected("portfolio", instrument_id=inst.id if inst else None, scope=scope, horizon="1y", expected_inputs=1)
    if scope and scope.startswith("portfolio:"):
        pid = int(scope.split(":", 1)[1])
        fn = optional("mi.portfolio.read", "holdings")
        hold = safe_call(fn, db, pid) if fn else None
        if not isinstance(hold, list) or not hold:
            c.missing_data.append("Portfoliobestände (Portfoliomodul nicht verfügbar oder leer)")
            return c
        values = []
        for h in hold:
            v = num(h.get("market_value") or h.get("value") or h.get("market_value_base"))
            if v is not None and v > 0:
                values.append((v, h.get("ticker") or h.get("name") or str(h.get("instrument_id"))))
        total = sum(v for v, _ in values)
        if not total:
            c.missing_data.append("Marktwerte der Positionen")
            return c
        c.available_inputs += 1
        values.sort(reverse=True)
        top_w = values[0][0] / total * 100
        hhi = sum((v / total) ** 2 for v, _ in values)
        ev = {"kind": "calc", "ref": f"portfolio:{pid}:{iso(utcnow())}", "source": "Portfolio-Bewertung",
              "as_of": utcnow(), "payload": {"positions": len(values), "top_weight_pct": top_w, "hhi": hhi,
                                             "top": [{"label": n, "value": v} for v, n in values[:5]]}}
        c.add(Fact(f"{len(values)} Positionen; größte Position {values[0][1]} mit {de(top_w, 1)} % Gewicht; "
                   f"Konzentration (HHI) {de(hhi, 3)}", evidence=ev, values=[float(len(values)), top_w, hhi]))
        if top_w > 20:
            c.risks.append(f"Klumpenrisiko: {values[0][1]} macht {de(top_w, 1)} % des Depots aus.")
        if hhi > 0.2:
            c.risks.append("Hohe Konzentration des Depots (HHI über 0,2).")
        return c
    if inst is None:
        c.expected_inputs = 0
        c.data["applicable"] = False
        return c
    pos = _instrument_position(db, inst.id)
    if not pos:
        c.expected_inputs = 0
        c.data["applicable"] = False
        return c
    c.available_inputs += 1
    for p, qty in pos:
        c.add(Fact(f"Im Portfolio „{p.name}“ gehalten: {de(float(qty), 4).rstrip('0').rstrip(',')} Stück",
                   values=[float(qty)],
                   evidence={"kind": "calc", "ref": f"position:{p.id}:{inst.id}:{iso(utcnow())}",
                             "source": "Transaktionsjournal", "as_of": utcnow(),
                             "payload": {"portfolio_id": p.id, "quantity": str(qty)}}))
    return c
