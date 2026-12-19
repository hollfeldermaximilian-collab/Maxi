"""Datenabgleich mit dem Markt (F-DATA, Job `data.reconcile`).

Zwei Arten von Prüfungen, Ergebnisse in `reconcile_runs`/`reconcile_findings` (Admin › Datenabgleich):

(a) Quellen-Kreuzvergleich – nur wo eine zweite, unabhängige Quelle existiert:
    * Indizes S&P 500, Nasdaq Composite, Dow Jones, VIX: Tagesschluss vs. FRED (SP500, NASDAQCOM, DJIA, VIXCLS)
    * US-Renditen (^IRX, ^FVX, ^TNX, ^TYX): Tagesschluss vs. FRED (DTB3, DGS5, DGS10, DGS30), in Prozentpunkten
    * Rohöl-Futures (CL=F, BZ=F): Tagesschluss vs. FRED-Spotpreis (DCOILWTICO, DCOILBRENTEU) – Basis Future/Spot
    * Devisen: Kurs zum Zeitpunkt des EZB-Fixings (14:15 MEZ/MESZ) vs. EZB-Referenzkurs (Kreuzkurse aus EUR-Kursen)
    * Krypto: gespeicherter Kurs (CoinGecko) vs. Yahoo zum gleichen Zeitpunkt (±15 min)
    * Aktien/ETFs/Indizes: Kursanbieter A vs. B, sobald zwei Kursquellen aktiv sind
(b) Interne Konsistenz je Instrument: letzter Kurs vs. Tagesschluss, Veränderung neu berechnet, Referenzschluss vs.
    Vortagesschluss, Währung/Einheit (GBp/GBP, ILA …), Marktkapitalisierung = Kurs × Aktien, KGV/KBV/Dividendenrendite
    aus Rohwerten, Split-/Dividendenbereinigung, Lücken/Doppel/Nicht-Handelstage, Zeitstempel/Zeitzone.

Schwellen je Anlageklasse (Warnung, Fehler) in `THRESHOLDS`; Abweichungen → Admin-Ansicht + Benachrichtigung.
Es wird nichts korrigiert und nichts erfunden: der Abgleich liest nur und protokolliert.
"""
from __future__ import annotations

import logging
from collections import defaultdict
from collections.abc import Callable
from dataclasses import asdict, dataclass, field
from datetime import date, datetime, timedelta
from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from ..jobs import Cron, Every, JobContext, job
from ..models import Bar, CorporateAction, Fundamental, Instrument, Quote
from ..models_data import ReconcileFinding, ReconcileRun
from ..providers import registry
from ..util import utcnow
from . import read, store
from .calendar import expected_sessions, market_state, session_close_utc
from .normalize import MINOR_UNITS, session_date
from .settings import cfg, demo_mode

log = logging.getLogger(__name__)

SEVERITIES = ("ok", "hinweis", "warnung", "fehler")
_RANK = {s: i for i, s in enumerate(SEVERITIES)}
RETENTION_DAYS = 30

CHECKS: dict[str, str] = {
    "quelle_index_fred": "Index-Schluss vs. FRED",
    "quelle_rendite_fred": "Rendite vs. FRED (US-Treasury)",
    "quelle_rohstoff_fred": "Rohöl-Future vs. FRED-Spotpreis",
    "quelle_devisen_ezb": "Devisenkurs zum Fixing vs. EZB-Referenzkurs",
    "quelle_krypto": "Krypto: CoinGecko vs. Yahoo",
    "quelle_anbieter": "Kursanbieter A vs. B",
    "kurs_schluss": "Letzter Kurs vs. Tagesschluss",
    "veraenderung": "Veränderung neu berechnet",
    "referenzschluss": "Referenzschluss vs. Vortagesschluss",
    "waehrung_einheit": "Währung und Einheit",
    "marktkapitalisierung": "Marktkapitalisierung = Kurs × Aktien",
    "kennzahlen": "KGV/KBV/Dividendenrendite neu berechnet",
    "bereinigung": "Split-/Dividendenbereinigung",
    "kerzen": "Tageskerzen: Lücken, Doppel, Nicht-Handelstage",
    "zeit": "Zeitstempel, Zeitzone, Handelstag",
}
EXTERNAL_CHECKS = {k for k in CHECKS if k.startswith("quelle_")}

# (Warnschwelle, Fehlerschwelle) als Anteil (0.001 = 0,1 %); None = Prüfung entfällt für die Anlageklasse.
_EXCH = {"stock": (0.001, 0.01), "etf": (0.001, 0.01), "fund": (0.001, 0.01), "index": (0.0005, 0.005),
         "commodity": (0.005, 0.02), "rate": (0.005, 0.03), "volatility": (0.005, 0.03)}
THRESHOLDS: dict[str, dict[str, tuple[float, float] | None]] = {
    "kurs_schluss": {**_EXCH, "fx": (0.0005, 0.005), "crypto": None},
    # Devisen: Yahoo misst die Tagesveränderung ab 00:00 London, die Tageskerze endet 22:00 UTC (NY-Schluss)
    "referenzschluss": {**_EXCH, "fx": (0.003, 0.01), "crypto": None},
    "quelle": {"index": (0.0005, 0.005), "volatility": (0.005, 0.03), "fx": (0.001, 0.005), "crypto": (0.005, 0.02),
               "stock": (0.002, 0.01), "etf": (0.002, 0.01), "fund": (0.002, 0.01),
               # Future (Front-Month) vs. Spot: Basis und Rollzeitpunkte → weite Schwellen
               "commodity": (0.03, 0.10)},
}
# absolute Schwellen (Prozentpunkte) bzw. relative Schwellen für Neuberechnungen
ABS_THRESHOLDS = {"rendite_pp": (0.05, 0.25), "veraenderung_pp": (0.01, 0.05)}
REL_THRESHOLDS = {"marktkapitalisierung": (0.005, 0.05), "marktkapitalisierung_anbieter": (0.05, 0.15),
                  "kennzahlen": (0.005, 0.02), "dividende": (0.002, 0.01), "zeitgleich_minuten": (15.0, 15.0)}

FRED_INDEX = {"^GSPC": "SP500", "^IXIC": "NASDAQCOM", "^DJI": "DJIA", "^VIX": "VIXCLS"}
FRED_RATE = {"^IRX": "DTB3", "^FVX": "DGS5", "^TNX": "DGS10", "^TYX": "DGS30"}
FRED_COMMODITY = {"CL=F": "DCOILWTICO", "BZ=F": "DCOILBRENTEU"}
FX_DAY_CUT_UTC = 22


def threshold(check: str, asset_class: str | None) -> tuple[float, float] | None:
    over = (cfg().get("reconcile_thresholds") or {}).get(check) or {}
    base = THRESHOLDS.get(check, {})
    v = over.get(asset_class or "", base.get(asset_class or "", (0.001, 0.01)))
    return tuple(v) if v else None  # type: ignore[return-value]


def grade(diff: float | None, thr: tuple[float, float] | None) -> str:
    """Bewertung einer Abweichung gegen (Warn-, Fehlerschwelle); Vorzeichen egal."""
    if diff is None or thr is None:
        return "ok"
    d = abs(diff)
    if d <= thr[0] + 1e-12:
        return "ok"
    if d <= thr[1] + 1e-12:
        return "warnung"
    return "fehler"


def worst(*sev: str) -> str:
    return max(sev, key=lambda s: _RANK.get(s, 0)) if sev else "ok"


def rel(a: float | None, b: float | None) -> float | None:
    """Relative Abweichung a gegenüber b (b = Bezug)."""
    if a is None or b is None or b == 0:
        return None
    return a / b - 1.0


@dataclass
class Finding:
    check: str
    severity: str
    message: str
    instrument_id: int | None = None
    ticker: str | None = None
    source_a: str | None = None
    value_a: float | None = None
    source_b: str | None = None
    value_b: float | None = None
    diff_abs: float | None = None
    diff_rel: float | None = None
    tolerance: float | None = None
    as_of: datetime | None = None
    details: dict = field(default_factory=dict)


@dataclass
class Tally:
    """Zähler je Prüfung (OK-Ergebnisse interner Prüfungen werden nur gezählt)."""
    counts: dict[str, dict[str, int]] = field(default_factory=lambda: defaultdict(lambda: defaultdict(int)))
    skip_reasons: dict[str, dict[str, int]] = field(default_factory=lambda: defaultdict(lambda: defaultdict(int)))
    sources: dict[str, set] = field(default_factory=lambda: defaultdict(set))

    def add(self, check: str, severity: str) -> None:
        self.counts[check][severity] += 1

    def skip(self, check: str, reason: str) -> None:
        self.counts[check]["uebersprungen"] += 1
        self.skip_reasons[check][reason] += 1


def _fmt(v: float | None, digits: int = 6) -> str:
    return "–" if v is None else f"{v:.{digits}g}"


def _pct(v: float | None) -> str:
    return "–" if v is None else f"{v * 100:+.3f} %"


# ============================================================== externe Quellen
class Sources:
    """Zugriff auf unabhängige Vergleichsquellen (in Tests ersetzbar). Jede Methode darf Ausnahmen werfen."""

    def available(self, provider: str) -> bool:
        return provider in registry.PROVIDERS and registry.active(provider)

    def fred(self, series_id: str, start: date) -> list[tuple[date, float]]:
        from ..providers import fred

        return [(r["ref_date"], r["value"]) for r in fred.series(series_id, start=start)]

    def ecb_rates(self, last_n: int = 5) -> dict[str, list[dict]]:
        from ..providers import ecb

        return ecb.reference_rates(last_n=last_n)

    def yahoo_intraday(self, symbol: str) -> list[dict]:
        from ..providers import yahoo_public as y

        return y.chart(symbol, range_="5d", interval="15m", events=False).get("bars") or []

    def yahoo_spark(self, symbols: list[str]) -> dict[str, dict]:
        from ..providers import yahoo_public as y

        return y.spark(symbols, range_="1d", interval="5m")

    def quotes(self, db: Session, provider: str, insts: list[Instrument]) -> dict[int, dict]:
        from .ingest import _fetch_quotes

        return _fetch_quotes(db, provider, insts)


# ============================================================== Hilfen: Kerzen, Handelstage
def _daily_bars(db: Session, iid: int, start: datetime | None = None, complete_only: bool = True) -> list[Bar]:
    q = select(Bar).where(Bar.instrument_id == iid, Bar.interval == "1d")
    if complete_only:
        q = q.where(Bar.complete.is_(True))
    if start is not None:
        q = q.where(Bar.ts >= start)
    return list(db.scalars(q.order_by(Bar.ts)))


def _bar_on(db: Session, iid: int, d: date) -> Bar | None:
    return db.scalar(select(Bar).where(Bar.instrument_id == iid, Bar.interval == "1d", Bar.complete.is_(True),
                                       Bar.ts == datetime(d.year, d.month, d.day)))


def _bar_before(db: Session, iid: int, d: date) -> Bar | None:
    return db.scalar(select(Bar).where(Bar.instrument_id == iid, Bar.interval == "1d", Bar.complete.is_(True),
                                       Bar.ts < datetime(d.year, d.month, d.day)).order_by(Bar.ts.desc()).limit(1))


def _previous_session(mic: str | None, d: date) -> date | None:
    """Letzter Handelstag ≤ d laut Kalender (ohne Kalender: d)."""
    sess = expected_sessions(mic, d - timedelta(days=10), d)
    if not sess and (mic or "").upper() not in ("CRYPTO", "FX"):
        return d
    return sess[-1] if sess else None


def quote_session_date(db: Session, inst: Instrument, et: datetime) -> date | None:
    """Handelstag, zu dem ein Kurs gehört (Börsenzeitzone; Devisen: Tag endet 22:00 UTC)."""
    mic = store.calendar_mic(inst)
    if inst.asset_class == "crypto":
        return et.date()
    if inst.asset_class == "fx" or (mic or "").upper() == "FX":
        d = (et + timedelta(hours=24 - FX_DAY_CUT_UTC)).date()
    else:
        d = session_date(et, store.venue_tz(db, inst))
    return _previous_session(mic, d)


def last_completed_session(mic: str | None, now: datetime, grace: timedelta = timedelta(hours=3)) -> date | None:
    """Letzter Handelstag, dessen Schluss (plus Karenz für Anbieter-Nachlieferung) vor `now` liegt."""
    sess = expected_sessions(mic, now.date() - timedelta(days=12), now.date())
    for d in reversed(sess):
        close = session_close_utc(mic, d)
        if close is not None and close + grace <= now:
            return d
    return None


# ============================================================== interne Konsistenz
def check_change(inst: Instrument, q: Quote) -> Finding | None:
    """Veränderung und Veränderung % aus Kurs und Referenzschluss neu berechnen."""
    if q.price is None or q.reference_close in (None, 0) or (q.change_pct is None and q.change is None):
        return None
    exp_pct = (q.price / q.reference_close - 1.0) * 100.0
    exp_abs = q.price - q.reference_close
    d_pct = (q.change_pct - exp_pct) if q.change_pct is not None else None
    d_abs = (q.change - exp_abs) if q.change is not None else None
    sev = grade(d_pct, ABS_THRESHOLDS["veraenderung_pp"])
    # absolute Veränderung: Rundungstoleranz relativ zum Referenzschluss
    if d_abs is not None and abs(d_abs) > 1e-4 * abs(q.reference_close) + 1e-9:
        sev = worst(sev, "warnung" if abs(d_abs) <= 1e-3 * abs(q.reference_close) else "fehler")
    return Finding(
        "veraenderung", sev,
        f"Veränderung {_fmt(q.change_pct, 5)} % gespeichert, neu berechnet {_fmt(exp_pct, 5)} % "
        f"(Kurs {_fmt(q.price)} / Referenz {_fmt(q.reference_close)})",
        source_a=f"gespeichert ({q.provider})", value_a=q.change_pct, source_b="neu berechnet", value_b=exp_pct,
        diff_abs=d_pct, tolerance=ABS_THRESHOLDS["veraenderung_pp"][0], as_of=q.event_time,
        details={"change": q.change, "change_neu": exp_abs, "diff_change": d_abs})


def check_close(db: Session, inst: Instrument, q: Quote, now: datetime, sd: date | None) -> Finding | str:
    """Geschlossener Markt: letzter Kurs = Schluss der Tageskerze desselben Handelstags."""
    thr = threshold("kurs_schluss", inst.asset_class)
    if thr is None:
        return "Anlageklasse ohne Börsenschluss"
    if q.price is None or q.event_time is None or sd is None:
        return "kein Kurs"
    if market_state(store.calendar_mic(inst), now).is_open:
        return "Markt geöffnet"
    bar = _bar_on(db, inst.id, sd)
    if bar is None:
        return "keine Tageskerze zum Handelstag des Kurses"
    r = rel(q.price, bar.close)
    sev = grade(r, thr)
    return Finding("kurs_schluss", sev,
                   f"Letzter Kurs {_fmt(q.price)} vs. Tagesschluss {_fmt(bar.close)} am {sd:%d.%m.%Y} ({_pct(r)})",
                   source_a=f"Kurs ({q.provider})", value_a=q.price, source_b=f"Tageskerze ({bar.provider})",
                   value_b=bar.close, diff_abs=q.price - bar.close, diff_rel=r, tolerance=thr[0],
                   as_of=datetime(sd.year, sd.month, sd.day))


def check_reference(db: Session, inst: Instrument, q: Quote, sd: date | None) -> Finding | str:
    """Referenzschluss (Basis der Tagesveränderung) = Schluss des vorherigen Handelstags."""
    thr = threshold("referenzschluss", inst.asset_class)
    if thr is None:
        return "Referenz ist der Kurs vor 24 h (kein Börsenschluss)"
    if q.reference_close is None or sd is None:
        return "kein Referenzschluss"
    prev = _bar_before(db, inst.id, sd)
    if prev is None:
        return "keine Vortageskerze"
    r = rel(q.reference_close, prev.close)
    sev = grade(r, thr)
    note = ""
    details: dict[str, Any] = {"handelstag_kurs": sd.isoformat()}
    if sev != "ok":
        # Ex-Tag einer Dividende: manche Anbieter (Yahoo) bereinigen den Vortagesschluss um die Dividende
        div = db.scalar(select(CorporateAction).where(CorporateAction.instrument_id == inst.id,
                                                      CorporateAction.kind == "dividend", CorporateAction.ex_date == sd))
        if div is not None and div.value:
            r_adj = rel(q.reference_close, prev.close - div.value)
            if grade(r_adj, thr) == "ok":
                sev, note = "hinweis", (f" – Anbieter-Referenz um die Dividende {div.value:g} bereinigt (Ex-Tag "
                                        f"{sd:%d.%m.%Y}); Veränderung zeigt damit die Gesamtrendite")
                details["dividende"] = div.value
    return Finding("referenzschluss", sev,
                   f"Referenzschluss {_fmt(q.reference_close)} vs. Schluss {prev.ts:%d.%m.%Y} {_fmt(prev.close)} "
                   f"({_pct(r)}){note}",
                   source_a=f"Referenz ({q.provider})", value_a=q.reference_close,
                   source_b=f"Vortageskerze ({prev.provider})", value_b=prev.close,
                   diff_abs=q.reference_close - prev.close, diff_rel=r, tolerance=thr[0], as_of=prev.ts,
                   details=details)


def detect_roll(close: Finding | str, ref: Finding | str) -> bool:
    """Futures-Kontraktwechsel beim Anbieter: Kurs UND Referenz weichen von den Tageskerzen im gleichen Verhältnis ab
    (Kurs/Referenz aus dem neuen Kontrakt, Kerzen noch aus dem alten)."""
    if isinstance(close, str) or isinstance(ref, str) or close.diff_rel is None or ref.diff_rel is None:
        return False
    if close.severity == "ok" or ref.severity == "ok":
        return False
    return abs((1.0 + close.diff_rel) / (1.0 + ref.diff_rel) - 1.0) < 0.005


def check_currency_unit(db: Session, inst: Instrument, q: Quote | None, bars: list[Bar]) -> Finding:
    probs: list[str] = []
    sev = "ok"
    if (inst.currency or "") in MINOR_UNITS:
        probs.append(f"Instrument in Untereinheit {inst.currency} geführt (erwartet Hauptwährung)")
        sev = "fehler"
    if q is not None and q.currency and inst.currency and inst.asset_class in ("stock", "etf", "fund") \
            and q.currency.upper() != inst.currency.upper():
        probs.append(f"Kurswährung {q.currency} ≠ Instrumentwährung {inst.currency}")
        sev = "fehler"
    last = bars[-1] if bars else None
    ratio = None
    if q is not None and q.price and last is not None and last.close:
        ratio = q.price / last.close
        if not (0.5 <= ratio <= 2.0):
            probs.append(f"Kurs {_fmt(q.price)} / Tagesschluss {_fmt(last.close)} = {ratio:.4g} – Einheit prüfen "
                         "(z. B. Pence statt Pfund)")
            sev = "fehler"
    closes = [b.close for b in bars[-30:] if b.close]
    if len(closes) >= 2 and min(closes) > 0 and max(closes) / min(closes) > 20:
        probs.append(f"Einheitensprung in den Tageskerzen (max/min = {max(closes) / min(closes):.1f})")
        sev = "fehler"
    return Finding("waehrung_einheit", sev, "; ".join(probs) or
                   f"Währung {q.currency if q else inst.currency} passt, Größenordnung plausibel",
                   source_a="Kurs", value_a=q.price if q else None, source_b="Tagesschluss",
                   value_b=last.close if last else None, diff_rel=(ratio - 1.0) if ratio else None)


def _shares(db: Session, iid: int, now: datetime) -> Fundamental | None:
    f = db.scalar(select(Fundamental).where(Fundamental.instrument_id == iid, Fundamental.metric == "shares_outstanding")
                  .order_by(Fundamental.period_end.desc(), Fundamental.revision.desc()).limit(1))
    if f is None or not f.value or f.period_end is None or (now.date() - f.period_end).days > 400:
        return None
    return f


def check_market_cap(db: Session, inst: Instrument, q: Quote, now: datetime) -> Finding | str:
    if inst.asset_class != "stock":
        return "keine Aktie"
    if q.market_cap is None or q.price is None:
        return "keine Marktkapitalisierung"
    if (q.currency or "").upper() != (inst.currency or "").upper():
        return "Kurswährung ≠ Instrumentwährung"
    f = _shares(db, inst.id, now)
    if f is None:
        return "keine aktuelle Aktienanzahl (Fundamentaldaten)"
    expected = q.price * f.value
    provider_cap = "market_cap_anbieter" in (q.quality_flags or [])
    thr = REL_THRESHOLDS["marktkapitalisierung_anbieter" if provider_cap else "marktkapitalisierung"]
    r = rel(q.market_cap, expected)
    return Finding("marktkapitalisierung", grade(r, thr),
                   f"Marktkapitalisierung {_fmt(q.market_cap)} vs. Kurs × Aktien {_fmt(expected)} ({_pct(r)})"
                   + (" – Wert vom Anbieter" if provider_cap else ""),
                   source_a="Anbieter" if provider_cap else "berechnet (gespeichert)", value_a=q.market_cap,
                   source_b=f"Kurs × Aktien ({f.provider}, {f.period_end})", value_b=expected, diff_rel=r,
                   tolerance=thr[0], as_of=q.event_time, details={"aktien": f.value})


def check_ratios(db: Session, inst: Instrument) -> list[Finding] | str:
    """KGV, KBV und Dividendenrendite unabhängig aus Rohwerten neu berechnen und mit der Analyse vergleichen."""
    if inst.asset_class != "stock":
        return "keine Aktie"
    from ..analytics.fundamental import service
    from ..analytics.fundamental.data import load

    fd = load(db, inst.id)
    if not (fd.annual or fd.quarterly or fd.ttm):
        return "keine Fundamentaldaten"
    ctx = service._price_context(db, inst, fd)
    ratios = service.compute_ratios(fd, ctx, service.classify(inst))["ratios"]
    price, fx = ctx.get("price"), ctx.get("fx")
    if price is None or fx is None:
        return "kein Kurs oder Devisenkurs"
    eps = fd.value("eps_diluted") or fd.value("eps_basic")
    eq, dps = fd.value("total_equity"), fd.value("dividends_per_share")
    shares = fd.value("shares_diluted") or fd.value("shares_outstanding")
    mcap = ctx.get("market_cap_quote") or (price * shares if shares else None)
    expected = {
        "pe": price / (eps * fx) if eps and eps > 0 else None,
        "pb": mcap / (eq * fx) if mcap and eq and eq > 0 else None,
        "dividend_yield": dps * fx / price * 100.0 if dps is not None and price else None,
    }
    labels = {"pe": "KGV", "pb": "KBV", "dividend_yield": "Dividendenrendite"}
    out: list[Finding] = []
    thr = REL_THRESHOLDS["kennzahlen"]
    for key, exp in expected.items():
        got = (ratios.get(key) or {}).get("value")
        src = (ratios.get(key) or {}).get("source") or ""
        if exp is None or got is None or src.startswith("laut Anbieter"):
            continue
        r = rel(got, exp)
        out.append(Finding("kennzahlen", grade(r, thr),
                           f"{labels[key]} {_fmt(got, 5)} (Analyse) vs. {_fmt(exp, 5)} (neu aus Rohwerten, {_pct(r)})",
                           source_a="Analyse", value_a=got, source_b="Rohwerte neu berechnet", value_b=exp,
                           diff_rel=r, tolerance=thr[0], details={"kennzahl": key, "fx": fx}))
    return out or "keine vergleichbaren Kennzahlen (Rohwerte fehlen)"


def check_adjustment(db: Session, inst: Instrument, bars: list[Bar]) -> list[Finding] | str:
    """Splits: Kurssprung am Ex-Tag ≈ 1/Faktor → Reihe nicht bereinigt. Dividenden: Sprung im Faktor adj/close am
    Ex-Tag = 1 − Dividende/Vortagesschluss (neu berechnet). Letzte Kerze: adj_close = close."""
    if inst.asset_class not in ("stock", "etf", "fund") or len(bars) < 2:
        return "keine Aktie/kein ETF oder zu wenige Kerzen"
    acts = list(db.scalars(select(CorporateAction).where(
        CorporateAction.instrument_id == inst.id, CorporateAction.kind.in_(("split", "dividend")),
        CorporateAction.ex_date >= bars[0].ts.date() + timedelta(days=1),
        CorporateAction.ex_date <= bars[-1].ts.date()).order_by(CorporateAction.ex_date)))
    dates = [b.ts.date() for b in bars]
    import bisect

    out: list[Finding] = []
    for a in acts:
        j = bisect.bisect_left(dates, a.ex_date)  # erste Kerze am/nach dem Ex-Tag
        if j <= 0 or j >= len(bars):
            continue
        b0, b1 = bars[j - 1], bars[j]
        between = [x for x in acts if x is not a and b0.ts.date() < x.ex_date <= b1.ts.date()]
        if a.kind == "split" and a.value and abs(a.value - 1.0) > 0.2:
            r = b1.close / b0.close if b0.close else None
            if r is not None and abs(r * a.value - 1.0) < 0.2:
                flagged = "split_bereinigt" in (b0.quality_flags or [])
                out.append(Finding("bereinigung", "fehler" if flagged else "warnung",
                                   f"Split {a.value:g}:1 am {a.ex_date:%d.%m.%Y} nicht in den Schlusskursen bereinigt "
                                   f"(Sprung {r:.4f})", source_a="Schluss Vortag", value_a=b0.close,
                                   source_b="Schluss Ex-Tag", value_b=b1.close, as_of=b1.ts,
                                   details={"faktor": a.value, "als_bereinigt_markiert": flagged}))
            else:
                out.append(Finding("bereinigung", "ok", f"Split {a.value:g}:1 am {a.ex_date:%d.%m.%Y} bereinigt",
                                   as_of=b1.ts))
        elif a.kind == "dividend" and a.value and not between:
            if b0.adj_close is None or b1.adj_close is None or not b0.close or not b1.close:
                continue
            measured = (b0.adj_close / b0.close) / (b1.adj_close / b1.close)
            expected = 1.0 - a.value / b0.close
            r = rel(measured, expected)
            thr = REL_THRESHOLDS["dividende"]
            out.append(Finding("bereinigung", grade(r, thr),
                               f"Dividende {a.value:g} {a.currency or ''} am {a.ex_date:%d.%m.%Y}: Bereinigungsfaktor "
                               f"{measured:.6f} vs. neu berechnet {expected:.6f} ({_pct(r)})",
                               source_a="adj_close/close", value_a=measured, source_b="1 − Dividende/Vortagesschluss",
                               value_b=expected, diff_rel=r, tolerance=thr[0], as_of=b1.ts,
                               details={"dividende": a.value, "vortagesschluss": b0.close}))
    last = bars[-1]
    if last.adj_close is not None and last.close and abs(last.adj_close / last.close - 1.0) > 1e-6:
        out.append(Finding("bereinigung", "warnung",
                           f"Letzte Kerze {last.ts:%d.%m.%Y}: adj_close {_fmt(last.adj_close)} ≠ close {_fmt(last.close)}"
                           " ohne spätere Kapitalmaßnahme", source_a="adj_close", value_a=last.adj_close,
                           source_b="close", value_b=last.close, diff_rel=rel(last.adj_close, last.close),
                           as_of=last.ts))
    return out or "keine Kapitalmaßnahmen im Zeitraum"


def check_bars(db: Session, inst: Instrument, now: datetime, days: int = 60) -> Finding | str:
    """Lücken (erwartete Handelstage ohne Kerze), Doppel je Tag, Kerzen an Nicht-Handelstagen, letzter Handelstag."""
    mic = store.calendar_mic(inst)
    start = datetime.combine(now.date() - timedelta(days=days), datetime.min.time())
    rows = _daily_bars(db, inst.id, start, complete_only=False)
    if len(rows) < 2:
        return "zu wenige Tageskerzen"
    per_day: dict[date, int] = defaultdict(int)
    for b in rows:
        per_day[b.ts.date()] += 1
    have = sorted(per_day)
    exp = expected_sessions(mic, have[0], max(have[-1], now.date()))
    if not exp:
        return "kein Handelskalender"
    exp_set = set(exp)
    last_done = last_completed_session(mic, now)
    gaps = [d for d in exp if have[0] <= d <= have[-1] and d not in per_day]
    doubles = [d for d, n in per_day.items() if n > 1]
    open_day = market_state(mic, now).session_date
    off_days = [d for d in have if d not in exp_set and d.isoformat() != open_day]
    missing_last = last_done is not None and last_done >= have[0] and last_done not in per_day
    sev = "ok"
    parts = []
    if gaps:
        sev = worst(sev, "warnung" if len(gaps) >= 3 else "hinweis")
        parts.append(f"{len(gaps)} Lücke(n): {', '.join(d.strftime('%d.%m.') for d in gaps[:8])}")
    if doubles:
        sev = "fehler"
        parts.append(f"Doppelte Tageskerzen: {', '.join(d.isoformat() for d in doubles[:5])}")
    if off_days:
        sev = worst(sev, "warnung")
        parts.append(f"Kerzen an Nicht-Handelstagen: {', '.join(d.strftime('%a %d.%m.') for d in off_days[:5])}")
    if missing_last:
        sev = worst(sev, "warnung")
        parts.append(f"Tageskerze des letzten Handelstags {last_done:%d.%m.%Y} fehlt")
    return Finding("kerzen", sev, "; ".join(parts) or f"{len(have)} Tageskerzen ({days} Tage) vollständig",
                   as_of=datetime.combine(have[-1], datetime.min.time()),
                   details={"luecken": [d.isoformat() for d in gaps], "doppelt": [d.isoformat() for d in doubles],
                            "nicht_handelstage": [d.isoformat() for d in off_days],
                            "letzter_handelstag": last_done.isoformat() if last_done else None})


def check_time(db: Session, inst: Instrument, q: Quote, now: datetime, sd: date | None) -> Finding:
    sev, parts = "ok", []
    et = q.event_time
    if et is not None and et > now + timedelta(minutes=5):
        sev = "fehler"
        parts.append(f"Kurszeit {et:%d.%m. %H:%M} UTC liegt in der Zukunft")
    if et is not None and q.received_at is not None and q.received_at < et - timedelta(minutes=5):
        sev = "fehler"
        parts.append("Empfangszeit vor Kurszeit (Zeitzone/Uhr)")
    mic = store.calendar_mic(inst)
    if et is not None and inst.asset_class not in ("crypto",):
        raw_day = ((et + timedelta(hours=24 - FX_DAY_CUT_UTC)).date() if (mic or "").upper() == "FX"
                   else session_date(et, store.venue_tz(db, inst)))
        if sd is not None and raw_day != sd:
            sev = worst(sev, "hinweis")
            parts.append(f"Kurszeit {et:%a %d.%m. %H:%M} UTC außerhalb eines Handelstags (zugeordnet: {sd:%d.%m.})")
        ms = market_state(mic, now)
        if (not ms.is_open and ms.last_close_utc and inst.asset_class in ("stock", "etf", "fund", "index")
                and et > ms.last_close_utc + timedelta(hours=4)):
            sev = worst(sev, "hinweis")
            parts.append(f"Kurszeit {et:%H:%M} UTC deutlich nach Handelsschluss {ms.last_close_utc:%H:%M} UTC")
    return Finding("zeit", sev, "; ".join(parts) or "Zeitstempel plausibel", as_of=et,
                   details={"handelstag": sd.isoformat() if sd else None})


def internal_checks(db: Session, inst: Instrument, now: datetime, tally: Tally) -> list[Finding]:
    """Alle internen Prüfungen eines Instruments; OK-Ergebnisse werden nur gezählt."""
    out: list[Finding] = []
    q = db.get(Quote, inst.id)
    bars = _daily_bars(db, inst.id, datetime.combine(now.date() - timedelta(days=5 * 366), datetime.min.time()))
    sd = quote_session_date(db, inst, q.event_time) if q is not None and q.event_time else None

    def take(check: str, res: Finding | list[Finding] | str | None) -> None:
        if res is None:
            tally.skip(check, "keine Daten")
            return
        if isinstance(res, str):
            tally.skip(check, res)
            return
        for f in (res if isinstance(res, list) else [res]):
            f.instrument_id, f.ticker = inst.id, inst.ticker
            tally.add(check, f.severity)
            if f.severity != "ok":
                out.append(f)

    if q is None or q.price is None:
        for c in ("kurs_schluss", "veraenderung", "referenzschluss", "marktkapitalisierung", "zeit"):
            tally.skip(c, "kein Kurs")
    else:
        take("veraenderung", check_change(inst, q))
        c_close, c_ref = check_close(db, inst, q, now, sd), check_reference(db, inst, q, sd)
        if inst.asset_class == "commodity" and detect_roll(c_close, c_ref):
            for f in (c_close, c_ref):
                f.severity = "hinweis"  # type: ignore[union-attr]
                f.message += " – Kontraktwechsel (Rollover) beim Anbieter: Kurs aus dem neuen, Tageskerzen aus dem " \
                             "alten Front-Monat"  # type: ignore[union-attr]
                f.details = {**(f.details or {}), "rollover": True}  # type: ignore[union-attr]
        take("kurs_schluss", c_close)
        take("referenzschluss", c_ref)
        take("marktkapitalisierung", check_market_cap(db, inst, q, now))
        take("zeit", check_time(db, inst, q, now, sd))
    take("waehrung_einheit", check_currency_unit(db, inst, q, bars) if (q is not None or bars) else "keine Daten")
    take("kennzahlen", check_ratios(db, inst))
    take("bereinigung", check_adjustment(db, inst, bars))
    take("kerzen", check_bars(db, inst, now))
    return out


# ============================================================== Quellen-Kreuzvergleich
def _compare_daily(db: Session, inst: Instrument, ext: list[tuple[date, float]], *, check: str, source_b: str,
                   absolute: bool = False, n: int = 5) -> Finding | str:
    """Tagesschluss (eigene Kerze) vs. externe Tagesreihe für die letzten n gemeinsamen Tage."""
    if not ext:
        return "Vergleichsquelle ohne Werte"
    own = {b.ts.date(): b for b in _daily_bars(db, inst.id, datetime.combine(ext[0][0], datetime.min.time()))}
    common = [(d, v) for d, v in ext if d in own][-n:]
    if not common:
        return "keine gemeinsamen Handelstage"
    thr = ABS_THRESHOLDS["rendite_pp"] if absolute else threshold("quelle", inst.asset_class)
    rows, sev = [], "ok"
    for d, v in common:
        a = own[d].close
        diff = (a - v) if absolute else rel(a, v)
        s = grade(diff, thr)
        sev = worst(sev, s)
        rows.append({"datum": d.isoformat(), "a": a, "b": v, "diff": diff, "bewertung": s})
    worst_row = max(rows, key=lambda r: abs(r["diff"] or 0.0))
    last = rows[-1]
    unit = "Prozentpunkte" if absolute else ""
    msg = (f"{len(rows)} Handelstage verglichen, größte Abweichung "
           + (f"{worst_row['diff']:+.3f} {unit}" if absolute else _pct(worst_row["diff"]))
           + f" am {date.fromisoformat(worst_row['datum']):%d.%m.%Y}")
    b0 = own[date.fromisoformat(last["datum"])]
    return Finding(check, sev, msg, instrument_id=inst.id, ticker=inst.ticker,
                   source_a=f"Tagesschluss {b0.provider or ''}".strip(), value_a=last["a"], source_b=source_b,
                   value_b=last["b"], diff_abs=last["a"] - last["b"], diff_rel=None if absolute else last["diff"],
                   tolerance=thr[0] if thr else None, as_of=datetime.combine(date.fromisoformat(last["datum"]),
                                                                              datetime.min.time()),
                   details={"vergleiche": rows, "schwellen": list(thr) if thr else None})


def check_fred(db: Session, insts: list[Instrument], sources: Sources, now: datetime, tally: Tally) -> list[Finding]:
    out: list[Finding] = []
    groups = (("quelle_index_fred", FRED_INDEX, False), ("quelle_rendite_fred", FRED_RATE, True),
              ("quelle_rohstoff_fred", FRED_COMMODITY, False))
    by_ticker = {i.ticker: i for i in insts}
    fred_ok = sources.available("fred")
    for check, mapping, absolute in groups:
        for ticker, sid in mapping.items():
            inst = by_ticker.get(ticker)
            if inst is None:
                continue
            if not fred_ok:
                tally.skip(check, "FRED nicht aktiv")
                continue
            try:
                ext = sources.fred(sid, now.date() - timedelta(days=21))
                tally.sources[check].add("fred")
            except Exception as exc:  # noqa: BLE001 – Quelle nicht erreichbar → übersprungen
                tally.skip(check, f"FRED {sid}: {str(exc)[:80]}")
                continue
            res = _compare_daily(db, inst, ext, check=check, source_b=f"FRED {sid}", absolute=absolute)
            if isinstance(res, str):
                tally.skip(check, res)
                continue
            if check == "quelle_rohstoff_fred":
                res.message += " (Future Front-Month vs. Spot: Basis erwartet)"
            tally.add(check, res.severity)
            out.append(res)
    return out


def _cross_from_ecb(pair: str, ecb: dict[str, list[dict]]) -> list[dict]:
    """EZB-Kurse (EURxxx) → Kurs für `pair`; Kreuzkurse XY = EURY / EURX (gleiches Fixing-Datum)."""
    base, quote = pair[:3], pair[3:]
    if base == "EUR":
        return list(ecb.get(pair) or [])
    if quote == "EUR":
        return [{**r, "value": 1.0 / r["value"]} for r in ecb.get(f"EUR{base}") or []]
    a = {r["ref_date"]: r for r in ecb.get(f"EUR{base}") or []}
    b = {r["ref_date"]: r for r in ecb.get(f"EUR{quote}") or []}
    return [{**b[d], "value": b[d]["value"] / a[d]["value"]} for d in sorted(set(a) & set(b))]


def _price_at(bars: list[dict], t: datetime, step: timedelta = timedelta(minutes=15)) -> tuple[float, datetime] | None:
    """Schluss der Intraday-Kerze, die den Zeitpunkt t enthält (Kerzenbeginn ≤ t−1 min < Beginn+Schritt)."""
    ref = t - timedelta(minutes=1)
    for b in bars:
        ts = b["ts"]
        if ts <= ref < ts + step and b.get("close") is not None:
            return b["close"], ts
    return None


def check_ecb(db: Session, insts: list[Instrument], sources: Sources, now: datetime, tally: Tally) -> list[Finding]:
    check = "quelle_devisen_ezb"
    fx = [i for i in insts if i.asset_class == "fx" and len(i.ticker) == 6]
    if not fx:
        return []
    if not sources.available("ecb"):
        tally.skip(check, "EZB nicht aktiv")
        return []
    try:
        ecb = sources.ecb_rates(last_n=5)
        tally.sources[check].add("ecb")
    except Exception as exc:  # noqa: BLE001
        tally.skip(check, f"EZB: {str(exc)[:80]}")
        return []
    yahoo_ok = sources.available("yahoo_public")
    out: list[Finding] = []
    thr = threshold("quelle", "fx")
    for inst in fx:
        refs = _cross_from_ecb(inst.ticker, ecb)
        if not refs:
            tally.skip(check, "Paar nicht im EZB-Referenzkurs-Korb")
            continue
        # Intraday zum Fixing: eigene Kerzen (≤ 15 min) oder Kursanbieter-Abruf
        intraday = [{"ts": b.ts, "close": b.close} for b in db.scalars(
            select(Bar).where(Bar.instrument_id == inst.id, Bar.interval == "15m",
                              Bar.ts >= refs[0]["event_time"] - timedelta(hours=1)).order_by(Bar.ts))]
        src = "Kerzen 15 min (gespeichert)"
        if not intraday and yahoo_ok:
            sym = read.provider_symbol(db, inst.id, "yahoo_public") or f"{inst.ticker}=X"
            try:
                intraday = sources.yahoo_intraday(sym)
                src = f"yahoo_public {sym} 15 min"
                tally.sources[check].add("yahoo_public")
            except Exception as exc:  # noqa: BLE001
                tally.skip(check, f"Intraday {sym}: {str(exc)[:60]}")
                continue
        if not intraday:
            tally.skip(check, "keine Intraday-Kurse zum Fixing-Zeitpunkt")
            continue
        rows, sev = [], "ok"
        for r in refs[-3:]:
            got = _price_at(intraday, r["event_time"])
            if got is None:
                continue
            diff = rel(got[0], r["value"])
            s = grade(diff, thr)
            sev = worst(sev, s)
            rows.append({"datum": r["ref_date"].isoformat(), "fixing_utc": r["event_time"].isoformat(),
                         "a": got[0], "kerze": got[1].isoformat(), "b": r["value"], "diff": diff, "bewertung": s})
        if not rows:
            tally.skip(check, "Fixing außerhalb des Intraday-Zeitraums")
            continue
        last = rows[-1]
        w = max(rows, key=lambda x: abs(x["diff"]))
        f = Finding(check, sev, f"{len(rows)} Fixings verglichen, größte Abweichung {_pct(w['diff'])} am "
                                f"{date.fromisoformat(w['datum']):%d.%m.%Y}",
                    instrument_id=inst.id, ticker=inst.ticker, source_a=src, value_a=last["a"],
                    source_b="EZB-Referenzkurs" + ("" if inst.ticker.startswith("EUR") else " (Kreuzkurs)"),
                    value_b=last["b"], diff_abs=last["a"] - last["b"], diff_rel=last["diff"], tolerance=thr[0],
                    as_of=datetime.fromisoformat(last["fixing_utc"]), details={"vergleiche": rows})
        tally.add(check, f.severity)
        out.append(f)
    return out


def check_crypto(db: Session, insts: list[Instrument], sources: Sources, now: datetime, tally: Tally) -> list[Finding]:
    check = "quelle_krypto"
    cr = [i for i in insts if i.asset_class == "crypto"]
    quotes = {i.id: db.get(Quote, i.id) for i in cr}
    cr = [i for i in cr if quotes[i.id] is not None and quotes[i.id].price is not None
          and quotes[i.id].provider == "coingecko"]
    cr.sort(key=lambda i: (i.meta or {}).get("rank") or 999)
    cr = cr[: int(cfg().get("reconcile_crypto_n") or 10)]
    if not cr:
        return []
    if not sources.available("yahoo_public"):
        tally.skip(check, "keine zweite Krypto-Quelle aktiv (Yahoo aus)")
        return []
    syms = {i.id: read.provider_symbol(db, i.id, "yahoo_public") or i.ticker for i in cr}
    try:
        spark = sources.yahoo_spark(list(syms.values()))
        tally.sources[check].update({"coingecko", "yahoo_public"})
    except Exception as exc:  # noqa: BLE001
        tally.skip(check, f"Yahoo: {str(exc)[:80]}")
        return []
    out: list[Finding] = []
    thr = threshold("quelle", "crypto")
    max_dt = timedelta(minutes=REL_THRESHOLDS["zeitgleich_minuten"][0])
    for inst in cr:
        q, y = quotes[inst.id], spark.get(syms[inst.id])
        if not y or y.get("price") is None:
            tally.skip(check, "Symbol bei Yahoo ohne Kurs")
            continue
        if (y.get("currency") or "").upper() != (q.currency or "").upper():
            tally.skip(check, "Währung verschieden")
            continue
        yt = y.get("quote_time")
        # Zeitgleichheit: Yahoo-Intraday-Kurs möglichst nah an der CoinGecko-Kurszeit verwenden
        price_b, tb = y["price"], yt
        best = min(y.get("intraday") or [], key=lambda p: abs((p[0] - q.event_time).total_seconds()), default=None) \
            if q.event_time else None
        if best is not None and (tb is None or abs(best[0] - q.event_time) < abs(tb - q.event_time)):
            price_b, tb = best[1], best[0]
        if q.event_time is None or tb is None or abs(tb - q.event_time) > max_dt:
            tally.skip(check, "nicht zeitgleich (> 15 min)")
            continue
        r = rel(q.price, price_b)
        f = Finding(check, grade(r, thr), f"CoinGecko {_fmt(q.price)} vs. Yahoo {_fmt(price_b)} ({_pct(r)}, "
                                          f"Zeitabstand {abs(tb - q.event_time).total_seconds() / 60:.0f} min)",
                    instrument_id=inst.id, ticker=inst.ticker, source_a="coingecko", value_a=q.price,
                    source_b=f"yahoo_public {syms[inst.id]}", value_b=price_b, diff_abs=q.price - price_b,
                    diff_rel=r, tolerance=thr[0], as_of=q.event_time,
                    details={"zeit_a": q.event_time.isoformat(), "zeit_b": tb.isoformat()})
        tally.add(check, f.severity)
        out.append(f)
    return out


def check_providers(db: Session, insts: list[Instrument], sources: Sources, now: datetime,
                    tally: Tally) -> list[Finding]:
    """Aktien/ETFs/Indizes: zwei aktive Kursanbieter je Instrument → beide abrufen und vergleichen (Stichprobe)."""
    from .ingest import candidates

    check = "quelle_anbieter"
    pairs: dict[tuple[str, str], list[Instrument]] = defaultdict(list)
    for inst in insts:
        if inst.asset_class not in ("stock", "etf", "fund", "index"):
            continue
        c = candidates("quote", inst, registry.QUOTES)
        if len(c) >= 2:
            pairs[(c[0], c[1])].append(inst)
    if not pairs:
        active = sorted({p for i in insts for p in candidates("quote", i, registry.QUOTES)})
        tally.skip(check, "nur eine aktive Kursquelle" + (f" ({', '.join(active)})" if active else "")
                   + " – Kreuzvergleich ab zwei Schlüsseln")
        return []
    out: list[Finding] = []
    n = int(cfg().get("reconcile_provider_sample") or 20)
    max_dt = timedelta(minutes=REL_THRESHOLDS["zeitgleich_minuten"][0])
    for (pa, pb), group in pairs.items():
        sample = group[:n]
        try:
            qa, qb = sources.quotes(db, pa, sample), sources.quotes(db, pb, sample)
            tally.sources[check].update({pa, pb})
        except Exception as exc:  # noqa: BLE001
            tally.skip(check, f"{pa}/{pb}: {str(exc)[:80]}")
            continue
        for inst in sample:
            a, b = qa.get(inst.id), qb.get(inst.id)
            if not a or not b or a.get("price") is None or b.get("price") is None:
                tally.skip(check, "Kurs fehlt bei einer Quelle")
                continue
            ta, tb = a.get("event_time"), b.get("event_time")
            if ta is None or tb is None or abs(ta - tb) > max_dt:
                tally.skip(check, "nicht zeitgleich (> 15 min)")
                continue
            r = rel(a["price"], b["price"])
            thr = threshold("quelle", inst.asset_class)
            f = Finding(check, grade(r, thr), f"{pa} {_fmt(a['price'])} vs. {pb} {_fmt(b['price'])} ({_pct(r)})",
                        instrument_id=inst.id, ticker=inst.ticker, source_a=pa, value_a=a["price"], source_b=pb,
                        value_b=b["price"], diff_abs=a["price"] - b["price"], diff_rel=r,
                        tolerance=thr[0] if thr else None, as_of=ta)
            tally.add(check, f.severity)
            out.append(f)
    return out


# ============================================================== Lauf
_FN_CHECK = {"check_fred": "quelle_index_fred", "check_ecb": "quelle_devisen_ezb", "check_crypto": "quelle_krypto",
             "check_providers": "quelle_anbieter"}

def _instruments(db: Session, instrument_ids: list[int] | None) -> list[Instrument]:
    insts = [i for i in read.instruments(db) if not (i.meta or {}).get("demo")]
    if instrument_ids:
        want = set(instrument_ids)
        insts = [i for i in insts if i.id in want]
    return insts


def prune(db: Session, now: datetime, days: int = RETENTION_DAYS) -> int:
    old = [r for r in db.scalars(select(ReconcileRun.id).where(ReconcileRun.started_at < now - timedelta(days=days)))]
    if not old:
        return 0
    db.execute(delete(ReconcileFinding).where(ReconcileFinding.run_id.in_(old)))
    db.execute(delete(ReconcileRun).where(ReconcileRun.id.in_(old)))
    return len(old)


def run(db: Session, *, trigger: str = "manuell", now: datetime | None = None, sources: Sources | None = None,
        external: bool = True, instrument_ids: list[int] | None = None,
        heartbeat: Callable[[], None] | None = None, notify: bool = True) -> dict:
    """Führt den Abgleich aus, speichert Lauf + Befunde, benachrichtigt bei Abweichungen. Rückgabe: Zusammenfassung."""
    now = now or utcnow()
    sources = sources or Sources()
    tally = Tally()
    run_row = ReconcileRun(started_at=now, trigger=trigger, status="laeuft", summary={})
    db.add(run_row)
    db.flush()
    insts = _instruments(db, instrument_ids)
    findings: list[Finding] = []
    status = "ok"
    try:
        if external:
            for fn in (check_fred, check_ecb, check_crypto, check_providers):
                try:
                    findings += fn(db, insts, sources, now, tally)
                except Exception as exc:  # noqa: BLE001 – eine Prüfung darf den Lauf nicht abbrechen
                    log.warning("Abgleich %s fehlgeschlagen: %s", fn.__name__, exc)
                    tally.skip(_FN_CHECK.get(fn.__name__, "quelle_anbieter"), f"interner Fehler: {str(exc)[:80]}")
                if heartbeat:
                    heartbeat()
        for k, inst in enumerate(insts):
            try:
                findings += internal_checks(db, inst, now, tally)
            except Exception as exc:  # noqa: BLE001
                log.warning("Abgleich %s fehlgeschlagen: %s", inst.ticker, exc)
                findings.append(Finding("zeit", "fehler", f"Prüfung abgebrochen: {str(exc)[:200]}",
                                        instrument_id=inst.id, ticker=inst.ticker))
                tally.add("zeit", "fehler")
            if heartbeat and k % 25 == 0:
                heartbeat()
    except Exception as exc:  # noqa: BLE001
        status = "fehler"
        run_row.summary = {"fehler": str(exc)[:500]}
        log.exception("Datenabgleich abgebrochen")
    for f in findings:
        db.add(ReconcileFinding(run_id=run_row.id, **{k: v for k, v in asdict(f).items()}, created_at=now))
    totals = defaultdict(int)
    for c in tally.counts.values():
        for s, n in c.items():
            totals[s] += n
    run_row.checks = sum(totals[s] for s in SEVERITIES)
    run_row.ok, run_row.notices = totals["ok"], totals["hinweis"]
    run_row.warnings, run_row.errors, run_row.skipped = totals["warnung"], totals["fehler"], totals["uebersprungen"]
    if status != "fehler":
        status = "abweichungen" if (run_row.warnings or run_row.errors) else "ok"
    run_row.status = status
    run_row.finished_at = utcnow()
    run_row.summary = {
        **(run_row.summary or {}),
        "instrumente": len(insts),
        "pruefungen": {c: {**dict(tally.counts.get(c, {})), "uebersprungen_gruende": dict(tally.skip_reasons.get(c, {})),
                           "quellen": sorted(tally.sources.get(c, set()))} for c in CHECKS if c in tally.counts},
        "dauer_s": round((run_row.finished_at - now).total_seconds(), 2) if run_row.finished_at >= now else None,
    }
    pruned = prune(db, now)
    db.flush()
    if notify and (run_row.errors or run_row.warnings):
        _notify(db, run_row, findings)
    return {"run_id": run_row.id, "status": status, "instruments": len(insts), "checks": run_row.checks,
            "ok": run_row.ok, "hinweise": run_row.notices, "warnungen": run_row.warnings, "fehler": run_row.errors,
            "uebersprungen": run_row.skipped, "pruned_runs": pruned}


def _notify(db: Session, run_row: ReconcileRun, findings: list[Finding]) -> None:
    top = sorted((f for f in findings if f.severity in ("warnung", "fehler")),
                 key=lambda f: (-_RANK[f.severity], f.check))[:5]
    lines = [f"{f.ticker or '–'} · {CHECKS.get(f.check, f.check)}: {f.message}" for f in top]
    try:
        from ..alerts.notify import raise_alert

        with db.begin_nested():
            raise_alert(db, category="daten", kind="datenabgleich",
                        title=f"Datenabgleich: {run_row.errors} Fehler, {run_row.warnings} Warnungen",
                        message="Abweichungen beim Abgleich mit dem Markt (Admin › Datenabgleich).\n" + "\n".join(lines),
                        dedupe_key="data_reconcile", priority="hoch" if run_row.errors else "normal",
                        data={"run_id": run_row.id, "fehler": run_row.errors, "warnungen": run_row.warnings})
    except Exception as exc:  # noqa: BLE001 – Benachrichtigung optional
        log.debug("Abgleich-Alarm nicht möglich: %s", exc)


# ============================================================== Jobs
@job("data.reconcile", queue="io", schedule=Every(seconds=3600, setting="reconcile"), timeout=900, max_attempts=1,
     priority=8, cost_category="daten",
     description="Datenabgleich mit dem Markt: Quellen-Kreuzvergleich (FRED, EZB, CoinGecko/Yahoo) und Konsistenz")
def reconcile_job(ctx: JobContext, payload: dict) -> dict:
    if demo_mode():
        return {"skipped": "demo_mode"}
    return run(ctx.db, trigger=str((payload or {}).get("trigger") or "stuendlich"), heartbeat=ctx.heartbeat)


@job("data.reconcile_close", queue="io", schedule=Cron("40 17,22 * * 1-5", tz="Europe/Berlin"), timeout=900,
     max_attempts=2, priority=7, cost_category="daten",
     description="Datenabgleich nach Börsenschluss (17:40 Europa, 22:40 USA)")
def reconcile_close_job(ctx: JobContext, payload: dict) -> dict:
    if demo_mode():
        return {"skipped": "demo_mode"}
    return run(ctx.db, trigger="boersenschluss", heartbeat=ctx.heartbeat)


def latest(db: Session) -> ReconcileRun | None:
    return db.scalar(select(ReconcileRun).order_by(ReconcileRun.started_at.desc(), ReconcileRun.id.desc()).limit(1))


def as_dict(f: ReconcileFinding) -> dict[str, Any]:
    return {"id": f.id, "run_id": f.run_id, "check": f.check, "check_label": CHECKS.get(f.check, f.check),
            "external": f.check in EXTERNAL_CHECKS, "instrument_id": f.instrument_id, "ticker": f.ticker,
            "severity": f.severity, "source_a": f.source_a, "value_a": f.value_a, "source_b": f.source_b,
            "value_b": f.value_b, "diff_abs": f.diff_abs, "diff_rel": f.diff_rel, "tolerance": f.tolerance,
            "as_of": f.as_of, "message": f.message, "details": f.details or {}, "created_at": f.created_at}


def run_dict(r: ReconcileRun) -> dict[str, Any]:
    return {"id": r.id, "started_at": r.started_at, "finished_at": r.finished_at, "trigger": r.trigger,
            "status": r.status, "checks": r.checks, "ok": r.ok, "notices": r.notices, "warnings": r.warnings,
            "errors": r.errors, "skipped": r.skipped, "summary": r.summary or {}}
