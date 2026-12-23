"""Motivation: Trainings-Serien (wöchentlich, nur gegenseitige Freunde), „Serien teilen“ aus, Anfeuern."""
import datetime as dt

import pytest

from strivon_api import motivation
from test_chat import P, befreunden

D = dt.date


def test_serie_rechnet_wochen():
    heute = D(2026, 12, 23)  # Mittwoch
    mo = motivation.woche(heute)
    vor = lambda w, t=0: mo - dt.timedelta(days=7 * w) + dt.timedelta(days=t)
    a = {vor(0, 1), vor(1), vor(2, 3), vor(3)}
    b = {vor(1, 5), vor(2), vor(3, 6), vor(5)}
    s = motivation.serie(a, b, heute)
    assert s["wochen"] == 3 and s["diese_woche"] == {"ich": True, "du": False} and s["ablauf"] is None
    b.add(heute)
    assert motivation.serie(a, b, heute)["wochen"] == 4
    sonntag = mo + dt.timedelta(days=6)
    assert motivation.serie({vor(1)}, {vor(1)}, sonntag) == {"wochen": 1, "diese_woche": {"ich": False, "du": False}, "ablauf": "heute"}
    assert motivation.serie({vor(1)}, {vor(1)}, mo + dt.timedelta(days=4))["ablauf"] == "bald"
    assert motivation.serie(set(), set(), heute)["wochen"] == 0


@pytest.fixture()
def drei(app, client):
    return tuple(P(app, client, f"{n.lower()}@example.org", n) for n in ("Anna", "Ben", "Cem"))


def melden(p, tage, heute):
    return p.post("/konto/motivation/tage", json={"tage": [t.isoformat() for t in tage], "heute": heute.isoformat()})


def test_serien_nur_unter_freunden_und_aus(drei):
    a, b, c = drei
    heute = dt.datetime.now(dt.UTC).date()
    tage = [heute - dt.timedelta(days=7 * i) for i in range(4)]
    for p in drei:
        assert melden(p, tage, heute).json()["tage"] == 4
    a.social(friends=[b, c]); b.social(friends=[a])  # Cem hat Anna nicht hinzugefügt
    r = a.get(f"/konto/motivation?heute={heute}").json()
    assert [s["id"] for s in r["serien"]] == [b.id] and r["serien"][0]["wochen"] == 4
    # Ben schaltet aus: seine Tage weg, keine Serie mehr
    assert b.post("/konto/motivation/aus", json={"aus": True}).json()["aus"] is True
    assert melden(b, tage, heute).json() == {"aus": True, "tage": 0}
    assert a.get(f"/konto/motivation?heute={heute}").json()["serien"] == []
    assert b.get(f"/konto/motivation?heute={heute}").json() == {"aus": True, "serien": [], "anfeuern_neu": 0}
    b.post("/konto/motivation/aus", json={"aus": False}); melden(b, tage, heute)
    assert a.get(f"/konto/motivation?heute={heute}").json()["serien"][0]["wochen"] == 4
    # Blockieren beendet die Serie
    b.social(friends=[a], blocked=[a])
    assert a.get(f"/konto/motivation?heute={heute}").json()["serien"] == []
    # unplausible/zukünftige Tage fallen weg
    assert melden(c, [heute + dt.timedelta(days=5), heute - dt.timedelta(days=400)], heute).json()["tage"] == 0


def test_anfeuern(drei, monkeypatch):
    a, b, c = drei
    gesendet = []
    monkeypatch.setattr(motivation, "_anfeuern_push", lambda an, name: gesendet.append((an, name)))
    assert a.post("/konto/motivation/anfeuern", json={"an": b.id}).status_code == 403
    befreunden(a, b)
    assert a.post("/konto/motivation/anfeuern", json={"an": b.id}).json() == {"ok": True, "neu": True}
    assert a.post("/konto/motivation/anfeuern", json={"an": b.id}).json()["neu"] is False  # Abstand je Paar
    assert a.post("/konto/motivation/anfeuern", json={"an": a.id}).status_code == 400
    assert gesendet == [(b.id, "Anna")]
    assert b.get("/konto/motivation").json()["anfeuern_neu"] == 1
    got = b.post("/konto/motivation/anfeuern/abholen").json()["anfeuern"]
    assert [x["name"] for x in got] == ["Anna"] and got[0]["von"] == a.id
    assert b.post("/konto/motivation/anfeuern/abholen").json()["anfeuern"] == []
    assert c.post("/konto/motivation/anfeuern", json={"an": b.id}).status_code == 403


def test_konto_loeschen_und_export(drei):
    a, b, _ = drei
    heute = dt.datetime.now(dt.UTC).date()
    melden(a, [heute], heute)
    exp = a.get("/konto/export").json()
    assert exp["motivation"]["trainingstage"] == [heute.isoformat()]
