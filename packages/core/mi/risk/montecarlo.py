"""Monte-Carlo-Simulation (Kap. 15) – reproduzierbar über Seed.

Modell (dokumentiert): tägliche Renditen je Anlage werden gezogen nach
* `normal`    – multivariate Normalverteilung (Stichprobenmittel, Kovarianzmatrix),
* `student_t` – multivariate t-Verteilung (Freiheitsgrade df, auf dieselbe Kovarianz skaliert, dicke Ränder),
* `bootstrap` – Blockbootstrap historischer Tagesvektoren (erhält Korrelation und Volatilitätscluster).
Je Pfad: Startwerte nach Zielgewichten; tägliche Kosten (Gebühren p. a. / 252);
regelmäßige Einzahlung (`cashflow_monthly`, alle 21 Handelstage, nach Zielgewichten);
Rebalancing (`none` | `monthly` | `yearly`) auf die Zielgewichte.
Ergebnis: Quantile 5/25/50/75/95 des Endwerts, Fächer über die Zeit, Verlustwahrscheinlichkeit
(Endwert < eingesetztes Kapital), Modellgrenzen.
"""
from __future__ import annotations

import numpy as np

MIN_PATHS = 5000
MAX_PATHS = 50000
QUANTILES = (5, 25, 50, 75, 95)
LIMITS = [
    "Die Simulation setzt die gewählte Verteilung als stabil voraus; Regimewechsel und Strukturbrüche fehlen.",
    "Historische Renditen (Bootstrap/Schätzung) sind keine Vorhersage künftiger Renditen.",
    "Steuern, Spreads und Liquiditätsengpässe sind nicht modelliert; Gebühren nur pauschal.",
    "Quantile beschreiben die Modellverteilung, keine Wahrscheinlichkeit realer Ergebnisse.",
]


def simulate(
    *,
    mean: np.ndarray | None = None,
    cov: np.ndarray | None = None,
    history: np.ndarray | None = None,
    weights: np.ndarray,
    initial_value: float,
    horizon_days: int = 252,
    paths: int = MIN_PATHS,
    seed: int = 42,
    method: str = "normal",
    df: float = 4.0,
    block: int = 20,
    rebalancing: str = "none",
    cashflow_monthly: float = 0.0,
    fees_annual: float = 0.0,
    fan_points: int = 60,
) -> dict:
    paths = int(min(MAX_PATHS, max(MIN_PATHS, paths)))
    horizon_days = int(max(1, min(horizon_days, 252 * 30)))
    w = np.asarray(weights, dtype=float)
    if w.sum() <= 0:
        raise ValueError("Gewichte müssen positiv sein")
    w = w / w.sum()
    n = w.size
    rng = np.random.default_rng(seed)
    if method == "bootstrap":
        if history is None or history.shape[0] < max(block * 2, 60):
            raise ValueError("Zu wenig Historie für den Blockbootstrap (mind. 60 Tage)")
        hist = np.asarray(history, dtype=float)
        T = hist.shape[0]
    else:
        if mean is None or cov is None:
            raise ValueError("Mittelwert und Kovarianz erforderlich")
        mu = np.asarray(mean, dtype=float).reshape(n)
        S = np.asarray(cov, dtype=float).reshape(n, n)
        # numerisch stabile Zerlegung (auch für Nullvarianz)
        vals, vecs = np.linalg.eigh((S + S.T) / 2)
        L = vecs * np.sqrt(np.clip(vals, 0, None))
    fee_d = fees_annual / 252.0
    holdings = np.tile(w * initial_value, (paths, 1))
    invested = float(initial_value)
    step = max(1, horizon_days // fan_points)
    fan_t = [0]
    fan_vals = [np.full(paths, float(initial_value))]
    boot_pos = None
    for day in range(1, horizon_days + 1):
        if method == "bootstrap":
            if boot_pos is None or (day - 1) % block == 0:
                boot_pos = rng.integers(0, T - block, size=paths)
            r = hist[boot_pos + ((day - 1) % block)]
        elif method == "student_t":
            z = rng.standard_normal((paths, n))
            g = rng.chisquare(df, size=(paths, 1)) / df
            scale = np.sqrt((df - 2) / df) if df > 2 else 1.0
            r = mu + (z @ L.T) / np.sqrt(g) * scale
        else:
            z = rng.standard_normal((paths, n))
            r = mu + z @ L.T
        r = np.maximum(r, -0.99)
        holdings *= 1.0 + r
        if fee_d:
            holdings *= 1.0 - fee_d
        if cashflow_monthly and day % 21 == 0:
            holdings += w * cashflow_monthly
            invested += cashflow_monthly
        if (rebalancing == "monthly" and day % 21 == 0) or (rebalancing == "yearly" and day % 252 == 0):
            tot = holdings.sum(axis=1, keepdims=True)
            holdings = tot * w
        if day % step == 0 or day == horizon_days:
            fan_t.append(day)
            fan_vals.append(holdings.sum(axis=1).copy())
    final = holdings.sum(axis=1)
    qs = {f"p{q}": float(np.percentile(final, q)) for q in QUANTILES}
    fan = [{"day": t, **{f"p{q}": float(np.percentile(v, q)) for q in QUANTILES}} for t, v in zip(fan_t, fan_vals, strict=False)]
    hist_counts, edges = np.histogram(final, bins=40)
    return {
        "paths": paths, "horizon_days": horizon_days, "seed": seed, "method": method, "rebalancing": rebalancing,
        "initial_value": float(initial_value), "invested": invested, "quantiles": qs,
        "mean": float(final.mean()), "loss_probability": float((final < invested).mean()),
        "fan": fan, "final_sample": [float(x) for x in np.sort(final)[:: max(1, paths // 1000)]],
        "histogram": {"counts": hist_counts.tolist(), "edges": edges.tolist()},
        "limits": LIMITS,
    }
