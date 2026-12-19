import pytest
from sqlalchemy import select

from mi.db import session_scope
from mi.models import User
from mi.platform.security import verify_password
from mi_api import cli


def test_create_owner_once(engine, monkeypatch):
    monkeypatch.setenv(cli.PASSWORD_ENV, "Ein-Starkes-Passwort-7")
    assert cli.main(["create-owner", "--username", "chef"]) == 0
    with session_scope() as s:
        u = s.scalar(select(User))
        assert u.role == "owner" and verify_password(u.password_hash, "Ein-Starkes-Passwort-7")
    with pytest.raises(SystemExit):
        cli.main(["create-owner", "--username", "zweiter"])


def test_weak_password_rejected(engine, monkeypatch):
    monkeypatch.setenv(cli.PASSWORD_ENV, "schwach")
    with pytest.raises(SystemExit):
        cli.main(["create-owner", "--username", "chef"])


def test_reset_2fa_and_password(engine, monkeypatch, owner):
    with session_scope() as s:
        u = s.get(User, owner)
        u.totp_enabled, u.totp_secret = True, "x"
    assert cli.main(["reset-2fa", "--username", "owner"]) == 0
    monkeypatch.setenv(cli.PASSWORD_ENV, "Wieder-Ein-Passwort-8")
    assert cli.main(["reset-password", "--username", "owner"]) == 0
    with session_scope() as s:
        u = s.get(User, owner)
        assert not u.totp_enabled and u.totp_secret is None
        assert verify_password(u.password_hash, "Wieder-Ein-Passwort-8")
    assert cli.main(["revoke-sessions", "--all"]) == 0
