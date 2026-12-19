import io
import json
import zipfile

from mi import bus
from mi.db import session_scope
from mi.models import User, Watchlist
from mi.testing import make_instrument, make_quote


def _events(text: str) -> list[dict]:
    out = []
    for block in text.strip().split("\n\n"):
        ev = {"event": "message"}
        for line in block.splitlines():
            if line.startswith(":") or line.startswith("retry:"):
                continue
            k, _, v = line.partition(": ")
            ev[k] = v
        if "data" in ev:
            ev["data"] = json.loads(ev["data"])
            out.append(ev)
    return out


def test_stream_snapshot_then_replay(client):
    with session_scope() as s:
        inst = make_instrument(s, "SAP.DE")
        make_quote(s, inst, 100.0, 99.0)
        iid = inst.id
        bus.publish(s, "quotes", {"instrument_id": iid, "price": 100.0})
    r = client.get(f"/v1/stream?channels=quotes,alerts&ids={iid}&once=true")
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/event-stream")
    evs = _events(r.text)
    assert evs[0]["event"] == "snapshot" and str(iid) in evs[0]["data"]["quotes"]
    seq0 = evs[0]["data"]["seq"]
    with session_scope() as s:
        a = bus.publish(s, "quotes", {"instrument_id": iid, "price": 101.0})
        bus.publish(s, "quotes", {"instrument_id": 999999, "price": 1.0})  # anderes Instrument -> gefiltert
        b = bus.publish(s, "alerts", {"id": 1, "title": "x"})
    r = client.get(f"/v1/stream?channels=quotes,alerts&ids={iid}&once=true", headers={"Last-Event-ID": str(seq0)})
    evs = _events(r.text)
    assert [int(e["id"]) for e in evs] == [a, b]
    assert evs[0]["data"]["channel"] == "quotes" and evs[0]["data"]["data"]["price"] == 101.0


def test_stream_resync_when_too_old(client):
    with session_scope() as s:
        for i in range(5):
            bus.publish(s, "system", {"i": i})
        from mi.models import StreamEvent
        from sqlalchemy import delete
        s.execute(delete(StreamEvent).where(StreamEvent.seq <= 3))
    evs = _events(client.get("/v1/stream?channels=system&since=1&once=true").text)
    assert evs[0]["event"] == "resync" and evs[1]["event"] == "snapshot"


def test_stream_rejects_unknown_channel(client):
    assert client.get("/v1/stream?channels=geheim&once=true").status_code == 422


def test_export_zip_without_secrets(client, owner):
    with session_scope() as s:
        s.add(Watchlist(user_id=owner, name="Meine Liste"))
    r = client.get("/v1/me/export")
    assert r.status_code == 200 and r.headers["content-type"] == "application/zip"
    zf = zipfile.ZipFile(io.BytesIO(r.content))
    names = zf.namelist()
    assert "profile.json" in names and "tabellen/watchlists.json" in names
    blob = b"".join(zf.read(n) for n in names)
    assert b"argon2" not in blob and b"password_hash" not in blob and b"csrf_token" not in blob


def test_delete_data_and_account(client, owner, password):
    with session_scope() as s:
        s.add(Watchlist(user_id=owner, name="Liste"))
    assert client.post("/v1/me/delete", json={"password": "falsch", "confirm": "LÖSCHEN"}).status_code == 400
    assert client.post("/v1/me/delete", json={"password": password, "confirm": "nein"}).status_code == 400
    r = client.post("/v1/me/delete", json={"password": password, "confirm": "LÖSCHEN", "scope": "daten"})
    assert r.status_code == 200 and r.json()["deleted"].get("watchlists") == 1
    # Das Eigentümerkonto kann nicht über die Oberfläche gelöscht werden (nur per CLI)
    r = client.post("/v1/me/delete", json={"password": password, "confirm": "LÖSCHEN", "scope": "konto"})
    assert r.status_code == 409
    with session_scope() as s:
        assert s.query(User).count() == 1
