"""Stimmungsradar (Kap. 12) mit eigenem Angst-/Gier-Index.

**Eigenbau – kein Nachbau eines Fremdindex.** Methode `angst-gier-1.0`:
Jede Komponente wird auf 0 (extreme Angst) … 100 (extreme Gier) abgebildet, meist als
Perzentil des aktuellen Werts innerhalb der letzten 252 Handelstage:

| Komponente      | Messgröße                                                      | Richtung |
|-----------------|----------------------------------------------------------------|----------|
| Volatilität     | VIX (Instrument oder FRED VIXCLS)                              | invers   |
| Momentum        | Leitindex / 125-Tage-Durchschnitt − 1                          | direkt   |
| Marktbreite     | Anteil der Indexwerte über der 50-Tage-Linie (Prozent)         | direkt   |
| Sichere Häfen   | 20-Tage-Rendite Leitindex minus 20-Tage-Rendite Gold           | direkt   |
| Kreditrisiko    | Kreditaufschlag Baa – 10 J. (FRED BAA10Y)                      | invers   |
| Put/Call-Ratio  | keine frei nutzbare Quelle → nicht verfügbar                   | –        |
| Fondsflüsse     | keine frei nutzbare Quelle → nicht verfügbar                   | –        |

Gesamtwert = Mittel der verfügbaren Komponenten; Abdeckung wird ausgewiesen. Fehlende
Komponenten werden NICHT geschätzt.
"""
from __future__ import annotations

from datetime import timedelta

import pandas as pd
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import utcnow
from ..models_macro import MacroSnapshot
from ..util import clean, iso
from . import marketdata as md
from . import read as mread
from .settings import cfg

MODEL_VERSION = "angst-gier-1.0"
COMPONENTS = ["volatilitaet", "momentum", "breite", "sichere_haefen", "kreditrisiko", "put_call", "fondsfluesse"]
COMPONENT_LABELS = {
    "volatilitaet": "Volatilität", "momentum": "Momentum", "breite": "Marktbreite", "sichere_haefen": "Sichere Häfen",
    "kreditrisiko": "Kreditrisiko", "put_call": "Put/Call-Verhältnis", "fondsfluesse": "Fondsflüsse",
}
UNAVAILABLE = {
    "put_call": "Keine frei nutzbare Quelle für Put/Call-Daten angebunden",
    "fondsfluesse": "Keine frei nutzbare Quelle für Fonds-/ETF-Flüsse angebunden",
}


def label_for(score: float | None) -> str | None:
    if score is None:
        return None
    if score < 25:
        return "extreme_angst"
    if score < 45:
        return "angst"
    if score <= 55:
        return "neutral"
    if score <= 75:
        return "gier"
    return "extreme_gier"


LABELS = {"extreme_angst": "Extreme Angst", "angst": "Angst", "neutral": "Neutral", "gier": "Gier",
          "extreme_gier": "Extreme Gier"}


def _comp(score: float | None, value, unit: str, text: str, source: str | None) -> dict:
    return {"score": None if score is None else round(float(score), 1), "value": value, "unit": unit,
            "text": text, "source": source, "status": "ok" if score is not None else "keine_daten"}


def compute(db: Session) -> dict:
    c = cfg()
    comps: dict[str, dict] = {}
    bench = md.find_instrument(db, c.get("benchmarks", []))
    s = md.closes(db, bench)
    bsrc = bench.ticker if bench else None
    # Volatilität
    vix_inst = md.find_instrument(db, c.get("vix", []))
    vs = md.closes(db, vix_inst)
    vsrc = vix_inst.ticker if vix_inst else None
    if vs.empty:
        hist = mread.history(db, "FRED:VIXCLS", start=utcnow().date() - timedelta(days=420))
        if hist:
            vs = pd.Series([v for _, v in hist], index=pd.DatetimeIndex([d for d, _ in hist]))
            vsrc = "FRED:VIXCLS"
    p = md.percentile_of_last(vs) if not vs.empty else None
    comps["volatilitaet"] = _comp(None if p is None else 100 - p, float(vs.iloc[-1]) if not vs.empty else None,
                                  "Punkte", "Niedrige Volatilität = Gier, hohe = Angst", vsrc)
    # Momentum
    if not s.empty and len(s) >= 130:
        gap = s / s.rolling(125).mean() - 1
        p = md.percentile_of_last(gap)
        comps["momentum"] = _comp(p, float(gap.iloc[-1] * 100), "% über 125-T.-Schnitt",
                                  "Leitindex relativ zu seinem 125-Tage-Durchschnitt", bsrc)
    else:
        comps["momentum"] = _comp(None, None, "%", "Zu wenige Kursdaten des Leitindex", bsrc)
    # Breite
    br = md.breadth(db, c.get("breadth_memberships", []))
    if br and br.get("pct_above_sma50") is not None:
        comps["breite"] = _comp(br["pct_above_sma50"], br["pct_above_sma50"], "% über SMA50",
                                f"{br['members']} Indexwerte ({', '.join(br['memberships'])})", "Indexmitglieder")
    else:
        comps["breite"] = _comp(None, None, "%", "Keine ausreichenden Kursdaten der Indexmitglieder", None)
    # Sichere Häfen
    gold = md.find_instrument(db, c.get("gold", []))
    gs = md.closes(db, gold)
    if not s.empty and not gs.empty:
        df = pd.concat([s.rename("eq"), gs.rename("au")], axis=1).ffill(limit=3).dropna()
        if len(df) > 60:
            diff = df["eq"].pct_change(20) - df["au"].pct_change(20)
            p = md.percentile_of_last(diff)
            comps["sichere_haefen"] = _comp(p, float(diff.iloc[-1] * 100), "Pp. (20 T.)",
                                            "Aktien schlagen Gold = Gier, Gold schlägt Aktien = Angst",
                                            f"{bsrc} vs. {gold.ticker}")
    comps.setdefault("sichere_haefen", _comp(None, None, "Pp.", "Kursdaten von Leitindex oder Gold fehlen", None))
    # Kreditrisiko
    hist = mread.history(db, "FRED:BAA10Y", start=utcnow().date() - timedelta(days=420))
    if len(hist) >= 20:
        ser = pd.Series([v for _, v in hist])
        p = md.percentile_of_last(ser)
        comps["kreditrisiko"] = _comp(None if p is None else 100 - p, float(ser.iloc[-1]), "Pp.",
                                      "Niedriger Kreditaufschlag = Gier, hoher = Angst", "FRED:BAA10Y")
    else:
        comps["kreditrisiko"] = _comp(None, None, "Pp.", "Keine Daten zum Kreditaufschlag", "FRED:BAA10Y")
    for k, reason in UNAVAILABLE.items():
        comps[k] = {"score": None, "value": None, "unit": None, "text": reason, "source": None,
                    "status": "nicht_verfuegbar"}
    for k, v in comps.items():
        v["label"] = COMPONENT_LABELS[k]
    avail = [v["score"] for v in comps.values() if v["score"] is not None]
    total = sum(avail) / len(avail) if avail else None
    # Weitere Radarbereiche
    risk = _risk_appetite(db, c, s)
    vol_block = {
        "vix": comps["volatilitaet"]["value"], "vix_source": vsrc,
        "realized_vol_20d": None if s.empty else md.realized_vol(s),
    }
    breadth_block = None
    if br:
        breadth_block = {k: br.get(k) for k in ("members", "pct_above_sma50", "pct_above_sma200", "advancers",
                                                "decliners", "memberships")}
        breadth_block["as_of"] = iso(br.get("as_of"))
    return clean({
        "index": {
            "value": None if total is None else round(total, 1),
            "label": label_for(total),
            "label_text": LABELS.get(label_for(total) or "", "Nicht bestimmbar"),
            "coverage": round(len(avail) / len(COMPONENTS), 4),
            "components": {k: comps[k] for k in COMPONENTS},
            "model_version": MODEL_VERSION,
            "note": "Eigenbau-Index dieses Terminals (Methode dokumentiert); kein Fremdindex, keine Prognose.",
        },
        "breadth": breadth_block,
        "volatility": vol_block,
        "risk_appetite": risk,
        "as_of": iso(utcnow()),
    })


def _risk_appetite(db: Session, c: dict, bench: pd.Series) -> dict:
    """Zyklische vs. defensive Sektor-ETFs (1 Monat) und Rotation je Sektor-ETF relativ zum Leitindex."""
    def r21(tickers):
        out = {}
        for t in tickers:
            inst = md.find_instrument(db, [t])
            s = md.closes(db, inst, days=60)
            rv = md.ret(s, 21)
            if rv is not None:
                out[t] = rv
        return out

    cyc, dfn = r21(c.get("cyclical_etfs", [])), r21(c.get("defensive_etfs", []))
    bench_r = md.ret(bench, 21) if not bench.empty else None
    rotation = [{"ticker": t, "group": "zyklisch" if t in cyc else "defensiv", "ret_1m": v * 100,
                 "rel_1m": None if bench_r is None else (v - bench_r) * 100}
                for t, v in {**cyc, **dfn}.items()]
    rotation.sort(key=lambda x: x["ret_1m"], reverse=True)
    if cyc and dfn:
        spread = (sum(cyc.values()) / len(cyc) - sum(dfn.values()) / len(dfn)) * 100
        state = "risk_on" if spread > 1 else "risk_off" if spread < -1 else "neutral"
        return {"spread_1m": spread, "state": state,
                "state_text": {"risk_on": "Risikobereitschaft (Zykliker vorn)",
                               "risk_off": "Risikoscheu (Defensive vorn)",
                               "neutral": "Ausgeglichen"}[state],
                "rotation": rotation, "status": "ok"}
    return {"spread_1m": None, "state": None, "state_text": "Keine Kursdaten der Sektor-ETFs",
            "rotation": rotation, "status": "keine_daten"}


def snapshot(db: Session) -> MacroSnapshot:
    res = compute(db)
    snap = MacroSnapshot(kind="sentiment", as_of=utcnow(), model_version=MODEL_VERSION,
                         label=res["index"]["label"], value=res["index"]["value"],
                         coverage=res["index"]["coverage"], data=res)
    db.add(snap)
    db.flush()
    return snap


def current(db: Session, max_age: timedelta = timedelta(minutes=30)) -> dict:
    last = db.scalar(select(MacroSnapshot).where(MacroSnapshot.kind == "sentiment")
                     .order_by(MacroSnapshot.as_of.desc()).limit(1))
    if last is not None and utcnow() - last.as_of < max_age:
        out = dict(last.data)
    else:
        out = compute(db)
    out["history"] = history(db)
    return out


def history(db: Session, days: int = 90) -> list[dict]:
    rows = db.scalars(select(MacroSnapshot).where(MacroSnapshot.kind == "sentiment",
                                                  MacroSnapshot.as_of >= utcnow() - timedelta(days=days))
                      .order_by(MacroSnapshot.as_of))
    # höchstens ein Punkt je Tag (letzter Wert)
    by_day: dict[str, dict] = {}
    for r in rows:
        if r.value is not None:
            by_day[r.as_of.date().isoformat()] = {"date": r.as_of.date().isoformat(), "value": r.value,
                                                   "label": r.label}
    return list(by_day.values())
