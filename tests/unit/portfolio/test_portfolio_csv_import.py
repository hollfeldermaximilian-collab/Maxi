"""CSV-Import: Erkennung von Trennzeichen/Kodierung/Dezimalkomma, Duplikate, Idempotenz, Rollback."""
from datetime import datetime
from decimal import Decimal as Dec

import pytest
from sqlalchemy import func, select

from mi.models import Portfolio, Transaction
from mi.portfolio import csv_import as ci
from mi.testing import make_bars, make_instrument, make_owner

GERMAN = (
    "Datum;Typ;ISIN;Stück;Kurs;Gebühren;Währung\n"
    "02.01.2024;Einzahlung;;;;;EUR\n"
    "03.01.2024;Kauf;DE0000000001;10;150,00;4,90;EUR\n"
    "03.01.2024;Kauf;DE0000000001;10;150,00;4,90;EUR\n"
    "02.09.2024;Verkauf;DE0000000001;5;1.170,50;4,90;EUR\n"
)


def test_detection_helpers():
    assert ci.sniff_delimiter("a;b;c\n1;2;3\n") == ";"
    assert ci.sniff_delimiter("a,b,c\n1,2,3\n") == ","
    assert ci.sniff_delimiter("a\tb\n1\t2\n") == "\t"
    text, enc = ci.decode("Datum;Stück\n".encode("cp1252"))
    assert "Stück" in text and enc == "cp1252"
    assert ci.decode("\ufeffDatum".encode("utf-8"))[0] == "Datum"
    assert ci.detect_decimal(["1.234,56", "150,00", "3"]) == ","
    assert ci.detect_decimal(["1,234.56", "150.00"]) == "."
    assert ci.parse_decimal("1.234,56 €", ",") == Dec("1234.56")
    assert ci.parse_decimal("-1,234.56", ".") == Dec("-1234.56")
    assert ci.parse_decimal("", ",") is None
    with pytest.raises(ValueError):
        ci.parse_decimal("abc", ".")
    assert ci.detect_date_format(["03.01.2024", "31.12.2024"]) == "%d.%m.%Y"
    assert ci.detect_date_format(["2024-01-03"]) == "%Y-%m-%d"
    assert ci.parse_kind("Kauf") == "buy" and ci.parse_kind("Wertpapierverkauf") == "sell"
    assert ci.parse_kind("Dividende") == "dividend" and ci.parse_kind("Sparplan") == "buy"
    assert ci.parse_kind("???") is None
    m = ci.suggest_mapping(["Datum", "Typ", "ISIN", "Stück", "Kurs", "Gebühren", "Währung", "Betrag"])
    assert m == {"date": "Datum", "kind": "Typ", "isin": "ISIN", "quantity": "Stück", "price": "Kurs",
                 "fees": "Gebühren", "currency": "Währung", "amount": "Betrag"}
    with pytest.raises(ci.ImportError_):
        ci.decode(b"x" * (ci.MAX_BYTES + 1))


@pytest.fixture()
def setup(db):
    u = make_owner(db)
    p = Portfolio(user_id=u.id, name="Import", kind="real", base_currency="EUR", tax_profile={})
    db.add(p)
    inst = make_instrument(db, "IMP.DE", isin="DE0000000001")
    db.flush()
    return p, inst


def _count(db, p):
    return db.scalar(select(func.count()).select_from(Transaction).where(Transaction.portfolio_id == p.id))


def test_preview_commit_idempotent_and_rollback(db, setup):
    p, inst = setup
    raw = (GERMAN.replace("02.01.2024;Einzahlung;;;;;EUR", "02.01.2024;Einzahlung;;;;;EUR")
           .replace("Datum;Typ;ISIN;Stück;Kurs;Gebühren;Währung", "Datum;Typ;ISIN;Stück;Kurs;Gebühren;Währung;Betrag")
           .replace(";EUR\n", ";EUR;\n").replace("02.01.2024;Einzahlung;;;;;EUR;", "02.01.2024;Einzahlung;;;;;EUR;5.000,00"))
    data = raw.encode("cp1252")
    pv = ci.preview(db, p, "depot.csv", data)
    assert pv["delimiter"] == ";" and pv["decimal"] == "," and pv["encoding"] == "cp1252"
    assert pv["date_format"] == "%d.%m.%Y"
    # zwei identische Käufe in einer Datei sind zwei echte Buchungen
    assert pv["counts"] == {"total": 4, "valid": 4, "invalid": 0, "duplicates": 0}
    sell = pv["rows"][3]
    assert sell["kind"] == "sell" and sell["price"] == Dec("1170.50") and sell["instrument_id"] == inst.id
    res = ci.commit(db, db.get(ci.ImportBatch, pv["batch_id"]))
    assert res["imported"] == 4 and _count(db, p) == 4
    # Gleicher Batch erneut: nichts passiert
    again = ci.commit(db, db.get(ci.ImportBatch, pv["batch_id"]))
    assert again["imported"] == 4 and _count(db, p) == 4
    # Gleiche Datei erneut: erkannt, alle Zeilen Duplikate, Import fügt nichts hinzu
    pv2 = ci.preview(db, p, "depot.csv", data)
    assert pv2["already_imported"]["batch_id"] == pv["batch_id"]
    assert pv2["counts"]["duplicates"] == 4 and pv2["counts"]["valid"] == 0
    res2 = ci.commit(db, db.get(ci.ImportBatch, pv2["batch_id"]))
    assert res2["imported"] == 0 and _count(db, p) == 4
    # Rollback entfernt genau die Buchungen des Batches
    rb = ci.rollback(db, db.get(ci.ImportBatch, pv["batch_id"]))
    assert rb["removed"] == 4 and _count(db, p) == 0
    with pytest.raises(ci.ImportError_):
        ci.commit(db, db.get(ci.ImportBatch, pv["batch_id"]))
    with pytest.raises(ci.ImportError_):
        ci.rollback(db, db.get(ci.ImportBatch, pv["batch_id"]))
    # Nach Rollback ist ein Neuimport möglich
    pv3 = ci.preview(db, p, "depot.csv", data)
    assert pv3["already_imported"] is None and pv3["counts"]["valid"] == 4


def test_duplicates_against_manual_entry_and_errors(db, setup):
    p, inst = setup
    key = ci.dedupe_key(p.id, datetime(2024, 1, 3), "buy", inst.id, Dec("10"), Dec("150.00"), None)
    db.add(Transaction(portfolio_id=p.id, instrument_id=inst.id, kind="buy", executed_at=datetime(2024, 1, 3),
                       quantity=Dec(10), price=Dec(150), fees=Dec("4.90"), taxes=Dec(0), currency="EUR",
                       fx_rate=Dec(1), source="manuell", dedupe_key=key))
    db.flush()
    csv_text = ("date,type,isin,shares,price,currency\n"
                "2024-01-03,buy,DE0000000001,10,150.00,EUR\n"
                "2024-01-04,buy,XX0000000000,1,10,EUR\n"
                "2024-01-05,dance,DE0000000001,1,10,EUR\n"
                "2024-01-06,buy,DE0000000001,1,10,USD\n")
    pv = ci.preview(db, p, "x.csv", csv_text.encode())
    rows = pv["rows"]
    assert rows[0]["duplicate"] is True
    assert any("Instrument nicht gefunden" in e for e in rows[1]["errors"])
    assert any("Unbekannte Art" in e for e in rows[2]["errors"])
    assert any("Devisenkurs" in e for e in rows[3]["errors"])
    assert pv["counts"] == {"total": 4, "valid": 0, "invalid": 3, "duplicates": 1}


def test_fx_rate_from_stored_history(db, setup):
    p, _ = setup
    us = make_instrument(db, "USX", mic=None, currency="USD", isin="US0000000001")
    fxi = make_instrument(db, "USDEUR", asset_class="fx", mic=None, currency="EUR", sector=None)
    make_bars(db, fxi, closes=[0.9, 0.91, 0.92], end=datetime(2024, 1, 5))
    csv_text = "Datum;Art;ISIN;Stück;Kurs\n04.01.2024;Kauf;US0000000001;2;100\n"
    pv = ci.preview(db, p, "fx.csv", csv_text.encode())
    row = pv["rows"][0]
    assert row["errors"] == [] and row["currency"] == "USD"
    assert row["fx_rate"] == Dec("0.91") and row["fx_source"] == "gespeicherter Tageskurs"
    assert us.id == row["instrument_id"]


def test_missing_required_columns(db, setup):
    p, _ = setup
    pv = ci.preview(db, p, "bad.csv", b"foo,bar\n1,2\n")
    assert pv["errors"] and "Pflichtspalte" in pv["errors"][0]
    with pytest.raises(ci.ImportError_):
        ci.preview(db, p, "empty.csv", b"   ")
