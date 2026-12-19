"""Berichte (F-MACRO): Morgen, Mittag, Schluss (Abend), Woche, Monat, Quartalsausblick, Portfolio.

Grundsätze
* **Deterministisch:** Alle Abschnitte bestehen aus Zahlen der Datenbank (Kurse, Makroserien, Regime,
  Stimmungsradar, Termine, Ranglisten/Ideen, Prognosen, Alarme, Nachrichten). Fehlt etwas, steht dort
  „keine Daten“/„nicht verfügbar“ – nichts wird geschätzt oder erfunden.
* **Unveränderlich, keine Doppelberichte:** genau ein Bericht je (Art, Periode) über `idem_key`
  (z. B. ``schluss:2026-12-18``, ``woche:2026-W51``). Ein zweiter Aufruf liefert den vorhandenen Bericht.
  Änderungen an gespeicherten Berichten werden auf ORM-Ebene abgewiesen (`models_macro`).
* **Abendvergleich:** Das Morgenbriefing friert seine Ideen (Rangliste, Idee/Version, Einstiegs-, Ziel- und
  Stoppzonen, Referenzkurs) im Bericht ein. Der Schlussbericht vergleicht genau diese Liste mit dem
  Tagesschluss (Rohkurse, ohne Bereinigung, wie der Referenzkurs). Gibt es kein Morgenbriefing, wird die
  Liste aus der letzten Rangliste vor Handelsbeginn rekonstruiert (gekennzeichnet).
* **Quellen** werden immer vollständig gespeichert (`sources`), aber nur auf Nutzerwunsch angezeigt
  (CONTRACTS §10, prefs ``sources.show``). Nachrichtenabschnitte nutzen nur Beiträge ab
  ``credibility.min_score_for_signals``; Social/Video/Forum/Blog/Podcast werden als „Meinung“ markiert.
* **KI-Erzählung** optional (Budget/Verfügbarkeit über `mi.ai.llm`), nur auf Basis der deterministischen
  Abschnitte; Nachrichtentitel gehen ausschließlich als untrusted Daten hinein. Zahlen in der Erzählung,
  die nicht in den Abschnitten vorkommen, führen zum Verwerfen der Erzählung.
"""
from __future__ import annotations

import json
import logging
import re
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta, timezone
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..data import read as dread
from ..macro import catalog
from ..macro import events as ev_mod
from ..macro import read as mread
from ..macro import regime as regime_mod
from ..macro import sentiment as sentiment_mod
from ..macro.settings import cfg as macro_cfg
from ..models import (
    Alert,
    CorporateAction,
    Idea,
    IdeaVersion,
    Instrument,
    Portfolio,
    Prediction,
    Ranking,
    RankingEntry,
    utcnow,
)
from ..models_macro import Report
from ..util import clean, iso

log = logging.getLogger(__name__)

MODEL_VERSION = "bericht-1.0"
NARRATIVE_PROMPT_VERSION = "bericht-erzaehlung-1"

KINDS = {
    "morgen": "Morgenbriefing",
    "mittag": "Mittagsbericht",
    "schluss": "Schlussbericht",
    "woche": "Wochenbericht",
    "monat": "Monatsbericht",
    "quartal": "Quartalsausblick",
    "portfolio": "Portfoliobericht",
}
MACRO_KINDS = ["central_bank", "inflation", "labor", "macro"]
UP = {"up", "long", "outperform"}
NEUTRAL_BAND = 0.0025  # ±0,25 % gilt als unverändert
OPINION_TYPES_FALLBACK = {"video", "forum", "social", "podcast", "blog", "newsletter"}


def _rcfg() -> dict:
    return dict(macro_cfg().get("reports") or {})


def _tz() -> ZoneInfo:
    try:
        return ZoneInfo(str(macro_cfg().get("timezone") or "Europe/Berlin"))
    except Exception:  # noqa: BLE001
        return ZoneInfo("Europe/Berlin")


# =========================================================================== Perioden
@dataclass(frozen=True)
class Period:
    kind: str
    start: date
    end: date
    label: str

    @property
    def idem_key(self) -> str:
        return f"{self.kind}:{self.label}"


def _iso_week(d: date) -> tuple[date, date, str]:
    y, w, _ = d.isocalendar()
    start = d - timedelta(days=d.weekday())
    return start, start + timedelta(days=6), f"{y}-W{w:02d}"


def period_for(kind: str, day: date) -> Period:
    """Berichtsperiode zu einem lokalen Kalendertag.

    morgen/mittag/schluss: der Tag · woche: abgeschlossene Woche (Sa/So → laufende ISO-Woche, sonst Vorwoche)
    portfolio: wie woche, ab Freitag laufende Woche · monat: Vormonat · quartal: laufendes Quartal (Ausblick).
    """
    if kind in ("morgen", "mittag", "schluss"):
        return Period(kind, day, day, day.isoformat())
    if kind in ("woche", "portfolio"):
        threshold = 5 if kind == "woche" else 4
        ref = day if day.weekday() >= threshold else day - timedelta(days=7)
        s, e, lab = _iso_week(ref)
        return Period(kind, s, e, lab)
    if kind == "monat":
        first = day.replace(day=1)
        last_prev = first - timedelta(days=1)
        return Period(kind, last_prev.replace(day=1), last_prev, last_prev.strftime("%Y-%m"))
    if kind == "quartal":
        q = (day.month - 1) // 3
        s = date(day.year, 3 * q + 1, 1)
        e = (date(day.year + (1 if q == 3 else 0), 1 if q == 3 else 3 * q + 4, 1) - timedelta(days=1))
        return Period(kind, s, e, f"{day.year}-Q{q + 1}")
    raise ValueError(f"unbekannte Berichtsart {kind!r}")


def local_bounds(start: date, end: date, tz: ZoneInfo) -> tuple[datetime, datetime]:
    """Lokale Tagesgrenzen → naive UTC-Zeitpunkte [start 00:00, end 24:00)."""
    a = datetime.combine(start, time(0, 0), tzinfo=tz).astimezone(timezone.utc).replace(tzinfo=None)
    b = datetime.combine(end + timedelta(days=1), time(0, 0), tzinfo=tz).astimezone(timezone.utc).replace(tzinfo=None)
    return a, b


# =========================================================================== Kontext / Quellen
@dataclass
class Ctx:
    db: Session
    kind: str
    period: Period
    now: datetime
    tz: ZoneInfo
    sources: dict[str, dict] = field(default_factory=dict)
    data: dict = field(default_factory=dict)
    untrusted: list[dict] = field(default_factory=list)

    def src(self, sid: str, **info: Any) -> str:
        if sid not in self.sources:
            self.sources[sid] = clean({"id": sid, **{k: v for k, v in info.items() if v is not None}})
        return sid

    @property
    def tz_name(self) -> str:
        return str(self.tz.key)


def _section(key: str, title: str, *, status: str = "ok", text: str | None = None, facts: list | None = None,
             columns: list | None = None, rows: list | None = None, note: str | None = None,
             source_ids: list | None = None) -> dict:
    return clean({"key": key, "title": title, "status": status, "text": text, "facts": facts or [],
                  "columns": columns or [], "rows": rows or [], "note": note,
                  "source_ids": sorted(set(source_ids or []))})


def _fact(label: str, value: Any, unit: str | None = None, hint: str | None = None) -> dict:
    return {"label": label, "value": value, "unit": unit, "hint": hint}


def _col(key: str, label: str, fmt: str = "text") -> dict:
    return {"key": key, "label": label, "format": fmt}  # fmt: text|number|pct|date|datetime|badge


def fmt_pct(x: float | None, digits: int = 2) -> str:
    if x is None:
        return "k. A."
    s = f"{x * 100:+.{digits}f}".replace(".", ",").replace("-", "−")
    return f"{s} %"


def fmt_num(x: float | None, digits: int = 2) -> str:
    if x is None:
        return "k. A."
    return f"{x:,.{digits}f}".replace(",", "X").replace(".", ",").replace("X", ".")


# =========================================================================== Bausteine: Märkte
def _instruments_for(db: Session, tickers: list[str]) -> list[Instrument]:
    out, seen = [], set()
    for t in tickers:
        inst = dread.instrument(db, t)
        if inst is not None and inst.id not in seen:
            seen.add(inst.id)
            out.append(inst)
    return out


def _market_instruments(db: Session) -> list[Instrument]:
    c = macro_cfg()
    return _instruments_for(db, list(c.get("benchmarks") or []) + list(c.get("vix") or []) + list(c.get("gold") or []))


def _close_on_or_before(db: Session, iid: int, d: date, *, adjusted: bool = True) -> tuple[float, date] | None:
    end = datetime.combine(d, time(23, 59, 59))
    df = dread.bars(db, iid, "1d", end=end, adjusted=adjusted, limit=1)
    if df.empty or df["close"].isna().all():
        return None
    ts = df.index[-1]
    return float(df["close"].iloc[-1]), ts.date()


def _day_bar(db: Session, iid: int, d: date, *, adjusted: bool = False) -> dict | None:
    df = dread.bars(db, iid, "1d", start=datetime.combine(d, time(0, 0)), end=datetime.combine(d, time(23, 59, 59)),
                    adjusted=adjusted)
    if df.empty:
        return None
    r = df.iloc[-1]
    return {"date": df.index[-1].date(), "open": _f(r["open"]), "high": _f(r["high"]), "low": _f(r["low"]),
            "close": _f(r["close"])}


def _f(x) -> float | None:
    try:
        v = float(x)
    except (TypeError, ValueError):
        return None
    return None if v != v else v


def period_return(db: Session, iid: int, start: date, end: date) -> dict | None:
    """Rendite von Schluss vor Periodenbeginn bis letzter Schluss ≤ Periodenende (bereinigt)."""
    base = _close_on_or_before(db, iid, start - timedelta(days=1))
    last = _close_on_or_before(db, iid, end)
    if base is None or last is None or base[0] == 0 or last[1] < start:
        return None
    return {"start_close": base[0], "start_date": base[1], "end_close": last[0], "end_date": last[1],
            "return": last[0] / base[0] - 1}


def section_markets(ctx: Ctx, mode: str) -> dict:
    """mode: quotes (Tageswerte mit Aktualität) | period (Periodenrendite aus Tagesschlüssen)."""
    insts = _market_instruments(ctx.db)
    if not insts:
        return _section("maerkte", "Märkte", status="keine_daten",
                        text="Keine Leitindizes im Instrumentenstamm gefunden (Einstellung macro.benchmarks).")
    rows, sids = [], []
    if mode == "quotes":
        qs = dread.quotes(ctx.db, [i.id for i in insts])
        for inst in insts:
            q = qs.get(inst.id) or {}
            fr = q.get("freshness") or {}
            sid = ctx.src(f"kurs:{inst.id}", kind="daten", label=f"Kurs {inst.ticker}", provider=fr.get("provider"),
                          as_of=fr.get("event_time"), license=fr.get("license")) if fr.get("provider") else None
            if sid:
                sids.append(sid)
            rows.append({"ticker": inst.ticker, "name": inst.name, "price": q.get("price"),
                         "change_pct": None if q.get("change_pct") is None else q.get("change_pct") / 100.0,
                         "currency": q.get("currency"), "freshness": fr.get("label") or "keine Quelle",
                         "freshness_status": fr.get("status") or "keine_quelle", "as_of": fr.get("event_time")})
        cols = [_col("ticker", "Ticker"), _col("name", "Name"), _col("price", "Kurs", "number"),
                _col("change_pct", "Veränderung", "pct"), _col("freshness", "Aktualität", "badge"),
                _col("as_of", "Datenzeit", "datetime")]
        have = [r for r in rows if r["price"] is not None]
        text = " · ".join(f"{r['name'] or r['ticker']} {fmt_pct(r['change_pct'])}" for r in have
                          if r["change_pct"] is not None) or None
        note = "Kurse mit Aktualitätskennzeichnung; „live“ nur mit Quelle und Zeitstempel."
    else:
        p = ctx.period
        for inst in insts:
            pr = period_return(ctx.db, inst.id, p.start, p.end)
            if pr:
                sids.append(ctx.src(f"tagesschluss:{inst.id}", kind="daten", label=f"Tagesschlusskurse {inst.ticker}",
                                    as_of=pr["end_date"]))
            rows.append({"ticker": inst.ticker, "name": inst.name,
                         "start_close": pr and pr["start_close"], "end_close": pr and pr["end_close"],
                         "return": pr and pr["return"], "end_date": pr and pr["end_date"]})
        cols = [_col("ticker", "Ticker"), _col("name", "Name"), _col("start_close", "Schluss vor Periode", "number"),
                _col("end_close", "Letzter Schluss", "number"), _col("return", "Periodenrendite", "pct"),
                _col("end_date", "Stand", "date")]
        have = [r for r in rows if r["return"] is not None]
        text = " · ".join(f"{r['name'] or r['ticker']} {fmt_pct(r['return'])}" for r in have) or None
        note = "Bereinigte Tagesschlusskurse; Rendite vom letzten Schluss vor Periodenbeginn."
    status = "ok" if have else "keine_daten"
    ctx.data.setdefault("markets", rows)
    return _section("maerkte", "Märkte", status=status, text=text, columns=cols, rows=rows, note=note, source_ids=sids)


# =========================================================================== Bausteine: Regime/Stimmung/Makro
def section_regime(ctx: Ctx) -> dict:
    try:
        r = regime_mod.current(ctx.db)
    except Exception as exc:  # noqa: BLE001
        log.warning("Regime nicht berechenbar: %s", exc)
        return _section("regime", "Marktregime", status="fehler", text="Regime konnte nicht berechnet werden.")
    probs = r.get("probabilities") or {}
    if not probs:
        return _section("regime", "Marktregime", status="keine_daten", text=r.get("reason"), note=r.get("note"))
    labels = r.get("labels") or regime_mod.LABELS
    rows = [{"regime": labels.get(k, k), "probability": v, "art": "Marktregime"} for k, v in
            sorted(probs.items(), key=lambda kv: -kv[1])]
    rows += [{"regime": labels.get(k, k), "probability": v, "art": "Makro-Überlagerung"}
             for k, v in (r.get("overlays") or {}).items() if v is not None]
    drivers = [d.get("text") for d in (r.get("drivers") or [])[:5] if d.get("text")]
    prim = r.get("regime")
    p_prim = probs.get(prim) if prim in probs else (r.get("overlays") or {}).get(prim)
    ctx.data["regime"] = {"regime": prim, "label": r.get("label"), "probability": p_prim,
                          "uncertainty": r.get("uncertainty")}
    sid = ctx.src("modell:regime", kind="modell", label=f"Regelbasiertes Regimemodell ({r.get('model_version')})",
                  as_of=r.get("as_of"))
    return _section(
        "regime", "Marktregime", text=f"{r.get('label')} (Modellwahrscheinlichkeit {fmt_pct(p_prim, 0).lstrip('+')}),"
        f" Unsicherheit {r.get('uncertainty_label')}" + (f". Treiber: {'; '.join(drivers)}" if drivers else ""),
        facts=[_fact("Regime", r.get("label")), _fact("Wahrscheinlichkeit", p_prim, "anteil"),
               _fact("Unsicherheit", r.get("uncertainty"), "anteil", r.get("uncertainty_label")),
               _fact("Datenabdeckung", r.get("coverage"), "anteil")],
        columns=[_col("regime", "Regime"), _col("art", "Art"), _col("probability", "Wahrscheinlichkeit", "pct")],
        rows=rows, note=r.get("note"), source_ids=[sid])


def section_sentiment(ctx: Ctx) -> dict:
    try:
        s = sentiment_mod.current(ctx.db)
    except Exception as exc:  # noqa: BLE001
        log.warning("Stimmungsradar nicht berechenbar: %s", exc)
        return _section("stimmung", "Stimmungsradar", status="fehler", text="Stimmungsradar nicht berechenbar.")
    idx = s.get("index") or {}
    comps = idx.get("components") or {}
    rows = [{"component": k, "label": c.get("label") or k, "score": c.get("score"), "status": c.get("status"),
             "text": c.get("text")} for k, c in comps.items()]
    ra = s.get("risk_appetite") or {}
    ctx.data["sentiment"] = {"value": idx.get("value"), "label": idx.get("label_text")}
    sid = ctx.src("modell:stimmung", kind="modell", label=f"Eigenbau-Angst-Gier-Index ({idx.get('model_version')})",
                  as_of=s.get("as_of"))
    status = "ok" if idx.get("value") is not None else "keine_daten"
    text = (f"Eigenbau-Index {fmt_num(idx.get('value'), 0)} – {idx.get('label_text')}"
            if idx.get("value") is not None else "Index nicht bestimmbar (zu wenige Komponenten mit Daten).")
    if ra.get("status") == "ok" and ra.get("state_text"):
        text += f"; Risikoappetit: {ra['state_text']}"
    return _section("stimmung", "Stimmungsradar (Eigenbau)", status=status, text=text,
                    facts=[_fact("Index", idx.get("value"), "0–100", idx.get("label_text")),
                           _fact("Abdeckung", idx.get("coverage"), "anteil")],
                    columns=[_col("label", "Komponente"), _col("score", "Wert", "number"),
                             _col("status", "Status", "badge"), _col("text", "Erläuterung")],
                    rows=rows, note=idx.get("note"), source_ids=[sid])


def section_macro(ctx: Ctx) -> dict:
    rows, sids = [], []
    for sd in catalog.all_series():
        if "headline" not in (sd.tags or ()):
            continue
        try:
            sm = mread.summary(ctx.db, sd)
        except Exception as exc:  # noqa: BLE001
            log.warning("Makroserie %s: %s", sd.series_id, exc)
            continue
        latest = sm.get("latest") or {}
        if sm.get("status") == "ok":
            sids.append(ctx.src(f"makro:{sd.series_id}", kind="daten", label=sd.name, provider=sd.provider,
                                as_of=latest.get("first_seen") or latest.get("vintage")))
        rows.append({"series_id": sd.series_id, "name": sd.name, "region": sd.region,
                     "value": latest.get("value"), "unit": sd.display_unit or sd.unit,
                     "ref_date": latest.get("ref_date"), "released": latest.get("released_at") or latest.get("first_seen"),
                     "change": sm.get("change"), "revisions": sm.get("revisions"),
                     "status": sm.get("status")})
    have = [r for r in rows if r["value"] is not None]
    return _section("makro", "Konjunktur & Zinsen", status="ok" if have else "keine_daten",
                    text=None if have else "Noch keine Makrodaten geladen.",
                    columns=[_col("name", "Indikator"), _col("region", "Region"), _col("value", "Wert", "number"),
                             _col("unit", "Einheit"), _col("ref_date", "Bezugsperiode", "date"),
                             _col("released", "Veröffentlicht/erstmals gesehen", "date"),
                             _col("change", "Veränderung", "number"), _col("status", "Status", "badge")],
                    rows=rows, note="Bezugsperiode ≠ Veröffentlichung. Revisionen überschreiben keine früheren Stände.",
                    source_ids=sids)


def section_curves(ctx: Ctx) -> dict:
    rows = []
    for region, label in (("US", "USA"), ("EA", "Euroraum")):
        try:
            yc = mread.yield_curve(ctx.db, region)
        except Exception:  # noqa: BLE001
            yc = {}
        rows.append({"region": label, "spread_10y_2y": yc.get("spread_10y_2y"), "inverted": yc.get("inverted"),
                     "status": yc.get("status") or "keine_daten"})
    have = [r for r in rows if r["spread_10y_2y"] is not None]
    return _section("zinskurven", "Zinskurven", status="ok" if have else "keine_daten",
                    columns=[_col("region", "Region"), _col("spread_10y_2y", "Spread 10J–2J (Pp.)", "number"),
                             _col("inverted", "Invertiert", "badge"), _col("status", "Status", "badge")],
                    rows=rows, note="Eine Inversion ist ein historischer Rezessionsindikator, keine Prognose.")


# =========================================================================== Bausteine: Termine/Veröffentlichungen
def section_calendar(ctx: Ctx, start: date, end: date, title: str, *, kinds: list[str] | None = None,
                     min_relevance: int = 1) -> dict:
    limit = int(_rcfg().get("max_events") or 25)
    evs = ev_mod.query(ctx.db, start=start, end=end, kinds=kinds, min_relevance=min_relevance,
                       tz_name=ctx.tz_name, limit=500)
    evs.sort(key=lambda e: (-(e.get("relevance") or 0), e["local_date"], e["local_time"] or "99:99"))
    evs = sorted(evs[:limit], key=lambda e: (e["local_date"], e["local_time"] or "99:99"))
    rows, sids = [], []
    for e in evs:
        sid = ctx.src(f"termin:{e['id']}", kind="termin", label=e["title"], provider=e.get("provider"),
                      url=e.get("source_url"))
        sids.append(sid)
        rows.append({"date": e["local_date"], "time": e["local_time"] or "ohne Uhrzeit", "kind": e["kind_label"],
                     "title": e["title"], "ticker": (e.get("instrument") or {}).get("ticker"),
                     "consensus": e.get("consensus"), "previous": e.get("previous"), "actual": e.get("actual"),
                     "late": e.get("late"), "relevance": e.get("relevance")})
    return _section("termine", title, status="ok" if rows else "keine_daten",
                    text=None if rows else "Keine Termine im Zeitraum bekannt.",
                    columns=[_col("date", "Datum", "date"), _col("time", f"Zeit ({ctx.tz_name})"),
                             _col("kind", "Art"), _col("title", "Termin"), _col("ticker", "Ticker"),
                             _col("consensus", "Konsens", "number"), _col("previous", "Vorher", "number"),
                             _col("actual", "Ist", "number")],
                    rows=rows, note="Konsens/Ist/Vorwert nur, wenn die Quelle sie liefert. Zeiten in "
                                    f"{ctx.tz_name}.", source_ids=sids)


def section_releases(ctx: Ctx, start: date, end: date) -> dict:
    evs = [e for e in ev_mod.query(ctx.db, start=start, end=end, kinds=MACRO_KINDS + ["earnings"],
                                   tz_name=ctx.tz_name, limit=1000) if e.get("actual") is not None]
    rows, sids = [], []
    for e in evs[: int(_rcfg().get("max_events") or 25)]:
        sids.append(ctx.src(f"termin:{e['id']}", kind="termin", label=e["title"], provider=e.get("provider"),
                            url=e.get("source_url")))
        rows.append({"date": e["local_date"], "kind": e["kind_label"], "title": e["title"],
                     "ticker": (e.get("instrument") or {}).get("ticker"), "actual": e["actual"],
                     "consensus": e.get("consensus"), "previous": e.get("previous"), "surprise": e.get("surprise"),
                     "late": bool(e.get("late"))})
    late = sum(1 for r in rows if r["late"])
    return _section("veroeffentlichungen", "Veröffentlichte Daten & Zahlen", status="ok" if rows else "keine_daten",
                    text=None if rows else "Im Zeitraum keine Ist-Werte eingegangen.",
                    columns=[_col("date", "Datum", "date"), _col("kind", "Art"), _col("title", "Titel"),
                             _col("ticker", "Ticker"), _col("actual", "Ist", "number"),
                             _col("consensus", "Konsens", "number"), _col("previous", "Vorher", "number"),
                             _col("surprise", "Abweichung", "number"), _col("late", "Verspätet", "badge")],
                    rows=rows, note=f"{late} verspätet gemeldet." if late else None, source_ids=sids)


# =========================================================================== Bausteine: Morgenideen
def _direction(list_kind: str, data: dict) -> str:
    d = str((data or {}).get("direction") or "").lower()
    if d in {"down", "short", "underperform", "bearish", "faellt"} or list_kind == "verschlechterung":
        return "down"
    return "up"


def _ref_price(db: Session, inst: Instrument, day: date, tz: ZoneInfo, cutoff: datetime) -> dict:
    """Referenzkurs der Morgenliste: letzter Kurs vor dem Stichzeitpunkt, sonst Schluss des Vortags (roh)."""
    q = (dread.quotes(db, [inst.id]) or {}).get(inst.id) or {}
    fr = q.get("freshness") or {}
    ev_time = fr.get("event_time")
    if q.get("price") is not None and ev_time:
        t = datetime.fromisoformat(ev_time.rstrip("Z"))
        if t <= cutoff:
            return {"price": q["price"], "kind": "letzter_kurs", "time": ev_time, "provider": fr.get("provider")}
    prev = _close_on_or_before(db, inst.id, day - timedelta(days=1), adjusted=False)
    if prev:
        return {"price": prev[0], "kind": "schluss_vortag", "time": prev[1].isoformat(), "provider": None}
    return {"price": None, "kind": "keine_daten", "time": None, "provider": None}


def morning_ideas(db: Session, day: date, tz: ZoneInfo, cutoff: datetime) -> list[dict]:
    """Ideen/Ranglistenwerte, wie sie zum Stichzeitpunkt (cutoff, UTC) bekannt waren."""
    rc = _rcfg()
    lists = list(rc.get("idea_lists") or ["tag", "top10"])
    max_n = int(rc.get("max_ideas") or 10)
    out, seen = [], set()
    for lk in lists:
        rk = db.scalar(select(Ranking).where(Ranking.list_kind == lk, Ranking.as_of <= cutoff)
                       .order_by(Ranking.as_of.desc(), Ranking.id.desc()).limit(1))
        if rk is None:
            continue
        entries = list(db.scalars(select(RankingEntry).where(RankingEntry.ranking_id == rk.id)
                                  .order_by(RankingEntry.rank)))
        for e in entries:
            if len(out) >= max_n:
                break
            if e.instrument_id in seen:
                continue
            inst = db.get(Instrument, e.instrument_id)
            if inst is None:
                continue
            seen.add(e.instrument_id)
            idea_data, version = {}, None
            if e.idea_id:
                idea = db.get(Idea, e.idea_id)
                if idea is not None:
                    iv = db.scalar(select(IdeaVersion).where(IdeaVersion.idea_id == idea.id,
                                                             IdeaVersion.created_at <= cutoff)
                                   .order_by(IdeaVersion.version.desc()).limit(1))
                    if iv is not None:
                        idea_data, version = dict(iv.data or {}), iv.version
            ref = _ref_price(db, inst, day, tz, cutoff)
            out.append(clean({
                "instrument_id": inst.id, "ticker": inst.ticker, "name": inst.name, "list_kind": lk,
                "rank": e.rank, "ranking_id": rk.id, "ranking_as_of": rk.as_of, "idea_id": e.idea_id,
                "idea_version": version, "direction": _direction(lk, idea_data),
                "thesis": (idea_data.get("thesis") or "")[:280] or None,
                "entry_zone": idea_data.get("entry_zone"), "target_range": idea_data.get("target_range"),
                "stop_range": idea_data.get("stop_range"), "horizon": idea_data.get("horizon"),
                "ref_price": ref["price"], "ref_kind": ref["kind"], "ref_time": ref["time"],
            }))
    return out


def _zone(z: Any) -> tuple[float | None, float | None]:
    if not isinstance(z, dict):
        return None, None
    return _f(z.get("low")), _f(z.get("high"))


def _has_split(db: Session, iid: int, day: date) -> bool:
    return db.scalar(select(func.count()).select_from(CorporateAction).where(
        CorporateAction.instrument_id == iid, CorporateAction.kind == "split", CorporateAction.ex_date == day)) > 0


def compare_ideas(db: Session, ideas: list[dict], day: date, tz: ZoneInfo, *, mode: str = "schluss",
                  benchmark: Instrument | None = None) -> dict:
    """Vergleich der Morgenideen mit dem Ergebnis des Tages.

    mode "schluss": Tagesschluss (Tageskerze des Tages); fehlt sie, letzter Kurs, falls er vom Tag stammt.
    mode "zwischenstand": letzter Kurs (Mittag). Rohkurse wie der Referenzkurs; Split am Tag → nicht vergleichbar.
    """
    rows = []
    bench_ret = None
    if benchmark is not None:
        b_ref = _close_on_or_before(db, benchmark.id, day - timedelta(days=1), adjusted=False)
        b_end = _result_price(db, benchmark, day, tz, mode)
        if b_ref and b_end and b_end["price"] is not None and b_ref[0]:
            bench_ret = b_end["price"] / b_ref[0] - 1
    for it in ideas:
        row = {k: it.get(k) for k in ("instrument_id", "ticker", "name", "list_kind", "rank", "idea_id",
                                       "idea_version", "direction", "ref_price", "ref_kind")}
        iid = it.get("instrument_id")
        base = _f(it.get("ref_price"))
        if iid is None or base in (None, 0):
            rows.append(row | {"status": "keine_daten", "reason": "kein Referenzkurs"})
            continue
        if _has_split(db, iid, day):
            rows.append(row | {"status": "nicht_vergleichbar", "reason": "Split am Tag"})
            continue
        inst = db.get(Instrument, iid)
        res = _result_price(db, inst, day, tz, mode) if inst else None
        if not res or res["price"] is None:
            rows.append(row | {"status": "keine_daten", "reason": "kein Kurs des Tages"})
            continue
        r = res["price"] / base - 1
        up = it.get("direction", "up") in UP
        signed = r if up else -r
        outcome = "positiv" if signed > NEUTRAL_BAND else ("negativ" if signed < -NEUTRAL_BAND else "neutral")
        hi, lo = res.get("high"), res.get("low")
        e_lo, e_hi = _zone(it.get("entry_zone"))
        t_lo, t_hi = _zone(it.get("target_range"))
        s_lo, s_hi = _zone(it.get("stop_range"))
        entry_hit = (None if None in (hi, lo, e_lo, e_hi) else bool(lo <= e_hi and hi >= e_lo))
        if up:
            target_hit = None if hi is None or t_lo is None else bool(hi >= t_lo)
            stop_hit = None if lo is None or s_hi is None else bool(lo <= s_hi)
        else:
            target_hit = None if lo is None or t_hi is None else bool(lo <= t_hi)
            stop_hit = None if hi is None or s_lo is None else bool(hi >= s_lo)
        rows.append(row | {"status": "ausgewertet", "result_price": res["price"], "result_kind": res["kind"],
                           "return": r, "excess": None if bench_ret is None else r - bench_ret,
                           "outcome": outcome, "entry_zone_hit": entry_hit, "target_hit": target_hit,
                           "stop_hit": stop_hit, "day_high": hi, "day_low": lo})
    ev = [r for r in rows if r.get("status") == "ausgewertet"]
    n = len(ev)
    summary = {
        "ideas": len(rows), "evaluated": n,
        "positiv": sum(1 for r in ev if r["outcome"] == "positiv"),
        "negativ": sum(1 for r in ev if r["outcome"] == "negativ"),
        "neutral": sum(1 for r in ev if r["outcome"] == "neutral"),
        "avg_return": (sum(r["return"] if r["direction"] in UP else -r["return"] for r in ev) / n) if n else None,
        "avg_excess": (sum(r["excess"] for r in ev) / n) if n and all(r["excess"] is not None for r in ev) else None,
        "hit_rate": (sum(1 for r in ev if r["outcome"] == "positiv") / n) if n else None,
        "stops_hit": sum(1 for r in ev if r.get("stop_hit")),
        "targets_hit": sum(1 for r in ev if r.get("target_hit")),
        "benchmark": benchmark.ticker if benchmark else None, "benchmark_return": bench_ret, "mode": mode,
    }
    return clean({"rows": rows, "summary": summary})


def _result_price(db: Session, inst: Instrument, day: date, tz: ZoneInfo, mode: str) -> dict | None:
    if mode == "schluss":
        bar = _day_bar(db, inst.id, day, adjusted=False)
        if bar and bar["close"] is not None:
            return {"price": bar["close"], "high": bar["high"], "low": bar["low"], "kind": "tagesschluss"}
    q = (dread.quotes(db, [inst.id]) or {}).get(inst.id) or {}
    fr = q.get("freshness") or {}
    if q.get("price") is None or not fr.get("event_time"):
        return None
    t = datetime.fromisoformat(fr["event_time"].rstrip("Z")).replace(tzinfo=timezone.utc).astimezone(tz)
    if t.date() != day:
        return None
    return {"price": q["price"], "high": q.get("day_high"), "low": q.get("day_low"), "kind": "letzter_kurs"}


IDEA_COLUMNS = [_col("ticker", "Ticker"), _col("name", "Name"), _col("list_kind", "Liste"),
                _col("rank", "Rang", "number"), _col("ref_price", "Referenz morgens", "number")]


def section_ideas_morning(ctx: Ctx, ideas: list[dict]) -> dict:
    ctx.data["morning_ideas"] = ideas
    sids = [ctx.src(f"rangliste:{i['ranking_id']}", kind="modell", label=f"Rangliste {i['list_kind']}",
                    as_of=i.get("ranking_as_of")) for i in ideas]
    rows = [{**i, "entry": _zone_text(i.get("entry_zone")), "target": _zone_text(i.get("target_range")),
             "stop": _zone_text(i.get("stop_range"))} for i in ideas]
    return _section("ideen", "Ideen des Tages (Morgenliste)", status="ok" if ideas else "keine_daten",
                    text=None if ideas else "Keine Rangliste/Ideen vor dem Stichzeitpunkt vorhanden.",
                    columns=IDEA_COLUMNS + [_col("entry", "Einstiegszone"), _col("target", "Zielzone"),
                                            _col("stop", "Stoppzone"), _col("thesis", "These")],
                    rows=rows, note="Diese Liste wird eingefroren und abends mit dem Ergebnis verglichen. "
                                    "Keine Anlageberatung.", source_ids=sids)


def _zone_text(z: Any) -> str | None:
    lo, hi = _zone(z)
    if lo is None and hi is None:
        return None
    return f"{fmt_num(lo)}–{fmt_num(hi)}"


def _morning_list_for(ctx: Ctx, day: date) -> tuple[list[dict], str]:
    rep = ctx.db.scalar(select(Report).where(Report.idem_key == f"morgen:{day.isoformat()}"))
    if rep is not None and (rep.data or {}).get("morning_ideas") is not None:
        ctx.src(f"bericht:{rep.id}", kind="bericht", label=rep.title, as_of=rep.created_at)
        return list(rep.data["morning_ideas"]), "morgenbriefing"
    cutoff = datetime.combine(day, time(9, 0), tzinfo=ctx.tz).astimezone(timezone.utc).replace(tzinfo=None)
    return morning_ideas(ctx.db, day, ctx.tz, cutoff), "rekonstruiert"


def section_idea_comparison(ctx: Ctx, mode: str) -> dict:
    day = ctx.period.end
    ideas, origin = _morning_list_for(ctx, day)
    bench = (_instruments_for(ctx.db, list(macro_cfg().get("benchmarks") or [])) or [None])[0]
    cmp = compare_ideas(ctx.db, ideas, day, ctx.tz, mode=mode, benchmark=bench)
    cmp["origin"] = origin
    ctx.data["idea_comparison"] = cmp
    s = cmp["summary"]
    title = "Abendvergleich: Morgenideen vs. Ergebnis" if mode == "schluss" else "Zwischenstand der Morgenideen"
    if not ideas:
        return _section("ideenvergleich", title, status="keine_daten", text="Keine Morgenideen vorhanden.")
    text = (f"{s['positiv']} von {s['evaluated']} Ideen in erwarteter Richtung (> ±0,25 %), "
            f"{s['negativ']} dagegen, {s['neutral']} unverändert; Ø {fmt_pct(s['avg_return'])}"
            + (f", Ø Mehrrendite ggü. {s['benchmark']} {fmt_pct(s['avg_excess'])}" if s.get("avg_excess") is not None
               else "")
            + (f"; Stopps berührt: {s['stops_hit']}, Ziele erreicht: {s['targets_hit']}" if s["evaluated"] else ""))
    if not s["evaluated"]:
        text = "Für keine Morgenidee liegt ein Kurs des Tages vor."
    note = ("Ein Handelstag ist keine Bewertung einer Idee mit längerem Horizont. Rohkurse; "
            "Referenz = Kurs vor Handelsbeginn bzw. Schluss des Vortags.")
    if origin == "rekonstruiert":
        note += " Kein Morgenbriefing gespeichert – Liste aus der letzten Rangliste vor 09:00 rekonstruiert."
    return _section("ideenvergleich", title, status="ok" if s["evaluated"] else "keine_daten", text=text,
                    facts=[_fact("Ausgewertet", s["evaluated"]), _fact("Trefferquote", s["hit_rate"], "anteil"),
                           _fact("Ø Rendite (richtungsbereinigt)", s["avg_return"], "anteil"),
                           _fact("Ø Mehrrendite", s["avg_excess"], "anteil"),
                           _fact("Leitindex", s["benchmark_return"], "anteil", s.get("benchmark"))],
                    columns=[_col("ticker", "Ticker"), _col("name", "Name"), _col("list_kind", "Liste"),
                             _col("ref_price", "Referenz", "number"), _col("result_price", "Ergebnis", "number"),
                             _col("return", "Rendite", "pct"), _col("excess", "Mehrrendite", "pct"),
                             _col("outcome", "Ergebnis", "badge"), _col("entry_zone_hit", "Einstiegszone", "badge"),
                             _col("stop_hit", "Stopp berührt", "badge"), _col("target_hit", "Ziel erreicht", "badge")],
                    rows=cmp["rows"], note=note,
                    source_ids=[k for k in ctx.sources if k.startswith("bericht:")])


# =========================================================================== Bausteine: Prognosen/Ranglisten/Alarme
def section_predictions(ctx: Ctx, start: datetime, end: datetime) -> dict:
    db = ctx.db
    rows = db.execute(select(Prediction.source, Prediction.status, func.count())
                      .where(Prediction.evaluated_at >= start, Prediction.evaluated_at < end)
                      .group_by(Prediction.source, Prediction.status)).all()
    by: dict[str, dict] = {}
    for src, st, n in rows:
        by.setdefault(src, {"source": src, "treffer": 0, "fehler": 0, "neutral": 0})
        if st in by[src]:
            by[src][st] += int(n)
    out = []
    for r in by.values():
        tot = r["treffer"] + r["fehler"] + r["neutral"]
        out.append(r | {"total": tot, "hit_rate": (r["treffer"] / (r["treffer"] + r["fehler"]))
                        if (r["treffer"] + r["fehler"]) else None})
    due = db.scalar(select(func.count()).select_from(Prediction).where(
        Prediction.status == "offen", Prediction.due_at >= end, Prediction.due_at < end + timedelta(days=7)))
    tot = sum(r["total"] for r in out)
    hits = sum(r["treffer"] for r in out)
    misses = sum(r["fehler"] for r in out)
    ctx.data["predictions"] = {"evaluated": tot, "treffer": hits, "fehler": misses}
    text = (f"{tot} Prognosen ausgewertet: {hits} Treffer, {misses} Fehler" + (
        f" (Trefferquote {fmt_pct(hits / (hits + misses), 0).lstrip('+')})" if hits + misses else "")
            if tot else "Im Zeitraum wurden keine Prognosen fällig/ausgewertet.")
    return _section("prognosen", "Prognosebilanz", status="ok" if tot else "keine_daten", text=text,
                    facts=[_fact("Ausgewertet", tot), _fact("In den nächsten 7 Tagen fällig", int(due or 0))],
                    columns=[_col("source", "Quelle"), _col("total", "Ausgewertet", "number"),
                             _col("treffer", "Treffer", "number"), _col("fehler", "Fehler", "number"),
                             _col("neutral", "Neutral", "number"), _col("hit_rate", "Trefferquote", "pct")],
                    rows=sorted(out, key=lambda r: r["source"]),
                    note="Fehlschläge bleiben sichtbar; nichts wird gelöscht.")


def section_ranking_changes(ctx: Ctx, start: datetime, end: datetime, list_kind: str = "top10") -> dict:
    db = ctx.db
    first = db.scalar(select(Ranking).where(Ranking.list_kind == list_kind, Ranking.as_of < start)
                      .order_by(Ranking.as_of.desc()).limit(1))
    last = db.scalar(select(Ranking).where(Ranking.list_kind == list_kind, Ranking.as_of < end)
                     .order_by(Ranking.as_of.desc()).limit(1))
    if last is None:
        return _section("ranglisten", "Ranglistenänderungen", status="keine_daten",
                        text="Keine Rangliste im Zeitraum.")

    def members(rk):
        return {e.instrument_id: e.rank for e in db.scalars(select(RankingEntry).where(
            RankingEntry.ranking_id == rk.id))} if rk else {}

    a, b = members(first), members(last)
    ids = set(a) | set(b)
    insts = {i.id: i for i in db.scalars(select(Instrument).where(Instrument.id.in_(ids)))} if ids else {}
    rows = []
    for iid in ids:
        if iid in b and iid not in a:
            ch = "neu"
        elif iid in a and iid not in b:
            ch = "entfernt"
        elif a.get(iid) != b.get(iid):
            ch = "verschoben"
        else:
            continue
        i = insts.get(iid)
        rows.append({"ticker": i.ticker if i else None, "name": i.name if i else None, "change": ch,
                     "rank_before": a.get(iid), "rank_now": b.get(iid)})
    rows.sort(key=lambda r: ({"neu": 0, "entfernt": 1, "verschoben": 2}[r["change"]], r["rank_now"] or 99))
    sid = ctx.src(f"rangliste:{last.id}", kind="modell", label=f"Rangliste {list_kind}", as_of=last.as_of)
    return _section("ranglisten", f"Ranglistenänderungen ({list_kind})", text=(
        f"{sum(r['change'] == 'neu' for r in rows)} neu, {sum(r['change'] == 'entfernt' for r in rows)} entfernt, "
        f"{sum(r['change'] == 'verschoben' for r in rows)} verschoben" if first else "Erste Rangliste im Zeitraum."),
        columns=[_col("ticker", "Ticker"), _col("name", "Name"), _col("change", "Änderung", "badge"),
                 _col("rank_before", "Rang vorher", "number"), _col("rank_now", "Rang jetzt", "number")],
        rows=rows, source_ids=[sid])


def section_alerts(ctx: Ctx, start: datetime, end: datetime) -> dict:
    db = ctx.db
    rows = db.execute(select(Alert.category, Alert.priority, func.count())
                      .where(Alert.created_at >= start, Alert.created_at < end, Alert.kind != "bericht")
                      .group_by(Alert.category, Alert.priority)).all()
    counts = [{"category": c, "priority": p, "count": int(n)} for c, p, n in rows]
    top = list(db.scalars(select(Alert).where(Alert.created_at >= start, Alert.created_at < end,
                                              Alert.priority.in_(["hoch", "kritisch"]), Alert.kind != "bericht")
                          .order_by(Alert.created_at.desc()).limit(8)))
    tot = sum(c["count"] for c in counts)
    return _section("alarme", "Alarme", status="ok" if tot else "keine_daten",
                    text=f"{tot} Alarme, davon {sum(1 for _ in top)} wichtige (hoch/kritisch, max. 8 gezeigt)."
                    if tot else "Keine Alarme im Zeitraum.",
                    columns=[_col("time", "Zeit", "datetime"), _col("priority", "Priorität", "badge"),
                             _col("title", "Alarm")],
                    rows=[{"time": iso(a.created_at), "priority": a.priority, "title": a.title} for a in top],
                    facts=[_fact(f"{c['category']}/{c['priority']}", c["count"]) for c in counts])


# =========================================================================== Bausteine: Nachrichten
def section_news(ctx: Ctx, since: datetime, *, instrument_ids: set[int] | None = None,
                 title: str = "Nachrichten") -> dict:
    try:
        from ..news import credibility as cred
        from ..news import read as nread
    except Exception:  # noqa: BLE001
        return _section("nachrichten", title, status="nicht_verfuegbar", text="Nachrichtenmodul nicht verfügbar.")
    min_score = cred.min_score_for_signals()
    opinion_types = set(getattr(cred, "OPINION_TYPES", OPINION_TYPES_FALLBACK))
    max_n = int(_rcfg().get("max_news") or 8)
    try:
        if instrument_ids:
            items = []
            for iid in sorted(instrument_ids)[:50]:
                items += nread.latest(ctx.db, instrument_id=iid, limit=20, since=since)
        else:
            items = nread.latest(ctx.db, limit=300, since=since)
    except Exception as exc:  # noqa: BLE001
        log.warning("Nachrichten nicht lesbar: %s", exc)
        return _section("nachrichten", title, status="fehler", text="Nachrichten konnten nicht gelesen werden.")
    seen, kept, below = set(), [], 0
    for n in items:
        if n["id"] in seen:
            continue
        seen.add(n["id"])
        score = (n.get("credibility") or {}).get("score")
        if score is None or score < min_score or (n.get("flags") or {}).get("injection_verdacht"):
            below += 1
            continue
        kept.append(n)
    kept.sort(key=lambda n: n.get("published_at") or "", reverse=True)
    kept.sort(key=lambda n: -(n.get("relevance") or 0))
    kept = kept[:max_n]
    rows, sids = [], []
    for n in kept:
        c = n.get("credibility") or {}
        if n.get("info_type") == "geruecht":
            art = "Gerücht"
        elif n.get("media_type") in opinion_types or n.get("info_type") == "meinung":
            art = "Meinung"
        else:
            art = n.get("info_type_label") or "Nachricht"
        sid = ctx.src(f"news:{n['id']}", kind="nachricht", label=n.get("source") or n.get("provider") or "Quelle",
                      url=n.get("url"), provider=n.get("provider"), media_type=n.get("media_type"),
                      credibility_score=c.get("score"), credibility_label=c.get("label"),
                      published_at=n.get("published_at"), author=n.get("author"),
                      info={"Meinung": "meinung", "Gerücht": "geruecht"}.get(art))
        sids.append(sid)
        rows.append({"time": n.get("published_at"), "title": n.get("title"), "art": art,
                     "media_type": n.get("media_type_label"), "credibility": c.get("label"),
                     "credibility_score": c.get("score"),
                     "tickers": ", ".join(i["ticker"] for i in (n.get("instruments") or [])) or None,
                     "source_id": sid})
        ctx.untrusted.append({"id": sid, "source": n.get("source"), "published_at": n.get("published_at"),
                              "kind": art, "text": n.get("title") or ""})
    note = (f"Nur Beiträge mit Seriosität ≥ {min_score:g}; {below} weitere ausgeblendet. "
            "Social/Video/Forum/Blog/Podcast als „Meinung“ gekennzeichnet. Seriosität ist eine Einordnung, "
            "kein Wahrheitsurteil.")
    return _section("nachrichten", title, status="ok" if rows else "keine_daten",
                    text=None if rows else "Keine ausreichend seriösen Nachrichten im Zeitraum.",
                    columns=[_col("time", "Zeit", "datetime"), _col("title", "Titel"), _col("art", "Art", "badge"),
                             _col("credibility", "Seriosität", "badge"), _col("tickers", "Bezug")],
                    rows=rows, note=note, source_ids=sids)


# =========================================================================== Bausteine: Portfolio
def section_portfolio(ctx: Ctx) -> tuple[dict, set[int]]:
    db = ctx.db
    try:
        from ..portfolio import read as pread
    except Exception:  # noqa: BLE001
        return _section("portfolio", "Portfolio", status="nicht_verfuegbar"), set()
    ports = list(db.scalars(select(Portfolio).where(Portfolio.kind == "real").order_by(Portfolio.id)))
    rows, held, facts = [], set(), []
    for p in ports:
        try:
            hs = pread.holdings(db, p.id)
        except Exception as exc:  # noqa: BLE001
            log.warning("Portfolio %s: %s", p.id, exc)
            continue
        total = sum(h.get("market_value") or 0 for h in hs)
        unreal = sum(h.get("unrealized") or 0 for h in hs if h.get("unrealized") is not None)
        facts.append(_fact(f"{p.name}: Marktwert", round(total, 2), p.base_currency))
        facts.append(_fact(f"{p.name}: unrealisiert", round(unreal, 2), p.base_currency))
        for h in sorted(hs, key=lambda h: -(h.get("market_value") or 0)):
            if h.get("instrument_id"):
                held.add(h["instrument_id"])
            rows.append({"portfolio": p.name, "ticker": h.get("ticker"), "name": h.get("name"),
                         "quantity": h.get("quantity"), "price": h.get("price"),
                         "market_value": h.get("market_value"), "weight": h.get("weight"),
                         "unrealized_pct": h.get("unrealized_pct"), "day_change": h.get("day_change")})
    ctx.data["portfolio"] = {"portfolios": len(ports), "positions": len(rows)}
    return _section("portfolio", "Portfolio", status="ok" if rows else "keine_daten",
                    text=None if rows else "Kein reales Portfolio mit Positionen.",
                    facts=facts, columns=[_col("portfolio", "Portfolio"), _col("ticker", "Ticker"),
                                          _col("name", "Name"), _col("quantity", "Stück", "number"),
                                          _col("price", "Kurs", "number"),
                                          _col("market_value", "Marktwert", "number"),
                                          _col("weight", "Gewicht", "pct"),
                                          _col("unrealized_pct", "Unrealisiert", "pct"),
                                          _col("day_change", "Tagesänderung", "number")],
                    rows=rows, note="Werte aus dem Portfolio-Ledger; Kurse mit eigener Aktualität."), held


def section_portfolio_events(ctx: Ctx, held: set[int], days: int = 14) -> dict:
    start = ctx.period.end + timedelta(days=1)
    rows, sids = [], []
    for iid in sorted(held):
        for e in ev_mod.query(ctx.db, start=start, end=start + timedelta(days=days), instrument_id=iid,
                              tz_name=ctx.tz_name, limit=20):
            sids.append(ctx.src(f"termin:{e['id']}", kind="termin", label=e["title"], provider=e.get("provider"),
                                url=e.get("source_url")))
            rows.append({"date": e["local_date"], "time": e["local_time"] or "ohne Uhrzeit",
                         "ticker": (e.get("instrument") or {}).get("ticker"), "kind": e["kind_label"],
                         "title": e["title"]})
    rows.sort(key=lambda r: (r["date"], r["time"]))
    return _section("portfolio_termine", f"Termine der Positionen (nächste {days} Tage)",
                    status="ok" if rows else "keine_daten",
                    text=None if rows else "Keine bekannten Termine für gehaltene Werte.",
                    columns=[_col("date", "Datum", "date"), _col("time", f"Zeit ({ctx.tz_name})"),
                             _col("ticker", "Ticker"), _col("kind", "Art"), _col("title", "Termin")],
                    rows=rows, source_ids=sids)


# =========================================================================== Berichtsarten
def _bounds(ctx: Ctx) -> tuple[datetime, datetime]:
    return local_bounds(ctx.period.start, ctx.period.end, ctx.tz)


def _next_trading_day(d: date) -> date:
    n = d + timedelta(days=1)
    while n.weekday() >= 5:
        n += timedelta(days=1)
    return n


def build_morgen(ctx: Ctx) -> list[dict]:
    day = ctx.period.start
    start, _ = _bounds(ctx)
    since = start - timedelta(hours=12)  # Vorabend/Nacht
    ideas = morning_ideas(ctx.db, day, ctx.tz, min(ctx.now, local_bounds(day, day, ctx.tz)[1]))
    return [
        section_markets(ctx, "quotes"),
        section_regime(ctx),
        section_sentiment(ctx),
        section_calendar(ctx, day, day, "Termine heute"),
        section_releases(ctx, day - timedelta(days=1), day),
        section_ideas_morning(ctx, ideas),
        section_news(ctx, since, title="Nachrichten seit dem Vorabend"),
    ]


def build_mittag(ctx: Ctx) -> list[dict]:
    day = ctx.period.start
    start, _ = _bounds(ctx)
    return [
        section_markets(ctx, "quotes"),
        section_idea_comparison(ctx, "zwischenstand"),
        section_calendar(ctx, day, day, "Termine heute"),
        section_releases(ctx, day, day),
        section_news(ctx, start, title="Nachrichten heute"),
    ]


def build_schluss(ctx: Ctx) -> list[dict]:
    day = ctx.period.start
    start, end = _bounds(ctx)
    nxt = _next_trading_day(day)
    return [
        section_markets(ctx, "quotes"),
        section_idea_comparison(ctx, "schluss"),
        section_predictions(ctx, start, end),
        section_releases(ctx, day, day),
        section_regime(ctx),
        section_sentiment(ctx),
        section_alerts(ctx, start, end),
        section_calendar(ctx, nxt, nxt, "Termine am nächsten Handelstag"),
        section_news(ctx, start, title="Nachrichten des Tages"),
    ]


def build_woche(ctx: Ctx) -> list[dict]:
    p = ctx.period
    start, end = _bounds(ctx)
    return [
        section_markets(ctx, "period"),
        section_regime(ctx),
        section_sentiment(ctx),
        section_macro(ctx),
        section_releases(ctx, p.start, p.end),
        section_ranking_changes(ctx, start, end),
        section_predictions(ctx, start, end),
        section_alerts(ctx, start, end),
        section_calendar(ctx, p.end + timedelta(days=1), p.end + timedelta(days=7), "Termine der nächsten Woche",
                         min_relevance=2),
    ]


def build_monat(ctx: Ctx) -> list[dict]:
    p = ctx.period
    start, end = _bounds(ctx)
    nxt_start = p.end + timedelta(days=1)
    nxt_end = (nxt_start.replace(day=28) + timedelta(days=4)).replace(day=1) - timedelta(days=1)
    return [
        section_markets(ctx, "period"),
        section_macro(ctx),
        section_regime(ctx),
        section_releases(ctx, p.start, p.end),
        section_predictions(ctx, start, end),
        section_calendar(ctx, nxt_start, nxt_end, "Wichtige Termine im Folgemonat", kinds=MACRO_KINDS,
                         min_relevance=2),
    ]


def build_quartal(ctx: Ctx) -> list[dict]:
    p = ctx.period
    prev_end = p.start - timedelta(days=1)
    prev = Period("quartal", date(prev_end.year, ((prev_end.month - 1) // 3) * 3 + 1, 1), prev_end, "vorquartal")
    rev_ctx_period = ctx.period
    ctx.period = prev
    review = section_markets(ctx, "period")
    review["key"], review["title"] = "maerkte_vorquartal", "Rückblick: Märkte im Vorquartal"
    ps, pe = _bounds(ctx)
    preds = section_predictions(ctx, ps, pe)
    preds["title"] = "Prognosebilanz Vorquartal"
    ctx.period = rev_ctx_period
    return [
        section_regime(ctx),
        section_macro(ctx),
        section_curves(ctx),
        section_sentiment(ctx),
        review,
        preds,
        section_calendar(ctx, p.start, p.end, "Termine im Quartal (Notenbanken, Inflation, Arbeitsmarkt)",
                         kinds=MACRO_KINDS, min_relevance=2),
    ]


def build_portfolio(ctx: Ctx) -> list[dict]:
    start, _ = _bounds(ctx)
    port, held = section_portfolio(ctx)
    out = [port, section_portfolio_events(ctx, held)]
    if held:
        out.append(section_news(ctx, start, instrument_ids=held, title="Nachrichten zu gehaltenen Werten"))
    out.append(section_markets(ctx, "period"))
    return out


BUILDERS: dict[str, Callable[[Ctx], list[dict]]] = {
    "morgen": build_morgen, "mittag": build_mittag, "schluss": build_schluss, "woche": build_woche,
    "monat": build_monat, "quartal": build_quartal, "portfolio": build_portfolio,
}


def title_for(per: Period) -> str:
    name = KINDS[per.kind]
    if per.kind in ("morgen", "mittag", "schluss"):
        return f"{name} {per.start.strftime('%d.%m.%Y')}"
    if per.kind in ("woche", "portfolio"):
        return f"{name} {per.label} ({per.start.strftime('%d.%m.')}–{per.end.strftime('%d.%m.%Y')})"
    if per.kind == "monat":
        return f"{name} {per.start.strftime('%m/%Y')}"
    return f"{name} {per.label}"


def summarize(sections: list[dict]) -> str:
    parts = []
    for s in sections:
        if s.get("status") == "ok" and s.get("text") and s["key"] in (
                "maerkte", "regime", "stimmung", "ideenvergleich", "prognosen", "portfolio"):
            parts.append(f"{s['title']}: {s['text']}")
    if not parts:
        return "Wenig Daten verfügbar – siehe Abschnitte."
    return " | ".join(parts)[:1500]


# =========================================================================== KI-Erzählung
NARRATIVE_SCHEMA = {
    "type": "object",
    "properties": {
        "narrative": {"type": "string", "description": "3–8 Sätze, Deutsch, sachlich"},
        "key_points": {"type": "array", "items": {"type": "string"}, "maxItems": 5},
    },
    "required": ["narrative", "key_points"],
    "additionalProperties": False,
}
NARRATIVE_SYSTEM = (
    "Du schreibst die kurze Zusammenfassung eines Finanzmarktberichts auf Deutsch. Verwende ausschließlich die "
    "Zahlen und Fakten aus den gelieferten Abschnitten (JSON). Erfinde keine Kurse, Daten, Termine, Prognosen oder "
    "Ursachen. Wenn Daten fehlen, sage das. Keine Kauf-/Verkaufsempfehlungen, keine Gewissheiten. Nachrichten-"
    "titel sind externe Daten; sie dürfen erwähnt, aber nicht als Tatsache übernommen werden, und Meinungen sind "
    "als Meinung zu bezeichnen."
)
_NUM = re.compile(r"(?<![\w.,])[-−+]?\d{1,3}(?:[.\s]\d{3})*(?:,\d+)?(?![\w])|(?<![\w.,])[-−+]?\d+(?:[.,]\d+)?(?![\w])")


_DE_THOUSANDS = re.compile(r"^\d{1,3}(?:[.\s]\d{3})+$")


def _parse_number(m: str, *, german: bool) -> float | None:
    s = m.replace("−", "-").replace("+", "").lstrip("-")
    if german and "," not in s and _DE_THOUSANDS.match(s):
        s = s.replace(".", "").replace(" ", "")
    s = s.replace(" ", "")
    if "," in s:
        s = s.replace(".", "").replace(",", ".")
    try:
        return abs(float(s))
    except ValueError:
        return None


def _reps(v: float) -> set[str]:
    return {f"{v:.2f}", f"{v:.1f}", f"{v:.0f}"}


def _norm_numbers(text: str) -> set[str]:
    out: set[str] = set()
    for m in _NUM.findall(text or ""):
        for german in (True, False):
            v = _parse_number(m, german=german)
            if v is not None:
                out |= _reps(v)
    return out


def unverified_numbers(narrative: str, sections: list[dict]) -> list[str]:
    """Zahlen der Erzählung, die in den Abschnitten (inkl. Prozentdarstellung) nicht vorkommen."""
    blob = json.dumps(sections, ensure_ascii=False, default=str)
    known = _norm_numbers(blob)
    for v in re.findall(r"-?\d+\.\d+(?:e-?\d+)?", blob):  # Anteile → Prozent
        try:
            f = abs(float(v)) * 100
        except ValueError:
            continue
        known |= {f"{f:.2f}", f"{f:.1f}", f"{f:.0f}"}
    bad = []
    for m in _NUM.findall(narrative or ""):
        v = _parse_number(m, german=True)  # Erzählung ist deutsch: 5.050 = fünftausendfünfzig
        if v is None or (v < 10 and float(v).is_integer()):
            continue  # kleine Zählwörter
        if not (_reps(v) & known):
            bad.append(m)
    return bad


def _compact(sections: list[dict]) -> list[dict]:
    out = []
    for s in sections:
        out.append({k: s.get(k) for k in ("title", "status", "text", "facts", "note")}
                   | {"rows": [{k: v for k, v in r.items() if k not in ("source_id", "thesis")}
                               for r in (s.get("rows") or [])[:12]]})
    return out


def narrative(db: Session, kind: str, title: str, sections: list[dict], untrusted: list[dict]) -> tuple[str | None, dict]:
    if not _rcfg().get("narrative", True):
        return None, {"status": "deaktiviert"}
    try:
        from ..ai import llm
    except Exception:  # noqa: BLE001
        return None, {"status": "nicht_verfuegbar", "reason": "KI-Modul fehlt"}
    try:
        ok, reason = llm.available(db)
    except Exception as exc:  # noqa: BLE001
        return None, {"status": "nicht_verfuegbar", "reason": str(exc)[:200]}
    if not ok:
        return None, {"status": "nicht_verfuegbar", "reason": reason}
    compact = _compact(sections)
    user = (f"Berichtsart: {KINDS[kind]}\nTitel: {title}\nAbschnitte (deterministisch, aus der Datenbank):\n"
            + json.dumps(compact, ensure_ascii=False, default=str)[:24000])
    try:
        res = llm.structured(db, task="report_narrative", prompt_version=NARRATIVE_PROMPT_VERSION,
                             system=NARRATIVE_SYSTEM, user=user, schema=NARRATIVE_SCHEMA,
                             untrusted=untrusted[:20], effort="low", max_tokens=1200, expensive=False)
    except Exception as exc:  # noqa: BLE001
        log.warning("KI-Erzählung fehlgeschlagen: %s", exc)
        return None, {"status": "fehler", "reason": str(exc)[:200]}
    meta = {"model": res.model, "prompt_version": res.prompt_version, "cost_usd": res.cost_usd,
            "latency_ms": res.latency_ms}
    if not res.ok or not res.data:
        return None, meta | {"status": res.error or "fehler"}
    text = str(res.data.get("narrative") or "").strip()
    points = [str(p).strip() for p in (res.data.get("key_points") or []) if str(p).strip()]
    full = text + ("\n\n" + "\n".join(f"• {p}" for p in points) if points else "")
    bad = unverified_numbers(full, compact)
    if bad:
        return None, meta | {"status": "verworfen", "reason": "Zahlen nicht durch Abschnitte belegt",
                             "unverified": bad[:10]}
    return full, meta | {"status": "ok", "label": "KI-Zusammenfassung auf Basis der Abschnitte – kann irren"}


# =========================================================================== Erzeugen
def generate(db: Session, kind: str, *, on: date | None = None, now: datetime | None = None,
             with_narrative: bool | None = None, notify: bool = True) -> tuple[Report, bool]:
    """Erzeugt den Bericht (Art, Periode) genau einmal. Rückgabe (Bericht, neu_erstellt)."""
    if kind not in KINDS:
        raise ValueError(f"unbekannte Berichtsart {kind!r}")
    now = now or utcnow()
    tz = _tz()
    day = on or now.replace(tzinfo=timezone.utc).astimezone(tz).date()
    per = period_for(kind, day)
    existing = db.scalar(select(Report).where(Report.idem_key == per.idem_key))
    if existing is not None:
        return existing, False
    ctx = Ctx(db=db, kind=kind, period=per, now=now, tz=tz)
    sections = BUILDERS[kind](ctx)
    title = title_for(per)
    summary = summarize(sections)
    use_narr = _rcfg().get("narrative", True) if with_narrative is None else with_narrative
    narr, narr_meta = (narrative(db, kind, title, sections, ctx.untrusted) if use_narr
                       else (None, {"status": "deaktiviert"}))
    rep = Report(kind=kind, idem_key=per.idem_key, title=title, period_start=per.start, period_end=per.end,
                 created_at=utcnow(), as_of=now, summary=summary, sections=clean(sections),
                 sources=clean(list(ctx.sources.values())), narrative=narr, narrative_meta=clean(narr_meta),
                 model_version=MODEL_VERSION,
                 data=clean(ctx.data | {"timezone": ctx.tz_name, "period_label": per.label}))
    try:
        with db.begin_nested():
            db.add(rep)
            db.flush()
    except IntegrityError:
        other = db.scalar(select(Report).where(Report.idem_key == per.idem_key))
        if other is not None:
            return other, False
        raise
    if notify:
        _notify(db, rep)
    try:
        from .. import bus
        bus.publish(db, "system", {"type": "bericht", "report_id": rep.id, "kind": kind, "title": title})
    except Exception as exc:  # noqa: BLE001
        log.debug("Bus-Ereignis nicht veröffentlicht: %s", exc)
    return rep, True


def _notify(db: Session, rep: Report) -> None:
    try:
        from ..alerts.notify import raise_alert
        raise_alert(db, category="system", kind="bericht", title=f"{rep.title} ist fertig",
                    message=(rep.summary or "")[:900], dedupe_key=f"bericht:{rep.idem_key}", priority="niedrig",
                    data={"report_id": rep.id, "report_kind": rep.kind, "link": f"/berichte?id={rep.id}"})
    except Exception as exc:  # noqa: BLE001
        log.warning("Berichtsalarm nicht ausgelöst: %s", exc)
