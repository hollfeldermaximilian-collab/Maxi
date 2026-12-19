"""Referenzportfolio (Dividende, Teilverkauf, Split, Fremdwährung) – centgenau."""
from datetime import datetime
from decimal import Decimal as Dec

from mi.portfolio.ledger import Tx, cents, run

A, B = 1, 2  # A: EUR-Aktie, B: USD-Aktie


def reference_transactions() -> list[Tx]:
    return [
        Tx("deposit", datetime(2024, 1, 2), amount=Dec("10000")),
        Tx("buy", datetime(2024, 1, 3), A, Dec("10"), Dec("150"), fees=Dec("4.90")),
        Tx("buy", datetime(2024, 1, 3), B, Dec("20"), Dec("100"), fees=Dec("5"), currency="USD", fx_rate=Dec("0.9")),
        Tx("dividend", datetime(2024, 3, 15), A, amount=Dec("25"), taxes=Dec("6.59")),
        Tx("dividend", datetime(2024, 5, 10), B, amount=Dec("10"), currency="USD", fx_rate=Dec("0.92")),
        Tx("split", datetime(2024, 6, 3), B, split_ratio=Dec("2"), currency="USD"),
        Tx("buy", datetime(2024, 7, 1), A, Dec("10"), Dec("160"), fees=Dec("4.90")),
        Tx("sell", datetime(2024, 9, 2), A, Dec("15"), Dec("170"), fees=Dec("4.90")),
        Tx("sell", datetime(2024, 10, 1), B, Dec("10"), Dec("60"), fees=Dec("5"), currency="USD", fx_rate=Dec("0.95")),
    ]


def test_reference_portfolio_to_the_cent():
    led = run(reference_transactions())
    assert led.warnings == []
    # Kasse: 10000 − 1504,90 − 1805,00 + 18,41 + 9,20 − 1604,90 + 2545,10 + 565,00
    assert cents(led.cash) == Dec("8222.91")
    assert led.invested == Dec("10000")
    assert led.implicit_deposits == 0
    # FIFO: A 10 × (1504,90) + 5 × (1604,90/10) gegen Erlös 2545,10
    real_a = sum(r.gain_base for r in led.realizations if r.instrument_id == A)
    real_b = sum(r.gain_base for r in led.realizations if r.instrument_id == B)
    assert cents(real_a) == Dec("237.75")
    assert cents(real_b) == Dec("113.75")
    assert cents(led.realized_total) == Dec("351.50")
    assert cents(led.dividends_total) == Dec("34.20")  # 25 + 10 USD × 0,92
    assert cents(led.fees_total) == Dec("24.70")
    assert cents(led.taxes_total) == Dec("6.59")
    pa, pb = led.positions[A], led.positions[B]
    assert pa.quantity == Dec("5") and cents(pa.cost_base) == Dec("802.45")
    assert cents(pa.avg_cost_base) == Dec("160.49")
    # Split 2:1: 40 Stück, Kosten unverändert; Verkauf 10 → 30 Stück, 3/4 der Kosten
    assert pb.quantity == Dec("30") and cents(pb.cost_base) == Dec("1353.75")
    assert pb.lots[0].price == Dec("50")
    # FIFO-Partien: Haltedauer bleibt beim Split erhalten
    assert pb.lots[0].acquired_at == datetime(2024, 1, 3)
    assert [r.acquired_at for r in led.realizations if r.instrument_id == A] == [datetime(2024, 1, 3),
                                                                                  datetime(2024, 7, 1)]


def test_valuation_identity():
    """Gesamtergebnis = realisiert + unrealisiert + Netto-Erträge (bei Kursen A 180 €, B 55 $ zu 0,90)."""
    led = run(reference_transactions())
    mv = Dec("5") * Dec("180") + Dec("30") * Dec("55") * Dec("0.9")
    value = led.cash + mv
    unreal = mv - sum(p.cost_base for p in led.open_positions().values())
    assert cents(value) == Dec("10607.91")
    assert cents(unreal) == Dec("228.80")
    assert cents(value - led.invested) == cents(led.realized_total + unreal + led.dividends_total - Dec("6.59"))


def test_order_independent_and_oversell_warning():
    txs = reference_transactions()
    assert cents(run(list(reversed(txs))).cash) == Dec("8222.91")
    led = run([Tx("buy", datetime(2024, 1, 2), A, Dec("1"), Dec("10")),
               Tx("sell", datetime(2024, 1, 3), A, Dec("2"), Dec("12"))])
    assert led.warnings and "übersteigt Bestand" in led.warnings[0]
    assert led.positions[A].quantity == 0
    assert cents(led.realized_total) == Dec("2.00")


def test_implicit_deposit_when_no_cash_recorded():
    led = run([Tx("buy", datetime(2024, 1, 2), A, Dec("2"), Dec("50"), fees=Dec("1"))])
    assert led.implicit_deposits == Dec("101")
    assert led.invested == Dec("101") and led.cash == 0


def test_same_day_order_deposit_before_buy_and_buy_before_sell():
    led = run([Tx("sell", datetime(2024, 1, 2), A, Dec("1"), Dec("11")),
               Tx("buy", datetime(2024, 1, 2), A, Dec("1"), Dec("10")),
               Tx("deposit", datetime(2024, 1, 2), amount=Dec("10"))])
    assert led.warnings == [] and led.implicit_deposits == 0
    assert cents(led.cash) == Dec("11.00")
