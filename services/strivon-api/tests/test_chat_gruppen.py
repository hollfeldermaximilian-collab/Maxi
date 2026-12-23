"""Gruppenchats: Gruppenbild, Admins, Mitglieder hinzufügen/entfernen, Beitritt (alte Nachrichten bleiben verborgen),
Stummschalten, Antworten, Reaktionen, ungeöffnete Einmal-Fotos in der Chatliste."""
import pytest

from conftest import CSRF
from test_chat import JPEG, P, befreunden


@pytest.fixture()
def vier(app, client):
    return tuple(P(app, client, f"{n.lower()}@example.org", n) for n in ("Anna", "Ben", "Cem", "Dora"))


def gruppe(a, *andere, **kw):
    r = a.post("/konto/freunde/chats", json={"mitglieder": [p.id for p in andere], **kw})
    assert r.status_code == 200, r.text
    return r.json()["chat"]


def infos(p, cid):
    return [m["text"] for m in p.msgs(cid) if m["art"] == "info"]


def test_gruppe_mit_bild_und_admin(vier):
    a, b, c, _ = vier
    befreunden(a, b, c)
    g = gruppe(a, b, gruppe=True, name="Lauftreff", bild={"emoji": "🏃", "farbe": "blau"})
    assert g["art"] == "gruppe" and g["bild"] == {"emoji": "🏃", "farbe": "blau"}
    assert g["admins"] == [a.id] and g["ich_admin"] is True and g["stumm"] is False and g["max_mitglieder"] == 20
    (lb,) = b.chats()
    assert lb["ich_admin"] is False and lb["bild"]["emoji"] == "🏃" and lb["neue_fotos"] == []
    # Ohne „gruppe“ bleibt es bei einer Person ein Einzelchat
    assert gruppe(a, b)["art"] == "einzel"
    # Ungültiges Bild
    r = a.post("/konto/freunde/chats", json={"mitglieder": [b.id], "bild": {"emoji": "x", "farbe": "blau"}})
    assert r.status_code == 400 and r.json()["code"] == "bild"
    # Bild ändern (jedes Mitglied), Name bleibt
    r = b.c.patch(f"/konto/freunde/chats/{g['id']}", json={"bild": {"emoji": "⚡", "farbe": "rot"}}, headers=CSRF).json()
    assert r["chat"]["bild"] == {"emoji": "⚡", "farbe": "rot"} and r["chat"]["name"] == "Lauftreff"
    assert infos(a, g["id"]) == ["Ben hat das Gruppenbild geändert"]
    # Einzelchats haben kein Bild
    e = gruppe(a, b)
    assert b.c.patch(f"/konto/freunde/chats/{e['id']}", json={"name": "x"}, headers=CSRF).json()["code"] == "einzelchat"


def test_hinzufuegen_sieht_erst_ab_beitritt(vier, monkeypatch):
    from strivon_api import chat
    a, b, c, d = vier
    befreunden(a, b, c, d)
    g = gruppe(a, b, name="Team")
    alt = b.text(g["id"], "Vor Cems Beitritt").json()["nachricht"]
    assert b.post(f"/konto/freunde/nachrichten/{alt['id']}/reaktion", json={"emoji": "👍"}).status_code == 200
    # Jedes Mitglied darf eigene Freunde hinzufügen
    r = b.post(f"/konto/freunde/chats/{g['id']}/mitglieder", json={"mitglieder": [c.id]})
    assert r.status_code == 200 and sorted(r.json()["chat"]["mitglieder"]) == sorted([a.id, b.id, c.id])
    assert [m["text"] for m in c.msgs(g["id"])] == ["Ben hat Cem hinzugefügt"]
    (lc,) = c.chats()
    assert lc["ungelesen"] == 0 and lc["zuletzt"]["vorschau"] == "Ben hat Cem hinzugefügt"
    # Alte Nachricht: weder antworten noch reagieren
    assert c.post(f"/konto/freunde/chats/{g['id']}/nachrichten",
                  json={"text": "Hm?", "antwort_auf": alt["id"]}).json()["code"] == "antwort"
    assert c.post(f"/konto/freunde/nachrichten/{alt['id']}/reaktion", json={"emoji": "👍"}).json()["code"] == "reaktion"
    # Schon drin / nicht befreundet / zu viele
    assert a.post(f"/konto/freunde/chats/{g['id']}/mitglieder", json={"mitglieder": [b.id]}).json()["code"] == "mitglieder"
    c.social(friends=[a, b])  # Cem ist nicht mehr mit Dora befreundet
    assert c.post(f"/konto/freunde/chats/{g['id']}/mitglieder", json={"mitglieder": [d.id]}).json()["code"] == "nicht_befreundet"
    monkeypatch.setattr(chat, "MAX_MITGLIEDER", 3)
    assert a.post(f"/konto/freunde/chats/{g['id']}/mitglieder", json={"mitglieder": [d.id]}).json()["code"] == "zu_viele"
    monkeypatch.setattr(chat, "MAX_MITGLIEDER", 20)
    a.post(f"/konto/freunde/chats/{g['id']}/mitglieder", json={"mitglieder": [d.id]})
    assert infos(a, g["id"])[-1] == "Anna hat Dora hinzugefügt"
    # Blockiert: niemanden hinzufügen, mit dem man sich blockiert
    a.social(friends=[b, c], blocked=[d])
    r = a.post("/konto/freunde/chats", json={"mitglieder": [d.id], "gruppe": True})
    assert r.json()["code"] == "blockiert"


def test_entfernen_und_admins(vier):
    a, b, c, d = vier
    befreunden(a, b, c, d)
    g = gruppe(a, b, c, d, name="Gym")
    cid = g["id"]
    # Nur Admins entfernen
    r = b.c.delete(f"/konto/freunde/chats/{cid}/mitglieder/{c.id}", headers=CSRF)
    assert r.status_code == 403 and r.json()["code"] == "kein_admin"
    assert a.c.delete(f"/konto/freunde/chats/{cid}/mitglieder/{a.id}", headers=CSRF).json()["code"] == "selbst"
    f = a.foto(cid).json()["nachricht"]
    r = a.c.delete(f"/konto/freunde/chats/{cid}/mitglieder/{c.id}", headers=CSRF).json()
    assert c.id not in r["chat"]["mitglieder"]
    assert c.get(f"/konto/freunde/chats/{cid}/nachrichten").status_code == 404
    assert c.post(f"/konto/freunde/fotos/{f['id']}/oeffnen").status_code == 404
    assert infos(b, cid) == ["Anna hat Cem entfernt"]
    # Admin ernennen
    assert b.post(f"/konto/freunde/chats/{cid}/admin", json={"user_id": d.id}).json()["code"] == "kein_admin"
    r = a.post(f"/konto/freunde/chats/{cid}/admin", json={"user_id": b.id}).json()
    assert sorted(r["chat"]["admins"]) == sorted([a.id, b.id])
    assert infos(d, cid)[-1] == "Anna hat Ben zum Admin gemacht"
    assert b.c.delete(f"/konto/freunde/chats/{cid}/mitglieder/{d.id}", headers=CSRF).status_code == 200
    # Letzter Admin kann sich nicht selbst absetzen
    a.post(f"/konto/freunde/chats/{cid}/admin", json={"user_id": b.id, "admin": False})
    r = a.post(f"/konto/freunde/chats/{cid}/admin", json={"user_id": a.id, "admin": False})
    assert r.json()["code"] == "letzter_admin"
    # Geht der letzte Admin, rückt jemand nach
    assert a.post(f"/konto/freunde/chats/{cid}/verlassen").json()["ok"]
    (lb,) = b.chats()
    assert lb["admins"] == [b.id] and lb["ich_admin"] is True
    assert infos(b, cid)[-2:] == ["Anna hat die Gruppe verlassen", "Ben ist jetzt Admin"]


def test_alte_gruppen_werden_admin(vier):
    """Migration 14: in Gruppen von vorher sind alle Mitglieder Admin."""
    from strivon_api import db
    a, b, _, _ = vier
    befreunden(a, b)
    g = gruppe(a, b, name="Alt")
    with db.conn() as c:
        c.execute("UPDATE chat_mitglieder SET admin = false WHERE chat_id = %s", (g["id"],))
        c.execute(db.MIGRATIONS[13])
    assert sorted(b.chats()[0]["admins"]) == sorted([a.id, b.id])


def test_stumm_keine_mitteilung(vier, monkeypatch):
    from strivon_api import db, push
    a, b, c, _ = vier
    befreunden(a, b, c)
    sent = []
    monkeypatch.setattr(push, "deliver", lambda sub, payload: sent.append(sub["user_id"]) or True)
    with db.conn() as cx:
        for p in (b, c):
            cx.execute("""INSERT INTO push_subs(endpoint, user_id, art, uhrzeit, zeitzone) VALUES (%s, %s, 'apns',
                          '08:00', 'Europe/Berlin')""", (f"apns:{p.id}", p.id))
    g = gruppe(a, b, c, name="Ruhig")
    assert b.post(f"/konto/freunde/chats/{g['id']}/stumm", json={"an": True}).json()["stumm"] is True
    assert b.chats()[0]["stumm"] is True
    a.text(g["id"], "Hallo")
    a.foto(g["id"])
    assert sent == [c.id, c.id]
    assert len(b.msgs(g["id"])) == 2  # kommt trotzdem an
    b.post(f"/konto/freunde/chats/{g['id']}/stumm", json={"an": False})
    sent.clear()
    a.text(g["id"], "Wieder laut")
    assert sorted(sent) == sorted([b.id, c.id])


def test_antworten_und_reaktionen(vier):
    a, b, c, _ = vier
    befreunden(a, b, c)
    g = gruppe(a, b, c, name="Chat")
    cid = g["id"]
    m1 = a.text(cid, "Wer kommt morgen?").json()["nachricht"]
    assert m1["reaktionen"] == {} and "antwort" not in m1
    r = b.post(f"/konto/freunde/chats/{cid}/nachrichten", json={"text": "Ich!", "antwort_auf": m1["id"]}).json()
    assert r["nachricht"]["antwort"] == {"id": m1["id"], "von": a.id, "art": "text", "vorschau": "Wer kommt morgen?"}
    assert [m.get("antwort", {}).get("id") for m in c.msgs(cid)] == [None, m1["id"]]
    # Reaktionen: eine je Person, ersetzen, entfernen
    url = f"/konto/freunde/nachrichten/{m1['id']}/reaktion"
    assert b.post(url, json={"emoji": "👍"}).json()["reaktionen"] == {"👍": [b.id]}
    assert c.post(url, json={"emoji": "👍"}).json()["reaktionen"] == {"👍": [b.id, c.id]}
    assert c.post(url, json={"emoji": "❤"}).json()["reaktionen"] == {"👍": [b.id], "❤️": [c.id]}  # ohne FE0F
    assert a.msgs(cid)[0]["reaktionen"] == {"👍": [b.id], "❤️": [c.id]}
    assert c.post(url, json={"emoji": None}).json()["reaktionen"] == {"👍": [b.id]}
    assert b.post(url, json={"emoji": "🍕"}).json()["code"] == "reaktion"
    # Auch auf Fotos und eigene Nachrichten
    f = c.foto(cid).json()["nachricht"]
    assert a.post(f"/konto/freunde/nachrichten/{f['id']}/reaktion", json={"emoji": "🔥"}).status_code == 200
    assert a.post(url, json={"emoji": "💪"}).status_code == 200
    # Nicht auf Hinweise, nicht in fremden Chats
    c.post(f"/konto/freunde/chats/{cid}/verlassen")
    info = [m for m in a.msgs(cid) if m["art"] == "info"][0]
    assert a.post(f"/konto/freunde/nachrichten/{info['id']}/reaktion", json={"emoji": "👍"}).json()["code"] == "reaktion"
    assert c.post(url, json={"emoji": "👍"}).status_code == 404
    other = gruppe(a, b, name="Anders")
    r = a.post(f"/konto/freunde/chats/{other['id']}/nachrichten", json={"text": "x", "antwort_auf": m1["id"]})
    assert r.json()["code"] == "antwort"


def test_blockiert_reaktion_verborgen(vier):
    a, b, c, _ = vier
    befreunden(a, b, c)
    g = gruppe(a, b, c, name="Drei")
    m = a.text(g["id"], "Hi").json()["nachricht"]
    b.post(f"/konto/freunde/nachrichten/{m['id']}/reaktion", json={"emoji": "😂"})
    antwort = b.post(f"/konto/freunde/chats/{g['id']}/nachrichten", json={"text": "Hey", "antwort_auf": m["id"]}).json()
    c.social(friends=[a, b], blocked=[a])  # Cem blockiert Anna
    msgs = c.msgs(g["id"])
    assert [x["text"] for x in msgs] == ["Hey"]
    assert msgs[0]["antwort"]["vorschau"] == "Nachricht nicht verfügbar" and msgs[0]["antwort"]["von"] is None
    assert antwort["nachricht"]["antwort"]["von"] == a.id
    # Cem sieht Bens Reaktion, Anna sieht sie auch; blockiert Anna Ben, sieht sie sie nicht mehr
    a.social(friends=[c], blocked=[b])
    assert a.msgs(g["id"])[0]["reaktionen"] == {}
    assert c.post(f"/konto/freunde/nachrichten/{m['id']}/reaktion", json={"emoji": "👍"}).json()["code"] == "reaktion"


def test_neue_fotos_in_der_liste(vier):
    a, b, _, _ = vier
    befreunden(a, b)
    e = gruppe(a, b)
    f1 = a.foto(e["id"]).json()["nachricht"]
    f2 = a.foto(e["id"]).json()["nachricht"]
    assert b.chats()[0]["neue_fotos"] == [f1["id"], f2["id"]]
    assert a.chats()[0]["neue_fotos"] == []  # eigene zählen nicht
    assert b.post(f"/konto/freunde/fotos/{f1['id']}/oeffnen").content == JPEG
    assert b.chats()[0]["neue_fotos"] == [f2["id"]]
