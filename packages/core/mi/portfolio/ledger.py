"""Buchhaltung eines Portfolios (rein, ohne Datenbank) – Kap. 14.

Semantik der Transaktionen: `price` und `amount` in Transaktionswährung (`currency`),
umgerechnet mit `fx_rate` (Basiswährung je Einheit der Transaktionswährung, 1 bei Basiswährung);
`fees` und `taxes` in Basiswährung (so rechnen deutsche Depotbanken ab).

| kind       | Pflichtfelder                         | Wirkung auf Kasse                              |
|------------|---------------------------------------|------------------------------------------------|
| buy        | instrument, quantity>0, price, fx_rate | − (quantity·price·fx_rate + fees + taxes)      |
| sell       | instrument, quantity>0, price, fx_rate | + (quantity·price·fx_rate − fees − taxes)      |
| dividend   | instrument, amount (brutto) **oder** quantity·price (je Stück) | + (brutto·fx_rate − taxes − fees) |
| interest   | amount (brutto)                       | + (amount − taxes − fees)                       |
| deposit    | amount > 0                            | + amount (externer Zufluss)                     |
| withdrawal | amount > 0                            | − amount (externer Abfluss)                     |
| fee        | amount > 0 (oder fees)                | − amount                                        |
| tax        | amount (+ gezahlt, − Erstattung)      | − amount                                        |
| split      | instrument, split_ratio = neu/alt     | keine; Stückzahl × ratio, Kosten bleiben         |
| fx         | amount (vorzeichenbehaftet)           | + amount (z. B. Umtauschergebnis)               |

* Bestände werden nach FIFO geführt (steuerlich maßgeblich); Anschaffungskosten
  enthalten Kaufnebenkosten. Die Anzeige nutzt Durchschnittskosten des Restbestands.
* Fremdwährung: Anschaffung zum Devisenkurs des Kauftags, Veräußerung zum Kurs des
  Verkaufstags – Währungseffekte sind damit im Ergebnis in Basiswährung enthalten.
* Implizite Einzahlung: Würde ein Kauf die Kasse negativ machen (der Nutzer hat keine
  Einzahlung erfasst), wird der Fehlbetrag als externer Zufluss gebucht und gemeldet.
  So bleibt die zeitgewichtete Rendite korrekt.
"""
from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import datetime
from decimal import ROUND_HALF_UP, Decimal
from typing import Any

ZERO = Decimal(0)
CENT = Decimal("0.01")
KINDS = {"buy", "sell", "dividend", "deposit", "withdrawal", "fee", "interest", "split", "tax", "fx"}
INSTRUMENT_KINDS = {"buy", "sell", "dividend", "split"}


def D(x: Any) -> Decimal:
    if x is None:
        return ZERO
    if isinstance(x, Decimal):
        return x
    if isinstance(x, float):
        return Decimal(repr(x))
    return Decimal(str(x))


def cents(x: Decimal | None) -> Decimal | None:
    return None if x is None else D(x).quantize(CENT, rounding=ROUND_HALF_UP)


def money(x: Decimal | None, places: str = "0.01") -> str | None:
    """Dezimal-String für die API (Vertrag: Geld als String)."""
    if x is None:
        return None
    return str(D(x).quantize(Decimal(places), rounding=ROUND_HALF_UP))


@dataclass
class Tx:
    """Unabhängige Sicht auf eine Transaktion (ORM-Zeile oder Testdaten)."""
    kind: str
    executed_at: datetime
    instrument_id: int | None = None
    quantity: Decimal = ZERO
    price: Decimal = ZERO
    amount: Decimal | None = None
    fees: Decimal = ZERO
    taxes: Decimal = ZERO
    currency: str = "EUR"
    fx_rate: Decimal = Decimal(1)
    split_ratio: Decimal | None = None
    id: int | None = None

    @classmethod
    def from_row(cls, r: Any) -> Tx:
        return cls(kind=r.kind, executed_at=r.executed_at, instrument_id=r.instrument_id, quantity=D(r.quantity),
                   price=D(r.price), amount=None if r.amount is None else D(r.amount), fees=D(r.fees),
                   taxes=D(r.taxes), currency=r.currency or "EUR", fx_rate=D(r.fx_rate or 1),
                   split_ratio=None if r.split_ratio is None else D(r.split_ratio), id=r.id)


@dataclass
class Lot:
    quantity: Decimal
    cost_base: Decimal  # Anschaffungskosten (Basiswährung) des Restbestands inkl. Nebenkosten
    acquired_at: datetime
    price: Decimal  # Kaufkurs je Stück (Instrumentwährung, split-bereinigt)
    fx_rate: Decimal
    transaction_id: int | None = None


@dataclass
class Realization:
    instrument_id: int
    executed_at: datetime
    acquired_at: datetime
    quantity: Decimal
    proceeds_base: Decimal  # Veräußerungserlös nach Verkaufskosten
    cost_base: Decimal
    transaction_id: int | None = None

    @property
    def gain_base(self) -> Decimal:
        return self.proceeds_base - self.cost_base


@dataclass
class Income:
    kind: str  # dividend | interest
    executed_at: datetime
    instrument_id: int | None
    gross_base: Decimal
    taxes: Decimal
    fees: Decimal
    transaction_id: int | None = None


@dataclass
class Position:
    instrument_id: int
    currency: str = "EUR"
    lots: list[Lot] = field(default_factory=list)
    realized: Decimal = ZERO
    dividends: Decimal = ZERO
    fees: Decimal = ZERO
    first_buy: datetime | None = None

    @property
    def quantity(self) -> Decimal:
        return sum((lot.quantity for lot in self.lots), ZERO)

    @property
    def cost_base(self) -> Decimal:
        return sum((lot.cost_base for lot in self.lots), ZERO)

    @property
    def avg_cost_base(self) -> Decimal | None:
        q = self.quantity
        return self.cost_base / q if q else None


@dataclass
class LedgerResult:
    positions: dict[int, Position]
    cash: Decimal
    external_flows: list[tuple[datetime, Decimal]]
    realizations: list[Realization]
    income: list[Income]
    fees_total: Decimal
    taxes_total: Decimal
    fx_total: Decimal
    implicit_deposits: Decimal
    warnings: list[str]

    @property
    def invested(self) -> Decimal:
        return sum((f for _, f in self.external_flows), ZERO)

    @property
    def realized_total(self) -> Decimal:
        return sum((r.gain_base for r in self.realizations), ZERO)

    @property
    def dividends_total(self) -> Decimal:
        return sum((i.gross_base for i in self.income if i.kind == "dividend"), ZERO)

    @property
    def interest_total(self) -> Decimal:
        return sum((i.gross_base for i in self.income if i.kind == "interest"), ZERO)

    def open_positions(self) -> dict[int, Position]:
        return {k: p for k, p in self.positions.items() if p.quantity > 0}


def sort_key(t: Tx) -> tuple:
    # Innerhalb desselben Zeitpunkts: Einzahlungen und Splits vor Käufen, Käufe vor Verkäufen
    order = {"deposit": 0, "split": 1, "fx": 2, "buy": 3, "dividend": 4, "interest": 4, "sell": 5, "fee": 6,
             "tax": 7, "withdrawal": 8}
    return (t.executed_at, order.get(t.kind, 9), t.id or 0)


class Ledger:
    """Inkrementelle Verarbeitung (für Tageswerte in der Performance-Rechnung)."""

    def __init__(self, implicit_funding: bool = True) -> None:
        self.implicit_funding = implicit_funding
        self.positions: dict[int, Position] = {}
        self.cash = ZERO
        self.flows: list[tuple[datetime, Decimal]] = []
        self.realizations: list[Realization] = []
        self.income: list[Income] = []
        self.fees_total = ZERO
        self.taxes_total = ZERO
        self.fx_total = ZERO
        self.implicit = ZERO
        self.warnings: list[str] = []

    def _pos(self, t: Tx) -> Position:
        assert t.instrument_id is not None
        p = self.positions.get(t.instrument_id)
        if p is None:
            p = Position(instrument_id=t.instrument_id, currency=t.currency)
            self.positions[t.instrument_id] = p
        return p

    def _fund(self, t: Tx) -> None:
        if self.cash < 0 and self.implicit_funding:
            need = -self.cash
            self.flows.append((t.executed_at, need))
            self.implicit += need
            self.cash = ZERO

    def apply(self, t: Tx) -> None:
        k = t.kind
        if k not in KINDS:
            self.warnings.append(f"Unbekannte Transaktionsart {k!r} übersprungen")
            return
        if k in INSTRUMENT_KINDS and t.instrument_id is None:
            self.warnings.append(f"{k} ohne Instrument am {t.executed_at:%d.%m.%Y} übersprungen")
            return
        fx = t.fx_rate if t.fx_rate else Decimal(1)
        # Betrag/Kurs in Transaktionswährung (× fx → Basiswährung); Gebühren/Steuern in Basiswährung
        amt = None if t.amount is None else t.amount * fx
        if k == "buy":
            if t.quantity <= 0:
                self.warnings.append(f"Kauf mit Stückzahl ≤ 0 am {t.executed_at:%d.%m.%Y} übersprungen")
                return
            gross = t.quantity * t.price * fx
            cost = gross + t.fees
            p = self._pos(t)
            p.lots.append(Lot(t.quantity, cost, t.executed_at, t.price, fx, t.id))
            p.fees += t.fees
            p.first_buy = p.first_buy or t.executed_at
            self.cash -= cost + t.taxes
            self.fees_total += t.fees
            self.taxes_total += t.taxes
            self._fund(t)
        elif k == "sell":
            p = self._pos(t)
            held = p.quantity
            qty = t.quantity
            if qty <= 0:
                self.warnings.append(f"Verkauf mit Stückzahl ≤ 0 am {t.executed_at:%d.%m.%Y} übersprungen")
                return
            if qty > held:
                self.warnings.append(
                    f"Verkauf von {qty} Stück übersteigt Bestand {held} (Instrument {t.instrument_id}, "
                    f"{t.executed_at:%d.%m.%Y}); nur Bestand verbucht")
                if held <= 0:
                    return
                proceeds_total = held * t.price * fx - t.fees * (held / qty)
                qty = held
            else:
                proceeds_total = qty * t.price * fx - t.fees
            remaining = qty
            while remaining > 0 and p.lots:
                lot = p.lots[0]
                take = min(remaining, lot.quantity)
                share = take / lot.quantity
                cost = lot.cost_base * share
                proceeds = proceeds_total * (take / qty)
                self.realizations.append(Realization(t.instrument_id, t.executed_at, lot.acquired_at, take,
                                                     proceeds, cost, t.id))
                p.realized += proceeds - cost
                lot.cost_base -= cost
                lot.quantity -= take
                remaining -= take
                if lot.quantity <= 0:
                    p.lots.pop(0)
            p.fees += t.fees
            self.cash += proceeds_total - t.taxes
            self.fees_total += t.fees
            self.taxes_total += t.taxes
            self._fund(t)
        elif k in ("dividend", "interest"):
            gross = amt if amt is not None else t.quantity * t.price * fx
            self.income.append(Income(k, t.executed_at, t.instrument_id, gross, t.taxes, t.fees, t.id))
            if k == "dividend" and t.instrument_id is not None:
                self._pos(t).dividends += gross
            self.cash += gross - t.taxes - t.fees
            self.fees_total += t.fees
            self.taxes_total += t.taxes
            self._fund(t)
        elif k == "deposit":
            amt = amt or ZERO
            self.cash += amt
            self.flows.append((t.executed_at, amt))
        elif k == "withdrawal":
            amt = amt or ZERO
            self.cash -= amt
            self.flows.append((t.executed_at, -amt))
            if self.cash < 0:
                self.warnings.append(f"Auszahlung am {t.executed_at:%d.%m.%Y} übersteigt Kassenbestand")
        elif k == "fee":
            amt = amt if amt is not None else t.fees
            self.cash -= amt
            self.fees_total += amt
            self._fund(t)
        elif k == "tax":
            amt = amt or ZERO
            self.cash -= amt
            self.taxes_total += amt
            self._fund(t)
        elif k == "split":
            ratio = t.split_ratio
            if not ratio or ratio <= 0:
                self.warnings.append(f"Split ohne gültiges Verhältnis am {t.executed_at:%d.%m.%Y} übersprungen")
                return
            p = self._pos(t)
            for lot in p.lots:
                lot.quantity *= ratio
                lot.price /= ratio
        elif k == "fx":
            amt = amt or ZERO
            self.cash += amt
            self.fx_total += amt
            self._fund(t)

    def result(self) -> LedgerResult:
        return LedgerResult(self.positions, self.cash, list(self.flows), list(self.realizations), list(self.income),
                            self.fees_total, self.taxes_total, self.fx_total, self.implicit, list(self.warnings))


def run(transactions: Iterable[Tx], implicit_funding: bool = True) -> LedgerResult:
    led = Ledger(implicit_funding)
    for t in sorted(transactions, key=sort_key):
        led.apply(t)
    return led.result()
