"""Testumgebung: eigene, kurzlebige PostgreSQL-Instanz (initdb), eingerichtet mit infra/strivon/strivon-db-init.sh;
der Dienst verbindet sich wie im Betrieb als eingeschränkte Rolle "strivon". Externe Dienste (Google, Apple,
Anthropic, SMTP, Web-Push) werden ersetzt."""
from __future__ import annotations

import base64
import dataclasses
import os
import pathlib
import shutil
import socket
import subprocess
import tempfile
import time

import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec

ROOT = pathlib.Path(__file__).resolve().parents[3]
PGBIN = pathlib.Path(os.environ.get("PGBIN", "/usr/lib/postgresql/16/bin"))
HOST = "strivon.test"
ORIGIN = f"https://{HOST}"
CSRF = {"x-strivon": "1", "origin": ORIGIN}
DB_PASSWORD = "testpasswort-" + "a" * 20


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def _as_pg(cmd: list[str], **kw):
    if os.geteuid() == 0:
        cmd = ["runuser", "-u", "postgres", "--", *cmd]
    return subprocess.run(cmd, check=True, capture_output=True, text=True, **kw)


APPLE_KEY = ec.generate_private_key(ec.SECP256R1())
APPLE_PEM = APPLE_KEY.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                                    serialization.NoEncryption()).decode()


@pytest.fixture(scope="session")
def pg():
    if not (PGBIN / "initdb").exists():
        pytest.skip("PostgreSQL-Programme nicht gefunden (PGBIN)")
    base = tempfile.mkdtemp(prefix="strivon-pg-")
    os.chmod(base, 0o777)
    datadir = os.path.join(base, "data")
    port = _free_port()
    _as_pg([str(PGBIN / "initdb"), "-D", datadir, "-U", "postgres", "--auth=trust", "-E", "UTF8", "--locale=C.UTF-8"])
    _as_pg([str(PGBIN / "pg_ctl"), "-D", datadir, "-o", f"-p {port} -k {base} -c listen_addresses=127.0.0.1",
            "-l", os.path.join(base, "log"), "-w", "start"])
    env = {**os.environ, "PGHOST": "127.0.0.1", "PGPORT": str(port), "PGUSER": "postgres",
           "PATH": f"{PGBIN}:{os.environ['PATH']}"}
    subprocess.run(["psql", "-X", "-q", "-d", "postgres", "-c", "CREATE DATABASE mi"], check=True, env=env)
    # Einrichtung genau wie im Betrieb (zweimal: muss idempotent sein)
    for _ in range(2):
        out = subprocess.run(["sh", str(ROOT / "infra/strivon/strivon-db-init.sh")], check=True, capture_output=True,
                             text=True, env={**env, "PGDATABASE": "mi", "STRIVON_DB_PASSWORD": DB_PASSWORD})
        assert "bereit" in out.stdout
    yield {"port": port, "env": env}
    _as_pg([str(PGBIN / "pg_ctl"), "-D", datadir, "-m", "immediate", "stop"])
    shutil.rmtree(base, ignore_errors=True)


@pytest.fixture(scope="session")
def app(pg):
    os.environ.update({
        "STRIVON_DATABASE_URL": f"postgresql://strivon:{DB_PASSWORD}@127.0.0.1:{pg['port']}/mi",
        "STRIVON_DATA_SECRET": "t" * 64,
        "STRIVON_HOSTS": f"{HOST},www.{HOST},strivon.localhost",
        "STRIVON_GOOGLE_CLIENT_ID": "google-client.apps.googleusercontent.com",
        "STRIVON_GOOGLE_CLIENT_SECRET": "google-geheim",
        "STRIVON_APPLE_CLIENT_ID": "de.strivon.web",
        "STRIVON_APPLE_TEAM_ID": "TEAM123456",
        "STRIVON_APPLE_KEY_ID": "KEY1234567",
        "STRIVON_APPLE_KEY_P8": base64.b64encode(APPLE_PEM.encode()).decode(),
        "STRIVON_EMAIL_LOGIN": "an",
        "STRIVON_SMTP_HOST": "smtp.test", "STRIVON_SMTP_FROM": "STRIVON <noreply@strivon.test>",
        "STRIVON_KI_SCHLUESSEL": "sk-test", "STRIVON_KI_TAGESLIMIT": "5", "STRIVON_KI_MONATSBUDGET_USD": "20",
        "STRIVON_MODERATOREN": "mod@example.org",
        "STRIVON_LEGAL_EMAIL": "kontakt@strivon.test",
        "STRIVON_PLANER": "aus",
    })
    from strivon_api import config
    config.reload()
    from strivon_api.main import app as fastapi_app
    return fastapi_app


@pytest.fixture()
def client(app, monkeypatch):
    from fastapi.testclient import TestClient
    from strivon_api import db
    sent = []
    monkeypatch.setattr("strivon_api.mail.send", lambda to, subject, text: sent.append((to, subject, text)))
    with TestClient(app, base_url=ORIGIN) as c:
        c.mails = sent
        yield c
    with db.conn() as cx:
        cx.execute("""TRUNCATE users, identities, sessions, login_flows, email_codes, password_codes, rate_events, docs,
                      shared, ki_usage, ki_month, push_subs, health_tokens, produkt_cache, chats, chat_meldungen, sperren,
                      aktiv_tage CASCADE""")
    db.close()


@pytest.fixture()
def settings_patch(monkeypatch):
    """Einstellungen für einen Test ändern: settings_patch(ki_daily_requests=2)."""
    from strivon_api import config

    def apply(**kw):
        monkeypatch.setattr(config, "_settings", dataclasses.replace(config.settings(), **kw))
    yield apply
    config.reload()


def login_email(client, email: str):
    """Hilfsfunktion: per E-Mail-Code anmelden; gibt die Nutzer-ID zurück."""
    r = client.post("/konto/email/start", json={"email": email}, headers=CSRF)
    assert r.status_code == 200, r.text
    code = next(m for m in reversed(client.mails) if m[0] == email.lower())[1].split()[0]
    r = client.post("/konto/email/pruefen", json={"email": email, "code": code}, headers=CSRF)
    assert r.status_code == 200, r.text
    return client.get("/konto/status").json()["user"]["id"]


@pytest.fixture()
def wait():
    return lambda s=0.01: time.sleep(s)
