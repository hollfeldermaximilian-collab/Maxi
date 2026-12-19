import pyotp
import pytest

PASSWORD = "Sehr-Sicheres-Passwort-1"


@pytest.fixture()
def login(anon, owner):
    """Meldet sich über die echte Login-Route an und setzt den CSRF-Header."""

    def _login(username="owner", password=PASSWORD):
        r = anon.post("/v1/auth/login", json={"username": username, "password": password})
        if r.status_code == 200 and r.json().get("csrf_token"):
            anon.headers["X-CSRF-Token"] = r.json()["csrf_token"]
        return r

    return _login


def _enable_totp(client):
    """Richtet TOTP für die angemeldete Sitzung ein. Gibt (secret, recovery_codes) zurück."""
    r = client.post("/v1/auth/totp/setup")
    assert r.status_code == 200, r.text
    secret = r.json()["secret"]
    r = client.post("/v1/auth/totp/enable", json={"code": pyotp.TOTP(secret).now()})
    assert r.status_code == 200, r.text
    return secret, r.json()["recovery_codes"]


@pytest.fixture()
def enable_totp():
    return _enable_totp


@pytest.fixture()
def password():
    return PASSWORD
