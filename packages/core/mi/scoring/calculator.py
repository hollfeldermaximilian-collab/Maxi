"""Positionsrechner (Kap. 10) – exakt, mit Decimal.

    Risikobudget = Kapital × Risikoanteil
    Stück        = floor(min(Kapital / Einstieg, Risikobudget / (Einstieg − Stop)))   (long, ohne Hebel)
    danach: Gebühren, Slippage, Wechselkurs und Lotgröße
    CRV          = (Ziel − Einstieg) / (Einstieg − Stop)

Preise (Einstieg, Stop, Ziel) sind in Instrumentwährung, Kapital/Gebühren in
Basiswährung. `fx_rate`: 1 Instrumentwährung = fx_rate Basiswährung.
Es wird nie automatisch gehebelt; die Position übersteigt das Kapital nie.
"""
from __future__ import annotations

from decimal import ROUND_DOWN, ROUND_HALF_UP, Decimal, InvalidOperation

CENT = Decimal("0.01")


def _d(v, name: str) -> Decimal:
    if v is None:
        raise ValueError(f"{name} fehlt")
    try:
        d = v if isinstance(v, Decimal) else Decimal(str(v).replace(",", ".").strip())
    except (InvalidOperation, ValueError) as exc:
        raise ValueError(f"{name} ist keine gültige Zahl") from exc
    if not d.is_finite():
        raise ValueError(f"{name} ist keine gültige Zahl")
    return d


def _money(d: Decimal) -> str:
    return str(d.quantize(CENT, rounding=ROUND_HALF_UP))


def position_size(capital, risk_fraction, entry, stop, target=None, fees=0, slippage=0, fx_rate=1,
                  lot_size=1) -> dict:
    """Berechnet Stückzahl und Kennzahlen. `slippage` = je Stück in Instrumentwährung (Einstieg und Ausstieg).

    Rückgabe: Geldbeträge als Dezimal-Strings (Basiswährung), Kennzahlen als Strings/Zahlen.
    """
    cap = _d(capital, "Kapital")
    rf = _d(risk_fraction, "Risikoanteil")
    e = _d(entry, "Einstieg")
    s = _d(stop, "Stop")
    t = _d(target, "Ziel") if target not in (None, "") else None
    fee = _d(fees or 0, "Gebühren")
    slip = _d(slippage or 0, "Slippage")
    fx = _d(fx_rate or 1, "Wechselkurs")
    lot = _d(lot_size or 1, "Lotgröße")
    if cap <= 0:
        raise ValueError("Kapital muss größer als 0 sein")
    if not (Decimal(0) < rf <= Decimal(1)):
        raise ValueError("Risikoanteil muss zwischen 0 und 1 liegen (z. B. 0.01 für 1 %)")
    if e <= 0:
        raise ValueError("Einstieg muss größer als 0 sein")
    if s <= 0 or s >= e:
        raise ValueError("Stop muss unter dem Einstieg liegen (Long-Position)")
    if t is not None and t <= e:
        raise ValueError("Ziel muss über dem Einstieg liegen (Long-Position)")
    if fee < 0 or slip < 0:
        raise ValueError("Gebühren und Slippage dürfen nicht negativ sein")
    if fx <= 0:
        raise ValueError("Wechselkurs muss größer als 0 sein")
    if lot <= 0 or lot != lot.to_integral_value():
        raise ValueError("Lotgröße muss eine positive ganze Zahl sein")

    risk_budget = cap * rf
    per_share_risk = e - s  # Instrumentwährung
    # Grundformel (vor Kosten), Kapital und Risiko in Instrumentwährung umgerechnet
    cap_ccy = cap / fx
    budget_ccy = risk_budget / fx
    raw = min(cap_ccy / e, budget_ccy / per_share_risk)
    shares_basic = raw.to_integral_value(rounding=ROUND_DOWN)

    # Kosten: Slippage verschlechtert Einstieg und Stop-Ausführung; Gebühren fix je Order (Kauf + Verkauf)
    eff_entry = e + slip
    eff_stop = s - slip
    eff_risk_per_share = (eff_entry - eff_stop) * fx  # Basiswährung
    n = shares_basic
    while n > 0:
        cost_total = n * eff_entry * fx + fee
        loss_at_stop = n * eff_risk_per_share + 2 * fee
        if cost_total <= cap and loss_at_stop <= risk_budget:
            break
        n -= 1
    # Lotgröße
    n = (n / lot).to_integral_value(rounding=ROUND_DOWN) * lot
    notes: list[str] = []
    if n < shares_basic:
        notes.append(f"Stückzahl wegen Kosten/Lotgröße von {shares_basic} auf {n} reduziert")
    if n == 0:
        notes.append("Risikobudget reicht für keine ganze Position (bzw. kein ganzes Lot)")
    limiting = "kapital" if cap_ccy / e <= budget_ccy / per_share_risk else "risiko"

    pos_value = n * e * fx
    loss_stop = n * per_share_risk * fx
    out = {
        "shares": int(n),
        "shares_before_costs": int(shares_basic),
        "limiting_factor": limiting,
        "risk_budget": _money(risk_budget),
        "position_value": _money(n * e),  # Instrumentwährung
        "position_value_base": _money(pos_value),
        "position_share_of_capital": str((pos_value / cap * 100).quantize(CENT, rounding=ROUND_HALF_UP)),
        "loss_at_stop": _money(loss_stop),  # vor Kosten, Basiswährung
        "loss_at_stop_after_costs": _money(n * eff_risk_per_share + (2 * fee if n > 0 else 0)),
        "fees_total": _money(2 * fee if n > 0 else Decimal(0)),
        "slippage_total": _money(2 * n * slip * fx),
        "leverage": "1",
        "fx_rate": str(fx),
        "notes": notes,
        "target_gain": None, "target_gain_after_costs": None, "crv": None, "crv_after_costs": None,
    }
    if t is not None:
        gain = n * (t - e) * fx
        out["target_gain"] = _money(gain)
        out["crv"] = str(((t - e) / per_share_risk).quantize(CENT, rounding=ROUND_HALF_UP))
        if n > 0:
            gain_net = n * ((t - slip) - eff_entry) * fx - 2 * fee
            loss_net = n * eff_risk_per_share + 2 * fee
            out["target_gain_after_costs"] = _money(gain_net)
            out["crv_after_costs"] = str((gain_net / loss_net).quantize(CENT, rounding=ROUND_HALF_UP)) if loss_net > 0 else None
    return out
