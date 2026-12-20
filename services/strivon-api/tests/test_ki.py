import base64
from types import SimpleNamespace

import anthropic
import httpx
import pytest

from conftest import CSRF, login_email


class FakeMessages:
    def __init__(self):
        self.calls = []
        self.replies = []

    def create(self, **kw):
        self.calls.append(kw)
        r = self.replies.pop(0) if self.replies else reply("Hallo!")
        if isinstance(r, Exception):
            raise r
        return r


def reply(text, stop="end_turn", inp=1000, out=200, searches=0, model="claude-opus-5-5"):
    usage = SimpleNamespace(input_tokens=inp, output_tokens=out, cache_creation_input_tokens=0, cache_read_input_tokens=0,
                            server_tool_use=SimpleNamespace(web_search_requests=searches) if searches else None)
    content = [SimpleNamespace(type="text", text=text)] if text is not None else []
    return SimpleNamespace(stop_reason=stop, content=content, usage=usage, model=model)


@pytest.fixture()
def fake(monkeypatch):
    from strivon_api import ki
    msgs = FakeMessages()
    monkeypatch.setattr(ki, "_client", SimpleNamespace(beta=SimpleNamespace(messages=msgs)))
    return msgs


def test_text_und_aufrufparameter(client, fake):
    login_email(client, "a@example.org")
    r = client.post("/konto/ki", json={"messages": [{"role": "user", "content": "Wie viel Protein?"}]}, headers=CSRF)
    assert r.status_code == 200 and r.json()["text"] == "Hallo!" and r.json()["modell"] == "claude-opus-5-5"
    call = fake.calls[0]
    assert call["model"] == "claude-opus-5-5" and call["fallbacks"] == "default"
    assert call["betas"] == ["server-side-fallback-2026-07-01"] and "thinking" not in call and "tools" not in call
    assert call["messages"] == [{"role": "user", "content": "Wie viel Protein?"}]


def test_bild_websuche_json(client, fake):
    login_email(client, "a@example.org")
    img = base64.b64encode(b"\xff\xd8\xff fake jpeg").decode()
    fake.replies = [reply('{"kcal": 500}', searches=1)]
    r = client.post("/konto/ki", json={"messages": [{"role": "user", "content": "Was ist das?"}],
                                       "bilder": [{"media_type": "image/jpeg", "data": img}], "websuche": True, "json": True},
                    headers=CSRF)
    assert r.status_code == 200 and r.json()["text"] == '{"kcal": 500}'
    call = fake.calls[0]
    content = call["messages"][-1]["content"]
    assert content[0] == {"type": "image", "source": {"type": "base64", "media_type": "image/jpeg", "data": img}}
    assert content[1] == {"type": "text", "text": "Was ist das?"}
    assert call["tools"][0]["type"] == "web_search_20260318" and "JSON" in call["system"]


def test_bild_falsches_format(client, fake):
    login_email(client, "a@example.org")
    r = client.post("/konto/ki", json={"messages": [{"role": "user", "content": "x"}],
                                       "bilder": [{"media_type": "image/tiff", "data": "AAAA"}]}, headers=CSRF)
    assert r.status_code == 400 and r.json()["code"] == "image_rejected"


def test_pause_turn_wird_fortgesetzt(client, fake):
    login_email(client, "a@example.org")
    fake.replies = [reply(None, stop="pause_turn"), reply("fertig")]
    r = client.post("/konto/ki", json={"messages": [{"role": "user", "content": "suche"}], "websuche": True}, headers=CSRF)
    assert r.json()["text"] == "fertig" and len(fake.calls) == 2
    assert fake.calls[1]["messages"][-1]["role"] == "assistant"


def test_ablehnung(client, fake):
    login_email(client, "a@example.org")
    fake.replies = [reply(None, stop="refusal")]
    r = client.post("/konto/ki", json={"messages": [{"role": "user", "content": "x"}]}, headers=CSRF)
    assert r.status_code == 422 and r.json()["code"] == "refused"


def test_tageslimit(client, fake, settings_patch):
    settings_patch(ki_daily_requests=2)
    login_email(client, "a@example.org")
    body = {"messages": [{"role": "user", "content": "x"}]}
    assert client.post("/konto/ki", json=body, headers=CSRF).status_code == 200
    assert client.post("/konto/ki", json=body, headers=CSRF).status_code == 200
    r = client.post("/konto/ki", json=body, headers=CSRF)
    assert r.status_code == 429 and r.json()["code"] == "rate_limited" and r.json()["grund"] == "tageslimit"
    assert len(fake.calls) == 2
    st = client.get("/konto/ki").json()
    assert st["heute"] == 2 and st["rest_heute"] == 0


def test_monatsbudget_und_kosten(client, fake, settings_patch):
    from strivon_api import db
    login_email(client, "a@example.org")
    fake.replies = [reply("a", inp=1_000_000, out=100_000)]  # 4 $ + 2 $ = 6 $
    client.post("/konto/ki", json={"messages": [{"role": "user", "content": "x"}]}, headers=CSRF)
    with db.conn() as c:
        assert abs(float(c.execute("SELECT cost_usd FROM ki_month").fetchone()["cost_usd"]) - 6.0) < 1e-6
    settings_patch(ki_monthly_budget_usd=5.0)
    r = client.post("/konto/ki", json={"messages": [{"role": "user", "content": "x"}]}, headers=CSRF)
    assert r.status_code == 429 and r.json()["grund"] == "monatsbudget"


def test_ohne_schluessel_und_ohne_anmeldung(client, fake, settings_patch):
    body = {"messages": [{"role": "user", "content": "x"}]}
    r = client.post("/konto/ki", json=body, headers=CSRF)
    assert r.status_code == 401 and r.json()["code"] == "session_expired"
    login_email(client, "a@example.org")
    settings_patch(ki_key="")
    r = client.post("/konto/ki", json=body, headers=CSRF)
    assert r.status_code == 503 and r.json()["code"] == "unavailable" and "KI-Schlüssel" in r.json()["message"]
    assert client.get("/konto/status").json()["ki"] is False


def test_anbieterfehler(client, fake):
    login_email(client, "a@example.org")
    req = httpx.Request("POST", "https://api.anthropic.com/v1/messages")
    fake.replies = [anthropic.RateLimitError("zu viel", response=httpx.Response(429, request=req), body=None),
                    anthropic.APIConnectionError(request=req)]
    body = {"messages": [{"role": "user", "content": "x"}]}
    r = client.post("/konto/ki", json=body, headers=CSRF)
    assert r.status_code == 429 and r.json()["grund"] == "anbieter"
    r = client.post("/konto/ki", json=body, headers=CSRF)
    assert r.status_code == 503 and r.json()["code"] == "unavailable"


def test_eingabe_pruefung(client, fake):
    login_email(client, "a@example.org")
    assert client.post("/konto/ki", json={"messages": []}, headers=CSRF).status_code == 400
    assert client.post("/konto/ki", json={"messages": [{"role": "system", "content": "x"}]}, headers=CSRF).status_code == 400
    r = client.post("/konto/ki", json={"messages": [{"role": "user", "content": "a"}, {"role": "assistant", "content": "b"}]}, headers=CSRF)
    assert r.status_code == 400 and fake.calls == []


def test_keine_inhalte_in_protokollen_oder_datenbank(client, fake, caplog, pg):
    import logging
    import psycopg
    caplog.set_level(logging.DEBUG)
    login_email(client, "a@example.org")
    secret_text = "GEHEIMER-PROMPT-INHALT-123"
    img = base64.b64encode(b"\xff\xd8\xff GEHEIMES-BILD").decode()
    req = httpx.Request("POST", "https://api.anthropic.com/v1/messages")
    fake.replies = [reply("ok"), anthropic.BadRequestError("abgelehnt", response=httpx.Response(400, request=req), body=None)]
    body = {"messages": [{"role": "user", "content": secret_text}], "bilder": [{"media_type": "image/jpeg", "data": img}]}
    assert client.post("/konto/ki", json=body, headers=CSRF).status_code == 200
    assert client.post("/konto/ki", json=body, headers=CSRF).json()["code"] == "image_rejected"
    assert secret_text not in caplog.text and img not in caplog.text
    # In der Datenbank landen nur Zähler (Anfragen, Token) – kein Text, kein Bild
    with psycopg.connect(host="127.0.0.1", port=pg["port"], user="postgres", dbname="mi", autocommit=True) as su:
        for (tbl,) in su.execute("SELECT tablename FROM pg_tables WHERE schemaname = 'strivon'").fetchall():
            rows = su.execute(f"SELECT string_agg(t::text, ' ') FROM strivon.{tbl} t").fetchone()[0] or ""
            assert secret_text not in rows and "GEHEIMES" not in rows, tbl
