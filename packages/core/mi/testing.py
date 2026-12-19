"""Test- und Demo-Hilfen: SYNTHETISCHE Daten (Kap. 01: nur im Test/Demo-Modus).

Alle hier erzeugten Kurse tragen provider="synthetic" und license="demo" und dürfen
niemals im Normalbetrieb erscheinen.
"""
from __future__ import annotations

from datetime import datetime, timedelta

import numpy as np
from sqlalchemy.orm import Session

from .models import Bar, Instrument, Quote, User, Venue, utcnow

SYNTH = "synthetic"
DEMO_LICENSE = "demo"


def make_venue(db: Session, mic: str = "XETR", tz: str = "Europe/Berlin") -> Venue:
    v = db.get(Venue, mic)
    if v is None:
        v = Venue(mic=mic, name=mic, timezone=tz, open_time="09:00", close_time="17:30", holidays=[])
        db.add(v)
        db.flush()
    return v


def make_instrument(db: Session, ticker: str = "TEST.DE", *, name: str | None = None, asset_class: str = "stock",
                    mic: str | None = "XETR", currency: str = "EUR", sector: str | None = "Technologie",
                    memberships: list[str] | None = None, isin: str | None = None, **meta) -> Instrument:
    if mic:
        make_venue(db, mic)
    inst = Instrument(ticker=ticker, name=name or f"Testwert {ticker}", asset_class=asset_class, mic=mic,
                      currency=currency, sector=sector, memberships=memberships or [], isin=isin, meta=meta)
    db.add(inst)
    db.flush()
    return inst


def make_bars(db: Session, inst: Instrument, n: int = 300, *, start_price: float = 100.0, drift: float = 0.0003,
              vol: float = 0.015, seed: int = 1, interval: str = "1d", end: datetime | None = None,
              closes: list[float] | None = None) -> list[Bar]:
    """Geometrische Brownsche Bewegung (reproduzierbar per seed) oder vorgegebene Schlusskurse."""
    rng = np.random.default_rng(seed)
    if closes is None:
        rets = rng.normal(drift, vol, n)
        closes_arr = start_price * np.exp(np.cumsum(rets))
    else:
        closes_arr = np.asarray(closes, dtype=float)
        n = len(closes_arr)
    end = end or utcnow().replace(hour=0, minute=0, second=0, microsecond=0)
    step = {"1d": timedelta(days=1), "1h": timedelta(hours=1), "5m": timedelta(minutes=5),
            "1m": timedelta(minutes=1), "15m": timedelta(minutes=15)}.get(interval, timedelta(days=1))
    out = []
    prev = float(closes_arr[0])
    for i, c in enumerate(closes_arr):
        ts = end - step * (n - 1 - i)
        o = prev
        hi = max(o, float(c)) * (1 + abs(rng.normal(0, vol / 3)))
        lo = min(o, float(c)) * (1 - abs(rng.normal(0, vol / 3)))
        b = Bar(instrument_id=inst.id, interval=interval, ts=ts, open=o, high=hi, low=lo, close=float(c),
                adj_close=float(c), volume=float(rng.integers(100_000, 1_000_000)), complete=True,
                provider=SYNTH, received_at=utcnow(), license=DEMO_LICENSE, quality_flags=[])
        out.append(b)
        prev = float(c)
    db.add_all(out)
    db.flush()
    return out


def make_quote(db: Session, inst: Instrument, price: float, reference_close: float | None = None,
               event_time: datetime | None = None, delay_minutes: int = 0, provider: str = SYNTH,
               license: str = DEMO_LICENSE) -> Quote:
    ref = reference_close if reference_close is not None else price
    q = db.get(Quote, inst.id) or Quote(instrument_id=inst.id)
    q.price, q.reference_close = price, ref
    q.change = price - ref
    q.change_pct = (price / ref - 1) * 100 if ref else None
    q.currency, q.provider, q.license = inst.currency, provider, license
    q.event_time = event_time or utcnow()
    q.received_at = utcnow()
    q.delay_minutes = delay_minutes
    q.quality_flags = []
    db.add(q)
    db.flush()
    return q


def make_owner(db: Session, username: str = "owner", password: str = "Sehr-Sicheres-Passwort-1") -> User:  # noqa: S107
    from .platform.security import hash_password

    u = User(username=username, password_hash=hash_password(password), role="owner", password_changed_at=utcnow(),
             email_verified_at=utcnow())
    db.add(u)
    db.flush()
    return u


def make_user(db: Session, username: str = "nutzer", email: str | None = None, *, verified: bool = True,
              role: str = "user", password: str = "Sehr-Sicheres-Passwort-1") -> User:  # noqa: S107
    """Registriertes Konto (Rolle "user") – wie nach Registrierung und optional bestätigter E-Mail."""
    from .platform.security import hash_password

    now = utcnow()
    u = User(username=username, email=(email or f"{username}@example.org").lower(),
             password_hash=hash_password(password), role=role, password_changed_at=now,
             email_verified_at=now if verified else None, terms_version="test", privacy_version="test",
             consented_at=now)
    db.add(u)
    db.flush()
    return u
