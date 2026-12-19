"""Demo-Stream: synthetische Ticks je Sekunde – ausschließlich im Demo-Modus und nur für Demo-Instrumente.

Kein Netzwerk. Die Werte sind Zufallsschritte ab dem letzten (synthetischen) Kurs, Lizenz "demo",
Anbieter "synthetic"; die Oberfläche kennzeichnet sie als Demo-Daten.
"""
from __future__ import annotations

import math
import random
from datetime import datetime

from .base import Tick

VOL_PER_SECOND = {"index": 0.00012, "stock": 0.0002, "etf": 0.0001, "fx": 0.00004, "crypto": 0.0004}


class DemoTicker:
    provider = "synthetic"
    license = "demo"
    label = "Demo-Daten (synthetisch)"
    live_tested = True  # rein lokal

    def __init__(self, seed: int | None = None):
        self.rng = random.Random(seed)
        self.last: dict[str, float] = {}

    def step(self, symbols: dict[str, tuple[float, str]], now: datetime) -> list[Tick]:
        """symbols: Ticker → (letzter Kurs, Anlageklasse). Liefert je Symbol einen Tick."""
        out = []
        for sym, (base, ac) in symbols.items():
            p0 = self.last.get(sym) or base
            if not p0 or p0 <= 0:
                continue
            sigma = VOL_PER_SECOND.get(ac, 0.00015)
            p = max(0.01, p0 * math.exp(self.rng.gauss(0.0, sigma)))
            self.last[sym] = p
            out.append(Tick(symbol=sym, price=round(p, 4), event_time=now, flags=("demo",)))
        return out
