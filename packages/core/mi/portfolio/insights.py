"""Hinweise auf Klumpenrisiken (Kap. 14) – regelbasiert, sachlich, ohne Diagnosen über den Anleger.

Optional formuliert ein Sprachmodell die Befunde neu (`phrase`, nur im täglichen Job, nie im
Request): Zahlen und Befund stammen aus der Regel; das Modell darf nur umformulieren, keine
Empfehlung und keine Aussage über die Person treffen. Ohne KI bleibt der regelbasierte Text.
"""
from __future__ import annotations

import json
import re

from sqlalchemy.orm import Session

from ..models import Portfolio
from . import config, service


def cluster_risks(db: Session, portfolio: Portfolio, summ: dict | None = None, rows: list[dict] | None = None,
                  alloc: dict | None = None) -> list[dict]:
    lim = config.get()["limits"]
    if summ is None or rows is None:
        summ, rows, _ = service.summary(db, portfolio)
    base = portfolio.base_currency or "EUR"
    valued = [r for r in rows if r["market_value"] is not None]
    total = sum(float(r["market_value"]) for r in valued) + max(float(summ["cash"]), 0.0)
    out: list[dict] = []
    if not valued or total <= 0:
        return out
    for r in valued:
        pct = float(r["market_value"]) / total * 100
        if pct > lim["max_position_pct"]:
            out.append({"code": "einzelposition", "severity": "hoch" if pct > 2 * lim["max_position_pct"] else "mittel",
                        "title": f"Hohe Einzelgewichtung: {r['ticker']}",
                        "message": f"{r['ticker']} macht {pct:.1f} % des Depots aus (Hinweisschwelle "
                                   f"{lim['max_position_pct']:.0f} %).", "value": pct,
                        "instrument_ids": [r["instrument_id"]]})
    sectors: dict[str, float] = {}
    for r in valued:
        if r["sector"]:
            sectors[r["sector"]] = sectors.get(r["sector"], 0.0) + float(r["market_value"])
    for s, v in sectors.items():
        pct = v / total * 100
        if pct > lim["max_sector_pct"]:
            out.append({"code": "sektor", "severity": "mittel", "title": f"Sektorschwerpunkt: {s}",
                        "message": f"Der Sektor {s} umfasst {pct:.1f} % des Depots (Hinweisschwelle "
                                   f"{lim['max_sector_pct']:.0f} %).", "value": pct, "instrument_ids": []})
    foreign = sum(float(r["market_value"]) for r in valued if (r["currency"] or base) != base) / total * 100
    if foreign > lim["max_foreign_currency_pct"]:
        out.append({"code": "waehrung", "severity": "mittel", "title": "Hoher Fremdwährungsanteil",
                    "message": f"{foreign:.1f} % des Depots notieren nicht in {base}; Wechselkurse beeinflussen das "
                               "Ergebnis spürbar.", "value": foreign, "instrument_ids": []})
    corr = (alloc or {}).get("correlation") if alloc else service.correlation(
        db, [r["instrument_id"] for r in valued], labels={r["instrument_id"]: r["ticker"] for r in valued})
    if corr and corr.get("matrix"):
        ids = corr.get("ids") or []
        weight = {r["instrument_id"]: float(r["market_value"]) / total * 100 for r in valued}
        seen = set()
        for i, a in enumerate(ids):
            for j in range(i + 1, len(ids)):
                c = corr["matrix"][i][j]
                if c is not None and c >= lim["correlation_cluster"]:
                    b = ids[j]
                    w = weight.get(a, 0) + weight.get(b, 0)
                    if w >= lim["correlation_cluster_weight_pct"] and (a, b) not in seen:
                        seen.add((a, b))
                        la, lb = corr["labels"][i], corr["labels"][j]
                        out.append({"code": "korrelation", "severity": "mittel",
                                    "title": f"Gleichlauf: {la} und {lb}",
                                    "message": f"{la} und {lb} korrelieren mit {c:.2f} und machen zusammen "
                                               f"{w:.1f} % aus – die Streuung ist geringer als die Positionszahl vermuten lässt.",
                                    "value": c, "instrument_ids": [a, b]})
    return out


# --------------------------------------------------------------------------- optionale KI-Formulierung
WORDING_SCHEMA = {
    "type": "object",
    "properties": {"items": {"type": "array", "items": {
        "type": "object", "properties": {"code": {"type": "string"}, "text": {"type": "string"}},
        "required": ["code", "text"], "additionalProperties": False}}},
    "required": ["items"], "additionalProperties": False,
}
WORDING_SYSTEM = (
    "Du formulierst regelbasierte Depot-Hinweise sachlich und knapp auf Deutsch um (je höchstens zwei Sätze). "
    "Verwende ausschließlich die übergebenen Zahlen. Keine Kauf- oder Verkaufsempfehlung, keine Prognose, "
    "keine Aussagen oder Diagnosen über die Person, ihr Verhalten oder ihre Psyche."
)
_FORBIDDEN = re.compile(r"diagnos|empfehl|sollten sie (kaufen|verkaufen)|psych|sucht|gier|panik", re.I)


def _numbers(text: str) -> set[str]:
    return set(re.findall(r"\d+(?:[.,]\d+)?", text))


def phrase(db: Session, findings: list[dict]) -> list[dict]:
    """Ergänzt `wording`, wenn KI verfügbar und die Antwort die Prüfungen besteht; sonst unverändert."""
    if not findings or not config.get().get("llm_wording", True):
        return findings
    try:
        from ..ai import llm
    except Exception:  # noqa: BLE001 – KI-Bereich optional
        return findings
    ok, _ = llm.available(db)
    if not ok:
        return findings
    payload = [{"code": str(i), "title": f["title"], "message": f["message"]} for i, f in enumerate(findings)]
    res = llm.structured(db, task="portfolio.insights", prompt_version="portfolio-insights-v1", system=WORDING_SYSTEM,
                         user=json.dumps(payload, ensure_ascii=False), schema=WORDING_SCHEMA, effort="low",
                         max_tokens=800)
    if not res.ok or not res.data:
        return findings
    texts = {it["code"]: it["text"].strip() for it in res.data.get("items", [])}
    out = []
    for i, f in enumerate(findings):
        t = texts.get(str(i))
        # Prüfung: kurz, keine verbotenen Inhalte, keine Zahlen, die nicht im Regeltext stehen
        valid = bool(t) and len(t) <= 400 and not _FORBIDDEN.search(t) and _numbers(t) <= _numbers(f["message"])
        out.append({**f, "wording": t if valid else None})
    return out
