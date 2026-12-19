"""Deutscher Steuerschätzer für Kapitalerträge (Kap. 14) – SCHÄTZUNG, KEINE STEUERBERATUNG.

Abgebildet (Privatvermögen, unbeschränkt steuerpflichtig):
* Abgeltungsteuer 25 % (§ 32d EStG), Solidaritätszuschlag 5,5 % der KapESt,
  optional Kirchensteuer 8/9 % mit ermäßigter KapESt = e / (4 + k).
* Sparer-Pauschbetrag (ab 2023: 1.000 € / 2.000 € zusammen veranlagt; davor 801 €/1.602 €),
  abzüglich bereits anderweitig genutzter Freistellungsaufträge.
* Verlusttöpfe: Aktienveräußerungsverluste nur mit Aktienveräußerungsgewinnen
  (§ 20 Abs. 6 S. 4 EStG); übrige Verluste (allgemeiner Topf) mit allen Erträgen.
  Verlustvorträge werden Jahr für Jahr fortgeschrieben (Startwerte im Steuerprofil).
* Investmentfonds (ETFs/Fonds): Teilfreistellung je Fondsart (Aktienfonds 30 %,
  Mischfonds 15 %, Immobilienfonds 60 %, Auslands-Immobilienfonds 80 %, sonst 0 %);
  Fondsgewinne/-verluste laufen über den allgemeinen Topf.
* Vorabpauschale (§ 18 InvStG): Basisertrag = Rücknahmepreis Jahresanfang × Basiszins × 0,7,
  höchstens Mehrbetrag (Wertzuwachs + Ausschüttungen), abzüglich Ausschüttungen, nie negativ;
  je vollem Monat vor dem Erwerb im Erwerbsjahr um 1/12 gemindert; gilt am ersten Werktag des
  Folgejahres als zugeflossen. Bereits versteuerte Vorabpauschalen mindern den späteren
  Veräußerungsgewinn.
* Gebühren: Kaufnebenkosten erhöhen die Anschaffungskosten, Verkaufskosten mindern den Erlös.
* Fremdwährung: Anschaffung und Veräußerung jeweils zum Devisenkurs des Geschäftstags.

Nicht abgebildet (in der Ausgabe als Annahme ausgewiesen): Anrechnung ausländischer
Quellensteuer, Günstigerprüfung, Kryptowerte (private Veräußerungsgeschäfte § 23 EStG –
nur informativ ausgewiesen), Termingeschäfte, Erstattungsansprüche, Nichtveranlagung.
Alle Sätze stehen datiert und editierbar in `tax_rules`.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime
from decimal import ROUND_DOWN, ROUND_HALF_UP, Decimal

import pandas as pd
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from ..data import read
from ..models import Instrument, Portfolio, utcnow
from ..models_portfolio import TaxRule
from .ledger import ZERO, D, LedgerResult, Realization, run
from .service import load_transactions

BMF = "BMF-Schreiben zum Basiszins für die Vorabpauschale"
DEFAULT_RULES: list[dict] = [
    {"key": "kapest_rate", "valid_from": date(2009, 1, 1), "value": "0.25", "source": "§ 32d Abs. 1 EStG"},
    {"key": "soli_rate", "valid_from": date(1998, 1, 1), "value": "0.055", "source": "§ 4 SolZG 1995"},
    {"key": "sparer_pauschbetrag_single", "valid_from": date(2009, 1, 1), "valid_to": date(2022, 12, 31),
     "value": "801", "source": "§ 20 Abs. 9 EStG (bis 2022)"},
    {"key": "sparer_pauschbetrag_single", "valid_from": date(2023, 1, 1), "value": "1000",
     "source": "§ 20 Abs. 9 EStG i. d. F. JStG 2022"},
    {"key": "sparer_pauschbetrag_joint", "valid_from": date(2009, 1, 1), "valid_to": date(2022, 12, 31),
     "value": "1602", "source": "§ 20 Abs. 9 EStG (bis 2022)"},
    {"key": "sparer_pauschbetrag_joint", "valid_from": date(2023, 1, 1), "value": "2000",
     "source": "§ 20 Abs. 9 EStG i. d. F. JStG 2022"},
    {"key": "teilfreistellung_aktienfonds", "valid_from": date(2018, 1, 1), "value": "0.30", "source": "§ 20 Abs. 1 InvStG"},
    {"key": "teilfreistellung_mischfonds", "valid_from": date(2018, 1, 1), "value": "0.15", "source": "§ 20 Abs. 2 InvStG"},
    {"key": "teilfreistellung_immobilienfonds", "valid_from": date(2018, 1, 1), "value": "0.60", "source": "§ 20 Abs. 3 InvStG"},
    {"key": "teilfreistellung_immobilienfonds_ausland", "valid_from": date(2018, 1, 1), "value": "0.80",
     "source": "§ 20 Abs. 3 InvStG"},
    {"key": "teilfreistellung_sonstige", "valid_from": date(2018, 1, 1), "value": "0", "source": "§ 20 InvStG"},
    # Basiszins: nur veröffentlichte, sicher bekannte Werte. Fehlende Jahre trägt der Nutzer ein.
    *[{"key": "basiszins", "valid_from": date(y, 1, 1), "valid_to": date(y, 12, 31), "value": v, "source": BMF}
      for y, v in [(2018, "0.0087"), (2019, "0.0052"), (2020, "0.0007"), (2021, "-0.0045"), (2022, "-0.0005"),
                   (2023, "0.0255"), (2024, "0.0229"), (2025, "0.0253")]],
]
FUND_TYPES = ["aktienfonds", "mischfonds", "immobilienfonds", "immobilienfonds_ausland", "sonstige"]
RULE_KEYS = {r["key"] for r in DEFAULT_RULES}
CENT = Decimal("0.01")


def c(x: Decimal) -> Decimal:
    return D(x).quantize(CENT, rounding=ROUND_HALF_UP)


def trunc(x: Decimal) -> Decimal:
    """Steuerbeträge auf volle Cent abrunden (Centbruchteile bleiben außer Ansatz, vgl. § 4 SolZG)."""
    return D(x).quantize(CENT, rounding=ROUND_DOWN)


# --------------------------------------------------------------------------- Regeln
def seed_rules(db: Session) -> None:
    """Fehlende Voreinstellungen anlegen (vom Nutzer geänderte Zeilen bleiben unverändert)."""
    tx = db.get_transaction()
    if tx is not None and db.info.get("mi_tax_seeded") is tx:  # je Transaktion nur einmal prüfen
        return
    existing = {(r.key, r.valid_from) for r in db.scalars(select(TaxRule))}
    for r in DEFAULT_RULES:
        if (r["key"], r["valid_from"]) not in existing:
            db.add(TaxRule(key=r["key"], valid_from=r["valid_from"], valid_to=r.get("valid_to"),
                           value=Decimal(r["value"]), source=r["source"], note="Voreinstellung"))
    db.flush()
    db.info["mi_tax_seeded"] = db.get_transaction()


def rule(db: Session, key: str, on: date) -> Decimal | None:
    seed_rules(db)
    row = db.scalar(select(TaxRule).where(
        TaxRule.key == key, TaxRule.valid_from <= on,
        or_(TaxRule.valid_to.is_(None), TaxRule.valid_to >= on)).order_by(TaxRule.valid_from.desc()).limit(1))
    return D(row.value) if row is not None else None


def list_rules(db: Session) -> list[dict]:
    seed_rules(db)
    rows = db.scalars(select(TaxRule).order_by(TaxRule.key, TaxRule.valid_from))
    return [{"id": r.id, "key": r.key, "valid_from": r.valid_from, "valid_to": r.valid_to, "value": format(D(r.value).normalize(), "f"),
             "source": r.source, "note": r.note, "updated_at": r.updated_at} for r in rows]


def upsert_rule(db: Session, key: str, valid_from: date, value: Decimal, valid_to: date | None = None,
                source: str | None = None, note: str | None = None) -> TaxRule:
    seed_rules(db)
    if key not in RULE_KEYS:
        raise ValueError(f"Unbekannte Steuerregel {key!r}")
    if key == "basiszins" and not (Decimal("-0.1") < value < Decimal("0.2")):
        raise ValueError("Basiszins als Dezimalzahl angeben (z. B. 0.0253 für 2,53 %)")
    row = db.scalar(select(TaxRule).where(TaxRule.key == key, TaxRule.valid_from == valid_from))
    if row is None:
        row = TaxRule(key=key, valid_from=valid_from)
        db.add(row)
    row.value, row.valid_to = value, valid_to
    row.source, row.note = source or "Benutzereingabe", note
    row.updated_at = utcnow()
    db.flush()
    return row


# --------------------------------------------------------------------------- Klassifikation
@dataclass
class Klass:
    kind: str  # aktie | fonds | sonstige | krypto | unbekannt
    fund_type: str | None = None
    tf: Decimal = ZERO


def classify(db: Session, inst: Instrument | None, profile: dict, on: date, warnings: set[str]) -> Klass:
    if inst is None:
        return Klass("sonstige")
    ac = inst.asset_class
    if ac == "stock":
        return Klass("aktie")
    if ac in ("etf", "fund"):
        ft = (profile.get("fund_types") or {}).get(str(inst.id)) or (inst.meta or {}).get("fund_type")
        if ft not in FUND_TYPES:
            warnings.add(f"Fondsart von {inst.ticker} unbekannt – Teilfreistellung 0 % angenommen "
                         "(im Steuerprofil festlegen)")
            ft = "sonstige"
        tf = rule(db, f"teilfreistellung_{ft}", on) or ZERO
        return Klass("fonds", ft, tf)
    if ac == "crypto":
        return Klass("krypto")
    if ac == "commodity":
        warnings.add(f"{inst.ticker}: steuerliche Behandlung von Rohstoffprodukten hängt vom Produkt ab – "
                     "als sonstiger Kapitalertrag geschätzt")
    return Klass("sonstige")


# --------------------------------------------------------------------------- Vorabpauschale
def _year_prices(db: Session, inst: Instrument, year: int, base: str) -> tuple[Decimal, Decimal] | None:
    df = read.bars(db, inst.id, "1d", start=datetime(year, 1, 1), end=datetime(year, 12, 31, 23, 59), adjusted=False)
    if df.empty:
        return None
    first, last = df["close"].iloc[0], df["close"].iloc[-1]
    if pd.isna(first) or pd.isna(last):
        return None
    ccy = inst.currency or base
    fx0 = read.fx_rate(db, ccy, base, at=datetime(year, 1, 10)) if ccy != base else 1.0
    fx1 = read.fx_rate(db, ccy, base, at=datetime(year, 12, 31)) if ccy != base else 1.0
    if not fx0 or not fx1:
        return None
    return D(float(first)) * D(fx0), D(float(last)) * D(fx1)


def vorabpauschale_per_share(db: Session, inst: Instrument, year: int, acquired: datetime, base: str,
                             distributions_per_share: Decimal, warnings: set[str]) -> Decimal | None:
    """Vorabpauschale je Anteil für Kalenderjahr `year` (vor Teilfreistellung)."""
    bz = rule(db, "basiszins", date(year, 6, 30))
    if bz is None:
        warnings.add(f"Basiszins für {year} nicht hinterlegt – bitte in den Steuerregeln eintragen")
        return None
    if bz <= 0:
        return ZERO
    prices = _year_prices(db, inst, year, base)
    if prices is None:
        warnings.add(f"Vorabpauschale {year} für {inst.ticker} nicht berechenbar (keine Kurse/Devisenkurse)")
        return None
    p0, p1 = prices
    basisertrag = p0 * bz * Decimal("0.7")
    mehrbetrag = max(ZERO, p1 - p0 + distributions_per_share)
    vp = max(ZERO, min(basisertrag, mehrbetrag) - distributions_per_share)
    if acquired.year == year:
        months_before = acquired.month - 1  # volle Monate vor dem Erwerbsmonat
        vp = vp * (Decimal(12 - months_before) / Decimal(12))
    elif acquired.year > year:
        return ZERO
    return vp


# --------------------------------------------------------------------------- Hauptrechnung
def _income_tax(db: Session, e: Decimal, on: date, church: Decimal) -> dict:
    rate = rule(db, "kapest_rate", on) or Decimal("0.25")
    soli_rate = rule(db, "soli_rate", on) or Decimal("0.055")
    if e <= 0:
        return {"kapest": ZERO, "soli": ZERO, "kirchensteuer": ZERO, "total": ZERO}
    if church > 0:
        kapest = e / (Decimal(1) / rate + church)  # e / (4 + k) bei 25 %
    else:
        kapest = e * rate
    kapest = trunc(kapest)
    soli = trunc(kapest * soli_rate)
    kist = trunc(kapest * church) if church > 0 else ZERO
    return {"kapest": kapest, "soli": soli, "kirchensteuer": kist, "total": kapest + soli + kist}


def estimate(db: Session, portfolio: Portfolio, year: int) -> dict:
    seed_rules(db)
    profile = dict(portfolio.tax_profile or {})
    base = portfolio.base_currency or "EUR"
    church = D(profile.get("church_tax_rate") or 0)
    if church not in (ZERO, Decimal("0.08"), Decimal("0.09")):
        church = ZERO
    joint = bool(profile.get("joint"))
    warnings: set[str] = set()
    txs = load_transactions(db, portfolio.id, until=datetime(year, 12, 31, 23, 59, 59))
    if not txs:
        return _empty(year, "Keine Transaktionen bis Jahresende erfasst")
    led: LedgerResult = run(txs)
    first_year = min(t.executed_at.year for t in txs)
    carry_stock = D(profile.get("loss_carryforward_stocks") or 0)
    carry_general = D(profile.get("loss_carryforward_general") or 0)
    insts = {i.id: i for i in db.scalars(select(Instrument).where(
        Instrument.id.in_({t.instrument_id for t in txs if t.instrument_id})))}
    vp_cache: dict[tuple[int, int, datetime], Decimal | None] = {}

    def dist_per_share(iid: int, y: int) -> Decimal:
        # Ausschüttungen je Anteil im Jahr y (aus erfassten Dividenden / Bestand zum Zahltag – vereinfacht Jahresende)
        sub = run([t for t in txs if t.executed_at.year <= y])
        qty = sub.positions.get(iid).quantity if iid in sub.positions else ZERO
        total = sum((i.gross_base for i in sub.income if i.instrument_id == iid and i.executed_at.year == y), ZERO)
        return total / qty if qty else ZERO

    def vp(iid: int, y: int, acquired: datetime) -> Decimal | None:
        key = (iid, y, acquired)
        if key not in vp_cache:
            vp_cache[key] = vorabpauschale_per_share(db, insts[iid], y, acquired, base, dist_per_share(iid, y), warnings)
        return vp_cache[key]

    years = {}
    for y in range(first_year, year + 1):
        on = date(y, 12, 31)
        yr_real = [r for r in led.realizations if r.executed_at.year == y]
        yr_inc = [i for i in led.income if i.executed_at.year == y]
        stock_gain = stock_loss = ZERO
        general_pos = general_neg = ZERO
        detail: list[dict] = []
        crypto: list[dict] = []
        for r in yr_real:
            inst = insts.get(r.instrument_id)
            k = classify(db, inst, profile, on, warnings)
            gain = r.gain_base
            row = {"instrument_id": r.instrument_id, "ticker": inst.ticker if inst else None, "date": r.executed_at,
                   "acquired_at": r.acquired_at, "quantity": r.quantity, "proceeds": r.proceeds_base,
                   "cost": r.cost_base, "gain": gain, "category": k.kind}
            if k.kind == "krypto":
                held_days = (r.executed_at - r.acquired_at).days
                row["held_days"] = held_days
                row["steuerfrei_nach_haltefrist"] = held_days > 365
                crypto.append(row)
                continue
            if k.kind == "aktie":
                if gain >= 0:
                    stock_gain += gain
                else:
                    stock_loss += -gain
            else:
                if k.kind == "fonds":
                    # bereits versteuerte Vorabpauschalen der Haltejahre mindern den Gewinn
                    prior = ZERO
                    for py in range(r.acquired_at.year, y):
                        v = vp(r.instrument_id, py, r.acquired_at)
                        if v:
                            prior += v * r.quantity
                    gain -= prior
                    row["vorabpauschale_abzug"] = prior
                    gain = gain * (1 - k.tf)
                    row["teilfreistellung"] = k.tf
                    row["fund_type"] = k.fund_type
                row["taxable"] = gain
                if gain >= 0:
                    general_pos += gain
                else:
                    general_neg += -gain
            detail.append(row)
        div_total = int_total = ZERO
        for inc in yr_inc:
            amount = inc.gross_base
            if inc.kind == "dividend" and inc.instrument_id in insts:
                k = classify(db, insts[inc.instrument_id], profile, on, warnings)
                if k.kind == "fonds":
                    amount = amount * (1 - k.tf)
                div_total += amount
            else:
                int_total += amount
            general_pos += amount
        # Vorabpauschale des Vorjahres gilt im Jahr y als zugeflossen
        vp_rows = []
        vp_total = ZERO
        prev = y - 1
        if prev >= first_year:
            sub = run([t for t in txs if t.executed_at <= datetime(prev, 12, 31, 23, 59, 59)])
            for iid, pos in sub.positions.items():
                inst = insts.get(iid)
                if inst is None or pos.quantity <= 0:
                    continue
                k = classify(db, inst, profile, on, warnings)
                if k.kind != "fonds":
                    continue
                amount = ZERO
                ok = True
                for lot in pos.lots:
                    v = vp(iid, prev, lot.acquired_at)
                    if v is None:
                        ok = False
                        continue
                    amount += v * lot.quantity
                taxable = amount * (1 - k.tf)
                vp_rows.append({"instrument_id": iid, "ticker": inst.ticker, "year": prev, "vorabpauschale": amount,
                                "teilfreistellung": k.tf, "taxable": taxable, "complete": ok})
                vp_total += taxable
        general_pos += vp_total
        # Verlustverrechnung
        stock_net = stock_gain - stock_loss - carry_stock
        if stock_net < 0:
            carry_stock_out, stock_pos = -stock_net, ZERO
        else:
            carry_stock_out, stock_pos = ZERO, stock_net
        general_net = general_pos - general_neg - carry_general
        total = stock_pos + general_net
        carry_general_out = -total if total < 0 else ZERO
        total_pos = max(total, ZERO)
        allowance = rule(db, "sparer_pauschbetrag_joint" if joint else "sparer_pauschbetrag_single", on) or ZERO
        used_elsewhere = D(profile.get("allowance_used_elsewhere") or 0) if y == year else ZERO
        allowance_avail = max(ZERO, allowance - used_elsewhere)
        allowance_used = min(allowance_avail, total_pos)
        taxable = total_pos - allowance_used
        tax = _income_tax(db, taxable, on, church)
        withheld = sum((t.taxes for t in txs if t.executed_at.year == y and t.kind in ("sell", "dividend", "interest")),
                       ZERO) + sum(((t.amount or ZERO) * (t.fx_rate or 1) for t in txs if t.executed_at.year == y and t.kind == "tax"), ZERO)
        years[y] = {
            "year": y,
            "stock_gains": stock_gain, "stock_losses": stock_loss,
            "general_positive": general_pos, "general_negative": general_neg,
            "dividends_taxable": div_total, "interest": int_total, "vorabpauschale": vp_total,
            "carry_in": {"aktien": carry_stock, "allgemein": carry_general},
            "carry_out": {"aktien": carry_stock_out, "allgemein": carry_general_out},
            "income_after_netting": total_pos, "allowance": allowance, "allowance_used": allowance_used,
            "taxable": taxable, "tax": tax, "withheld_recorded": withheld,
            "difference": tax["total"] - withheld,
            "realizations": detail, "vorabpauschale_detail": vp_rows, "crypto": crypto,
        }
        carry_stock, carry_general = carry_stock_out, carry_general_out
    res = years[year]
    rules_used = {
        "kapest_rate": str(rule(db, "kapest_rate", date(year, 12, 31))),
        "soli_rate": str(rule(db, "soli_rate", date(year, 12, 31))),
        "sparer_pauschbetrag": str(rule(db, "sparer_pauschbetrag_joint" if joint else "sparer_pauschbetrag_single",
                                        date(year, 12, 31))),
        "basiszins_vorjahr": (str(rule(db, "basiszins", date(year - 1, 6, 30)))
                              if rule(db, "basiszins", date(year - 1, 6, 30)) is not None else None),
        "kirchensteuer": str(church),
        "zusammenveranlagung": joint,
    }
    if res["crypto"]:
        warnings.add("Kryptowerte sind private Veräußerungsgeschäfte (§ 23 EStG, persönlicher Steuersatz, "
                     "Haltefrist 1 Jahr) – nicht in der Abgeltungsteuer enthalten")
    return {
        **res,
        "rules": rules_used,
        "warnings": sorted(warnings | set(led.warnings)),
        "assumptions": [
            "Schätzung nach Abgeltungsteuer – keine Steuerberatung, kein Ersatz für die Steuerbescheinigung.",
            "FIFO-Verbrauchsfolge je Depot; Kaufnebenkosten in den Anschaffungskosten, Verkaufskosten im Erlös.",
            "Ausländische Quellensteuer wird nicht angerechnet; erfasste Steuern gelten als bereits einbehalten.",
            "Vorabpauschale aus erstem/letztem Jahresschlusskurs (Basiswährung) und erfassten Ausschüttungen.",
            "Keine Günstigerprüfung, keine Nichtveranlagung, keine Termingeschäfte.",
        ],
        "disclaimer": "Schätzung – keine Steuerberatung. Maßgeblich sind Steuerbescheinigung und Steuerbescheid.",
        "history": [{"year": y, "taxable": v["taxable"], "tax_total": v["tax"]["total"],
                     "carry_out": v["carry_out"]} for y, v in sorted(years.items())],
    }


def _empty(year: int, reason: str) -> dict:
    return {"year": year, "empty": True, "reason": reason, "warnings": [], "assumptions": [],
            "disclaimer": "Schätzung – keine Steuerberatung."}


def realization_kind(r: Realization) -> str:  # pragma: no cover - Hilfsfunktion für Exporte
    return "gewinn" if r.gain_base >= 0 else "verlust"
