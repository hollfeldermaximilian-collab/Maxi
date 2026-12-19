"""Fundamentalanalyse (Komponente „fundamental“) – Kennzahlen mit Provenienz, Teilscores von F-INSTRUMENT."""
from __future__ import annotations

from sqlalchemy.orm import Session

from ...data import read
from ...models import Instrument
from ...scoring.types import FACTOR_LABELS
from ...util import iso
from .base import Collected, Fact, Signal, de, optional, safe_call

METRIC_LABELS = {
    "revenue": "Umsatz", "net_income": "Jahresüberschuss", "eps": "Ergebnis je Aktie", "eps_diluted": "Verwässertes EPS",
    "free_cash_flow": "Freier Cashflow", "fcf": "Freier Cashflow", "operating_income": "Operatives Ergebnis",
    "ebitda": "EBITDA", "total_debt": "Finanzschulden", "net_debt": "Nettoverschuldung", "gross_margin": "Bruttomarge",
    "operating_margin": "Operative Marge", "net_margin": "Nettomarge", "roe": "Eigenkapitalrendite", "roic": "ROIC",
    "pe": "KGV", "pb": "KBV", "ps": "KUV", "ev_ebitda": "EV/EBITDA", "dividend_yield": "Dividendenrendite",
    "payout_ratio": "Ausschüttungsquote", "shares_diluted": "Aktien (verwässert)",
}
PREFERRED = ["revenue", "net_income", "eps_diluted", "eps", "free_cash_flow", "fcf", "operating_margin", "net_margin",
             "roic", "roe", "net_debt", "total_debt", "pe", "ev_ebitda", "dividend_yield"]
FACTORS = ["fundamental", "growth", "valuation", "stability"]


def collect(db: Session, inst: Instrument, scope: str | None = None) -> Collected:
    c = Collected("fundamental", instrument_id=inst.id, scope=scope, horizon="1y", expected_inputs=len(FACTORS) + 1)
    if inst.asset_class not in ("stock",):
        c.expected_inputs = 0
        c.data["applicable"] = False
        c.missing_data.append(f"Fundamentaldaten (für Anlageklasse „{inst.asset_class}“ nicht anwendbar)")
        return c
    fn = optional("mi.analytics.fundamental", "factor_scores")
    scores = safe_call(fn, db, inst.id) if fn else None
    scores = scores if isinstance(scores, dict) else {}
    for key in FACTORS:
        fs = scores.get(key)
        label = FACTOR_LABELS.get(key, key)
        if fs is None or getattr(fs, "score", None) is None:
            c.missing_data.append(f"{label} (keine ausreichenden Daten)")
            continue
        c.available_inputs += 1
        srcs = sorted({str(m.get("source")) for m in (fs.metrics or []) if m.get("source")})
        c.add(Fact(f"{label}-Teilscore {de(fs.score, 0)}/100 – {fs.reason}",
                   evidence={"kind": "calc", "ref": f"{key}_score:{inst.id}:{iso(fs.as_of)}",
                             "source": ", ".join(srcs) or "Fundamentaldaten", "as_of": fs.as_of,
                             "payload": fs.as_dict() if hasattr(fs, "as_dict") else {"score": fs.score}},
                   values=[fs.score]))
        d = 1 if fs.score >= 60 else (-1 if fs.score <= 40 else 0)
        c.signals.append(Signal(label, d, abs(fs.score - 50) / 50, f"{de(fs.score, 0)}/100 – {fs.reason}"))

    raw = read.latest_fundamentals(db, inst.id)
    shown = 0
    if raw:
        c.available_inputs += 1
        for metric in PREFERRED + sorted(raw):
            if shown >= 8 or metric not in raw:
                continue
            r = raw.pop(metric)
            v = r.get("value")
            if v is None:
                continue
            unit = r.get("unit") or ""
            period = r.get("period") or ""
            filed = r.get("filed_at")
            txt = (f"{METRIC_LABELS.get(metric, metric)}: {de(v)} {unit} ({period}"
                   + (f", veröffentlicht {iso(filed)[:10]}" if filed else "") + f", Quelle {r.get('provider')})")
            c.add(Fact(txt.replace("  ", " "),
                       evidence={"kind": "fundamental", "ref": f"fundamental:{inst.id}:{metric}:{period}",
                                 "source": r.get("provider") or "unbekannt", "as_of": filed or r.get("period_end"),
                                 "payload": {"metric": metric, **r}},
                       values=[v]))
            shown += 1
        eps = (read.latest_fundamentals(db, inst.id).get("eps_diluted") or read.latest_fundamentals(db, inst.id).get("eps")
               or {}).get("value")
        if eps is not None and eps <= 0:
            c.risks.append("Ergebnis je Aktie nicht positiv – KGV nicht sinnvoll; Bewertung über Umsatz/Cashflow nötig.")
    else:
        c.missing_data.append("Fundamentalkennzahlen (keine Quelle konfiguriert oder noch nicht geladen)")
    c.assumptions.append("Kennzahlen point-in-time mit Veröffentlichungsdatum; Restatements als neue Revision.")
    return c
