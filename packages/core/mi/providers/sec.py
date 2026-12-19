"""SEC EDGAR – XBRL companyfacts, submissions, Form 4 (Insider) und 13F (Bestände).

Pflicht: `SEC_USER_AGENT` mit Kontaktangabe (z. B. "Name kontakt@beispiel.de") gemäß SEC Fair Access;
max. 10 Anfragen/Sekunde. Daten sind gemeinfrei (US-Regierung), Quelle wird angegeben.

Point-in-time: jede Kennzahl trägt `filed_at` (Einreichungsdatum) und `source_ref` (Accession-Nr.).
Spätere abweichende Werte für dieselbe Periode (Restatements) werden als eigene Zeilen geliefert;
`mi.data.store.upsert_fundamentals` vergibt daraus Revisionen.

Periodenbezeichnung: Geschäftsjahr = Kalenderjahr des Geschäftsjahresendes ("FY2025");
Quartale relativ zum Geschäftsjahr ("Q1-2025"); Q4 wird nicht abgeleitet (nur 10-K-Jahreswerte).
"""
from __future__ import annotations

from datetime import date, datetime, timedelta
from typing import Any

from defusedxml import ElementTree as ET

from ..util import num
from .base import HttpProvider, NotConfigured

NAME = "sec"
DATA = "https://data.sec.gov"
WWW = "https://www.sec.gov"


class Sec(HttpProvider):
    name = NAME
    per_minute = 300.0  # SEC: ≤ 10/s; wir bleiben deutlich darunter
    key_secret = "SEC_USER_AGENT"
    key_label = "Kontaktangabe für die SEC"

    def user_agent(self) -> str:
        ua = (self.api_key() or "").strip()
        if not ua or "@" not in ua:
            raise NotConfigured(NAME, "Kontaktangabe SEC_USER_AGENT (Name + E-Mail) fehlt – von der SEC vorgeschrieben")
        return ua

    def headers(self) -> dict:
        return {"User-Agent": self.user_agent(), "Accept-Encoding": "gzip, deflate"}


client = Sec()


def cik10(cik: int | str) -> str:
    return str(int(str(cik).lstrip("CIK") or 0)).zfill(10)


def _d(v) -> date | None:
    try:
        return date.fromisoformat(str(v)[:10])
    except (TypeError, ValueError):
        return None


# ------------------------------------------------------------------ Tickerliste

def parse_company_tickers(d: dict) -> dict[str, dict]:
    out = {}
    for row in (d or {}).values():
        t = row.get("ticker")
        if t:
            out[t.upper()] = {"cik": int(row["cik_str"]), "name": row.get("title")}
    return out


_tickers_cache: dict[str, dict] | None = None


def cik_for(ticker: str) -> int | None:
    global _tickers_cache
    if _tickers_cache is None:
        _tickers_cache = parse_company_tickers(client.get(f"{WWW}/files/company_tickers.json"))
    row = _tickers_cache.get(ticker.upper().replace(".", "-")) or _tickers_cache.get(ticker.upper())
    return row["cik"] if row else None


# ------------------------------------------------------------------ companyfacts

# Reihenfolge = Priorität; erster Tag mit Daten für eine Periode gewinnt.
TAG_MAP: dict[str, list[tuple[str, str]]] = {
    "revenue": [("us-gaap", "Revenues"), ("us-gaap", "RevenueFromContractWithCustomerExcludingAssessedTax"),
                ("us-gaap", "RevenueFromContractWithCustomerIncludingAssessedTax"), ("us-gaap", "SalesRevenueNet")],
    "gross_profit": [("us-gaap", "GrossProfit")],
    "operating_income": [("us-gaap", "OperatingIncomeLoss")],
    "net_income": [("us-gaap", "NetIncomeLoss")],
    "pretax_income": [("us-gaap", "IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest"),
                      ("us-gaap", "IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments")],
    "income_tax": [("us-gaap", "IncomeTaxExpenseBenefit")],
    "depreciation": [("us-gaap", "DepreciationDepletionAndAmortization"), ("us-gaap", "DepreciationAndAmortization"),
                     ("us-gaap", "DepreciationAmortizationAndAccretionNet")],
    "interest_expense": [("us-gaap", "InterestExpense"), ("us-gaap", "InterestExpenseNonoperating"),
                         ("us-gaap", "InterestExpenseDebt")],
    "eps_basic": [("us-gaap", "EarningsPerShareBasic")],
    "eps_diluted": [("us-gaap", "EarningsPerShareDiluted")],
    "shares_diluted": [("us-gaap", "WeightedAverageNumberOfDilutedSharesOutstanding")],
    "shares_outstanding": [("dei", "EntityCommonStockSharesOutstanding"), ("us-gaap", "CommonStockSharesOutstanding")],
    "total_assets": [("us-gaap", "Assets")],
    "total_liabilities": [("us-gaap", "Liabilities")],
    "total_equity": [("us-gaap", "StockholdersEquity")],
    "cash": [("us-gaap", "CashAndCashEquivalentsAtCarryingValue")],
    "long_term_debt": [("us-gaap", "LongTermDebt"), ("us-gaap", "LongTermDebtNoncurrent")],
    "operating_cash_flow": [("us-gaap", "NetCashProvidedByUsedInOperatingActivities")],
    "capex": [("us-gaap", "PaymentsToAcquirePropertyPlantAndEquipment")],
    "dividends_paid": [("us-gaap", "PaymentsOfDividends"), ("us-gaap", "PaymentsOfDividendsCommonStock")],
    "dividends_per_share": [("us-gaap", "CommonStockDividendsPerShareDeclared")],
}
POSITIVE = {"capex", "dividends_paid"}
INSTANT = {"shares_outstanding", "total_assets", "total_liabilities", "total_equity", "cash", "long_term_debt"}


def _unit(metric: str, unit_key: str) -> str:
    if metric.startswith("shares"):
        return "shares"
    if "/" in unit_key:  # "USD/shares"
        return unit_key.split("/")[0]
    return unit_key


def _fy_ends(facts: dict) -> list[date]:
    ends = set()
    for ns in ("us-gaap",):
        for tag in ("Revenues", "NetIncomeLoss", "RevenueFromContractWithCustomerExcludingAssessedTax",
                    "NetCashProvidedByUsedInOperatingActivities"):
            for unit_rows in ((facts.get(ns) or {}).get(tag) or {}).get("units", {}).values():
                for r in unit_rows:
                    s, e = _d(r.get("start")), _d(r.get("end"))
                    if s and e and 350 <= (e - s).days <= 380 and r.get("form", "").startswith(("10-K", "20-F", "40-F")):
                        ends.add(e)
    return sorted(ends)


def _fiscal_label(e: date, fy_ends: list[date]) -> tuple[int, date] | None:
    """Geschäftsjahr (Jahr des GJ-Endes) und GJ-Ende, in das der Stichtag e fällt."""
    for f in fy_ends:
        if f >= e - timedelta(days=5) and (f - e).days <= 370:
            return f.year, f
    if not fy_ends:
        return None
    f = fy_ends[-1]
    while f < e - timedelta(days=5):
        try:
            f = f.replace(year=f.year + 1)
        except ValueError:  # 29.02.
            f = f.replace(year=f.year + 1, day=28)
    return f.year, f


def _period_for(r: dict, metric: str, fy_ends: list[date]) -> tuple[str, date] | None:
    e = _d(r.get("end"))
    if not e:
        return None
    s = _d(r.get("start"))
    if s:  # Zeitraumwert
        days = (e - s).days
        if 350 <= days <= 380:
            return f"FY{e.year}", e
        if 80 <= days <= 100:
            fl = _fiscal_label(e, fy_ends)
            if not fl:
                return None
            fy, fy_end = fl
            prev_end = fy_end - timedelta(days=365)
            q = max(1, min(4, round((e - prev_end).days / 91.3)))
            if q == 4:
                return None  # Q4 nicht berichtet (nur Jahreswert)
            return f"Q{q}-{fy}", e
        return None  # Halbjahres-/9-Monatswerte werden nicht gespeichert
    # Stichtagswert (Bilanz, Aktienanzahl)
    if any(abs((e - f).days) <= 5 for f in fy_ends):
        return f"FY{e.year}", e
    fl = _fiscal_label(e, fy_ends)
    if not fl:
        return None
    fy, fy_end = fl
    q = max(1, min(4, round((e - (fy_end - timedelta(days=365))).days / 91.3)))
    return (f"Q{q}-{fy}", e) if q < 4 else (f"FY{fy}", e)


def parse_company_facts(d: dict) -> dict[str, Any]:
    """→ {"cik", "name", "rows": [ {metric, period, period_end, value, unit, filed_at, source_ref, form} ]}

    Gleicher Wert in mehreren Einreichungen → nur die früheste (point-in-time).
    Abweichender späterer Wert → zusätzliche Zeile (Restatement/Revision).
    """
    facts = (d or {}).get("facts") or {}
    fy_ends = _fy_ends(facts)
    rows: list[dict] = []
    for metric, tags in TAG_MAP.items():
        chosen: dict[str, list[dict]] = {}
        for ns, tag in tags:
            node = (facts.get(ns) or {}).get(tag)
            if not node:
                continue
            per_period: dict[str, list[dict]] = {}
            for unit_key, unit_rows in (node.get("units") or {}).items():
                for r in unit_rows:
                    v = num(r.get("val"))
                    if v is None:
                        continue
                    if metric not in INSTANT and not r.get("start"):
                        continue
                    pp = _period_for(r, metric, fy_ends)
                    if not pp:
                        continue
                    filed = _d(r.get("filed"))
                    per_period.setdefault(pp[0], []).append({
                        "metric": metric, "period": pp[0], "period_end": pp[1],
                        "value": abs(v) if metric in POSITIVE else v, "unit": _unit(metric, unit_key),
                        "filed_at": datetime.combine(filed, datetime.min.time()) if filed else None,
                        "source_ref": f"sec:{r.get('accn')}:{ns}:{tag}", "form": r.get("form")})
            for period, items in per_period.items():
                if period not in chosen:  # höherpriorisierter Tag hat Vorrang
                    chosen[period] = items
        for items in chosen.values():
            items.sort(key=lambda x: (x["filed_at"] or datetime.max, x["source_ref"]))
            last_val = None
            for it in items:
                if last_val is not None and abs(it["value"] - last_val) <= 1e-9 * max(1.0, abs(last_val)):
                    continue
                rows.append(it)
                last_val = it["value"]
    return {"cik": d.get("cik"), "name": d.get("entityName"), "rows": rows}


def company_facts(cik: int | str) -> dict[str, Any]:
    return parse_company_facts(client.get(f"{DATA}/api/xbrl/companyfacts/CIK{cik10(cik)}.json"))


# ------------------------------------------------------------------ submissions

def parse_submissions(d: dict) -> dict[str, Any]:
    recent = (((d or {}).get("filings") or {}).get("recent")) or {}
    keys = ["accessionNumber", "filingDate", "reportDate", "form", "primaryDocument", "acceptanceDateTime"]
    cols = [recent.get(k) or [] for k in keys]
    n = min((len(c) for c in cols if c), default=0)
    filings = []
    for i in range(n):
        acc, fd, rd, form, doc, acc_dt = (c[i] if i < len(c) else None for c in cols)
        filings.append({"accession": acc, "filing_date": fd, "report_date": rd or None, "form": form,
                        "primary_document": doc, "accepted_at": acc_dt})
    return {"cik": d.get("cik"), "name": d.get("name"), "tickers": d.get("tickers") or [],
            "exchanges": d.get("exchanges") or [], "sic": d.get("sic"), "sic_description": d.get("sicDescription"),
            "fiscal_year_end": d.get("fiscalYearEnd"), "state": d.get("stateOfIncorporation"),
            "website": d.get("website") or None, "filings": filings}


def submissions(cik: int | str) -> dict[str, Any]:
    return parse_submissions(client.get(f"{DATA}/submissions/CIK{cik10(cik)}.json"))


def _archive_url(cik: int | str, accession: str, doc: str) -> str:
    return f"{WWW}/Archives/edgar/data/{int(str(cik))}/{accession.replace('-', '')}/{doc}"


# ------------------------------------------------------------------ Form 4

def _txt(el, path: str) -> str | None:
    if el is None:
        return None
    x = el.find(path)
    if x is None:
        return None
    v = x.find("value")
    t = (v.text if v is not None else x.text) or ""
    return t.strip() or None


def parse_form4(xml_text: str, accession: str | None = None, filing_date: str | None = None) -> list[dict]:
    """ownershipDocument (Form 4) → Transaktionen (nicht-derivativ und derivativ)."""
    root = ET.fromstring(xml_text.encode() if isinstance(xml_text, str) else xml_text)
    issuer = root.find("issuer")
    owner = root.find("reportingOwner")
    rel = owner.find("reportingOwnerRelationship") if owner is not None else None
    roles = []
    if rel is not None:
        for tag, label in (("isDirector", "Direktor"), ("isOfficer", "Führungskraft"),
                           ("isTenPercentOwner", "10-%-Eigentümer"), ("isOther", "Sonstige")):
            if (_txt(rel, tag) or "").lower() in ("1", "true"):
                roles.append(label)
    base = {"issuer_cik": _txt(issuer, "issuerCik"), "symbol": _txt(issuer, "issuerTradingSymbol"),
            "issuer_name": _txt(issuer, "issuerName"),
            "owner_name": _txt(owner, "reportingOwnerId/rptOwnerName") if owner is not None else None,
            "owner_cik": _txt(owner, "reportingOwnerId/rptOwnerCik") if owner is not None else None,
            "roles": roles, "officer_title": _txt(rel, "officerTitle") if rel is not None else None,
            "accession": accession, "filing_date": filing_date, "provider": NAME}
    out = []
    for table, kind in (("nonDerivativeTable/nonDerivativeTransaction", "aktie"),
                        ("derivativeTable/derivativeTransaction", "derivat")):
        for t in root.findall(table):
            shares = num(_txt(t, "transactionAmounts/transactionShares"))
            price = num(_txt(t, "transactionAmounts/transactionPricePerShare"))
            ad = _txt(t, "transactionAmounts/transactionAcquiredDisposedCode")
            out.append({**base, "security": _txt(t, "securityTitle"), "kind": kind,
                        "date": _txt(t, "transactionDate"), "code": _txt(t, "transactionCoding/transactionCode"),
                        "shares": shares, "price": price, "acquired": ad == "A" if ad else None,
                        "value": shares * price if shares is not None and price is not None else None,
                        "shares_after": num(_txt(t, "postTransactionAmounts/sharesOwnedFollowingTransaction")),
                        "direct": _txt(t, "ownershipNature/directOrIndirectOwnership") != "I"})
    return out


def insider_filings(cik: int | str, limit: int = 20) -> list[dict]:
    """Letzte Form-4-Meldungen eines Emittenten (CIK des Unternehmens)."""
    sub = submissions(cik)
    out: list[dict] = []
    for f in [f for f in sub["filings"] if f["form"] in ("4", "4/A")][:limit]:
        doc = (f["primary_document"] or "").split("/")[-1]  # "xslF345X05/x.xml" → Roh-XML
        if not doc.endswith(".xml"):
            continue
        xml = client.get(_archive_url(cik, f["accession"], doc), expect="text")
        try:
            out.extend(parse_form4(xml, f["accession"], f["filing_date"]))
        except ET.ParseError:
            continue
    return out


# ------------------------------------------------------------------ 13F

def _strip_ns(root) -> None:
    for el in root.iter():
        if isinstance(el.tag, str) and "}" in el.tag:
            el.tag = el.tag.split("}", 1)[1]


def parse_13f_infotable(xml_text: str) -> list[dict]:
    root = ET.fromstring(xml_text.encode() if isinstance(xml_text, str) else xml_text)
    _strip_ns(root)
    out = []
    def g(node, path):
        x = node.find(path)
        return (x.text or "").strip() if x is not None and x.text else None

    for it in root.iter("infoTable"):
        out.append({"issuer": g(it, "nameOfIssuer"), "class": g(it, "titleOfClass"), "cusip": g(it, "cusip"),
                    "value_usd": num(g(it, "value")), "shares": num(g(it, "shrsOrPrnAmt/sshPrnamt")),
                    "share_type": g(it, "shrsOrPrnAmt/sshPrnamtType"), "put_call": g(it, "putCall"),
                    "discretion": g(it, "investmentDiscretion")})
    return out


def holdings_13f(cik: int | str, max_filings: int = 1) -> list[dict]:
    """13F-HR eines Investmentmanagers (CIK des Filers).

    Wichtig: `report_date` (Quartalsende) ≠ `filing_date` (bis 45 Tage später) – Bestände sind
    zum Veröffentlichungszeitpunkt bereits veraltet. Wertangabe seit 2023 in USD (vorher Tsd. USD):
    vor dem 03.01.2023 eingereichte Werte werden mit 1000 multipliziert.
    """
    sub = submissions(cik)
    out = []
    for f in [f for f in sub["filings"] if f["form"] in ("13F-HR", "13F-HR/A")][:max_filings]:
        idx = client.get(_archive_url(cik, f["accession"], "index.json"))
        names = [i.get("name", "") for i in ((idx or {}).get("directory") or {}).get("item") or []]
        info = [n for n in names if n.lower().endswith(".xml") and "primary_doc" not in n.lower()]
        if not info:
            continue
        rows = parse_13f_infotable(client.get(_archive_url(cik, f["accession"], info[0]), expect="text"))
        factor = 1000.0 if (f["filing_date"] or "9999") < "2023-01-03" else 1.0
        for r in rows:
            if r["value_usd"] is not None:
                r["value_usd"] *= factor
            r.update(report_date=f["report_date"], filing_date=f["filing_date"], accession=f["accession"],
                     form=f["form"], filer=sub["name"], filer_cik=sub["cik"], provider=NAME)
        out.extend(rows)
    return out
