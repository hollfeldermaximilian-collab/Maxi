"""Chat-Medien: Sprachnachrichten, behaltene Fotos, Sticker, Trainingspläne, GIFs über den Server (ohne IP an GIPHY),
Melden, Ablauf, Export – immer nur für Mitglieder und nicht für Blockierte."""
import base64
import hashlib
import os

import pytest

from conftest import CSRF
from test_chat import JPEG, P, befreunden

M4A = b"\x00\x00\x00\x20ftypM4A \x00\x00\x00\x00" + os.urandom(3000)
WEBM = b"\x1a\x45\xdf\xa3" + os.urandom(2000)


@pytest.fixture()
def drei(app, client):
    a, b, c = (P(app, client, f"{n.lower()}.m@example.org", n) for n in ("Alma", "Bodo", "Cleo"))
    befreunden(a, b)
    chat = a.post("/konto/freunde/chats", json={"mitglieder": [b.id]}).json()["chat"]
    return a, b, c, chat["id"]


def sprache(p, cid, raw=M4A, mime="audio/mp4", ms=4200):
    return p.post(f"/konto/freunde/chats/{cid}/sprache?dauer_ms={ms}", content=raw, headers={"content-type": mime})


def test_sprachnachricht_senden_hoeren_ablauf(drei):
    a, b, c, cid = drei
    m = sprache(a, cid).json()["nachricht"]
    assert m["art"] == "sprache" and m["sprache"]["dauer_ms"] == 4200 and m["sprache"]["verfuegbar"]
    assert "reaktionen" in m  # gemeinsame Felder aus chat.py bleiben
    r = b.get(f"/konto/freunde/sprache/{m['id']}")
    assert r.status_code == 200 and r.content == M4A and r.headers["content-type"] == "audio/mp4"
    assert "no-store" in r.headers["cache-control"]
    assert a.get(f"/konto/freunde/sprache/{m['id']}").status_code == 200  # eigene nochmal anhören
    assert c.get(f"/konto/freunde/sprache/{m['id']}").status_code == 404  # kein Mitglied
    assert b.chats()[0]["zuletzt"]["vorschau"] == "Sprachnachricht"
    # WebM geht, falsches Format, falsche Angabe, zu lang
    assert sprache(a, cid, WEBM, "audio/webm;codecs=opus").status_code == 200
    assert sprache(a, cid, WEBM, "audio/mp4").json()["code"] == "audioformat"
    assert sprache(a, cid, JPEG, "audio/mp4").json()["code"] == "audioformat"
    assert sprache(a, cid, ms=200_000).json()["code"] == "dauer"
    assert sprache(a, cid, os.urandom(10) + M4A * 600).status_code == 413
    # nach 30 Tagen sind die Bytes weg, die Nachricht bleibt
    from strivon_api import chat, db
    with db.conn() as cx:
        cx.execute("UPDATE chat_sprache SET laeuft_ab = now() - interval '1 minute' WHERE nachricht_id = %s", (m["id"],))
        chat.purge(cx)
        assert cx.execute("SELECT audio FROM chat_sprache WHERE nachricht_id = %s", (m["id"],)).fetchone()["audio"] is None
    assert b.get(f"/konto/freunde/sprache/{m['id']}").status_code == 410
    (alt,) = [x for x in b.msgs(cid) if x["id"] == m["id"]]
    assert alt["sprache"]["verfuegbar"] is False


def test_sprache_nur_unter_freunden_und_nicht_blockiert(drei):
    a, b, c, cid = drei
    m = sprache(a, cid).json()["nachricht"]
    b.social(friends=[a], blocked=[a])
    assert b.get(f"/konto/freunde/sprache/{m['id']}").status_code == 404
    assert sprache(a, cid).status_code == 403


def test_foto_im_chat_behalten(drei):
    a, b, c, cid = drei
    r = a.post(f"/konto/freunde/chats/{cid}/bilder?w=1200&h=900", content=JPEG,
               headers={"content-type": "image/jpeg", "x-bildtext": "Nach%20dem%20Training%20%F0%9F%92%AA"})
    m = r.json()["nachricht"]
    assert m["art"] == "bild" and m["bild"]["text"] == "Nach dem Training 💪" and m["bild"]["w"] == 1200
    for _ in range(3):  # beliebig oft ansehen
        g = b.get(f"/konto/freunde/bilder/{m['id']}")
        assert g.status_code == 200 and g.content == JPEG
    assert c.get(f"/konto/freunde/bilder/{m['id']}").status_code == 404
    assert b.chats()[0]["zuletzt"]["vorschau"].startswith("Foto: Nach dem Training")
    # Melden nur mit den echten Bytes
    bad = b.post("/konto/freunde/melden", json={"nachricht_id": m["id"], "grund": "x", "bild_base64": base64.b64encode(b"x").decode()})
    assert bad.json()["code"] == "bild_passt_nicht"
    ok = b.post("/konto/freunde/melden", json={"nachricht_id": m["id"], "grund": "unpassend",
                                               "bild_base64": base64.b64encode(JPEG).decode()})
    assert ok.json()["ok"]
    from strivon_api import chat, db
    with db.conn() as cx:
        (rep,) = [x for x in chat.meldungen(cx) if x["nachricht_id"] == m["id"]]
        assert rep["bild"] and chat.meldung_bild(cx, rep["id"])[1] == JPEG
    # Bildunterschrift: Wortfilter, Länge; falsches Format
    assert a.post(f"/konto/freunde/chats/{cid}/bilder", content=JPEG,
                  headers={"content-type": "image/jpeg", "x-bildtext": "fick%20dich"}).status_code == 422
    assert a.post(f"/konto/freunde/chats/{cid}/bilder", content=JPEG,
                  headers={"content-type": "image/jpeg", "x-bildtext": "x" * 301}).json()["code"] == "text"
    assert a.post(f"/konto/freunde/chats/{cid}/bilder", content=M4A, headers={"content-type": "image/jpeg"}).status_code == 415
    # Absender löscht → weg
    assert a.c.delete(f"/konto/freunde/nachrichten/{m['id']}", headers=CSRF).json()["ok"]
    assert b.get(f"/konto/freunde/bilder/{m['id']}").status_code == 404
    with db.conn() as cx:
        assert not cx.execute("SELECT 1 FROM chat_bilder WHERE nachricht_id = %s", (m["id"],)).fetchone()


def test_sticker(drei):
    a, b, _, cid = drei
    m = a.post(f"/konto/freunde/chats/{cid}/sticker", json={"sticker": "daumen"}).json()["nachricht"]
    assert m["art"] == "sticker" and m["sticker"] == "daumen"
    assert b.chats()[0]["zuletzt"]["vorschau"] == "Sticker: Daumen hoch"
    assert a.post(f"/konto/freunde/chats/{cid}/sticker", json={"sticker": "<svg>"}).json()["code"] == "sticker"
    assert a.get("/konto/freunde/medien").json()["sticker"][0] == "hantel"


PLAN = {"art": "plan", "titel": "Push Pull Beine", "summary": "3 Tage", "geheim": "weg damit",
        "days": [{"weekday": 0, "type": "strength", "title": "Push", "est_min": 55, "history": [1, 2],
                  "exercises": [{"variant_id": "bench_press_barbell", "reason": "Grundübung", "weight_kg": 100,
                                 "sets": [{"type": "work", "reps": [6, 10], "rest": 120, "unit": "reps", "rir": [1, 3]}]},
                                {"variant_id": "<script>", "sets": []}]},
                 {"weekday": 2, "type": "run", "title": "Lauf", "budget_min": 40, "exercises": [],
                  "endurance": {"title": "Lauf: Locker", "kind": "easy", "segments": [{"label": "Locker", "min": 30, "target": "RPE 3"}]}}]}


def test_plan_schicken_und_uebernehmen(drei):
    a, b, c, cid = drei
    m = a.post(f"/konto/freunde/chats/{cid}/plan", json={"plan": PLAN}).json()["nachricht"]
    assert m["art"] == "plan" and m["plan"] == {"titel": "Push Pull Beine", "art": "plan", "tage": 2, "uebungen": 1,
                                                "minuten": 95, "tag_titel": ["Push", "Lauf"], "wochentage": [0, 2]}
    assert b.chats()[0]["zuletzt"]["vorschau"] == "Trainingsplan: Push Pull Beine"
    full = b.get(f"/konto/freunde/plaene/{m['id']}").json()
    p = full["plan"]
    assert full["von"] == "Alma" and "geheim" not in p and "history" not in p["days"][0]
    (ex,) = p["days"][0]["exercises"]
    assert ex["variant_id"] == "bench_press_barbell" and "weight_kg" not in ex and ex["sets"][0]["reps"] == [6, 10]
    assert p["days"][1]["endurance"]["segments"][0]["min"] == 30
    assert c.get(f"/konto/freunde/plaene/{m['id']}").status_code == 404
    # einzelner Tag, Wortfilter, leer
    tag = {"art": "tag", "titel": "Beine", "days": [PLAN["days"][0]]}
    assert a.post(f"/konto/freunde/chats/{cid}/plan", json={"plan": tag}).json()["nachricht"]["plan"]["art"] == "tag"
    assert a.post(f"/konto/freunde/chats/{cid}/plan", json={"plan": {**tag, "days": PLAN["days"]}}).json()["code"] == "plan"
    assert a.post(f"/konto/freunde/chats/{cid}/plan", json={"plan": {**PLAN, "titel": "Arschloch-Plan"}}).status_code == 422
    assert a.post(f"/konto/freunde/chats/{cid}/plan", json={"plan": {"days": []}}).json()["code"] == "plan"
    assert a.post(f"/konto/freunde/chats/{cid}/plan", json={"plan": {"days": [{"title": "x"}]}}).json()["code"] == "plan"


class _Resp:
    def __init__(self, status=200, data=None, raw=b"", ctype="application/json"):
        self.status_code, self._data, self._raw = status, data, raw
        self.headers = {"content-type": ctype}

    def json(self):
        return self._data

    def iter_content(self, n):
        yield self._raw


def _gif(gid, host="media2.giphy.com"):
    return {"id": gid, "title": f"{gid} GIF", "rating": "g",
            "images": {"fixed_width": {"url": f"https://{host}/media/{gid}/200w.gif?cid=abc", "width": "200", "height": "150"},
                       "fixed_width_small": {"url": f"https://{host}/media/{gid}/100w.gif", "width": "100", "height": "75"}}}


@pytest.fixture()
def giphy(monkeypatch):
    from strivon_api import chat_medien
    chat_medien.CACHE.clear()
    calls = []

    def get(url, params=None, **kw):
        calls.append((url, dict(params or {}), kw.get("headers") or {}))
        if url.endswith("/search"):
            return _Resp(data={"data": [_gif("Abc123x"), _gif("Evil999", host="evil.example.com")],
                               "pagination": {"total_count": 100}})
        if url.endswith("/trending"):
            return _Resp(data={"data": [_gif("Trend77")], "pagination": {"total_count": 1}})
        if url.endswith("/Zzz4444"):
            return _Resp(data={"data": _gif("Zzz4444")})
        if "giphy.com/media/" in url:
            return _Resp(raw=b"GIF89a" + b"x" * 50, ctype="image/gif")
        return _Resp(status=404, data={})
    monkeypatch.setattr(chat_medien.requests, "get", get)
    return calls


def test_gifs_ohne_schluessel_aus(drei, monkeypatch, giphy):
    a, _, _, cid = drei
    monkeypatch.delenv("STRIVON_GIPHY_KEY", raising=False)
    assert a.get("/konto/freunde/medien").json()["gif_suche"] is False
    assert a.post("/konto/freunde/gifs/suche", json={"q": "jubel"}).json()["code"] == "gif_aus"
    assert not giphy


def test_gifs_suche_proxy_und_senden(drei, monkeypatch, giphy):
    a, b, c, cid = drei
    monkeypatch.setenv("STRIVON_GIPHY_KEY", "test-schluessel")
    assert a.get("/konto/freunde/medien").json()["gif_suche"] is True
    r = a.post("/konto/freunde/gifs/suche", json={"q": "  jubel  "}).json()
    assert [g["id"] for g in r["gifs"]] == ["Abc123x"] and r["weiter"] == 24  # fremder Host fällt weg
    url, params, headers = giphy[0]
    assert params["q"] == "jubel" and params["rating"] == "g" and params["api_key"] == "test-schluessel"
    assert "X-Forwarded-For" not in headers  # nichts von der Person geht an GIPHY
    assert [g["id"] for g in a.post("/konto/freunde/gifs/suche", json={"q": ""}).json()["gifs"]] == ["Trend77"]
    assert a.post("/konto/freunde/gifs/suche", json={"q": "porno"}).json()["gifs"] == []
    img = a.get("/konto/freunde/gifs/Abc123x?gr=gross")
    assert img.status_code == 200 and img.content.startswith(b"GIF89a") and img.headers["content-type"] == "image/gif"
    assert giphy[-1][0] == "https://media2.giphy.com/media/Abc123x/200w.gif"  # ohne Tracking-Parameter
    n = len(giphy)
    assert a.get("/konto/freunde/gifs/Abc123x?gr=gross").status_code == 200 and len(giphy) == n  # aus dem Speicher
    assert a.get("/konto/freunde/gifs/..%2Fx").status_code == 404
    # senden (auch ein GIF, das noch nicht im Speicher ist → Abfrage nach Kennung)
    m = a.post(f"/konto/freunde/chats/{cid}/gif", json={"gif": "Zzz4444"}).json()["nachricht"]
    assert m["art"] == "gif" and m["gif"]["id"] == "Zzz4444" and m["gif"]["w"] == 200 and m["gif"]["verfuegbar"]
    assert b.chats()[0]["zuletzt"]["vorschau"] == "GIF"
    assert a.post(f"/konto/freunde/chats/{cid}/gif", json={"gif": "Nope000"}).json()["code"] in ("gif", "gif_netz")
    assert c.post(f"/konto/freunde/chats/{cid}/gif", json={"gif": "Abc123x"}).status_code == 404


def test_export_und_konto_loeschen(drei):
    a, b, _, cid = drei
    sprache(a, cid)
    a.post(f"/konto/freunde/chats/{cid}/sticker", json={"sticker": "feuer"})
    a.post(f"/konto/freunde/chats/{cid}/plan", json={"plan": PLAN})
    a.post(f"/konto/freunde/chats/{cid}/bilder", content=JPEG, headers={"content-type": "image/jpeg", "x-bildtext": "Hi"})
    ex = a.get("/konto/export").json()["chats"]["medien"]
    assert ex["sprachnachrichten_gesendet"] == 1 and ex["sticker"][0]["sticker"] == "feuer"
    assert ex["plaene"][0]["plan"]["titel"] == "Push Pull Beine" and ex["fotos_behalten"][0]["text"] == "Hi"
    assert b.get("/konto/export").json()["chats"]["medien"]["plaene"] == []  # nur eigene
    from strivon_api import db
    with db.conn() as cx:
        n = cx.execute("SELECT count(*) AS n FROM chat_sprache s JOIN chat_nachrichten m ON m.id = s.nachricht_id "
                       "WHERE m.von = %s", (a.id,)).fetchone()["n"]
        assert n == 1
        cx.execute("DELETE FROM users WHERE id = %s", (a.id,))
        assert not cx.execute("SELECT 1 FROM chat_bilder b JOIN chat_nachrichten m ON m.id = b.nachricht_id "
                              "WHERE m.chat_id = %s", (cid,)).fetchone()
        assert not cx.execute("SELECT 1 FROM chat_nachrichten WHERE von = %s", (a.id,)).fetchone()


def test_sha_fuer_bilder_gespeichert(drei):
    a, _, _, cid = drei
    m = a.post(f"/konto/freunde/chats/{cid}/bilder", content=JPEG, headers={"content-type": "image/jpeg"}).json()["nachricht"]
    from strivon_api import db
    with db.conn() as cx:
        row = cx.execute("SELECT sha256, bild FROM chat_bilder WHERE nachricht_id = %s", (m["id"],)).fetchone()
    assert row["sha256"] == hashlib.sha256(JPEG).hexdigest() and JPEG not in bytes(row["bild"])  # verschlüsselt


def test_spaeter_beigetreten_sieht_alte_medien_nicht(drei):
    a, b, c, _ = drei
    befreunden(a, b, c)
    g = a.post("/konto/freunde/chats", json={"mitglieder": [b.id], "gruppe": True, "name": "Team"}).json()["chat"]
    alt = sprache(a, g["id"]).json()["nachricht"]
    assert a.post(f"/konto/freunde/chats/{g['id']}/mitglieder", json={"mitglieder": [c.id]}).status_code == 200
    neu = sprache(a, g["id"]).json()["nachricht"]
    assert c.get(f"/konto/freunde/sprache/{alt['id']}").status_code == 404
    assert c.get(f"/konto/freunde/sprache/{neu['id']}").status_code == 200


def test_reaktionen_und_antworten_auf_medien(drei):
    a, b, _, cid = drei
    v = sprache(a, cid).json()["nachricht"]
    st = a.post(f"/konto/freunde/chats/{cid}/sticker", json={"sticker": "feuer"}).json()["nachricht"]
    r = b.post(f"/konto/freunde/nachrichten/{st['id']}/reaktion", json={"emoji": "👍"})
    assert r.status_code == 200 and r.json()["reaktionen"] == {"👍": [b.id]}
    # Text-Antwort auf eine Sprachnachricht: Zitat mit „Sprachnachricht“
    t = b.post(f"/konto/freunde/chats/{cid}/nachrichten", json={"text": "Gute Idee", "antwort_auf": v["id"]}).json()["nachricht"]
    assert t["antwort"] == {"id": v["id"], "von": a.id, "art": "sprache", "vorschau": "Sprachnachricht"}
    # mit einem Medium antworten (Sticker, Sprache, Plan, Foto)
    s2 = b.post(f"/konto/freunde/chats/{cid}/sticker", json={"sticker": "daumen", "antwort_auf": st["id"]}).json()["nachricht"]
    assert s2["antwort"]["vorschau"] == "Sticker: Feuer" and s2["sticker"] == "daumen"
    v2 = b.post(f"/konto/freunde/chats/{cid}/sprache?dauer_ms=2000&antwort_auf={t['id']}", content=M4A,
                headers={"content-type": "audio/mp4"}).json()["nachricht"]
    assert v2["antwort"]["vorschau"] == "Gute Idee"
    assert b.post(f"/konto/freunde/chats/{cid}/plan", json={"plan": PLAN, "antwort_auf": v["id"]}).json()["nachricht"]["antwort"]["id"] == v["id"]
    assert b.post(f"/konto/freunde/chats/{cid}/sticker", json={"sticker": "daumen", "antwort_auf": 999999}).json()["code"] == "antwort"
    (seen,) = [m for m in a.msgs(cid) if m["id"] == st["id"]]
    assert seen["reaktionen"] == {"👍": [b.id]}
