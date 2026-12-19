"""Zugriffsregeln des öffentlichen Live-Streams (mi.data.live_access) und Warteschlange je Verbindung."""
import asyncio

from mi.data.live_access import (
    RESTRICTED_STATUS,
    Viewer,
    allowed_channels,
    event_visible,
    quote_for,
    quote_visible,
    redact_quote,
)
from mi_api.streamhub import Event, Subscriber

VISITOR = Viewer()
MEMBER = Viewer(user_id=7, role="viewer")
OWNER = Viewer(user_id=1, role="owner")


def _quote(provider, license, price=100.0, iid=5):
    return {"instrument_id": iid, "ticker": "SAP.DE", "name": "SAP", "asset_class": "stock", "mic": "XETR",
            "currency": "EUR", "price": price, "change": 1.0, "change_pct": 1.0, "bid": 99.9, "ask": 100.1,
            "volume": 1000, "seq": 3, "quality_flags": [],
            "freshness": {"status": "live", "provider": provider, "license": license}}


def test_channels_by_viewer():
    req = {"quotes", "system", "alerts", "portfolio", "rankings", "news", "jobs", "analyses"}
    assert allowed_channels(VISITOR, req) == {"quotes", "system"}
    assert allowed_channels(MEMBER, req) == {"quotes", "system", "news", "alerts", "portfolio", "jobs"}
    assert allowed_channels(OWNER, req) == req


def test_private_events_only_for_their_user():
    assert event_visible(MEMBER, "alerts", {"user_id": 7})
    assert not event_visible(MEMBER, "alerts", {"user_id": 8})
    assert not event_visible(MEMBER, "portfolio", {"portfolio_id": 1})  # ohne user_id: nur Eigentümer
    assert event_visible(OWNER, "portfolio", {"portfolio_id": 1})
    assert not event_visible(VISITOR, "alerts", {"user_id": None})


def test_system_audience():
    assert event_visible(VISITOR, "system", {"type": "daten_status", "audience": "public"})
    assert not event_visible(VISITOR, "system", {"type": "bericht"})
    assert not event_visible(VISITOR, "system", {"audience": "members"})
    assert event_visible(MEMBER, "system", {"audience": "members"})
    assert event_visible(OWNER, "system", {"type": "bericht"})


def test_unlicensed_quote_is_redacted_never_invented(monkeypatch):
    monkeypatch.delenv("PUBLIC_DISPLAY_PROVIDERS", raising=False)
    yahoo = _quote("yahoo_public", "unofficial")
    assert not quote_visible(None, yahoo) and quote_visible("owner", yahoo)
    red = quote_for(None, yahoo)
    assert red["restricted"] is True and red["freshness"]["status"] == RESTRICTED_STATUS
    assert all(red[f] is None for f in ("price", "change", "change_pct", "bid", "ask", "volume"))
    assert red["ticker"] == "SAP.DE"  # Quelle darf genannt werden (Lizenz-Hinweis), Werte nie
    assert quote_for("owner", yahoo) is yahoo
    # privater Tarif ohne Freigabe: ebenfalls nur für den Eigentümer
    assert quote_for(None, _quote("twelvedata", "commercial"))["restricted"] is True
    monkeypatch.setenv("PUBLIC_DISPLAY_PROVIDERS", "twelvedata")
    assert quote_for(None, _quote("twelvedata", "commercial"))["price"] == 100.0
    # Demo-Daten sind synthetisch und gekennzeichnet → sichtbar
    assert quote_for(None, _quote("synthetic", "demo"))["price"] == 100.0
    assert redact_quote(_quote("x", "y"))["quality_flags"] == []


def _ev(seq, channel, payload):
    return Event.build(seq, channel, None, payload)


def test_subscriber_coalesces_quotes_and_keeps_order():
    sub = Subscriber(viewer=OWNER, channels={"quotes", "alerts"}, ids=set())
    sub.offer(_ev(1, "quotes", {"instrument_id": 5, "price": 1.0}))
    sub.offer(_ev(2, "alerts", {"id": 9}))
    sub.offer(_ev(3, "quotes", {"instrument_id": 6, "price": 2.0}))
    sub.offer(_ev(4, "quotes", {"instrument_id": 5, "price": 1.5}))  # ersetzt seq 1
    chunks = sub.take()
    ids = [int(c.split("id: ")[1].split("\n")[0]) for c in chunks]
    assert ids == [2, 3, 4] and sub.dropped == 1


def test_subscriber_filters_ids_license_and_channels(monkeypatch):
    monkeypatch.delenv("PUBLIC_DISPLAY_PROVIDERS", raising=False)
    sub = Subscriber(viewer=VISITOR, channels={"quotes", "system"}, ids={5})
    sub.offer(_ev(1, "quotes", _quote("synthetic", "demo", iid=5)))
    sub.offer(_ev(2, "quotes", _quote("synthetic", "demo", iid=6)))  # anderes Instrument
    sub.offer(_ev(3, "quotes", _quote("yahoo_public", "unofficial", iid=5)))  # ohne Anzeigelizenz
    sub.offer(_ev(4, "alerts", {"id": 1}))  # Kanal nicht abonniert/erlaubt
    sub.offer(_ev(5, "system", {"type": "bericht"}))  # nicht öffentlich
    sub.offer(_ev(6, "system", {"type": "daten_status", "audience": "public"}))
    chunks = sub.take()
    ids = [int(c.split("id: ")[1].split("\n")[0]) for c in chunks]
    # seq 3 (gleiches Instrument, jetzt ohne Anzeigelizenz) ersetzt seq 1 – nur geschwärzt, ohne Wert
    assert ids == [3, 6]
    assert '"restricted":true' in chunks[0] and '"price":null' in chunks[0]
    sub.offer(_ev(7, "quotes", _quote("yahoo_public", "unofficial", iid=5)))  # weiterhin gesperrt → nichts
    assert sub.take() == []


def test_subscriber_overflow_then_resync_flag():
    sub = Subscriber(viewer=OWNER, channels={"alerts"}, ids=set(), max_pending=3)
    for i in range(5):
        sub.offer(_ev(i + 1, "alerts", {"id": i}))
    assert sub.overflow and not sub.pending
    # wait() liefert sofort (ohne zu blockieren), damit der Stream resync senden kann
    assert asyncio.run(sub.wait(5.0)) == []
