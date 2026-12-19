"""Startpunkt: `python -m mi_worker [--once] [--queues a,b] [--no-scheduler] [--init-db] [--healthcheck]`."""
from __future__ import annotations

import argparse
import json
import socket
import sys
from datetime import timedelta


def _healthcheck() -> int:
    """Docker-Healthcheck: Heartbeat eines Workers auf diesem Host jünger als 90 s."""
    from mi.db import session_scope
    from mi.models import utcnow
    from mi.models_ops import WorkerHeartbeat
    from sqlalchemy import select

    try:
        with session_scope() as db:
            limit = utcnow() - timedelta(seconds=90)
            row = db.scalar(select(WorkerHeartbeat).where(WorkerHeartbeat.hostname == socket.gethostname(),
                                                          WorkerHeartbeat.last_seen_at >= limit,
                                                          WorkerHeartbeat.stopped_at.is_(None)).limit(1))
        return 0 if row is not None else 1
    except Exception:
        return 1


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="mi_worker", description="Malin Paula Investieren-Worker")
    p.add_argument("--once", action="store_true", help="einen Durchlauf ausführen und beenden")
    p.add_argument("--queues", help="nur diese Queues (Komma-getrennt)")
    p.add_argument("--no-scheduler", action="store_true", help="keine Zeitpläne auswerten")
    p.add_argument("--concurrency", type=int, help="Parallelität je Queue")
    p.add_argument("--init-db", action="store_true", help="Tabellen anlegen (nur Entwicklung/Demo, sonst Alembic)")
    p.add_argument("--healthcheck", action="store_true", help="Exit 0, wenn ein Worker dieses Hosts lebt")
    args = p.parse_args(argv)

    if args.healthcheck:
        return _healthcheck()

    from mi.ops.logging import load_store_secrets, setup

    setup()
    if args.init_db:
        from mi.db import create_all

        create_all()
    load_store_secrets()
    from mi.ops.registry import load_job_modules

    from .runner import Worker

    loaded = load_job_modules()
    w = Worker(queues=args.queues.split(",") if args.queues else None, run_scheduler=not args.no_scheduler,
               concurrency=args.concurrency)
    w.loaded = loaded
    if args.once:
        res = w.run_once()
        print(json.dumps(res, default=str))
        return 0
    w.install_signals()
    w.run_forever()
    return 0


if __name__ == "__main__":
    sys.exit(main())
