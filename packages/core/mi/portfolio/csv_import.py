"""CSV-Import von Transaktionen (Kap. 14): Erkennung, Mapping, Vorschau, Duplikate, Rollback.

Ablauf:
1. `preview(db, portfolio, filename, raw_bytes, mapping=None)` – erkennt Encoding, Trennzeichen,
   Dezimalformat und Datumsformat, schlägt ein Spalten-Mapping vor, validiert alle Zeilen,
   markiert Duplikate (gegen das Depot und innerhalb der Datei) und legt einen Import-Batch
   im Status `vorschau` an. Ist dieselbe Datei (SHA-256) bereits importiert, wird das gemeldet.
2. `commit(db, batch, mapping=None)` – parst denselben gespeicherten Inhalt erneut und übernimmt
   alle gültigen, nicht doppelten Zeilen (source="csv", import_batch_id). Idempotent: ein zweiter
   Aufruf importiert nichts erneut.
3. `rollback(db, batch)` – entfernt alle Transaktionen des Batches (Status `zurueckgerollt`).
Instrumente werden nur über vorhandene Stammdaten aufgelöst (ISIN, Ticker) – nie neu erfunden.
"""
from __future__ import annotations

import csv
import hashlib
import io
import re
from datetime import datetime
from decimal import Decimal, InvalidOperation

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from ..data import read
from ..models import ImportBatch, Portfolio, Transaction, utcnow
from ..models_portfolio import PortfolioImportFile

FIELDS = ["date", "kind", "isin", "ticker", "name", "quantity", "price", "amount", "fees", "taxes", "currency",
          "fx_rate", "split_ratio", "note"]
FIELD_LABELS = {"date": "Datum", "kind": "Art", "isin": "ISIN", "ticker": "Ticker", "name": "Name",
                "quantity": "Stück", "price": "Kurs", "amount": "Betrag", "fees": "Gebühren", "taxes": "Steuern",
                "currency": "Währung", "fx_rate": "Devisenkurs", "split_ratio": "Split-Verhältnis", "note": "Notiz"}
SYNONYMS = {
    "date": ["datum", "date", "handelstag", "buchungstag", "valuta", "ausführung", "ausfuehrung", "trade date",
             "executed", "zeit", "time"],
    "kind": ["typ", "art", "type", "transaktion", "transaction", "vorgang", "aktion", "action", "buchungsart"],
    "isin": ["isin"],
    "ticker": ["ticker", "symbol", "kürzel", "kuerzel", "wkn/ticker"],
    "name": ["name", "wertpapier", "bezeichnung", "instrument", "security", "titel"],
    "quantity": ["stück", "stueck", "anzahl", "menge", "quantity", "shares", "qty", "units", "nominal"],
    "price": ["kurs", "preis", "price", "ausführungskurs", "ausfuehrungskurs", "share price"],
    "amount": ["betrag", "amount", "total", "summe", "gesamt", "wert", "value", "net amount"],
    "fees": ["gebühren", "gebuehren", "gebühr", "provision", "fees", "fee", "commission", "kosten"],
    "taxes": ["steuern", "steuer", "taxes", "tax", "quellensteuer", "withholding"],
    "currency": ["währung", "waehrung", "currency", "ccy", "whg"],
    "fx_rate": ["devisenkurs", "wechselkurs", "fx", "fx rate", "exchange rate", "umrechnungskurs"],
    "split_ratio": ["split", "verhältnis", "verhaeltnis", "ratio"],
    "note": ["notiz", "note", "kommentar", "comment", "beschreibung", "description"],
}
KIND_MAP = {
    "buy": ["kauf", "buy", "purchase", "bought", "k", "sparplan", "savings plan", "einbuchung"],
    "sell": ["verkauf", "sell", "sale", "sold", "v", "ausbuchung"],
    "dividend": ["dividende", "dividend", "ausschüttung", "ausschuettung", "distribution", "ertrag"],
    "deposit": ["einzahlung", "deposit", "einlage", "überweisung eingang", "transfer in"],
    "withdrawal": ["auszahlung", "withdrawal", "entnahme", "transfer out"],
    "fee": ["gebühr", "gebuehr", "fee", "depotgebühr", "kosten"],
    "interest": ["zinsen", "zins", "interest"],
    "split": ["split", "aktiensplit", "stock split"],
    "tax": ["steuer", "tax", "steuererstattung", "vorabpauschale steuer"],
    "fx": ["devisen", "fx", "währungstausch", "currency exchange"],
}
DATE_FORMATS = ["%d.%m.%Y", "%d.%m.%Y %H:%M", "%d.%m.%Y %H:%M:%S", "%Y-%m-%d", "%Y-%m-%d %H:%M:%S",
                "%Y-%m-%dT%H:%M:%S", "%Y-%m-%dT%H:%M:%SZ", "%d/%m/%Y", "%m/%d/%Y", "%d.%m.%y", "%Y/%m/%d"]
MAX_BYTES = 5 * 1024 * 1024


class ImportError_(ValueError):
    pass


def decode(raw: bytes) -> tuple[str, str]:
    if len(raw) > MAX_BYTES:
        raise ImportError_("Datei zu groß (max. 5 MB)")
    for enc in ("utf-8-sig", "utf-8", "cp1252", "latin-1"):
        try:
            return raw.decode(enc), enc
        except UnicodeDecodeError:
            continue
    raise ImportError_("Zeichenkodierung nicht erkannt")


def sniff_delimiter(text: str) -> str:
    sample = "\n".join(text.splitlines()[:20])
    try:
        return csv.Sniffer().sniff(sample, delimiters=";,\t|").delimiter
    except csv.Error:
        counts = {d: sample.count(d) for d in (";", ",", "\t", "|")}
        return max(counts, key=counts.get) if any(counts.values()) else ","


def _norm(s: str) -> str:
    return re.sub(r"\s+", " ", (s or "").strip().lower().replace("_", " "))


def suggest_mapping(headers: list[str]) -> dict[str, str]:
    mapping: dict[str, str] = {}
    used: set[str] = set()
    normed = {h: _norm(h) for h in headers}
    for field in FIELDS:  # exakte Treffer zuerst
        for h, n in normed.items():
            if h not in used and n in SYNONYMS[field]:
                mapping[field] = h
                used.add(h)
                break
    for field in FIELDS:  # dann Teiltreffer
        if field in mapping:
            continue
        for h, n in normed.items():
            if h not in used and any(s in n for s in SYNONYMS[field] if len(s) > 2):
                mapping[field] = h
                used.add(h)
                break
    return mapping


def detect_decimal(values: list[str]) -> str:
    comma = dot = 0
    for v in values:
        v = v.strip()
        if re.fullmatch(r"-?[\d.]*\d,\d+", v):
            comma += 1
        elif re.fullmatch(r"-?[\d,]*\d\.\d+", v):
            dot += 1
    return "," if comma > dot else "."


def parse_decimal(v: str | None, dec: str) -> Decimal | None:
    if v is None:
        return None
    s = str(v).strip().replace("\u00a0", "").replace(" ", "")
    s = re.sub(r"[€$£%]|EUR|USD|CHF|GBP", "", s, flags=re.I)
    if s in ("", "-", "–"):
        return None
    if dec == ",":
        s = s.replace(".", "").replace(",", ".")
    else:
        s = s.replace(",", "")
    try:
        return Decimal(s)
    except InvalidOperation as exc:
        raise ValueError(f"Zahl nicht lesbar: {v!r}") from exc


def detect_date_format(values: list[str]) -> str | None:
    vals = [v.strip() for v in values if v and v.strip()]
    if not vals:
        return None
    for fmt in DATE_FORMATS:
        try:
            for v in vals[:50]:
                datetime.strptime(v, fmt)
            # Mehrdeutigkeit d/m vs. m/d: nur wählen, wenn alle Werte passen
            return fmt
        except ValueError:
            continue
    return None


def parse_kind(v: str | None) -> str | None:
    n = _norm(v or "")
    if not n:
        return None
    for kind, words in KIND_MAP.items():
        if n in words:
            return kind
    # Teiltreffer: längstes passendes Stichwort gewinnt ("Wertpapierverkauf" → sell, nicht buy)
    best: tuple[int, str] | None = None
    for kind, words in KIND_MAP.items():
        for w in words:
            if len(w) > 2 and w in n and (best is None or len(w) > best[0]):
                best = (len(w), kind)
    return best[1] if best else None


def dedupe_key(portfolio_id: int, executed_at: datetime, kind: str, instrument_id: int | None,
               quantity: Decimal, price: Decimal, amount: Decimal | None, occurrence: int = 0) -> str:
    """Fingerabdruck einer Buchung. `occurrence` zählt identische Zeilen innerhalb einer Datei
    (zwei echte, gleiche Käufe am selben Tag bleiben so unterscheidbar; ein erneuter Import
    derselben Datei erzeugt dieselben Schlüssel und wird als Duplikat erkannt)."""
    raw = "|".join([str(portfolio_id), executed_at.isoformat(), kind, str(instrument_id or ""),
                    _num(quantity), _num(price), _num(amount)])
    if occurrence:
        raw += f"#{occurrence}"
    return hashlib.sha256(raw.encode()).hexdigest()


def _num(d: Decimal | None) -> str:
    if d is None:
        return ""
    return format(d.normalize(), "f") if d != 0 else "0"


def parse_rows(db: Session, portfolio: Portfolio, text: str, delimiter: str, mapping: dict[str, str],
               dec: str | None = None, date_format: str | None = None) -> dict:
    reader = csv.DictReader(io.StringIO(text), delimiter=delimiter)
    headers = reader.fieldnames or []
    raw_rows = list(reader)
    if "date" not in mapping or "kind" not in mapping:
        missing = [FIELD_LABELS[f] for f in ("date", "kind") if f not in mapping]
        return {"headers": headers, "rows": [], "errors": [f"Pflichtspalte fehlt: {', '.join(missing)}"],
                "decimal": dec, "date_format": date_format}
    num_cols = [mapping[f] for f in ("quantity", "price", "amount", "fees", "taxes", "fx_rate") if f in mapping]
    dec = dec or detect_decimal([r.get(c) or "" for r in raw_rows for c in num_cols])
    date_format = date_format or detect_date_format([r.get(mapping["date"]) or "" for r in raw_rows])
    existing = set(db.scalars(select(Transaction.dedupe_key).where(Transaction.portfolio_id == portfolio.id,
                                                                    Transaction.dedupe_key.is_not(None))))
    occurrences: dict[str, int] = {}
    out = []
    for n, r in enumerate(raw_rows, start=2):  # Zeile 1 = Kopf
        errs: list[str] = []

        def g(field: str, row: dict = r) -> str | None:
            col = mapping.get(field)
            return row.get(col) if col else None

        try:
            ds = (g("date") or "").strip()
            executed_at = datetime.strptime(ds, date_format) if date_format else None
            if executed_at is None:
                errs.append(f"Datum nicht lesbar: {ds!r}")
        except ValueError:
            executed_at = None
            errs.append(f"Datum nicht lesbar: {g('date')!r}")
        kind = parse_kind(g("kind"))
        if kind is None:
            errs.append(f"Unbekannte Art: {g('kind')!r}")
        vals: dict[str, Decimal | None] = {}
        for f in ("quantity", "price", "amount", "fees", "taxes", "fx_rate", "split_ratio"):
            try:
                vals[f] = parse_decimal(g(f), dec) if f in mapping else None
            except ValueError as exc:
                errs.append(str(exc))
                vals[f] = None
        inst = None
        isin, ticker = (g("isin") or "").strip(), (g("ticker") or "").strip()
        if isin:
            inst = read.instrument(db, isin)
        if inst is None and ticker:
            inst = read.instrument(db, ticker)
        needs_inst = kind in ("buy", "sell", "dividend", "split")
        if needs_inst and inst is None:
            errs.append(f"Instrument nicht gefunden ({isin or ticker or g('name') or 'ohne Kennung'}) – "
                        "zuerst in den Stammdaten anlegen")
        qty = abs(vals["quantity"] or Decimal(0))
        price = abs(vals["price"] or Decimal(0))
        amount = vals["amount"]
        if kind in ("buy", "sell") and qty and not price and amount:
            price = abs(amount) / qty  # Betrag = Kurswert ohne Gebühren (siehe Doku)
        if kind in ("buy", "sell") and (qty == 0 or price == 0):
            errs.append("Kauf/Verkauf benötigt Stück und Kurs (oder Stück und Kurswert)")
        if kind in ("deposit", "withdrawal", "fee", "interest") and amount is None:
            errs.append("Betrag fehlt")
        if amount is not None and kind in ("deposit", "withdrawal", "fee", "dividend", "interest"):
            amount = abs(amount)
        if kind == "split" and not vals["split_ratio"]:
            errs.append("Split-Verhältnis fehlt")
        currency = (g("currency") or (inst.currency if inst else None) or portfolio.base_currency or "EUR").strip().upper()[:8]
        base = (portfolio.base_currency or "EUR").upper()
        fx = vals["fx_rate"]
        fx_source = "datei" if fx else None
        if currency == base:
            fx, fx_source = Decimal(1), None
        elif not fx and executed_at is not None:
            r = read.fx_rate(db, currency, base, at=executed_at)
            if r:
                fx, fx_source = Decimal(repr(float(r))), "gespeicherter Tageskurs"
        if not fx or fx <= 0:
            errs.append(f"Devisenkurs für {currency}/{base} fehlt (Spalte Devisenkurs zuordnen)")
            fx = Decimal(1)
        key = None
        dup = False
        if not errs and executed_at and kind:
            base_key = dedupe_key(portfolio.id, executed_at, kind, inst.id if inst else None, qty, price, amount)
            occ = occurrences.get(base_key, 0)
            occurrences[base_key] = occ + 1
            key = base_key if occ == 0 else dedupe_key(portfolio.id, executed_at, kind, inst.id if inst else None,
                                                       qty, price, amount, occ)
            dup = key in existing
        out.append({
            "line": n, "date": executed_at, "kind": kind, "instrument_id": inst.id if inst else None,
            "ticker": inst.ticker if inst else (ticker or None), "isin": isin or None, "quantity": qty, "price": price,
            "amount": amount, "fees": abs(vals["fees"] or Decimal(0)), "taxes": vals["taxes"] or Decimal(0),
            "currency": currency, "fx_rate": fx, "fx_source": fx_source, "split_ratio": vals["split_ratio"],
            "note": g("note"),
            "errors": errs, "duplicate": dup, "dedupe_key": key,
        })
    return {"headers": headers, "rows": out, "errors": [], "decimal": dec, "date_format": date_format}


def _counts(rows: list[dict]) -> dict:
    return {"total": len(rows), "valid": sum(1 for r in rows if not r["errors"] and not r["duplicate"]),
            "invalid": sum(1 for r in rows if r["errors"]), "duplicates": sum(1 for r in rows if r["duplicate"])}


def preview(db: Session, portfolio: Portfolio, filename: str | None, raw: bytes,
            mapping: dict[str, str] | None = None) -> dict:
    text, enc = decode(raw)
    if not text.strip():
        raise ImportError_("Datei ist leer")
    file_hash = hashlib.sha256(raw).hexdigest()
    delim = sniff_delimiter(text)
    headers = next(csv.reader(io.StringIO(text), delimiter=delim), [])
    mapping = {k: v for k, v in (mapping or suggest_mapping(headers)).items() if k in FIELDS and v in headers}
    parsed = parse_rows(db, portfolio, text, delim, mapping)
    previous = db.scalar(select(ImportBatch).where(ImportBatch.portfolio_id == portfolio.id,
                                                   ImportBatch.file_hash == file_hash,
                                                   ImportBatch.status == "importiert",
                                                   ImportBatch.rows_imported > 0)
                        .order_by(ImportBatch.id.desc()).limit(1))
    counts = _counts(parsed["rows"])
    batch = ImportBatch(portfolio_id=portfolio.id, filename=(filename or "import.csv")[:255], file_hash=file_hash,
                        mapping=mapping, rows_total=counts["total"], rows_imported=0,
                        rows_duplicate=counts["duplicates"], status="vorschau", created_at=utcnow())
    db.add(batch)
    db.flush()
    db.add(PortfolioImportFile(batch_id=batch.id, content=text, encoding=enc, delimiter=delim,
                               decimal=parsed["decimal"] or ".", date_format=parsed["date_format"]))
    db.flush()
    return {
        "batch_id": batch.id, "filename": batch.filename, "encoding": enc, "delimiter": delim,
        "decimal": parsed["decimal"], "date_format": parsed["date_format"], "headers": parsed["headers"],
        "mapping": mapping, "fields": [{"key": f, "label": FIELD_LABELS[f]} for f in FIELDS],
        "rows": parsed["rows"][:500], "counts": counts, "errors": parsed["errors"],
        "already_imported": {"batch_id": previous.id, "created_at": previous.created_at} if previous else None,
    }


def commit(db: Session, batch: ImportBatch, mapping: dict[str, str] | None = None) -> dict:
    if batch.status == "importiert":
        return {"batch_id": batch.id, "status": batch.status, "imported": batch.rows_imported,
                "duplicates": batch.rows_duplicate, "note": "Bereits importiert – nichts erneut übernommen"}
    if batch.status == "zurueckgerollt":
        raise ImportError_("Batch wurde zurückgerollt – Datei bitte erneut hochladen")
    f = db.get(PortfolioImportFile, batch.id)
    if f is None:
        raise ImportError_("Importinhalt nicht mehr vorhanden")
    portfolio = db.get(Portfolio, batch.portfolio_id)
    headers = next(csv.reader(io.StringIO(f.content), delimiter=f.delimiter), [])
    mapping = {k: v for k, v in (mapping or batch.mapping or {}).items() if k in FIELDS and v in headers}
    parsed = parse_rows(db, portfolio, f.content, f.delimiter, mapping, f.decimal,
                        f.date_format if mapping == (batch.mapping or {}) else None)
    if parsed["errors"]:
        raise ImportError_("; ".join(parsed["errors"]))
    imported = 0
    for r in parsed["rows"]:
        if r["errors"] or r["duplicate"]:
            continue
        db.add(Transaction(
            portfolio_id=portfolio.id, instrument_id=r["instrument_id"], kind=r["kind"], executed_at=r["date"],
            quantity=r["quantity"], price=r["price"], amount=r["amount"], fees=r["fees"], taxes=r["taxes"],
            currency=r["currency"], fx_rate=r["fx_rate"], split_ratio=r["split_ratio"],
            note=(r["note"] or None), source="csv", import_batch_id=batch.id, dedupe_key=r["dedupe_key"]))
        imported += 1
    counts = _counts(parsed["rows"])
    batch.mapping = mapping
    batch.rows_total = counts["total"]
    batch.rows_imported = imported
    batch.rows_duplicate = counts["duplicates"]
    batch.status = "importiert"
    db.flush()
    return {"batch_id": batch.id, "status": batch.status, "imported": imported, "duplicates": counts["duplicates"],
            "invalid": counts["invalid"]}


def rollback(db: Session, batch: ImportBatch) -> dict:
    if batch.status != "importiert":
        raise ImportError_("Nur importierte Batches können zurückgerollt werden")
    res = db.execute(delete(Transaction).where(Transaction.import_batch_id == batch.id,
                                               Transaction.portfolio_id == batch.portfolio_id))
    batch.status = "zurueckgerollt"
    db.flush()
    return {"batch_id": batch.id, "status": batch.status, "removed": res.rowcount or 0}
