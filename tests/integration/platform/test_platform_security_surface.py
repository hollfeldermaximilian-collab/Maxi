"""Alle geladenen Router: ohne Anmeldung muss jede Route (außer den öffentlichen) 401 liefern.

Die Liste der öffentlichen Routen ist die Zugriffsmatrix für Besucher (docs/KONTEN.md) –
jede neue öffentliche Route muss hier bewusst eingetragen werden."""
import re

from fastapi.routing import APIRoute

PUBLIC = {
    # Anmeldung und Konten
    ("POST", "/v1/auth/login"), ("POST", "/v1/auth/totp"), ("GET", "/v1/auth/session"),
    ("POST", "/v1/auth/logout"), ("GET", "/v1/auth/legal"), ("GET", "/v1/auth/registration"),
    ("POST", "/v1/auth/register"), ("POST", "/v1/auth/verify-email"), ("POST", "/v1/auth/password/forgot"),
    ("POST", "/v1/auth/password/reset"), ("POST", "/v1/auth/code"),  # Börsenpass einlösen (privat)
    # Öffentlich lesbare Fachseiten (Lizenz-Schranke greift in der Leseschicht)
    ("GET", "/v1/search"),
    ("GET", "/v1/markets"), ("GET", "/v1/markets/universes"), ("GET", "/v1/markets/heatmap"),
    ("GET", "/v1/markets/breadth"), ("GET", "/v1/markets/sectors"), ("GET", "/v1/markets/movers"),
    ("GET", "/v1/markets/hours"), ("GET", "/v1/markets/assets/{asset_class}"), ("GET", "/v1/markets/fx/matrix"),
    ("GET", "/v1/markets/crypto/global"), ("GET", "/v1/markets/analysis"),
    ("GET", "/v1/instruments"), ("GET", "/v1/instruments/facets"), ("GET", "/v1/instruments/{iid}"),
    ("GET", "/v1/instruments/{iid}/bars"), ("GET", "/v1/instruments/{iid}/technicals"),
    ("GET", "/v1/instruments/{iid}/signals"), ("GET", "/v1/instruments/{iid}/fundamentals"),
    ("GET", "/v1/instruments/{iid}/quellen-check"),  # öffentlich nur als gesperrter Block (ohne Bewertungen)
    ("POST", "/v1/analytics/dcf"), ("GET", "/v1/analytics/dcf/defaults/{iid}"),
    ("GET", "/v1/analytics/multiples/{iid}"), ("GET", "/v1/analytics/compare"),
    ("GET", "/v1/news"), ("GET", "/v1/news/{news_id}"),
    ("GET", "/v1/macro/series"), ("GET", "/v1/macro/series/{series_id:path}"), ("GET", "/v1/macro/dashboard"),
    ("GET", "/v1/macro/yield-curve"), ("GET", "/v1/macro/regime"), ("GET", "/v1/macro/regime/history"),
    ("GET", "/v1/sentiment"), ("GET", "/v1/sentiment/history"), ("GET", "/v1/institutional"),
    ("GET", "/v1/institutional/filers/{cik}"), ("GET", "/v1/calendar"), ("GET", "/v1/calendar/upcoming"),
    ("GET", "/v1/risk/scenarios"), ("GET", "/v1/risk/instrument/{instrument_id}"),
    ("GET", "/v1/screener/fields"), ("POST", "/v1/screener/parse"), ("POST", "/v1/screener/run"),
    ("GET", "/v1/screener/export"),
    # Live-Stream für Besucher (öffentliche Kanäle, Lizenz-Schranke; Tests: test_stream_public.py)
    ("GET", "/v1/stream"), ("GET", "/v1/stream/quotes"), ("GET", "/v1/stream/data-status"),
}
PUBLIC_PREFIXES = ("/v1/system/health",)
# Live-Stream: Zugriffsregeln verantwortet der Stream-Bereich (eigene Tests)
SKIP_PREFIXES = ("/v1/stream",)


def _fill(path: str) -> str:
    return re.sub(r"\{[^}]+\}", "1", path)


def _iter_routes(app):
    """(Pfad, Methoden) aller HTTP-Routen – auch bei FastAPI-Versionen mit verzögert
    eingebundenen Routern (`_IncludedRouter.effective_route_contexts`)."""
    for route in app.routes:
        if isinstance(route, APIRoute):
            yield route.path, set(route.methods or ())
        elif hasattr(route, "effective_route_contexts"):
            for ctx in route.effective_route_contexts():
                methods = getattr(ctx, "methods", None)
                if methods:
                    yield ctx.path, set(methods)


def test_all_routes_require_auth(anon):
    app = anon.app
    failures = []
    checked = 0
    for path, methods in _iter_routes(app):
        if not path.startswith("/v1"):
            continue
        for method in sorted(methods - {"HEAD", "OPTIONS"}):
            if (method, path) in PUBLIC or path.startswith(PUBLIC_PREFIXES) or path.startswith(SKIP_PREFIXES):
                continue
            r = anon.request(method, _fill(path))
            checked += 1
            if r.status_code != 401:
                failures.append(f"{method} {path} -> {r.status_code}")
    assert checked > 10
    assert not failures, "Ungeschützte Routen: " + ", ".join(failures)


def test_openapi_and_docs_protected(anon, client):
    assert anon.get("/v1/openapi.json").status_code == 401
    assert anon.get("/v1/docs").status_code == 401
    assert client.get("/v1/openapi.json").status_code == 200


def test_security_headers(anon):
    r = anon.get("/v1/auth/session")
    h = r.headers
    assert h["x-content-type-options"] == "nosniff"
    assert h["x-frame-options"] == "DENY"
    assert "noindex" in h["x-robots-tag"]
    assert "default-src 'none'" in h["content-security-policy"]
    assert h["cache-control"] == "no-store"
    assert len(h["x-request-id"]) >= 8
