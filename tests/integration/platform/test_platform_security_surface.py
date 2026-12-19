"""Alle geladenen Router: ohne Anmeldung muss jede Route (außer den öffentlichen) 401 liefern."""
import re

from fastapi.routing import APIRoute

PUBLIC = {
    ("POST", "/v1/auth/login"), ("POST", "/v1/auth/totp"), ("GET", "/v1/auth/session"),
    ("POST", "/v1/auth/logout"), ("GET", "/v1/auth/legal"),
    # Live-Stream für Besucher (öffentliche Kanäle, Lizenz-Schranke; Tests: test_stream_public.py)
    ("GET", "/v1/stream"), ("GET", "/v1/stream/quotes"), ("GET", "/v1/stream/data-status"),
}
PUBLIC_PREFIXES = ("/v1/system/health",)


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
            if (method, path) in PUBLIC or path.startswith(PUBLIC_PREFIXES):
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
