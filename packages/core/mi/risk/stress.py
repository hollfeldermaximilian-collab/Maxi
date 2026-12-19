"""Stresstests (Kap. 15) – hypothetische Schockszenarien, KEINE Prognosen.

Jedes Szenario ist ein dokumentierter Schockvektor:
* `asset_class`: Kursänderung je Anlageklasse (Dezimal, −0,20 = −20 %),
* `sector`: abweichender Schock für einzelne Sektoren (ersetzt den Anlageklassenwert),
* `currency`: Wechselkursänderung der Fremdwährung gegenüber der Basiswährung.
Positionsschock = (1 + Kursschock) · (1 + Währungsschock) − 1.
Stressverlust = Σ Positionswert_i · Positionsschock_i (Liquidität bleibt unverändert).
Die Höhe der Schocks orientiert sich grob an historischen Größenordnungen und ist
im Einstellungsbereich anpassbar (settings_store "portfolio" › "risk_scenarios").
"""
from __future__ import annotations

import copy
from decimal import Decimal

from .. import settings_store
from ..portfolio import config as _pconfig  # noqa: F401  (registriert Standardwerte)

EQUITY = ("stock", "etf", "fund", "index")

SCENARIOS: dict[str, dict] = {
    "markt_10": {"label": "Marktrückgang −10 %", "description": "Breiter Aktienmarktrückgang um 10 %.",
                 "asset_class": {"stock": -0.10, "etf": -0.10, "fund": -0.08, "crypto": -0.20, "commodity": -0.03,
                                 "bond": 0.01}},
    "markt_20": {"label": "Marktrückgang −20 %", "description": "Bärenmarkt-Schwelle: Aktien −20 %.",
                 "asset_class": {"stock": -0.20, "etf": -0.20, "fund": -0.16, "crypto": -0.40, "commodity": -0.06,
                                 "bond": 0.02}},
    "markt_40": {"label": "Crash −40 %", "description": "Schwerer Crash (Größenordnung 2008/2020).",
                 "asset_class": {"stock": -0.40, "etf": -0.40, "fund": -0.32, "crypto": -0.65, "commodity": -0.15,
                                 "bond": 0.03}},
    "rezession": {"label": "Rezession", "description": "Gewinneinbruch, zyklische Sektoren stärker betroffen.",
                  "asset_class": {"stock": -0.25, "etf": -0.22, "fund": -0.18, "crypto": -0.45, "commodity": -0.20,
                                  "bond": 0.04},
                  "sector": {"Basiskonsum": -0.08, "Gesundheit": -0.10, "Versorger": -0.08,
                             "Zyklischer Konsum": -0.35, "Industrie": -0.32, "Grundstoffe": -0.35, "Finanzen": -0.32}},
    "bankenkrise": {"label": "Bankenkrise", "description": "Vertrauenskrise im Finanzsektor.",
                    "asset_class": {"stock": -0.18, "etf": -0.15, "fund": -0.12, "crypto": -0.30, "commodity": 0.0,
                                    "bond": 0.02},
                    "sector": {"Finanzen": -0.45, "Immobilien": -0.30}},
    "immobilienkrise": {"label": "Immobilienkrise", "description": "Einbruch der Immobilienwerte und -kredite.",
                        "asset_class": {"stock": -0.15, "etf": -0.13, "fund": -0.12, "crypto": -0.25,
                                        "commodity": -0.05, "bond": 0.02},
                        "sector": {"Immobilien": -0.45, "Finanzen": -0.30, "Industrie": -0.20}},
    "energiekrise": {"label": "Energiekrise", "description": "Starker Energiepreisanstieg, Belastung energieintensiver Branchen.",
                     "asset_class": {"stock": -0.12, "etf": -0.12, "fund": -0.10, "crypto": -0.20, "commodity": 0.25,
                                     "bond": -0.03},
                     "sector": {"Energie": 0.20, "Versorger": -0.20, "Industrie": -0.20, "Grundstoffe": -0.15}},
    "zinsanstieg": {"label": "Zinsanstieg +2 Pp.", "description": "Abrupter Renditeanstieg, Bewertungsdruck auf Wachstumswerte.",
                    "asset_class": {"stock": -0.12, "etf": -0.12, "fund": -0.12, "crypto": -0.30, "commodity": -0.05,
                                    "bond": -0.12},
                    "sector": {"Technologie": -0.22, "Immobilien": -0.20, "Versorger": -0.15, "Finanzen": 0.0}},
    "sektorcrash": {"label": "Sektorcrash", "description": "Einbruch eines Sektors um 35 % (Sektor wählbar).",
                    "asset_class": {"stock": -0.03, "etf": -0.03, "fund": -0.03}, "param": "sector",
                    "sector_shock": -0.35},
    "waehrungsschock": {"label": "Währungsschock", "description": "Fremdwährungen verlieren 15 % gegenüber der Basiswährung.",
                        "asset_class": {}, "currency": {"*": -0.15}},
    "handelskrieg": {"label": "Handelskrieg", "description": "Zölle und Lieferkettenstörungen; exportlastige Sektoren leiden.",
                     "asset_class": {"stock": -0.15, "etf": -0.14, "fund": -0.12, "crypto": -0.20, "commodity": -0.10,
                                     "bond": 0.02},
                     "sector": {"Technologie": -0.22, "Industrie": -0.22, "Zyklischer Konsum": -0.20,
                                "Grundstoffe": -0.20}},
    "geopolitik": {"label": "Geopolitische Eskalation", "description": "Flucht in sichere Häfen, Energiepreise steigen.",
                   "asset_class": {"stock": -0.15, "etf": -0.15, "fund": -0.12, "crypto": -0.25, "commodity": 0.10,
                                   "bond": 0.03},
                   "sector": {"Energie": 0.10, "Industrie": -0.18}},
}


def scenarios() -> dict[str, dict]:
    custom = (settings_store.get("portfolio") or {}).get("risk_scenarios") or {}
    out = copy.deepcopy(SCENARIOS)
    for k, v in custom.items():
        if isinstance(v, dict):
            out[k] = {**out.get(k, {}), **v}
    return out


def position_shock(scn: dict, *, asset_class: str | None, sector: str | None, currency: str | None,
                   base: str = "EUR", sector_param: str | None = None) -> float:
    price = float(scn.get("asset_class", {}).get(asset_class or "", 0.0))
    if scn.get("param") == "sector" and sector_param:
        if sector == sector_param:
            price = float(scn.get("sector_shock", -0.35))
    elif sector and sector in scn.get("sector", {}):
        price = float(scn["sector"][sector])
    fx = 0.0
    cur = scn.get("currency") or {}
    if currency and currency.upper() != base.upper():
        fx = float(cur.get(currency.upper(), cur.get("*", 0.0)))
    return (1.0 + price) * (1.0 + fx) - 1.0


def run(positions: list[dict], scenario_keys: list[str] | None = None, *, base: str = "EUR", cash: float = 0.0,
        sector_param: str | None = None) -> list[dict]:
    """positions: [{label, value, asset_class, sector, currency}] – Werte in Basiswährung."""
    scns = scenarios()
    keys = scenario_keys or list(scns)
    total = sum(float(p["value"]) for p in positions) + float(cash)
    out = []
    for key in keys:
        scn = scns.get(key)
        if scn is None:
            continue
        rows = []
        loss = 0.0
        for p in positions:
            s = position_shock(scn, asset_class=p.get("asset_class"), sector=p.get("sector"),
                               currency=p.get("currency"), base=base, sector_param=sector_param)
            pnl = float(p["value"]) * s
            loss += pnl
            rows.append({"label": p.get("label"), "instrument_id": p.get("instrument_id"), "value": float(p["value"]),
                         "shock": s, "pnl": pnl})
        out.append({"key": key, "label": scn["label"], "description": scn.get("description"),
                    "pnl": loss, "pnl_pct": (loss / total) if total else None, "portfolio_value": total,
                    "positions": sorted(rows, key=lambda r: r["pnl"]),
                    "sector_param": sector_param if scn.get("param") == "sector" else None})
    return out


def to_float(x) -> float:
    return float(x) if isinstance(x, (Decimal, int, float)) else 0.0
