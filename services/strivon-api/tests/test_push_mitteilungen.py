"""Mitteilungs-Einstellungen (meta/mitteilungen): Kategorien, Ruhezeit, Vorschau, Freundschaftsanfragen, Chat-Filter
und die Erinnerungen des Planers für Browser-Abos (Training, Essen, Wasser, Wochenfazit)."""
import datetime as dt

import pytest

from conftest import CSRF, ORIGIN, login_email

SUB = {"endpoint": "https://fcm.googleapis.com/fcm/send/abc", "keys": {"p256dh": "BOr" + "A" * 84, "auth": "x" * 22}}
PLAN = {"days": [{"id": "d0", "weekday": 0, "title": "Oberkörper", "est_min": 50, "exercises": [{}, {}, {}]}]}
MONTAG = dt.date(2026, 12, 21)


def put_meta(client, key, value, ts="2026-12-01T10:00:00.000Z"):
    r = client.put(f"/konto/daten/meta/{key}", json={"id": key, "value": value, "updated_at": ts}, headers=CSRF)
    assert r.status_code == 200


def berlin(day: dt.date, hh: int, mm: int = 0) -> dt.datetime:
    """Ortszeit Berlin (Winter, UTC+1) als UTC-Zeitpunkt."""
    return dt.datetime(day.year, day.month, day.day, hh, mm, tzinfo=dt.UTC) - dt.timedelta(hours=1)


@pytest.fixture()
def sent(monkeypatch):
    from strivon_api import push
    out = []
    monkeypatch.setattr(push, "deliver", lambda sub, payload: out.append((sub["user_id"], payload)) or True)
    return out


def abo(client, endpoint=SUB["endpoint"], coach=False):
    sub = {**SUB, "endpoint": endpoint}
    r = client.post("/konto/push", json={"subscription": sub, "uhrzeit": "07:30", "zeitzone": "Europe/Berlin", "coach": coach},
                    headers=CSRF)
    assert r.json()["ok"]


def me(client) -> str:
    return client.get("/konto/status").json()["user"]["id"]


def weitere(client, n: int):
    """Weitere angemeldete Personen (eigene Cookies, gleiche Mail-Ablage wie client)."""
    from fastapi.testclient import TestClient
    out = []
    for _ in range(n):
        c = TestClient(client.app, base_url=ORIGIN)
        c.mails = client.mails
        out.append(c)
    return out


# ------------------------------------------------------------------ reine Logik
def test_einstellungen_standard_und_pruefung():
    from strivon_api import push
    p = push.einstellungen(None)
    assert p["chat"] and p["freunde"] and p["training"] and p["essen"] and not p["wasser"] and not p["vorschau"]
    assert p["ruhe"] == {"an": True, "von": "22:00", "bis": "07:00"}
    p = push.einstellungen({"chat": False, "wasser": True, "vorschau": "ja", "trainingVorlauf": 45, "essenZeit": "25:00",
                            "wasserZeiten": ["09:00", "kaputt", "09:00", "14:30"], "ruhe": {"an": False, "von": "x"}})
    assert not p["chat"] and p["wasser"] and p["vorschau"] is False
    assert p["trainingVorlauf"] == 30 and p["essenZeit"] == "19:30"
    assert p["wasserZeiten"] == ["09:00", "14:30"]
    assert p["ruhe"] == {"an": False, "von": "22:00", "bis": "07:00"}


def test_ruhezeit_ueber_mitternacht():
    from strivon_api import push
    p = push.einstellungen(None)
    t = lambda h, m=0: dt.datetime(2026, 12, 21, h, m)  # noqa: E731
    assert push.in_ruhe(p, t(22)) and push.in_ruhe(p, t(23, 59)) and push.in_ruhe(p, t(0)) and push.in_ruhe(p, t(6, 59))
    assert not push.in_ruhe(p, t(7)) and not push.in_ruhe(p, t(12)) and not push.in_ruhe(p, t(21, 59))
    tags = push.einstellungen({"ruhe": {"an": True, "von": "13:00", "bis": "15:00"}})
    assert push.in_ruhe(tags, t(14)) and not push.in_ruhe(tags, t(15)) and not push.in_ruhe(tags, t(23))
    assert not push.in_ruhe(push.einstellungen({"ruhe": {"an": False}}), t(23))


def test_apns_payload_leise_und_badge():
    from strivon_api import apns
    laut = apns.payload_for({"title": "A", "body": "B", "tag": "strivon-chat-abc123", "badge": 4})
    assert laut["aps"]["sound"] == "default" and laut["aps"]["badge"] == 4 and laut["aps"]["thread-id"] == "strivon-chat-abc123"
    leise = apns.payload_for({"title": "A", "body": "B", "tag": "strivon-supp-x-1", "leise": True})
    assert "sound" not in leise["aps"] and leise["aps"]["interruption-level"] == "passive" and "badge" not in leise["aps"]
    assert leise["aps"]["thread-id"] == "strivon-supp"


# ------------------------------------------------------------------ an_personen
def test_kategorie_aus_vorschau_und_ruhezeit(client, sent):
    from strivon_api import push
    login_email(client, "a@example.org")
    uid = me(client)
    abo(client)
    msg = {"title": "STRIVON", "body": "Neue Nachricht von Bo", "vorschau": "Hallo du", "url": "./#chat/x", "tag": "strivon-chat-x"}
    mittag = berlin(MONTAG, 12)
    assert push.an_personen([uid], "chat", msg, badge={uid: 3}, now_utc=mittag) == 1
    _, m = sent[-1]
    assert m["body"] == "Neue Nachricht von Bo" and "vorschau" not in m and m["badge"] == 3 and not m.get("leise")
    assert push.an_personen([uid], "chat", msg, now_utc=berlin(MONTAG, 23)) == 1
    assert sent[-1][1]["leise"] is True  # Ruhezeit: kommt, aber ohne Ton
    put_meta(client, "mitteilungen", {"vorschau": True})
    push.an_personen([uid], "chat", {**msg, "vorschau_titel": "Bo"}, now_utc=mittag)
    assert sent[-1][1]["body"] == "Hallo du" and sent[-1][1]["title"] == "Bo"
    put_meta(client, "mitteilungen", {"chat": False}, ts="2026-12-02T10:00:00.000Z")
    n = len(sent)
    assert push.an_personen([uid], "chat", msg, now_utc=mittag) == 0 and len(sent) == n
    assert push.an_personen([uid], "freunde", msg, now_utc=mittag) == 1  # andere Kategorie bleibt an


# ------------------------------------------------------------------ Freundschaftsanfragen (shared/social)
def social(client, uid, friends, blocked=()):
    r = client.put(f"/konto/gemeinsam/social/{uid}", json={"friends": list(friends), "blocked": list(blocked)}, headers=CSRF)
    assert r.status_code == 200, r.text


def test_freundschaftsanfrage_und_annahme(client, sent):
    a, (b,) = client, weitere(client, 1)
    login_email(a, "anna@example.org")
    login_email(b, "ben@example.org")
    ua, ub = me(a), me(b)
    abo(a, "https://fcm.googleapis.com/fcm/send/anna")
    abo(b, "https://fcm.googleapis.com/fcm/send/ben")
    social(a, ua, [ub])  # Anna fügt Ben hinzu → Anfrage an Ben
    an_ben = [m for u, m in sent if u == ub]
    assert len(an_ben) == 1 and "möchte mit dir befreundet sein" in an_ben[0]["body"]
    assert an_ben[0]["url"] == "./#community/friends"
    social(a, ua, [ub])  # unverändert: keine zweite Mitteilung
    assert len([1 for u, _ in sent if u == ub]) == 1
    social(b, ub, [ua])  # Ben nimmt an → Mitteilung an Anna
    an_anna = [m for u, m in sent if u == ua]
    assert len(an_anna) == 1 and "hat deine Freundschaftsanfrage angenommen" in an_anna[0]["body"]


def test_freundschaftsanfrage_respektiert_blockade_und_kategorie(client, sent):
    a, (b, c) = client, weitere(client, 2)
    login_email(a, "cara@example.org")
    login_email(b, "dino@example.org")
    login_email(c, "emil@example.org")
    ua, ub, uc = me(a), me(b), me(c)
    for cl, ep in ((b, "dino"), (c, "emil")):
        abo(cl, f"https://fcm.googleapis.com/fcm/send/{ep}")
    social(b, ub, [], blocked=[ua])  # Dino hat Cara blockiert
    social(a, ua, [ub])
    assert not [1 for u, _ in sent if u == ub]
    put_meta(c, "mitteilungen", {"freunde": False})  # Emil will keine Anfragen als Mitteilung
    social(a, ua, [ub, uc])
    assert not [1 for u, _ in sent if u == uc]


# ------------------------------------------------------------------ Chat
def test_chat_push_kategorie_stumm_und_link(client, sent):
    from strivon_api import chat, db
    a, (b,) = client, weitere(client, 1)
    login_email(a, "fia@example.org")
    login_email(b, "gus@example.org")
    ua, ub = me(a), me(b)
    abo(b, "https://fcm.googleapis.com/fcm/send/gus")
    with db.conn() as c:
        c.execute("INSERT INTO chats(id, art, paar) VALUES ('chattest1', 'einzel', %s) ON CONFLICT DO NOTHING",
                  (":".join(sorted([ua, ub])),))
        for u in (ua, ub):
            c.execute("INSERT INTO chat_mitglieder(chat_id, user_id) VALUES ('chattest1', %s) ON CONFLICT DO NOTHING", (u,))
    chat._push([ub], "Neue Nachricht von Fia", "chattest1", text="Training um 18 Uhr?", von="Fia")
    _, m = sent[-1]
    assert m["url"] == "./#chat/chattest1" and m["tag"] == "strivon-chat-chattest1"
    assert m["body"] == "Neue Nachricht von Fia" and "Training" not in str(m)  # ohne Vorschau kein Inhalt
    assert m["badge"] == 0
    put_meta(b, "mitteilungen", {"vorschau": True})
    chat._push([ub], "Neue Nachricht von Fia", "chattest1", text="Training um 18 Uhr?", von="Fia")
    assert sent[-1][1]["body"] == "Training um 18 Uhr?" and sent[-1][1]["title"] == "Fia"
    with db.conn() as c:
        c.execute("UPDATE chat_mitglieder SET stumm = true WHERE chat_id = 'chattest1' AND user_id = %s", (ub,))
    n = len(sent)
    chat._push([ub], "Neue Nachricht von Fia", "chattest1")
    assert len(sent) == n  # stummgeschaltet
    with db.conn() as c:
        c.execute("UPDATE chat_mitglieder SET stumm = false WHERE chat_id = 'chattest1' AND user_id = %s", (ub,))
    put_meta(b, "mitteilungen", {"chat": False}, ts="2026-12-02T10:00:00.000Z")
    chat._push([ub], "Neue Nachricht von Fia", "chattest1")
    assert len(sent) == n  # Kategorie aus
    chat._push([ub], "Fia hat dich zu einer Gruppe hinzugefügt", "chattest1", kategorie="gruppen")
    assert len(sent) == n + 1  # Gruppen bleiben an


# ------------------------------------------------------------------ Planer: Erinnerungen für Browser
def test_planer_training_und_essen(client, sent, settings_patch):
    from strivon_api import push
    settings_patch(ki_key="")
    login_email(client, "h@example.org")
    abo(client)  # ohne Coach-Nachricht: nur Erinnerungen
    put_meta(client, "plan", PLAN)
    put_meta(client, "schedule", {"times": {"0": "18:00"}})
    assert push.run_once(berlin(MONTAG, 17, 0)) == 0
    assert push.run_once(berlin(MONTAG, 17, 31)) == 1  # 30 min vorher
    assert sent[-1][1]["title"] == "Gleich: Oberkörper" and "Um 18:00" in sent[-1][1]["body"]
    assert push.run_once(berlin(MONTAG, 17, 40)) == 0  # nur einmal
    assert push.run_once(berlin(MONTAG, 19, 35)) == 1  # nichts gegessen → Essen eintragen?
    assert sent[-1][1]["title"] == "Essen eintragen?" and sent[-1][1]["url"] == "./#nutrition"
    assert push.run_once(berlin(MONTAG, 19, 50)) == 0
    # Dienstag mit eingetragenem Essen: keine Erinnerung
    r = client.put("/konto/daten/foodlog/f1", json={"id": "f1", "date": "2026-12-22", "name": "Müsli",
                                                   "updated_at": "2026-12-22T08:00:00.000Z"}, headers=CSRF)
    assert r.status_code == 200
    assert push.run_once(berlin(MONTAG + dt.timedelta(days=1), 19, 35)) == 0


def test_planer_ruhezeit_wasser_und_kategorie(client, sent, settings_patch):
    from strivon_api import push
    settings_patch(ki_key="")
    login_email(client, "i@example.org")
    abo(client)
    put_meta(client, "mitteilungen", {"wasser": True, "wasserZeiten": ["11:00"], "essen": False, "essenZeit": "23:00"})
    assert push.run_once(berlin(MONTAG, 11, 10)) == 1 and sent[-1][1]["title"] == "Ein Glas Wasser?"
    assert push.run_once(berlin(MONTAG, 11, 20)) == 0
    put_meta(client, "mitteilungen", {"essen": True, "essenZeit": "23:00"}, ts="2026-12-02T10:00:00.000Z")
    assert push.run_once(berlin(MONTAG, 23, 5)) == 0  # Ruhezeit: keine Erinnerung


def test_planer_wochenfazit_sonntag(client, sent, settings_patch):
    from strivon_api import push
    settings_patch(ki_key="")
    login_email(client, "j@example.org")
    abo(client)
    put_meta(client, "mitteilungen", {"essen": False})
    sonntag = MONTAG - dt.timedelta(days=1)
    assert push.run_once(berlin(sonntag, 18, 5)) == 1
    assert sent[-1][1]["url"] == "./#wochenfazit"
    assert push.run_once(berlin(MONTAG, 18, 5)) == 0


def test_planer_erinnerungen_nicht_an_apns(client, sent, settings_patch, monkeypatch):
    from strivon_api import push
    settings_patch(ki_key="")
    login_email(client, "k@example.org")
    from strivon_api import db
    with db.conn() as c:
        c.execute("""INSERT INTO push_subs(endpoint, user_id, p256dh, auth, uhrzeit, zeitzone, aktiv, coach, art)
                     VALUES ('apns:' || repeat('a', 64), %s, '', '', '07:30', 'Europe/Berlin', true, false, 'apns')""", (me(client),))
    assert push.run_once(berlin(MONTAG, 19, 35)) == 0  # iOS plant das lokal


def test_planer_nahrungsergaenzung_kategorie_aus(client, sent, settings_patch):
    from strivon_api import push
    settings_patch(ki_key="")
    login_email(client, "l@example.org")
    abo(client)
    put_meta(client, "supplements", [{"id": "sp_k", "name": "Kreatin", "remind": {"on": True, "times": ["08:00"], "days": [0, 1, 2, 3, 4, 5, 6]}}])
    put_meta(client, "mitteilungen", {"supps": False})
    assert push.run_once(berlin(MONTAG, 8, 5)) == 0
