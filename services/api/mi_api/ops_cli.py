"""Betriebs-CLI: alle ändernden Betriebsaktionen (der Admin-Bereich der Website ist nur lesend).

    python -m mi_api.ops_cli jobs-retry 123
    python -m mi_api.ops_cli jobs-run data.quotes_core [--payload '{"instrument_ids": [1, 2]}']
    python -m mi_api.ops_cli schedule-pause data.quotes_universe
    python -m mi_api.ops_cli schedule-resume data.quotes_universe
    python -m mi_api.ops_cli circuit-reset finnhub
    python -m mi_api.ops_cli quarantine-resolve 42 accept|reject [--note "Text"]
    python -m mi_api.ops_cli source-enable yahoo_public
    python -m mi_api.ops_cli source-disable yahoo_public
    python -m mi_api.ops_cli instrument-add SAP.DE [--provider yahoo_public] [--asset-class stock] [--no-backfill]
    python -m mi_api.ops_cli reconcile                      # Datenabgleich sofort ausführen (statt Job)

Jede Aktion schreibt einen Audit-Eintrag (via "cli"). Ausgabe als JSON auf stdout.
"""
from __future__ import annotations

import argparse
import json
import sys

from mi.db import session_scope
from mi.ops import actions
from mi.ops.actions import ActionError


def _print(obj) -> None:
    print(json.dumps(obj, ensure_ascii=False, indent=2, default=str))


def _payload(text: str | None) -> dict:
    if not text:
        return {}
    try:
        val = json.loads(text)
    except ValueError as exc:
        raise ActionError(f"--payload ist kein gültiges JSON: {exc}") from None
    if not isinstance(val, dict):
        raise ActionError("--payload muss ein JSON-Objekt sein")
    return val


def cmd_jobs_retry(a) -> dict:
    with session_scope() as db:
        return actions.retry_job(db, a.job_id)


def cmd_jobs_run(a) -> dict:
    payload = _payload(a.payload)
    with session_scope() as db:
        return actions.run_job(db, a.name, payload)


def cmd_schedule(paused: bool):
    def run(a) -> dict:
        with session_scope() as db:
            return actions.set_schedule_paused(db, a.name, paused)

    return run


def cmd_circuit_reset(a) -> dict:
    with session_scope() as db:
        return actions.reset_circuit(db, a.provider)


def cmd_quarantine_resolve(a) -> dict:
    with session_scope() as db:
        return actions.resolve_quarantine(db, a.id, a.action, a.note)


def cmd_source(enabled: bool):
    def run(a) -> dict:
        with session_scope() as db:
            return actions.set_source_enabled(db, a.name, enabled)

    return run


def cmd_instrument_add(a) -> dict:
    from .errors import ApiError
    from .routers.data import add_instrument

    with session_scope() as db:
        try:
            return add_instrument(db, a.symbol, provider=a.provider, asset_class=a.asset_class,
                                  backfill=not a.no_backfill)
        except ApiError as exc:
            detail = f" ({exc.details})" if exc.details else ""
            raise ActionError(exc.message + detail) from None


def cmd_reconcile(a) -> dict:
    from mi.data import reconcile

    with session_scope() as db:
        return reconcile.run(db, trigger="cli", external=not a.internal_only)


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(prog="mi_api.ops_cli", description="Betriebsaktionen (nur über die Kommandozeile)")
    sub = p.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("jobs-retry", help="Fehlgeschlagenen Job / Dead-Letter erneut einreihen")
    s.add_argument("job_id", type=int)
    s.set_defaults(fn=cmd_jobs_retry)
    s = sub.add_parser("jobs-run", help="Job sofort einreihen")
    s.add_argument("name")
    s.add_argument("--payload", default=None, help="JSON-Objekt")
    s.set_defaults(fn=cmd_jobs_run)
    for cmd, paused in (("schedule-pause", True), ("schedule-resume", False)):
        s = sub.add_parser(cmd, help="Zeitplan pausieren" if paused else "Zeitplan fortsetzen")
        s.add_argument("name")
        s.set_defaults(fn=cmd_schedule(paused))
    s = sub.add_parser("circuit-reset", help="Circuit Breaker eines Anbieters zurücksetzen")
    s.add_argument("provider")
    s.set_defaults(fn=cmd_circuit_reset)
    s = sub.add_parser("quarantine-resolve", help="Quarantäne-Eintrag übernehmen oder verwerfen")
    s.add_argument("id", type=int)
    s.add_argument("action", choices=["accept", "reject"])
    s.add_argument("--note", default=None)
    s.set_defaults(fn=cmd_quarantine_resolve)
    for cmd, enabled in (("source-enable", True), ("source-disable", False)):
        s = sub.add_parser(cmd, help="Datenquelle einschalten" if enabled else "Datenquelle ausschalten")
        s.add_argument("name")
        s.set_defaults(fn=cmd_source(enabled))
    s = sub.add_parser("instrument-add", help="Instrument anlegen (nur nach Bestätigung durch eine aktive Quelle)")
    s.add_argument("symbol")
    s.add_argument("--provider", default=None)
    s.add_argument("--asset-class", default=None)
    s.add_argument("--no-backfill", action="store_true")
    s.set_defaults(fn=cmd_instrument_add)
    s = sub.add_parser("reconcile", help="Datenabgleich sofort ausführen")
    s.add_argument("--internal-only", action="store_true", help="nur interne Konsistenz, keine externen Quellen")
    s.set_defaults(fn=cmd_reconcile)
    return p


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    try:
        _print(args.fn(args))
    except ActionError as exc:
        print(f"Fehler: {exc}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":  # pragma: no cover
    sys.exit(main())
