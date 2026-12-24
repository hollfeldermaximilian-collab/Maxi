"""Plan-Codes: erstellen (zufällig oder Wunsch-Code), von beliebig vielen Konten einlösen, Zähler, aktualisieren,
löschen, Start-Codes aus plan_seed_codes.json (nur mit dem Code lesbar), Versuche begrenzt, Export."""
import base64
import json
import os

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from conftest import CSRF
from test_chat import P

PLAN = {"art": "plan", "titel": "Push Pull", "summary": "2 Tage", "geheim": "weg",
        "days": [{"weekday": 0, "type": "strength", "title": "Brust Schulter Trizeps", "est_min": 60,
                  "exercises": [{"variant_id": "bench_db_incline", "weight_kg": 30,
                                 "sets": [{"type": "warmup", "reps": [8, 10], "rest": 60, "unit": "reps"},
                                          {"type": "work", "reps": [6, 8], "rest": 120, "unit": "reps"}]}]},
                 {"weekday": 3, "type": "strength", "title": "Rücken Bizeps Bauch",
                  "exercises": [{"variant_id": "crunch", "sets": [{"type": "work", "reps": [6, 8], "unit": "reps"}]}]}]}


def leute(app, client, *namen):
    return [P(app, client, f"{n.lower()}.pc@example.org", n) for n in namen]


def einloesen(p, code):
    return p.post("/konto/plaene/einloesen", json={"code": code})


def test_zufalls_code_fuer_viele(app, client):
    a, b, c = leute(app, client, "Anna", "Ben", "Cem")
    r = a.post("/konto/plaene/codes", json={"plan": PLAN}).json()
    code = r["code"]
    assert code.startswith("PLAN-") and len(code) == 14 and r["kurz"]["uebungen"] == 2 and r["abrufe"] == 0
    for p, schreibweise in ((b, code), (c, code.lower().replace("-", " ")), (b, code[5:].replace("-", ""))):
        x = einloesen(p, schreibweise).json()
        assert x["von"] == "Anna" and x["eigen"] is False and x["code"] == code
        assert "geheim" not in x["plan"] and "weight_kg" not in x["plan"]["days"][0]["exercises"][0]
        assert x["plan"]["days"][0]["exercises"][0]["sets"][0]["type"] == "warmup"
    assert einloesen(a, code).json()["eigen"] is True
    (mein,) = a.get("/konto/plaene/codes").json()["codes"]
    assert mein["code"] == code and mein["abrufe"] == 4
    assert b.get("/konto/plaene/codes").json()["codes"] == []


def test_wunsch_code_aktualisieren_loeschen(app, client):
    a, b = leute(app, client, "Mia", "Tom")
    assert a.post("/konto/plaene/codes", json={"plan": PLAN, "code": "maxpush"}).json()["code"] == "MAXPUSH"
    assert b.post("/konto/plaene/codes", json={"plan": PLAN, "code": "MAX-PUSH"}).json()["code"] == "vergeben"
    assert a.post("/konto/plaene/codes", json={"plan": PLAN, "code": "ab"}).json()["code"] == "code"
    assert a.post("/konto/plaene/codes", json={"plan": PLAN, "code": "Arschloch"}).status_code == 422
    assert einloesen(b, "MaxPush").json()["plan"]["titel"] == "Push Pull"
    neu = {**PLAN, "titel": "Push Pull 2.0"}
    assert b.c.put("/konto/plaene/codes/MAXPUSH", json={"plan": neu}, headers=CSRF).status_code == 404  # nicht ihrer
    assert a.c.put("/konto/plaene/codes/MAXPUSH", json={"plan": neu}, headers=CSRF).json()["kurz"]["titel"] == "Push Pull 2.0"
    assert einloesen(b, "MAXPUSH").json()["plan"]["titel"] == "Push Pull 2.0"
    assert a.get("/konto/plaene/codes").json()["codes"][0]["abrufe"] == 2
    b.c.delete("/konto/plaene/codes/MAXPUSH", headers=CSRF)  # fremder Code bleibt
    assert einloesen(b, "MAXPUSH").status_code == 200
    a.c.delete("/konto/plaene/codes/MAXPUSH", headers=CSRF)
    assert einloesen(b, "MAXPUSH").json()["code"] == "unbekannt"


def test_pruefung_und_versuche(app, client):
    (a,) = leute(app, client, "Ida")
    assert a.post("/konto/plaene/codes", json={"plan": {"days": []}}).json()["code"] == "plan"
    assert einloesen(a, "x").json()["code"] == "code"
    assert client.post("/konto/plaene/einloesen", json={"code": "PLAN-AAAA-BBBB"}, headers=CSRF).status_code == 401
    codes = [einloesen(a, f"PLAN-AAAA-{i:04d}").json()["code"] for i in range(31)]
    assert codes[:30] == ["unbekannt"] * 30 and codes[30] == "zu_viele"


def test_start_code_nur_mit_code_lesbar(app, client, monkeypatch, tmp_path):
    from strivon_api import plan_codes
    n = "ABCDEFGH2345"
    salz, nonce = os.urandom(16), os.urandom(12)
    kennung = plan_codes.seed_kennung(n)
    daten = AESGCM(plan_codes.seed_schluessel(n, salz)).encrypt(nonce, json.dumps(PLAN).encode(), kennung.encode())
    f = tmp_path / "seeds.json"
    f.write_text(json.dumps([{"kennung": kennung, **{k: base64.b64encode(v).decode() for k, v in
                                                       (("salz", salz), ("nonce", nonce), ("daten", daten))}}]))
    monkeypatch.setattr(plan_codes, "SEED_FILE", f)
    plan_codes._seeds.cache_clear()
    try:
        a, b = leute(app, client, "Lea", "Max")
        for p in (a, b, a):
            x = einloesen(p, "plan-abcd-efgh-2345").json()
            assert x["von"] == "STRIVON" and x["plan"]["days"][1]["title"] == "Rücken Bizeps Bauch"
        assert einloesen(a, "PLAN-ABCD-EFGH-2346").json()["code"] == "unbekannt"
        assert n not in f.read_text() and "Bizeps" not in f.read_text()
    finally:
        plan_codes._seeds.cache_clear()


def test_export_enthaelt_codes(app, client):
    (a,) = leute(app, client, "Ole")
    code = a.post("/konto/plaene/codes", json={"plan": PLAN}).json()["code"]
    ex = a.get("/konto/export").json()
    assert [x["code"] for x in ex["plan_codes"]] == [code] and ex["plan_codes"][0]["plan"]["titel"] == "Push Pull"
