"""Katalog der kanonischen Fundamentalkennzahlen (Tabelle `fundamentals`, Langformat).

Einheiten: Währungscode (z. B. "USD") für Geldbeträge, "shares" für Stückzahlen,
"pct" = Prozentwert (12.5 bedeutet 12,5 %), "ratio" = Verhältniszahl, "count" = Anzahl.
Ausgaben (capex, dividends_paid) werden als positive Beträge gespeichert.
Perioden: "FY2025", "Q1-2025" (Geschäftsjahr = Kalenderjahr des GJ-Endes), "TTM", "LATEST".
Fehlende Kennzahlen werden NICHT gespeichert (keine Nullen).
"""
from __future__ import annotations

CATALOG: dict[str, dict] = {
    # Gewinn- und Verlustrechnung
    "revenue": {"label": "Umsatz", "unit": "money", "group": "guv"},
    "gross_profit": {"label": "Bruttoergebnis", "unit": "money", "group": "guv"},
    "operating_income": {"label": "Operatives Ergebnis (EBIT)", "unit": "money", "group": "guv"},
    "ebitda": {"label": "EBITDA", "unit": "money", "group": "guv"},
    "net_income": {"label": "Jahresüberschuss", "unit": "money", "group": "guv"},
    "pretax_income": {"label": "Ergebnis vor Steuern (EBT)", "unit": "money", "group": "guv"},
    "income_tax": {"label": "Ertragsteuern", "unit": "money", "group": "guv"},
    "interest_expense": {"label": "Zinsaufwand", "unit": "money", "group": "guv"},
    "depreciation": {"label": "Abschreibungen", "unit": "money", "group": "guv"},
    "eps_basic": {"label": "Ergebnis je Aktie (unverwässert)", "unit": "money", "group": "guv"},
    "eps_diluted": {"label": "Ergebnis je Aktie (verwässert)", "unit": "money", "group": "guv"},
    # Aktien
    "shares_outstanding": {"label": "Aktien im Umlauf", "unit": "shares", "group": "aktien"},
    "shares_diluted": {"label": "Aktien verwässert (Durchschnitt)", "unit": "shares", "group": "aktien"},
    # Bilanz
    "total_assets": {"label": "Bilanzsumme", "unit": "money", "group": "bilanz"},
    "total_liabilities": {"label": "Verbindlichkeiten", "unit": "money", "group": "bilanz"},
    "total_equity": {"label": "Eigenkapital", "unit": "money", "group": "bilanz"},
    "cash": {"label": "Liquide Mittel", "unit": "money", "group": "bilanz"},
    "total_debt": {"label": "Finanzschulden gesamt", "unit": "money", "group": "bilanz"},
    "long_term_debt": {"label": "Langfristige Finanzschulden", "unit": "money", "group": "bilanz"},
    "net_debt": {"label": "Nettofinanzschulden", "unit": "money", "group": "bilanz"},
    # Kapitalfluss
    "operating_cash_flow": {"label": "Operativer Cashflow", "unit": "money", "group": "cashflow"},
    "capex": {"label": "Investitionen (Capex)", "unit": "money", "group": "cashflow"},
    "fcf": {"label": "Free Cashflow", "unit": "money", "group": "cashflow"},
    "dividends_paid": {"label": "Gezahlte Dividenden", "unit": "money", "group": "cashflow"},
    "dividends_per_share": {"label": "Dividende je Aktie", "unit": "money", "group": "dividende"},
    "dividend_yield": {"label": "Dividendenrendite", "unit": "pct", "group": "dividende"},
    "payout_ratio": {"label": "Ausschüttungsquote", "unit": "pct", "group": "dividende"},
    # Bewertung
    "market_cap": {"label": "Marktkapitalisierung", "unit": "money", "group": "bewertung"},
    "pe_ttm": {"label": "KGV (TTM)", "unit": "ratio", "group": "bewertung"},
    "pb": {"label": "KBV", "unit": "ratio", "group": "bewertung"},
    "ps": {"label": "KUV", "unit": "ratio", "group": "bewertung"},
    "ev_ebitda": {"label": "EV/EBITDA", "unit": "ratio", "group": "bewertung"},
    # Qualität / Rentabilität
    "roe": {"label": "Eigenkapitalrendite", "unit": "pct", "group": "qualitaet"},
    "roic": {"label": "Rendite auf investiertes Kapital", "unit": "pct", "group": "qualitaet"},
    "gross_margin": {"label": "Bruttomarge", "unit": "pct", "group": "qualitaet"},
    "operating_margin": {"label": "Operative Marge", "unit": "pct", "group": "qualitaet"},
    "net_margin": {"label": "Nettomarge", "unit": "pct", "group": "qualitaet"},
    # Wachstum
    "revenue_growth_yoy": {"label": "Umsatzwachstum (Vorjahr)", "unit": "pct", "group": "wachstum"},
    "eps_growth_yoy": {"label": "EPS-Wachstum (Vorjahr)", "unit": "pct", "group": "wachstum"},
    # Risiko / Finanzierung
    "beta": {"label": "Beta", "unit": "ratio", "group": "risiko"},
    "current_ratio": {"label": "Liquidität 3. Grades", "unit": "ratio", "group": "risiko"},
    "debt_to_equity": {"label": "Verschuldungsgrad", "unit": "ratio", "group": "risiko"},
    # Sonstiges
    "employees": {"label": "Mitarbeitende", "unit": "count", "group": "sonstiges"},
}


def known(metric: str) -> bool:
    return metric in CATALOG


def label(metric: str) -> str:
    return CATALOG.get(metric, {}).get("label", metric)
