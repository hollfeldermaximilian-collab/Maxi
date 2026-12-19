"""Integration: Admin-Bereich ist nur lesend und nur für owner/admin (Besucher 401, andere Rollen 403)."""
from __future__ import annotations

from datetime import timedelta

import pytest

ADMIN_GET = [
    "/v1/admin/overview", "/v1/admin/sources", "/v1/admin/usage", "/v1/admin/budget", "/v1/admin/db",
    "/v1/admin/backups", "/v1/admin/jobs", "/v1/admin/logs", "/v1/admin/audit", "/v1/admin/models",
    "/v1/admin/analysis-quality", "/v1/admin/data-age", "/v1/admin/alerts", "/v1/admin/system",
    "/v1/admin/providers", "/v1/admin/freshness", "/v1/admin/quality", "/v1/admin/reconcile",
    "/v1/admin/users", "/v1/admin/security",
]


def _role_client(role: str, username: str):
    from fastapi.testclient import TestClient
    from mi.db import session_scope
    from mi.models import User
    from mi.platform.security import CSRF_COOKIE, CSRF_HEADER, SESSION_COOKIE, create_session, hash_password
    from mi.util import utcnow
    from mi_api.main import create_app

    with session_scope() as s:
        u = User(username=username, password_hash=hash_password("Sehr-Sicheres-Passwort-1"), role=role,
                 password_changed_at=utcnow())
        s.add(u)
        s.flush()
        token, sess = create_session(s, u, "127.0.0.1", "pytest", mfa_passed=True)
        csrf = sess.csrf_token
    c = TestClient(create_app())
    c.cookies.set(SESSION_COOKIE, token)
    c.cookies.set(CSRF_COOKIE, csrf)
    c.headers[CSRF_HEADER] = csrf
    return c


def test_all_admin_routes_are_get_only():
    from mi_api.routers import admin

    methods = {m for r in admin.router.routes for m in getattr(r, "methods", set())}
    assert methods <= {"GET", "HEAD"}, methods


def test_admin_routes_owner_ok_visitor_401(client, anon):
    for path in ADMIN_GET:
        r = client.get(path)
        assert r.status_code == 200, (path, r.text)
        assert anon.get(path).status_code == 401, path


@pytest.mark.parametrize("role", ["viewer", "user"])
def test_admin_routes_forbidden_for_other_roles(engine, role):
    with _role_client(role, f"nutzer_{role}") as c:
        for path in ("/v1/admin/overview", "/v1/admin/reconcile", "/v1/admin/users", "/v1/admin/security",
                     "/v1/admin/providers", "/v1/system/jobs"):
            assert c.get(path).status_code == 403, path


def test_admin_role_admin_allowed(engine):
    with _role_client("admin", "admin2") as c:
        assert c.get("/v1/admin/reconcile").status_code == 200


def test_admin_has_no_write_methods(client):
    for path in ("/v1/admin/overview", "/v1/admin/reconcile", "/v1/admin/users", "/v1/admin/providers"):
        for method in ("post", "put", "patch", "delete"):
            assert getattr(client, method)(path).status_code == 405, (method, path)


def test_providers_never_expose_secret_values(client):
    from mi import settings_store

    settings_store.set_secret("FINNHUB_API_KEY", "geheim-123456")
    try:
        r = client.get("/v1/admin/providers")
        assert r.status_code == 200
        assert "geheim-123456" not in r.text
        row = next(x for x in r.json()["items"] if x["provider"] == "finnhub")
        assert row["key_configured"] is True and row["key_names"] == ["FINNHUB_API_KEY"]
        assert {"license", "public_display", "error_rate_7d", "daily_limit", "last_success_at"} <= set(row)
        ecb = next(x for x in r.json()["items"] if x["provider"] == "ecb")
        assert ecb["public_display"] is True
        yahoo = next(x for x in r.json()["items"] if x["provider"] == "yahoo_public")
        assert yahoo["public_display"] is False and yahoo["unofficial"] is True
    finally:
        settings_store.set_secret("FINNHUB_API_KEY", None)


def test_redact_masks_keys():
    from mi_api.routers.admin import redact

    msg = "HTTP 401 https://api.x.io/q?symbol=AAPL&token=abc123&apikey=XYZ Authorization: Bearer eyJ.a.b"
    out = redact(msg)
    assert "abc123" not in out and "XYZ" not in out and "eyJ.a.b" not in out
    assert "symbol=AAPL" in out


def test_reconcile_view_shows_latest_run_and_filters(client):
    from mi.data.reconcile import Finding, Tally  # noqa: F401 – Vertrag
    from mi.db import session_scope
    from mi.models_data import ReconcileFinding, ReconcileRun
    from mi.util import utcnow

    now = utcnow()
    with session_scope() as s:
        old = ReconcileRun(started_at=now - timedelta(hours=1), finished_at=now - timedelta(hours=1), trigger="x",
                           status="ok", checks=1, ok=1, notices=0, warnings=0, errors=0, skipped=0, summary={})
        run = ReconcileRun(started_at=now, finished_at=now, trigger="stuendlich", status="abweichungen", checks=3,
                           ok=1, notices=0, warnings=1, errors=1, skipped=2, summary={"instrumente": 2})
        s.add_all([old, run])
        s.flush()
        s.add_all([
            ReconcileFinding(run_id=run.id, check="quelle_devisen_ezb", ticker="EURUSD", severity="warnung",
                             source_a="yahoo_public", value_a=1.0712, source_b="ecb", value_b=1.0704,
                             diff_rel=0.00075, message="Abweichung", created_at=now),
            ReconcileFinding(run_id=run.id, check="veraenderung", ticker="SAP.DE", severity="fehler",
                             message="Veränderung falsch", created_at=now),
            ReconcileFinding(run_id=run.id, check="kurs_schluss", ticker="AAPL", severity="ok", message="ok",
                             created_at=now),
        ])
        run_id, old_id = run.id, old.id
    body = client.get("/v1/admin/reconcile").json()
    assert body["run"]["id"] == run_id and len(body["runs"]) == 2
    assert [f["severity"] for f in body["findings"]] == ["fehler", "warnung"]  # ok ausgeblendet, schwerste zuerst
    assert body["findings"][1]["check_label"].startswith("Devisenkurs") and body["findings"][1]["external"] is True
    assert body["finding_counts"] == {"fehler": 1, "warnung": 1, "ok": 1}
    assert any(c["key"] == "quelle_krypto" for c in body["checks"])
    assert body["thresholds"]["relativ_je_anlageklasse"]["quelle"]["fx"] == [0.001, 0.005]
    assert len(client.get("/v1/admin/reconcile", params={"include_ok": True}).json()["findings"]) == 3
    only = client.get("/v1/admin/reconcile", params={"severity": "warnung"}).json()["findings"]
    assert [f["ticker"] for f in only] == ["EURUSD"]
    assert client.get(f"/v1/admin/reconcile/runs/{old_id}").json()["run"]["status"] == "ok"
    assert client.get("/v1/admin/reconcile/runs/999999").status_code == 404
    assert client.get("/v1/admin/reconcile", params={"severity": "egal"}).status_code == 422


def test_users_and_security_overview(client, owner):
    from mi.db import session_scope
    from mi.models import User
    from mi.platform.audit import audit
    from mi.platform.security import hash_password
    from mi.util import utcnow

    with session_scope() as s:
        s.add(User(username="gesperrt", password_hash=hash_password("Sehr-Sicheres-Passwort-1"), role="viewer",
                   failed_logins=5, locked_until=utcnow() + timedelta(minutes=10)))
        audit(s, "login.fail", target="gesperrt", ip="203.0.113.7", reason="passwort")
        audit(s, "login.fail", target="gesperrt", ip="203.0.113.7", reason="passwort")
        audit(s, "login.locked", ip="203.0.113.7")
    u = client.get("/v1/admin/users").json()
    assert u["total"] == 2 and u["by_role"] == {"owner": 1, "viewer": 1}
    assert u["sessions_active"] >= 1 and u["users_active"] >= 1
    assert [x["username"] for x in u["locked"]] == ["gesperrt"]
    assert len(u["registrations"]) == 30 and u["registrations"][-1]["count"] == 2
    assert "password_hash" not in str(u) and "email" not in {k for x in u["locked"] for k in x}
    sec = client.get("/v1/admin/security").json()
    assert sec["failed_logins_24h"] == 2 and sec["lockouts_7d"] == 1
    assert sec["top_ips_24h"][0] == {"ip": "203.0.113.7", "count": 2}
    assert sec["daily"][-1]["login.fail"] == 2
    assert any(e["action"] == "login.locked" for e in sec["recent"])


def test_freshness_quality_system_storage(client):
    from mi.data import read, store
    from mi.data.universe import ensure_instruments
    from mi.db import session_scope

    with session_scope() as s:
        ensure_instruments(s)
        inst = read.instrument(s, "AAPL")
        store.quarantine(s, kind="bar", provider="yahoo_public", reason="ausreisser: Sprung +40 % ohne Kapitalmaßnahme",
                         payload={}, instrument_id=inst.id, alert=False)
    fr = client.get("/v1/admin/freshness").json()
    assert fr["instruments"] > 300
    assert fr["without_quote"]["count"] == fr["instruments"]  # noch keine Kurse
    assert fr["without_daily_bars"]["count"] == fr["instruments"]
    stock = next(r for r in fr["by_class"] if r["asset_class"] == "stock")
    assert stock["status"] == {"keine_quelle": stock["instruments"]} and stock["shares"]["keine_quelle"] == 100.0
    q = client.get("/v1/admin/quality").json()
    assert q["quarantine"]["open"] == 1 and q["quarantine"]["by_code"] == {"ausreisser": 1}
    assert q["outliers"]["open"] == 1 and q["outliers"]["recent"][0]["ticker"] == "AAPL"
    sy = client.get("/v1/admin/system").json()
    assert sy["api"]["db"] == "ok" and isinstance(sy["queues"], list) and "failed_jobs" in sy
    db = client.get("/v1/admin/db").json()
    assert any(t["table"] == "reconcile_runs" for t in db["tables"])
    assert "table_sizes_available" in db
