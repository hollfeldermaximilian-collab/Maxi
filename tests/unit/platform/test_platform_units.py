import time

import pyotp
import pytest

from mi.platform import budget, policy, totp
from mi.platform.audit import _mask
from mi.platform.security import hash_password, password_problems, verify_password


def test_argon2id_hash_and_verify():
    h = hash_password("Ein-Sehr-Gutes-Passwort-9")
    assert h.startswith("$argon2id$")
    assert verify_password(h, "Ein-Sehr-Gutes-Passwort-9")
    assert not verify_password(h, "falsch")


def test_password_policy():
    assert password_problems("kurz") != []
    assert password_problems("nurkleinbuchstabenlang") != []
    assert password_problems("Owner-Passwort-123", "owner") != []
    assert password_problems("Gutes-Passwort-2026!") == []


def test_lock_duration_grows_and_caps():
    assert policy.lock_duration(0).total_seconds() == 60
    assert policy.lock_duration(1).total_seconds() == 120
    assert policy.lock_duration(30) == policy.MAX_LOCK


def test_require_2fa_env(monkeypatch):
    monkeypatch.setenv("REQUIRE_2FA", "false")
    assert policy.require_2fa() is False
    monkeypatch.setenv("REQUIRE_2FA", "true")
    assert policy.require_2fa() is True
    monkeypatch.delenv("REQUIRE_2FA")
    assert policy.require_2fa() is True


def test_totp_match_step_window_and_qr():
    secret = totp.new_secret()
    now = time.time()
    code = pyotp.TOTP(secret).at(now)
    step = totp.match_step(secret, code, now=now)
    assert step == int(now // 30)
    assert totp.match_step(secret, "000000" if code != "000000" else "111111", now=now) is None
    assert totp.match_step(secret, pyotp.TOTP(secret).at(now - 300), now=now) is None
    assert totp.qr_data_uri(totp.provisioning_uri(secret, "owner")).startswith("data:image/svg+xml;base64,")


def test_recovery_codes_unique_and_verifiable():
    codes = totp.new_recovery_codes()
    assert len(codes) == 10 and len(set(codes)) == 10
    h = totp.hash_recovery(codes[0])
    assert totp.verify_recovery(h, codes[0].lower().replace("-", " "))
    assert not totp.verify_recovery(h, codes[1])


def test_audit_masks_secrets():
    masked = _mask({"password": "x", "api_key": "y", "nested": {"token": "z", "ok": 1}, "name": "n"})
    assert masked == {"password": "***", "api_key": "***", "nested": {"token": "***", "ok": 1}, "name": "n"}


def test_budget_limits(db):
    from mi import settings_store

    settings_store.put("budget", {"monthly_soft_usd": 1.0, "monthly_hard_usd": 2.0,
                                  "categories": {"daten": 100.0, "ki": 100.0, "hosting": 100.0, "speicher": 100.0}})
    settings_store.clear_cache()
    assert budget.allow(db, "ki", expensive=True)
    budget.record(db, "anthropic", 1.5, input_tokens=10)
    assert budget.status(db)["state"] == "soft"
    assert budget.allow(db, "ki", expensive=False) and not budget.allow(db, "ki", expensive=True)
    budget.record(db, "finnhub", 0.6)
    st = budget.status(db)
    assert st["state"] == "hard" and not budget.allow(db, "daten")
    assert st["breakdown"]["ki"] == pytest.approx(1.5) and st["breakdown"]["daten"] == pytest.approx(0.6)


def test_budget_fixed_costs(db):
    from mi import settings_store

    settings_store.put("budget", {"fixed_costs": {"hosting_usd": 12.0, "speicher_usd": 3.0}})
    settings_store.clear_cache()
    assert budget.spent(db) == pytest.approx(15.0)
    assert budget.spent(db, "hosting") == pytest.approx(12.0)
    assert budget.spent(db, "ki") == 0.0
