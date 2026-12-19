"""Technische Analyse (Komponente „technical“) – Zahlen aus Kerzen/Technik-Bibliothek."""
from __future__ import annotations

from sqlalchemy.orm import Session

from ...data import read
from ...models import Instrument
from ...util import iso
from ..facts import bars_evidence, price_stats, quote_evidence
from .base import Collected, Fact, Signal, de, optional, pct, safe_call

ENTRY_LABELS = {
    "attraktiv": "attraktiv",
    "ruecksetzer_abwarten": "Rücksetzer abwarten",
    "bestaetigung_abwarten": "Bestätigung abwarten",
    "beobachten": "beobachten",
    "keine_gelegenheit": "keine Gelegenheit",
}


def add_quote_fact(db: Session, c: Collected, inst: Instrument) -> dict | None:
    qv = read.quotes(db, [inst.id]).get(inst.id)
    ev = quote_evidence(inst, qv) if qv else None
    if not ev or qv.get("price") is None:
        c.missing_data.append("Aktueller Kurs (keine Quelle)")
        return None
    fr = qv["freshness"]
    txt = f"Letzter Kurs {de(qv['price'])} {qv.get('currency') or ''}".strip()
    vals = [qv["price"]]
    if qv.get("change_pct") is not None:
        txt += f" ({pct(qv['change_pct'], 2)} ggü. Referenzschluss)"
        vals.append(qv["change_pct"])
    txt += f"; Datenstatus: {fr.get('label')}"
    c.add(Fact(txt, evidence=ev, values=vals))
    if fr.get("status") == "veraltet":
        c.risks.append("Kursdaten sind veraltet – Aussagen beziehen sich auf den letzten gültigen Wert.")
    if fr.get("unofficial"):
        c.risks.append("Kursquelle ohne Lizenzvertrag – Kurse können verzögert sein, keine Gewähr.")
    return qv


def collect(db: Session, inst: Instrument, scope: str | None = None) -> Collected:
    c = Collected("technical", instrument_id=inst.id, scope=scope, horizon="1m", expected_inputs=4)
    if add_quote_fact(db, c, inst):
        c.available_inputs += 1

    st = price_stats(db, inst.id)
    if st:
        c.available_inputs += 1
        ev = bars_evidence(inst.id, st, "Tageskerzen (bereinigt, abgeschlossen)")
        close = st["last_close"]
        c.data["price_stats"] = st
        if st.get("sma200") is not None:
            above = close > st["sma200"]
            c.add(Fact(f"Schlusskurs {de(close)} liegt {'über' if above else 'unter'} dem SMA 200 ({de(st['sma200'])})",
                       evidence=ev, values=[close, st["sma200"]]))
            dist = (close / st["sma200"] - 1) * 100
            c.signals.append(Signal("Langfristtrend (SMA 200)", 1 if above else -1, min(1.0, 0.4 + abs(dist) / 25),
                                    f"Kurs {pct(dist)} {'über' if above else 'unter'} SMA 200"))
            if above:
                c.invalidation.append(f"Tagesschluss unter SMA 200 (aktuell {de(st['sma200'])})")
            else:
                c.invalidation.append(f"Nachhaltiger Tagesschluss über SMA 200 (aktuell {de(st['sma200'])}) widerlegt die negative Sicht")
        else:
            c.missing_data.append("SMA 200 (weniger als 200 Tageskerzen)")
        if st.get("sma50") is not None and st.get("sma200") is not None:
            golden = st["sma50"] > st["sma200"]
            c.add(Fact(f"SMA 50 ({de(st['sma50'])}) {'über' if golden else 'unter'} SMA 200 ({de(st['sma200'])})",
                       evidence=ev, values=[st["sma50"], st["sma200"]]))
            c.signals.append(Signal("Trendstruktur (SMA 50/200)", 1 if golden else -1, 0.5,
                                    "SMA 50 über SMA 200" if golden else "SMA 50 unter SMA 200"))
        if st.get("rsi14") is not None:
            r = st["rsi14"]
            zone = "überverkauft" if r < 30 else ("überkauft" if r > 70 else "neutral")
            c.add(Fact(f"RSI (14, Wilder) bei {de(r, 1)} – {zone}", evidence=ev, values=[r]))
            if r < 30:
                c.signals.append(Signal("RSI", 1, 0.3, f"RSI {de(r, 1)} überverkauft (Gegenbewegung möglich)"))
            elif r > 70:
                c.signals.append(Signal("RSI", -1, 0.3, f"RSI {de(r, 1)} überkauft (Rücksetzer möglich)"))
        for key, label in (("ret_1m", "1 Monat"), ("ret_3m", "3 Monate"), ("ret_1y", "12 Monate")):
            if st.get(key) is not None:
                c.add(Fact(f"Kursveränderung {label}: {pct(st[key])}", evidence=ev, values=[st[key]]))
        if st.get("ret_3m") is not None:
            m = st["ret_3m"]
            c.signals.append(Signal("Momentum (3 Monate)", 1 if m > 2 else (-1 if m < -2 else 0),
                                    min(1.0, abs(m) / 20), f"{pct(m)} in 3 Monaten"))
    else:
        c.missing_data.append("Tageskerzen (keine Kurshistorie)")

    fs_fn = optional("mi.analytics.technical", "factor_score")
    fs = safe_call(fs_fn, db, inst.id) if fs_fn else None
    if fs is not None and getattr(fs, "score", None) is not None:
        c.available_inputs += 1
        c.add(Fact(f"Technik-Teilscore {de(fs.score, 0)}/100 – {fs.reason}",
                   evidence={"kind": "calc", "ref": f"technical_score:{inst.id}:{iso(fs.as_of)}",
                             "source": "Technik-Bibliothek", "as_of": fs.as_of,
                             "payload": fs.as_dict() if hasattr(fs, "as_dict") else {"score": fs.score}},
                   values=[fs.score]))
        d = 1 if fs.score >= 60 else (-1 if fs.score <= 40 else 0)
        c.signals.append(Signal("Technik-Teilscore", d, abs(fs.score - 50) / 50, f"{de(fs.score, 0)}/100"))
    else:
        c.missing_data.append("Technik-Teilscore (Technik-Bibliothek nicht verfügbar)")

    snap_fn = optional("mi.analytics.technical", "snapshot")
    snap = safe_call(snap_fn, db, inst.id) if snap_fn else None
    entry = None
    if isinstance(snap, dict):
        entry = snap.get("entry_status")
        if isinstance(entry, dict):
            entry = entry.get("status")
    if entry:
        c.available_inputs += 1
        c.add(Fact(f"Einstiegsstatus (regelbasiert): {ENTRY_LABELS.get(str(entry), str(entry))}",
                   kind="meinung",
                   evidence={"kind": "calc", "ref": f"technical_snapshot:{inst.id}", "source": "Technik-Bibliothek",
                             "as_of": snap.get("as_of"), "payload": {"entry_status": entry}}))
        c.data["entry_status"] = entry
    else:
        c.missing_data.append("Einstiegsstatus")
    c.assumptions.append("Indikatoren auf abgeschlossenen, dividenden-/splitbereinigten Tageskerzen; unvollständige Kerzen zählen nicht.")
    if st and st.get("vol_60d") and st["vol_60d"] > 45:
        c.risks.append(f"Sehr hohe Schwankung ({de(st['vol_60d'], 1)} % p. a.) – technische Signale sind weniger verlässlich.")
    return c
