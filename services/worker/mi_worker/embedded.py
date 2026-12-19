"""Einzelprozessbetrieb: Worker im API-Prozess (RUN_WORKER_IN_API=true).

Nur für kleine Installationen/Entwicklung; im Betrieb läuft der Worker als eigener Dienst.
"""
from __future__ import annotations

import logging
import threading

from fastapi import FastAPI

log = logging.getLogger("mi_worker.embedded")


def attach(app: FastAPI) -> None:
    state: dict = {}

    def _start() -> None:
        from mi.ops.registry import load_job_modules

        from .runner import Worker

        w = Worker()
        w.loaded = load_job_modules()
        t = threading.Thread(target=w.run_forever, name="mi-worker", daemon=True)
        t.start()
        state["worker"], state["thread"] = w, t
        log.info("Eingebetteter Worker gestartet")

    def _stop() -> None:
        w = state.get("worker")
        if w is not None:
            w.stop()
            state["thread"].join(timeout=40)

    app.router.add_event_handler("startup", _start)
    app.router.add_event_handler("shutdown", _stop)
