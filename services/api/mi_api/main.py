"""FastAPI-Anwendung (Kap. 05). Alle Fachrouter hängen unter /v1.

Vertrag: Jeder Fachbereich legt `mi_api/routers/<name>.py` mit `router = APIRouter(...)`
an (Pfade relativ, z. B. "/markets"). Fehlende Router werden übersprungen.
OpenAPI: /v1/openapi.json, Doku: /v1/docs (nur angemeldet über Reverse Proxy erreichbar).
"""
from __future__ import annotations

import importlib
import logging

from fastapi import FastAPI
from mi.config import get_settings

from . import errors

log = logging.getLogger("mi_api")

# Reihenfolge = Reihenfolge in der OpenAPI-Doku
ROUTER_MODULES = [
    "system",  # F-OPS: /system/health, /system/metrics, /system/jobs
    "auth",  # F-PLATFORM: /auth/*
    "me",  # F-PLATFORM: /me (Profil, Einstellungen, Export, Löschung)
    "settings",  # F-PLATFORM: /settings/*
    "admin",  # F-PLATFORM: /admin/*
    "access",  # Privat: /access-codes (Börsenpass-Verwaltung, nur Inhaber)
    "stream",  # F-PLATFORM: /stream (SSE)
    "search",  # F-DATA: /search
    "data",  # F-DATA: /data/* (Quellen, Entitlements, Quarantäne, Provenienz)
    "markets",  # F-MARKETS: /markets, /markets/*
    "instruments",  # F-INSTRUMENT: /instruments/*
    "analytics",  # F-INSTRUMENT: /analytics/* (DCF, Vergleich)
    "rankings",  # F-RANKING: /rankings, /scores
    "ideas",  # F-RANKING: /ideas, /calculator, /predictions
    "analyses",  # F-AI: /analyses/*
    "assistant",  # F-AI: /assistant/*
    "news",  # F-NEWS: /news, /trends, /graph
    "macro",  # F-MACRO: /macro/*, /sentiment, /institutional
    "calendar",  # F-MACRO: /calendar
    "reports",  # F-MACRO: /reports
    "portfolio",  # F-PORTFOLIO: /portfolio/*
    "risk",  # F-PORTFOLIO: /risk/*
    "watchlists",  # F-ALERTS: /watchlists
    "alerts",  # F-ALERTS: /alerts, /alert-rules
    "strategies",  # F-STRATEGY: /strategies, /backtests, /paper
    "screener",  # F-STRATEGY: /screener
]


def create_app() -> FastAPI:
    st = get_settings()
    app = FastAPI(
        title="malinpaulainvestieren API",
        version="1.0.0",
        openapi_url="/v1/openapi.json",
        docs_url="/v1/docs",
        redoc_url=None,
    )
    errors.install(app)
    try:
        from .middleware import install as install_middleware  # F-PLATFORM: Sicherheitsheader, Request-IDs
    except ImportError:
        install_middleware = None
    if install_middleware:
        install_middleware(app)
    app.state.routers_loaded = []
    for name in ROUTER_MODULES:
        mod_name = f"mi_api.routers.{name}"
        try:
            mod = importlib.import_module(mod_name)
        except ModuleNotFoundError as exc:
            if exc.name == mod_name:
                continue
            raise
        app.include_router(mod.router, prefix="/v1")
        app.state.routers_loaded.append(name)

    def _legal_check() -> None:  # F-KONTEN: fehlende Impressumsangaben beim Start melden
        try:
            from mi.platform.legal import startup_check
        except ImportError:  # pragma: no cover
            return
        startup_check()

    app.router.on_startup.append(_legal_check)

    def _private_defaults() -> None:  # private Seite: Yahoo Finance einmalig einschalten
        from mi.platform.private import apply_private_defaults

        apply_private_defaults()

    app.router.on_startup.append(_private_defaults)
    if st.RUN_WORKER_IN_API:  # pragma: no cover - Betriebsoption
        try:
            from mi_worker.embedded import attach  # F-OPS
            attach(app)
        except ImportError:
            log.warning("RUN_WORKER_IN_API gesetzt, aber mi_worker.embedded fehlt")
    return app


app = create_app()
