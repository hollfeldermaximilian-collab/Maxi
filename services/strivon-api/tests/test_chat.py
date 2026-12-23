"""Freunde-Chats, Einmal-Fotos, Melden, Profilbilder: nur unter Freunden, Blockieren, einmal öffnen, Verfall,
Push ohne Inhalt, Konto löschen räumt auf."""
import base64
import io
import os
import sys

import pytest
from fastapi.testclient import TestClient

from conftest import CSRF, ORIGIN, login_email

JPEG = b"\xff\xd8\xff\xe0" + os.urandom(2000)
WEBP = b"RIFF\x00\x00\x00\x00WEBPVP8 " + os.urandom(500)


class P:
    """Eine Person mit eigenem Client."""

    def __init__(self, app, client, email, name):
        self.c = TestClient(app, base_url=ORIGIN)
        self.c.mails = client.mails
        self.id = login_email(self.c, email)
        self.name = name
        assert self.c.put(f"/konto/gemeinsam/profiles/{self.id}", json={"display_name": name}, headers=CSRF).status_code == 200
        self.social(friends=[])

    def social(self, friends=(), blocked=()):
        r = self.c.put(f"/konto/gemeinsam/social/{self.id}", json={"friends": [f.id for f in friends],
                                                                     "blocked": [b.id for b in blocked]}, headers=CSRF)
        assert r.status_code == 200

    def post(self, path, **kw):
        return self.c.post(path, headers={**CSRF, **kw.pop("headers", {})}, **kw)

    def get(self, path, **kw):
        return self.c.get(path, **kw)

    def chats(self):
        return self.get("/konto/freunde/chats").json()["chats"]

    def msgs(self, chat_id):
        return self.get(f"/konto/freunde/chats/{chat_id}/nachrichten").json()["nachrichten"]

    def text(self, chat_id, text):
        return self.post(f"/konto/freunde/chats/{chat_id}/nachrichten", json={"text": text})

    def foto(self, chat_id, raw=JPEG, mime="image/jpeg", dauer=5):
        return self.post(f"/konto/freunde/chats/{chat_id}/fotos?dauer={dauer}", content=raw, headers={"content-type": mime})


@pytest.fixture()
def leute(app, client):
    a, b, c = (P(app, client, f"{n.lower()}@example.org", n) for n in ("Anna", "Ben", "Cem"))
    return a, b, c


def befreunden(*ps):
    for p in ps:
        p.social(friends=[q for q in ps if q is not p])


def test_nur_unter_freunden_und_einzelchat(leute):
    a, b, _ = leute
    r = a.post("/konto/freunde/chats", json={"mitglieder": [b.id]})
    assert r.status_code == 403 and r.json()["code"] == "nicht_befreundet"
    a.social(friends=[b])  # nur einseitig
    assert a.post("/konto/freunde/chats", json={"mitglieder": [b.id]}).json()["code"] == "nicht_befreundet"
    befreunden(a, b)
    chat = a.post("/konto/freunde/chats", json={"mitglieder": [b.id]}).json()["chat"]
    assert chat["art"] == "einzel" and chat["name"] is None and sorted(chat["mitglieder"]) == sorted([a.id, b.id])
    assert b.post("/konto/freunde/chats", json={"mitglieder": [a.id]}).json()["chat"]["id"] == chat["id"]  # derselbe
    m = a.text(chat["id"], "  Hallo Ben!  ").json()["nachricht"]
    assert m["art"] == "text" and m["text"] == "Hallo Ben!" and m["von"] == a.id
    (lst,) = b.chats()
    assert lst["ungelesen"] == 1 and lst["zuletzt"]["vorschau"] == "Hallo Ben!" and lst["zuletzt"]["art"] == "text"
    assert [x["text"] for x in b.msgs(chat["id"])] == ["Hallo Ben!"]
    assert b.post(f"/konto/freunde/chats/{chat['id']}/gelesen", json={"bis": m["id"]}).json()["ok"]
    assert b.chats()[0]["ungelesen"] == 0
    assert a.text(chat["id"], "x" * 2001).json()["code"] == "text"
    # Freundschaft beendet → nicht mehr schreiben
    b.social(friends=[])
    assert a.text(chat["id"], "Noch da?").json()["code"] == "nicht_befreundet"
    # Fremde sehen den Chat nicht
    assert a.get("/konto/freunde/chats/c_gibtsnicht/nachrichten").status_code == 404
    # Eigene Nachricht löschen, fremde nicht
    assert b.c.delete(f"/konto/freunde/nachrichten/{m['id']}", headers=CSRF).status_code == 404
    assert a.c.delete(f"/konto/freunde/nachrichten/{m['id']}", headers=CSRF).json()["ok"]
    assert a.msgs(chat["id"]) == []


def test_blockieren_auch_in_gruppen(leute):
    a, b, c = leute
    a.social(friends=[b, c])
    b.social(friends=[a])
    c.social(friends=[a])
    g = a.post("/konto/freunde/chats", json={"mitglieder": [b.id, c.id], "name": "  Team   Lauf "}).json()["chat"]
    assert g["art"] == "gruppe" and g["name"] == "Team Lauf" and len(g["mitglieder"]) == 3
    assert c.text(g["id"], "Hi von Cem").status_code == 200
    assert [x["text"] for x in b.msgs(g["id"])] == ["Hi von Cem"]
    b.social(friends=[a], blocked=[c])  # Ben blockiert Cem
    assert b.msgs(g["id"]) == [] and b.chats()[0]["zuletzt"] is None
    assert c.text(g["id"], "Noch eine").status_code == 200
    assert b.chats()[0]["ungelesen"] == 0
    # Fotos von Cem bekommt Ben nicht
    f = c.foto(g["id"]).json()["nachricht"]
    assert b.post(f"/konto/freunde/fotos/{f['id']}/oeffnen").status_code == 404
    assert a.post(f"/konto/freunde/fotos/{f['id']}/oeffnen").content == JPEG
    # Einzelchat mit blockierter Person geht nicht
    assert b.post("/konto/freunde/chats", json={"mitglieder": [c.id]}).json()["code"] == "blockiert"
    # Umbenennen, Verlassen
    assert b.c.patch(f"/konto/freunde/chats/{g['id']}", json={"name": "Neu"}, headers=CSRF).json()["chat"]["name"] == "Neu"
    assert c.post(f"/konto/freunde/chats/{g['id']}/verlassen").json()["ok"]
    assert [x["text"] for x in a.msgs(g["id"]) if x["art"] == "info"] == ["Ben hat die Gruppe in „Neu“ umbenannt",
                                                                         "Cem hat die Gruppe verlassen"]
    assert c.get(f"/konto/freunde/chats/{g['id']}/nachrichten").status_code == 404
    assert a.post("/konto/freunde/chats", json={"mitglieder": [a.id]}).json()["code"] == "mitglieder"


def test_einmal_foto(leute, client):
    from strivon_api import db
    a, b, _ = leute
    befreunden(a, b)
    chat = a.post("/konto/freunde/chats", json={"mitglieder": [b.id]}).json()["chat"]
    assert a.foto(chat["id"], b"GIF89a....", "image/gif").status_code == 415
    assert a.foto(chat["id"], JPEG, "image/webp").status_code == 415  # Header passt nicht zum Inhalt
    assert a.foto(chat["id"], dauer=7).json()["code"] == "dauer"
    assert a.foto(chat["id"], b"\xff\xd8\xff" + b"0" * 1_572_864).status_code == 413
    m = a.foto(chat["id"]).json()["nachricht"]
    assert m["art"] == "foto" and m["foto"]["status"] == "neu" and m["foto"]["kann_oeffnen"] is False
    assert a.post(f"/konto/freunde/fotos/{m['id']}/oeffnen").status_code == 403  # Absender
    (seen,) = b.msgs(chat["id"])
    assert seen["foto"] == {"id": m["id"], "status": "neu", "dauer": 5, "angesehen_von": [], "screenshot_von": [],
                            "kann_oeffnen": True}
    assert b.chats()[0]["zuletzt"]["vorschau"] == "Einmal-Foto"
    with db.conn() as c:  # verschlüsselt gespeichert
        assert JPEG[100:200] not in bytes(c.execute("SELECT bild FROM chat_fotos").fetchone()["bild"])
    assert b.post(f"/konto/freunde/fotos/{m['id']}/screenshot").json()["code"] == "nicht_geoeffnet"
    r = b.post(f"/konto/freunde/fotos/{m['id']}/oeffnen")
    assert r.status_code == 200 and r.content == JPEG and r.headers["content-type"] == "image/jpeg"
    assert r.headers["x-dauer"] == "5" and "no-store" in r.headers["cache-control"]
    r = b.post(f"/konto/freunde/fotos/{m['id']}/oeffnen")
    assert r.status_code == 410 and r.json()["code"] == "foto_weg"
    with db.conn() as c:
        assert c.execute("SELECT bild FROM chat_fotos").fetchone()["bild"] is None  # alle haben es gesehen → weg
    assert b.msgs(chat["id"])[0]["foto"]["status"] == "angesehen"
    assert b.post(f"/konto/freunde/fotos/{m['id']}/screenshot").json()["ok"]
    assert b.post(f"/konto/freunde/fotos/{m['id']}/screenshot").json()["ok"]  # nur einmal vermerkt
    mine = a.msgs(chat["id"])
    assert mine[0]["foto"]["status"] == "angesehen" and mine[0]["foto"]["angesehen_von"] == [b.id]
    assert mine[0]["foto"]["screenshot_von"] == [b.id]
    assert [x["text"] for x in mine if x["art"] == "info"] == ["Ben hat einen Screenshot gemacht"]
    # WebP geht auch; Verfall nach 7 Tagen
    w = a.foto(chat["id"], WEBP, "image/webp", dauer=0).json()["nachricht"]
    with db.conn() as c:
        c.execute("UPDATE chat_fotos SET laeuft_ab = now() - interval '1 minute' WHERE nachricht_id = %s", (w["id"],))
    assert b.msgs(chat["id"])[-1]["foto"]["status"] == "abgelaufen"
    assert b.post(f"/konto/freunde/fotos/{w['id']}/oeffnen").status_code == 410
    from strivon_api import chat as mod
    with db.conn() as c:
        mod.purge(c)
        assert c.execute("SELECT count(*) AS n FROM chat_fotos WHERE bild IS NOT NULL").fetchone()["n"] == 0


def test_melden_und_cli(leute, capsys, monkeypatch):
    from strivon_api import cli
    a, b, _ = leute
    befreunden(a, b)
    chat = a.post("/konto/freunde/chats", json={"mitglieder": [b.id]}).json()["chat"]
    t = a.text(chat["id"], "Beleidigung").json()["nachricht"]
    f = a.foto(chat["id"]).json()["nachricht"]
    assert a.post("/konto/freunde/melden", json={"nachricht_id": t["id"], "grund": "x"}).json()["code"] == "nicht_meldbar"
    assert b.post("/konto/freunde/melden", json={"nachricht_id": t["id"], "grund": "Beleidigend"}).json()["ok"]
    bild = b.post(f"/konto/freunde/fotos/{f['id']}/oeffnen").content
    r = b.post("/konto/freunde/melden", json={"nachricht_id": f["id"], "grund": "Nackt",
                                        "bild_base64": base64.b64encode(b"anderes Bild").decode()})
    assert r.status_code == 400 and r.json()["code"] == "bild_passt_nicht"
    assert b.post("/konto/freunde/melden", json={"nachricht_id": f["id"], "grund": "Nackt",
                                           "bild_base64": base64.b64encode(bild).decode()}).json()["ok"]
    assert cli.main(["chat", "meldungen"]) == 0
    out = capsys.readouterr().out
    assert "Text: Beleidigung" in out and "Einmal-Foto" in out and "anna@example.org" in out and "2 Meldung(en)" in out
    ids = [int(x.split()[0][1:]) for x in out.splitlines() if x.startswith("#")]
    out = io.BytesIO()
    with monkeypatch.context() as m:
        m.setattr(sys, "stdout", type("Out", (), {"buffer": out}))
        assert cli.main(["chat", "meldung", str(ids[1]), "bild"]) == 0
    assert out.getvalue() == bild == JPEG
    assert cli.main(["chat", "meldung", str(ids[0]), "bild"]) == 1  # Text hat kein Bild
    assert cli.main(["chat", "meldung", str(ids[0]), "loeschen"]) == 0
    assert [x["art"] for x in b.msgs(chat["id"])] == ["foto"]
    assert cli.main(["chat", "meldungen"]) == 0 and "1 Meldung(en)" in capsys.readouterr().out
    assert cli.main(["chat", "meldung", str(ids[1]), "erledigt"]) == 0
    assert cli.main(["chat", "meldung", str(ids[1]), "bild"]) == 1  # Kopie nach der Prüfung gelöscht
    assert cli.main(["chat", "meldungen", "alle"]) == 0
    out = capsys.readouterr().out
    assert "Beleidigung" not in out and "Grund: Nackt · erledigt" in out and out.count("Kopie nach der Prüfung gelöscht") == 2
    assert [x["art"] for x in b.msgs(chat["id"])] == ["foto"]  # erledigt löscht die Nachricht nicht


def test_profilbild(leute):
    a, b, _ = leute
    assert a.c.put("/konto/freunde/profilbild", content=JPEG[:1000], headers={**CSRF, "content-type": "image/jpeg"}).json() == {
        "ok": True, "version": 1}
    assert a.c.put("/konto/freunde/profilbild", content=WEBP, headers={**CSRF, "content-type": "image/webp"}).json()["version"] == 2
    r = b.get(f"/konto/freunde/profilbild/{a.id}?v=2")
    assert r.status_code == 200 and r.content == WEBP and r.headers["cache-control"] == "private, max-age=86400"
    assert a.c.put("/konto/freunde/profilbild", content=b"\x89PNG....", headers={**CSRF, "content-type": "image/png"}).status_code == 415
    big = b"\xff\xd8\xff" + b"0" * (300 * 1024)
    assert a.c.put("/konto/freunde/profilbild", content=big, headers={**CSRF, "content-type": "image/jpeg"}).status_code == 413
    assert a.c.delete("/konto/freunde/profilbild", headers=CSRF).json()["ok"]
    assert b.get(f"/konto/freunde/profilbild/{a.id}").status_code == 404
    b.c.cookies.clear()
    assert b.get(f"/konto/freunde/profilbild/{a.id}").status_code == 401


def test_push_ohne_inhalt(leute, monkeypatch):
    from strivon_api import db, push
    a, b, _ = leute
    befreunden(a, b)
    sent = []
    monkeypatch.setattr(push, "deliver", lambda sub, payload: sent.append((sub["user_id"], payload)) or True)
    with db.conn() as c:
        c.execute("""INSERT INTO push_subs(endpoint, user_id, art, uhrzeit, zeitzone) VALUES ('apns:abc', %s, 'apns',
                     '08:00', 'Europe/Berlin')""", (b.id,))
    chat = a.post("/konto/freunde/chats", json={"mitglieder": [b.id]}).json()["chat"]
    a.text(chat["id"], "Geheimer Inhalt")
    a.foto(chat["id"])
    assert [s[0] for s in sent] == [b.id, b.id]
    assert sent[0][1]["body"] == "Neue Nachricht von Anna" and "Geheimer" not in str(sent)
    assert sent[1][1]["body"] == "Anna hat dir ein Einmal-Foto geschickt" and sent[1][1]["url"] == f"./#chat/{chat['id']}"


def test_konto_loeschen_raeumt_auf(leute):
    from strivon_api import db
    a, b, c = leute
    befreunden(a, b, c)
    e = a.post("/konto/freunde/chats", json={"mitglieder": [b.id]}).json()["chat"]
    g = a.post("/konto/freunde/chats", json={"mitglieder": [b.id, c.id]}).json()["chat"]
    a.text(e["id"], "Hallo")
    a.foto(g["id"])
    b.text(g["id"], "Hi Gruppe")
    b.foto(g["id"])  # Anna hat es noch nicht gesehen
    b.post("/konto/freunde/melden", json={"nachricht_id": b.msgs(e["id"])[0]["id"], "grund": "Test"})
    a.c.put("/konto/freunde/profilbild", content=JPEG[:500], headers={**CSRF, "content-type": "image/jpeg"})
    ex = a.get("/konto/export").json()["chats"]
    assert [m["text"] for m in ex["nachrichten"]] == ["Hallo"] and ex["einmal_fotos_gesendet"] == 1 and ex["profilbild"]
    assert len(ex["chats"]) == 2
    assert a.c.request("DELETE", "/konto", json={"bestaetigt": True}, headers=CSRF).json()["ok"]
    with db.conn() as cx:
        assert cx.execute("SELECT count(*) AS n FROM chats WHERE art = 'einzel'").fetchone()["n"] == 0
        assert cx.execute("SELECT count(*) AS n FROM profilbilder").fetchone()["n"] == 0
        assert cx.execute("SELECT count(*) AS n FROM chat_meldungen").fetchone()["n"] == 0
        assert cx.execute("SELECT count(*) AS n FROM chat_nachrichten WHERE von IS NOT NULL").fetchone()["n"] == 2  # Ben
    (grp,) = b.chats()
    assert sorted(grp["mitglieder"]) == sorted([b.id, c.id])
    # Bens Foto ist jetzt für Cem allein: nach Cems Blick ist es weg
    f = next(x for x in c.msgs(grp["id"]) if x["art"] == "foto")
    assert c.post(f"/konto/freunde/fotos/{f['id']}/oeffnen").status_code == 200
    with db.conn() as cx:
        assert cx.execute("SELECT count(*) AS n FROM chat_fotos WHERE bild IS NOT NULL").fetchone()["n"] == 0


def test_community_aus(leute, settings_patch):
    a, b, _ = leute
    settings_patch(community_enabled=False)
    assert a.get("/konto/freunde/chats").status_code == 503
    assert a.get("/konto/status").json()["chat"] is False
