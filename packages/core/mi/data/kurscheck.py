"""Kurs-Prüfung für den Betrieb: `malinpaulainvestieren kurse` auf dem Server.

Erklärt in einfachen Worten, warum Kurse fehlen (Demo-Modus an, Yahoo ausgeschaltet, Yahoo vom Server
nicht erreichbar, Abrufdienst läuft nicht) und holt danach sofort alle Kurse. Gibt keine Geheimnisse
aus: Fehlermeldungen laufen durch `mask_secrets`, Schlüssel werden nie gelesen oder angezeigt.
"""
from __future__ import annotations

from collections import Counter
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import settings_store
from ..jobs import enqueue
from ..models import Bar, Instrument, Job, Quote
from ..providers import registry
from ..providers.base import mask_secrets
from ..util import utcnow
from . import ingest, store
from .settings import demo_mode

JOBS = {"data.quotes_core": "Kurse Indizes/Devisen/Rohstoffe (alle 30 s)",
        "data.quotes_universe": "Kurse Aktien/ETFs (alle 3 min)",
        "data.daily_bars": "Tageskerzen für Charts (stündlich)"}
STALE_JOB = timedelta(minutes=15)  # so lange ohne Lauf → Abrufdienst hängt oder läuft nicht
CATCH_UP_BATCH = 100


def _instruments(db: Session) -> list[Instrument]:
    rows = db.scalars(select(Instrument).where(Instrument.active.is_(True)).order_by(Instrument.id))
    return [i for i in rows if not (i.meta or {}).get("demo") and i.asset_class != "crypto"]


def _last_run(db: Session, name: str) -> dict | None:
    j = db.scalar(select(Job).where(Job.name == name, Job.finished_at.is_not(None))
                  .order_by(Job.finished_at.desc()).limit(1))
    if j is None:
        return None
    return {"status": j.status, "finished_at": j.finished_at,
            "error": mask_secrets(j.last_error)[:300] if j.last_error and j.status != "done" else None,
            "result": j.result if isinstance(j.result, dict) else {}}


def diagnose(db: Session, *, probe: bool = True, now: datetime | None = None) -> dict[str, Any]:
    """Zustand der Kursversorgung (ohne etwas zu ändern). `probe=False` fragt Yahoo nicht an (Tests)."""
    now = now or utcnow()
    insts = _instruments(db)
    quotes = {q.instrument_id: q for q in db.scalars(select(Quote))}
    priced = [quotes[i.id] for i in insts if quotes.get(i.id) is not None and quotes[i.id].price is not None]
    stocks = [i for i in insts if i.asset_class == "stock"]
    us_stocks = [i for i in stocks if store.region_key(i) == "US"]
    with_cap = sum(1 for i in stocks if quotes.get(i.id) is not None and quotes[i.id].market_cap)
    bars = db.scalar(select(func.count(func.distinct(Bar.instrument_id))).where(Bar.interval == "1d")) or 0
    no_source = [i.ticker for i in insts if not ingest.candidates("quote", i, registry.QUOTES)]
    sec_ok, sec_reason = registry.configured("sec")
    out: dict[str, Any] = {
        "now": now,
        "demo_mode": demo_mode(),
        "yahoo_enabled": registry.enabled("yahoo_public"),
        "instruments": len(insts),
        "with_price": len(priced),
        "by_provider": dict(Counter(q.provider or "?" for q in priced)),
        "newest_quote": max((q.received_at for q in priced if q.received_at), default=None),
        "with_bars": int(bars),
        "no_source": no_source,
        "stocks": len(stocks), "us_stocks": len(us_stocks), "with_market_cap": with_cap,
        "sec_configured": bool(sec_ok and registry.enabled("sec")),
        "jobs": {name: _last_run(db, name) for name in JOBS},
    }
    if probe:
        from ..providers import yahoo_public

        out["probe"] = yahoo_public.probe("AAPL")
    return out


def problems(d: dict[str, Any]) -> list[str]:
    """Gefundene Ursachen als verständliche Sätze, wichtigste zuerst (leer = alles in Ordnung)."""
    out: list[str] = []
    if d["demo_mode"]:
        out.append("Der Demo-Modus ist an – dann werden keine echten Kurse geholt. "
                   "Ausschalten: Einstellungen › Daten › Demo-Modus.")
    if not d["yahoo_enabled"]:
        out.append("Yahoo Finance ist ausgeschaltet. Einschalten mit: malinpaulainvestieren kurse --yahoo-an")
    p = d.get("probe")
    if p is not None and not p.get("ok") and d["yahoo_enabled"]:
        st = p.get("status")
        if st == 429:
            out.append("Yahoo bremst gerade Anfragen von diesem Server (HTTP 429, zu viele Anfragen). "
                       "Das legt sich meist von selbst nach 15–60 Minuten; danach den Befehl wiederholen.")
        elif st in (401, 403):
            out.append(f"Yahoo lehnt Anfragen von diesem Server ab (HTTP {st}). Bitte die Meldung an Claude "
                       "weitergeben.")
        elif st is None:
            out.append(f"Der Server erreicht Yahoo nicht ({p.get('message')}). Internetverbindung/Firewall "
                       "des Servers prüfen.")
        else:
            out.append(f"Yahoo antwortet mit einem Fehler ({p.get('message')}).")
    now = d["now"]
    for name, label in JOBS.items():
        run = d["jobs"].get(name)
        if name == "data.daily_bars":
            continue  # stündlich – ein fehlender Lauf sagt wenig
        if run is None or run["finished_at"] is None or now - run["finished_at"] > STALE_JOB:
            out.append(f"Der Abrufdienst hat „{label}“ seit über 15 Minuten nicht ausgeführt. Neu starten mit: "
                       "malinpaulainvestieren restart worker")
            break
        if run.get("error"):
            out.append(f"Letzter Lauf „{label}“ ist fehlgeschlagen: {run['error']}")
    if d["no_source"] and d["yahoo_enabled"] and not d["demo_mode"]:
        out.append(f"{len(d['no_source'])} Werte haben keine eingeschaltete Kursquelle "
                   f"(z. B. {', '.join(d['no_source'][:5])}).")
    return out


def _fmt(t: datetime | None) -> str:
    return t.strftime("%d.%m.%Y %H:%M UTC") if t else "–"


def report(d: dict[str, Any]) -> list[str]:
    """Bericht für die Konsole (deutsch, ohne Geheimnisse)."""
    lines = ["Kurs-Prüfung malinpaulainvestieren", ""]
    lines.append(f"  Demo-Modus:            {'AN' if d['demo_mode'] else 'aus'}")
    lines.append(f"  Yahoo Finance:         {'eingeschaltet' if d['yahoo_enabled'] else 'AUS'}")
    p = d.get("probe")
    if p is not None:
        if p.get("ok"):
            lines.append(f"  Test-Abruf Apple:      ok – {p['price']} {p.get('currency') or ''}".rstrip())
        else:
            lines.append(f"  Test-Abruf Apple:      FEHLER – {p.get('message')}")
    lines.append(f"  Werte mit Kurs:        {d['with_price']} von {d['instruments']}"
                 + (f" ({', '.join(f'{k}: {v}' for k, v in sorted(d['by_provider'].items()))})"
                    if d["by_provider"] else ""))
    lines.append(f"  Neuester Kurs geholt:  {_fmt(d['newest_quote'])}")
    lines.append(f"  Werte mit Chartdaten:  {d['with_bars']} von {d['instruments']}")
    lines.append(f"  Marktkapitalisierung:  {d['with_market_cap']} von {d['stocks']} Aktien")
    for name, label in JOBS.items():
        run = d["jobs"].get(name)
        state = "noch nie gelaufen" if run is None else (
            f"{_fmt(run['finished_at'])} – {'ok' if run['status'] == 'done' else run['status']}")
        lines.append(f"  {label + ':':<46} {state}")
    found = problems(d)
    lines.append("")
    if found:
        lines.append("Gefunden:")
        lines += [f"  • {x}" for x in found]
    else:
        lines.append("Keine Störung gefunden.")
    if d["stocks"] and d["with_market_cap"] < d["stocks"]:
        lines.append("")
        lines.append("Hinweis Marktkapitalisierung: Sie wird aus Kurs × Aktienanzahl berechnet. Die Aktienanzahl kommt "
                     "mit den Geschäftszahlen (Yahoo, für US-Aktien zusätzlich SEC, falls eingerichtet) – sie fehlt, "
                     "bis diese einmal geholt wurden.")
    return lines


def enable_yahoo() -> bool:
    """Schaltet Yahoo Finance ein. True, wenn es vorher aus war."""
    provs = dict(settings_store.get("providers") or {})
    was = bool(provs.get("yahoo_public", True))
    provs["yahoo_public"] = True
    settings_store.put("providers", provs)
    return not was


def catch_up(db: Session, *, now: datetime | None = None, progress=None, fundamentals: bool = True) -> dict[str, Any]:
    """Holt sofort Kurse für alle Werte, dann die Geschäftszahlen der Aktien (Marktkapitalisierung, Umsatz …),
    und reiht das Laden der Chartdaten für den Abrufdienst ein. `progress(schritt, erledigt, gesamt)`."""
    from . import jobs as _data_jobs  # noqa: F401 – registriert data.daily_bars (Queue "io") für enqueue

    now = now or utcnow()
    insts = _instruments(db)
    counts: Counter = Counter()
    errors: dict[str, str] = {}
    for k in range(0, len(insts), CATCH_UP_BATCH):
        part = insts[k:k + CATCH_UP_BATCH]
        res = ingest.refresh_quotes(db, part, now=now, skip_closed_with_close=False)
        counts.update(res.get("counts") or {})
        errors.update({p: mask_secrets(str(e))[:200] for p, e in (res.get("errors") or {}).items()})
        db.commit()
        if progress:
            progress("Kurse", min(k + CATCH_UP_BATCH, len(insts)), len(insts))
    fund: Counter = Counter()
    stocks = [i for i in insts if i.asset_class == "stock"]
    if fundamentals:
        age = ingest.fundamentals_age_key()
        due = [i for i in stocks if age(i) < now - ingest.YAHOO_FUNDAMENTALS_EVERY]  # nach Updates nicht alles neu
        for inst in stocks:
            if inst not in due:
                store.refresh_derived(db, inst)
        for n, inst in enumerate(due, 1):
            res = ingest.update_fundamentals(db, inst, now=now)  # berechnet danach die Marktkapitalisierung
            fund.update(res.get("counts") or {})
            errors.update({p: mask_secrets(str(e))[:200] for p, e in (res.get("errors") or {}).items()})
            if n % 25 == 0 or n == len(due):
                db.commit()
                if progress:
                    progress("Geschäftszahlen", n, len(due))
        db.commit()
    else:
        for inst in stocks:
            store.refresh_derived(db, inst)
        db.commit()
    crypto: dict | None = None
    try:
        crypto = ingest.refresh_crypto(db, now=now)
        db.commit()
    except Exception as exc:  # noqa: BLE001 – Krypto ist Nebensache, Kurse sind schon gespeichert
        db.rollback()
        errors["coingecko"] = mask_secrets(str(exc))[:200]
    job = enqueue(db, "data.daily_bars", {"batch": max(len(insts), ingest.YAHOO_BARS_BATCH)},
                  idem_key=f"data.daily_bars:kurse:{now.strftime('%Y-%m-%dT%H:%M')}")
    db.commit()
    return {"instruments": len(insts), "counts": dict(counts), "fundamentals": dict(fund), "errors": errors,
            "crypto": (crypto or {}).get("counts"), "bars_job": job.id if job is not None else None}
