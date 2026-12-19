"""Marktregime (Kap. 12) – regelbasiert-probabilistisch, deterministisch und dokumentiert.

Modell `regime-1.0`
-------------------
1. **Marktregime** (Wahrscheinlichkeiten summieren sich zu 1) aus Leitindex-Kursdaten:
   Bulle, Bär, Seitwärts, Erholung, Blase. Jede Klasse erhält einen Evidenzwert aus Trend
   (Abstand zur 200-Tage-Linie), Momentum (6/12 Monate), Drawdown, Erholung vom Tief,
   Marktbreite und VIX; Softmax (Faktor 1,5) ergibt die Wahrscheinlichkeiten.
2. **Überlagerungen** (unabhängig, je Wahrscheinlichkeit 0..1) aus Makrodaten:
   Rezession (NBER, Sahm-Regel, Zinskurve, Arbeitslosigkeit, BIP), Liquiditätsstress
   (NFCI, Kreditaufschlag, VIX), Inflation und Deflation (CPI/HVPI).
3. **Hauptregime**: Rezession bzw. Liquiditätsstress, wenn deren Wahrscheinlichkeit ≥ 0,6,
   sonst das wahrscheinlichste Marktregime.
4. **Unsicherheit** = 1 − (Abstand der zwei wahrscheinlichsten Klassen × Datenabdeckung).
Fehlende Eingaben werden nicht ersetzt, sondern senken die Abdeckung. Gleiche Eingaben
liefern immer das gleiche Ergebnis (keine Zufallskomponente).
"""
from __future__ import annotations

import hashlib
import json
import math
from datetime import date, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import utcnow
from ..models_macro import MacroSnapshot
from ..util import clean, iso
from . import marketdata as md
from . import read as mread
from .settings import cfg

MODEL_VERSION = "regime-1.0"

MARKET_REGIMES = ["bulle", "baer", "seitwaerts", "erholung", "blase"]
OVERLAYS = ["rezession", "liquiditaetsstress", "inflation", "deflation"]
LABELS = {
    "bulle": "Bullenmarkt", "baer": "Bärenmarkt", "seitwaerts": "Seitwärtsmarkt", "erholung": "Erholung",
    "blase": "Blasengefahr", "rezession": "Rezession", "liquiditaetsstress": "Liquiditätsstress",
    "inflation": "Inflation", "deflation": "Deflation", "unbestimmt": "Unbestimmt",
}
TOTAL_INPUTS = 14


def _sigmoid(x: float) -> float:
    return 1.0 / (1.0 + math.exp(-x))


def _softmax(scores: dict[str, float], k: float = 1.5) -> dict[str, float]:
    m = max(scores.values())
    ex = {key: math.exp(k * (v - m)) for key, v in scores.items()}
    tot = sum(ex.values())
    return {key: v / tot for key, v in ex.items()}


def gather_inputs(db: Session, as_of: date | None = None) -> dict:
    """Sammelt alle Eingaben (Zahlen mit Quelle/Stand). Fehlende Werte bleiben None."""
    c = cfg()
    inp: dict = {}
    bench = md.find_instrument(db, c.get("benchmarks", []))
    s = md.closes(db, bench)
    inp["benchmark"] = {"ticker": bench.ticker, "name": bench.name, "id": bench.id} if bench else None
    if not s.empty:
        inp["trend_sma200"] = md.sma_gap(s, 200)
        inp["ret_6m"] = md.ret(s, 126)
        inp["ret_12m"] = md.ret(s, 252)
        inp["ret_3m"] = md.ret(s, 63)
        inp["drawdown"] = md.drawdown(s)
        inp["min_drawdown_6m"] = md.min_drawdown(s, 126)
        inp["vol_20d"] = md.realized_vol(s)
        inp["benchmark_as_of"] = s.index[-1].to_pydatetime()
    vix_inst = md.find_instrument(db, c.get("vix", []))
    vs = md.closes(db, vix_inst, days=30)
    if not vs.empty:
        inp["vix"] = float(vs.iloc[-1])
        inp["vix_source"] = vix_inst.ticker if vix_inst else None
    else:
        lv = mread.latest_value(db, "FRED:VIXCLS", as_of=as_of)
        if lv:
            inp["vix"], inp["vix_source"] = lv[0], "FRED:VIXCLS"
    br = md.breadth(db, c.get("breadth_memberships", []))
    if br and br.get("pct_above_sma200") is not None:
        inp["breadth_200"] = br["pct_above_sma200"] / 100.0
    for key, sid in [("t10y2y", "FRED:T10Y2Y"), ("sahm", "FRED:SAHMREALTIME"), ("usrec", "FRED:USREC"),
                     ("cpi_us", "FRED:CPIAUCSL"), ("hicp_ea", "ECB:HICP/M.U2.N.000000.4D0.ANR"),
                     ("baa10y", "FRED:BAA10Y"), ("nfci", "FRED:NFCI"), ("gdp_us", "FRED:GDPC1"),
                     ("unrate", "FRED:UNRATE")]:
        lv = mread.latest_value(db, sid, as_of=as_of)
        if lv:
            inp[key] = lv[0]
            inp[f"{key}_ref"] = lv[1]
    hist = mread.history(db, "FRED:T10Y2Y", start=(as_of or utcnow().date()) - timedelta(days=730))
    if hist:
        inp["t10y2y_min_2y"] = min(v for _, v in hist)
    hist = mread.history(db, "FRED:UNRATE", start=(as_of or utcnow().date()) - timedelta(days=400))
    if len(hist) >= 6:
        inp["unrate_rise_12m"] = hist[-1][1] - min(v for _, v in hist)
    hist = mread.history(db, "FRED:BAA10Y", start=(as_of or utcnow().date()) - timedelta(days=100))
    if len(hist) >= 20:
        inp["baa10y_chg_3m"] = hist[-1][1] - hist[0][1]
    return inp


def _count_available(inp: dict) -> int:
    keys = ["trend_sma200", "ret_6m", "ret_12m", "drawdown", "min_drawdown_6m", "vix", "breadth_200", "t10y2y",
            "sahm", "usrec", "cpi_us", "hicp_ea", "baa10y", "nfci"]
    return sum(1 for k in keys if inp.get(k) is not None)


def evaluate(inp: dict) -> dict:
    """Reine Funktion: Eingaben → Regimeergebnis (deterministisch)."""
    drivers: list[dict] = []

    def drv(name, value, unit, effect, text, source=None):
        drivers.append({"name": name, "value": value, "unit": unit, "effect": effect, "text": text, "source": source})

    t = inp.get("trend_sma200")
    m6 = inp.get("ret_6m")
    r12 = inp.get("ret_12m")
    r3 = inp.get("ret_3m")
    dd = inp.get("drawdown")
    mdd = inp.get("min_drawdown_6m")
    vix = inp.get("vix")
    b = inp.get("breadth_200")
    bench_src = (inp.get("benchmark") or {}).get("ticker")

    probabilities = None
    if t is not None and m6 is not None:
        vix_ex = max(0.0, (vix or 0) - 25) / 10 if vix is not None else 0.0
        b_c = (b - 0.5) if b is not None else 0.0
        scores = {
            "bulle": 4 * t + 3 * m6 + 2 * b_c - 2 * vix_ex,
            "baer": -4 * t - 3 * m6 + 4 * max(0.0, -(dd or 0) - 0.15) - 2 * b_c + 2 * vix_ex,
            "seitwaerts": 1.0 - 8 * abs(t) - 4 * abs(m6),
            "erholung": (3 * max(0.0, -(mdd or 0) - 0.12) * (1 if (r3 or 0) > 0.05 else -1)
                         + (2 * (r3 or 0) if (mdd or 0) < -0.12 else -0.5)),
            "blase": 6 * max(0.0, t - 0.15) + 4 * max(0.0, (r12 or 0) - 0.35)
                     + (1.0 if (t > 0.1 and b is not None and b < 0.5) else 0.0) - 1.0,
        }
        probabilities = {k: round(v, 4) for k, v in _softmax(scores).items()}
        drv("Abstand 200-Tage-Linie", t * 100, "%", "bulle" if t > 0 else "baer",
            f"Leitindex {'über' if t > 0 else 'unter'} seiner 200-Tage-Linie ({t * 100:+.1f} %)", bench_src)
        drv("Rendite 6 Monate", m6 * 100, "%", "bulle" if m6 > 0 else "baer", f"6-Monats-Rendite {m6 * 100:+.1f} %",
            bench_src)
        if dd is not None:
            drv("Abstand zum 52-Wochen-Hoch", dd * 100, "%", "baer" if dd < -0.15 else "neutral",
                f"{dd * 100:.1f} % unter dem Jahreshoch", bench_src)
        if r12 is not None and r12 > 0.35:
            drv("Rendite 12 Monate", r12 * 100, "%", "blase", f"Sehr starker Jahresanstieg ({r12 * 100:+.0f} %)",
                bench_src)
        if mdd is not None and mdd < -0.12 and (r3 or 0) > 0.05:
            drv("Erholung vom Tief", (r3 or 0) * 100, "%", "erholung",
                f"Nach Rückgang von {mdd * 100:.0f} % wieder {(r3 or 0) * 100:+.1f} % in 3 Monaten", bench_src)
    if b is not None:
        drv("Marktbreite (über SMA200)", b * 100, "%", "bulle" if b > 0.5 else "baer",
            f"{b * 100:.0f} % der Indexwerte über ihrer 200-Tage-Linie", "Indexmitglieder")
    if vix is not None:
        drv("VIX", vix, "Punkte", "baer" if vix > 25 else "bulle" if vix < 16 else "neutral",
            f"Volatilitätsindex bei {vix:.1f}", inp.get("vix_source"))

    overlays: dict[str, float | None] = {k: None for k in OVERLAYS}
    # Rezession
    rec_inputs = [inp.get(k) for k in ("usrec", "sahm", "t10y2y", "unrate_rise_12m", "gdp_us")]
    if any(v is not None for v in rec_inputs):
        x = -3.0
        if inp.get("usrec") is not None and inp["usrec"] >= 1:
            x += 4.0
            drv("NBER-Rezessionsindikator", inp["usrec"], "", "rezession", "NBER weist eine Rezession aus",
                "FRED:USREC")
        sahm = inp.get("sahm")
        if sahm is not None:
            x += 2.5 if sahm >= 0.5 else (1.0 if sahm >= 0.3 else 0.0)
            if sahm >= 0.3:
                drv("Sahm-Regel", sahm, "Pp.", "rezession",
                    f"Sahm-Indikator bei {sahm:.2f} ({'Signal' if sahm >= 0.5 else 'erhöht'})", "FRED:SAHMREALTIME")
        sp, spmin = inp.get("t10y2y"), inp.get("t10y2y_min_2y")
        if sp is not None:
            if sp < 0:
                x += 0.75
                drv("Zinskurve 10J–2J", sp, "Pp.", "rezession", f"Zinskurve invertiert ({sp:+.2f} Pp.)", "FRED:T10Y2Y")
            elif spmin is not None and spmin < 0:
                x += 1.0
                drv("Zinskurve 10J–2J", sp, "Pp.", "rezession",
                    "Zinskurve nach Inversion wieder steiler (historisch oft vor Rezessionen)", "FRED:T10Y2Y")
        ur = inp.get("unrate_rise_12m")
        if ur is not None and ur >= 0.5:
            x += 1.0
            drv("Arbeitslosigkeit", ur, "Pp.", "rezession", f"Arbeitslosenquote {ur:.1f} Pp. über 12-Monats-Tief",
                "FRED:UNRATE")
        g = inp.get("gdp_us")
        if g is not None and g < 0:
            x += 1.5
            drv("Reales BIP USA", g, "%", "rezession", f"BIP unter Vorjahr ({g:+.1f} %)", "FRED:GDPC1")
        overlays["rezession"] = round(_sigmoid(x), 4)
    # Liquiditätsstress
    if any(inp.get(k) is not None for k in ("nfci", "baa10y", "vix")):
        x = -3.0
        nf = inp.get("nfci")
        if nf is not None:
            x += max(0.0, nf) * 3.0
            if nf > 0:
                drv("NFCI", nf, "", "liquiditaetsstress", f"Finanzierungsbedingungen straffer als üblich ({nf:+.2f})",
                    "FRED:NFCI")
        baa, dbaa = inp.get("baa10y"), inp.get("baa10y_chg_3m")
        if baa is not None and baa > 3.0:
            x += 1.5
            drv("Kreditaufschlag Baa", baa, "Pp.", "liquiditaetsstress", f"Kreditaufschlag hoch ({baa:.2f} Pp.)",
                "FRED:BAA10Y")
        if dbaa is not None and dbaa > 0.75:
            x += 1.5
            drv("Kreditaufschlag (3 M.)", dbaa, "Pp.", "liquiditaetsstress",
                f"Kreditaufschlag in 3 Monaten um {dbaa:+.2f} Pp. gestiegen", "FRED:BAA10Y")
        if vix is not None and vix > 30:
            x += 1.5
        overlays["liquiditaetsstress"] = round(_sigmoid(x), 4)
    infl = [v for v in (inp.get("cpi_us"), inp.get("hicp_ea")) if v is not None]
    if infl:
        hi, lo = max(infl), min(infl)
        overlays["inflation"] = round(_sigmoid(2 * (hi - 3.0)), 4)
        overlays["deflation"] = round(_sigmoid(-3 * lo - 1.0), 4)
        if hi > 3.0:
            drv("Inflation", hi, "%", "inflation", f"Teuerung über 3 % ({hi:.1f} %)", "CPI/HVPI")
        if lo < 0:
            drv("Deflation", lo, "%", "deflation", f"Fallende Verbraucherpreise ({lo:.1f} %)", "CPI/HVPI")

    coverage = _count_available(inp) / TOTAL_INPUTS
    if probabilities:
        primary = max(probabilities, key=lambda k: (probabilities[k], -MARKET_REGIMES.index(k)))
        ordered = sorted(probabilities.values(), reverse=True)
        margin = ordered[0] - ordered[1]
    else:
        primary, margin = "unbestimmt", 0.0
    if (overlays["rezession"] or 0) >= 0.6:
        primary = "rezession"
    elif (overlays["liquiditaetsstress"] or 0) >= 0.6:
        primary = "liquiditaetsstress"
    uncertainty = round(max(0.0, min(1.0, 1 - margin * coverage)), 4) if probabilities else 1.0
    return {
        "regime": primary,
        "label": LABELS[primary],
        "probabilities": probabilities,
        "overlays": overlays,
        "uncertainty": uncertainty,
        "uncertainty_label": "hoch" if uncertainty > 0.75 else "mittel" if uncertainty > 0.45 else "gering",
        "coverage": round(coverage, 4),
        "drivers": drivers,
        "labels": LABELS,
        "model_version": MODEL_VERSION,
        "note": "Regelbasiertes Modell; Wahrscheinlichkeiten sind Modellwerte, nicht kalibriert. Keine Prognose.",
        "reason": None if probabilities else "Keine ausreichenden Kursdaten des Leitindex – Marktregime nicht bestimmbar",
    }


def _hash(inp: dict) -> str:
    return hashlib.sha256(json.dumps(clean(inp), sort_keys=True, default=str).encode()).hexdigest()


def compute(db: Session, as_of: date | None = None) -> dict:
    inp = gather_inputs(db, as_of)
    res = evaluate(inp)
    res["as_of"] = iso(utcnow())
    res["inputs"] = clean({k: v for k, v in inp.items()})
    res["inputs_hash"] = _hash(inp)
    return res


def snapshot(db: Session, max_age: timedelta = timedelta(hours=6)) -> MacroSnapshot:
    """Speichert eine neue Momentaufnahme, wenn sich die Eingaben geändert haben (oder älter als max_age)."""
    res = compute(db)
    last = db.scalar(select(MacroSnapshot).where(MacroSnapshot.kind == "regime")
                     .order_by(MacroSnapshot.as_of.desc()).limit(1))
    now = utcnow()
    if last and last.inputs_hash == res["inputs_hash"] and now - last.as_of < max_age:
        return last
    snap = MacroSnapshot(kind="regime", as_of=now, model_version=MODEL_VERSION, label=res["regime"],
                         value=None, coverage=res["coverage"], inputs_hash=res["inputs_hash"], data=clean(res))
    db.add(snap)
    db.flush()
    return snap


def current(db: Session, max_age: timedelta = timedelta(hours=2)) -> dict:
    """Vertrag (CONTRACTS §5): regime, probabilities, uncertainty, as_of, drivers (+ overlays, coverage)."""
    last = db.scalar(select(MacroSnapshot).where(MacroSnapshot.kind == "regime")
                     .order_by(MacroSnapshot.as_of.desc()).limit(1))
    if last is not None and utcnow() - last.as_of < max_age:
        return dict(last.data)
    return compute(db)


def history(db: Session, days: int = 90) -> list[dict]:
    rows = db.scalars(select(MacroSnapshot).where(MacroSnapshot.kind == "regime",
                                                  MacroSnapshot.as_of >= utcnow() - timedelta(days=days))
                      .order_by(MacroSnapshot.as_of))
    return [{"as_of": iso(r.as_of), "regime": r.label, "label": LABELS.get(r.label or "", r.label),
             "probabilities": (r.data or {}).get("probabilities"), "overlays": (r.data or {}).get("overlays")}
            for r in rows]


__all__ = ["current", "compute", "evaluate", "snapshot", "history", "MODEL_VERSION", "LABELS", "datetime"]
