"""Strukturierte JSON-Logs mit Redaktion von Geheimnissen (Kap. 17/18).

    from mi.ops.logging import setup, redact, register_secret
    setup()                      # einmal beim Prozessstart (API, Worker)

* Jede Zeile ist ein JSON-Objekt: ts, level, logger, msg, plus Zusatzfelder (`extra=`).
* Redaktion: API-Schlüssel, Tokens, Passwörter, Cookies, Authorization-Header,
  `api_key`/`apikey`/`token`-Parameter in URLs sowie alle bekannten Geheimniswerte
  (Umgebung und Settings-Store) werden durch `***` ersetzt – auch in Tracebacks.
"""
from __future__ import annotations

import json
import logging
import os
import re
import sys
import threading
import traceback
from datetime import datetime, timezone

MASK = "***"

_KEY_NAMES = (
    r"api[_-]?key|apikey|access[_-]?key|secret|token|access_token|refresh_token|password|passwd|passwort|"
    r"authorization|cookie|set-cookie|x-cg-demo-api-key|x-cg-pro-api-key|x-api-key|x-finnhub-token|"
    r"x-csrf-token|mi_session|mi_csrf|session|crumb|signature|private[_-]?key"
)

_PATTERNS: list[tuple[re.Pattern, str]] = [
    # URL-/Formular-Parameter: ?apikey=XYZ&token=…
    (re.compile(rf"(?i)([?&;](?:{_KEY_NAMES})=)[^&\s\"'#]+"), rf"\1{MASK}"),
    # Header/Zuweisungen: Authorization: Bearer x, "api_key": "x", token=x
    (re.compile(rf"(?i)((?:{_KEY_NAMES})[\"']?\s*[:=]\s*[\"']?)(?:Bearer\s+|Basic\s+|Token\s+)?[^\s\"',;&}}]+"), rf"\1{MASK}"),
    (re.compile(r"(?i)\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}"), rf"\1 {MASK}"),
    # Anthropic- und ähnliche Schlüsselformate
    (re.compile(r"\bsk-ant-[A-Za-z0-9_-]{8,}"), MASK),
    (re.compile(r"\bsk-[A-Za-z0-9]{20,}"), MASK),
    # Postgres-/Redis-URLs mit Passwort
    (re.compile(r"(?i)(\b[a-z][a-z0-9+.-]*://[^:/\s@]+:)[^@\s/]+(@)"), rf"\1{MASK}\2"),
]

_secret_values: set[str] = set()
_secret_lock = threading.Lock()


def register_secret(value: str | None) -> None:
    """Merkt einen konkreten Geheimniswert zur wörtlichen Maskierung (mind. 6 Zeichen)."""
    if value and len(value) >= 6:
        with _secret_lock:
            _secret_values.add(value)


def _load_known_secrets() -> None:
    try:
        from ..config import get_settings

        st = get_settings()
        for name in ("SECRET_KEY", "ANTHROPIC_API_KEY", "FINNHUB_API_KEY", "ALPHAVANTAGE_API_KEY",
                     "TWELVEDATA_API_KEY", "FMP_API_KEY", "POLYGON_API_KEY", "FRED_API_KEY", "COINGECKO_API_KEY",
                     "SMTP_PASSWORD", "VAPID_PRIVATE_KEY"):
            register_secret(getattr(st, name, None))
    except Exception:  # noqa: S110  # pragma: no cover
        pass
    for k, v in os.environ.items():
        if any(s in k.upper() for s in ("KEY", "SECRET", "TOKEN", "PASSWORD", "PASSPHRASE")) and k.upper() != "PATH":
            register_secret(v)


def load_store_secrets() -> None:
    """Liest Geheimnisse aus dem Settings-Store nach (nach DB-Initialisierung aufrufen)."""
    try:
        from .. import settings_store

        for name in settings_store.SECRET_NAMES:
            register_secret(settings_store.get_secret(name))
    except Exception:  # noqa: S110  # pragma: no cover - DB nicht verfügbar
        pass


def redact(text: str | None) -> str:
    if not text:
        return text or ""
    out = str(text)
    with _secret_lock:
        values = sorted(_secret_values, key=len, reverse=True)
    for v in values:
        if v in out:
            out = out.replace(v, MASK)
    for pat, repl in _PATTERNS:
        out = pat.sub(repl, out)
    return out


def _redact_obj(obj):
    if isinstance(obj, str):
        return redact(obj)
    if isinstance(obj, dict):
        return {k: (MASK if re.fullmatch(rf"(?i)(?:{_KEY_NAMES})", str(k)) else _redact_obj(v)) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [_redact_obj(v) for v in obj]
    return obj


_RESERVED = set(logging.LogRecord("x", 0, "x", 0, "x", None, None).__dict__) | {"message", "asctime"}


class JsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        try:
            msg = record.getMessage()
        except Exception:
            msg = str(record.msg)
        payload = {
            "ts": datetime.fromtimestamp(record.created, tz=timezone.utc).isoformat().replace("+00:00", "Z"),
            "level": record.levelname,
            "logger": record.name,
            "msg": redact(msg),
        }
        for k, v in record.__dict__.items():
            if k not in _RESERVED and not k.startswith("_"):
                try:
                    json.dumps(v)
                    payload[k] = _redact_obj(v)
                except (TypeError, ValueError):
                    payload[k] = redact(repr(v))
        if record.exc_info:
            payload["exc"] = redact("".join(traceback.format_exception(*record.exc_info))[-4000:])
        return json.dumps(payload, ensure_ascii=False)


class TextFormatter(logging.Formatter):
    def __init__(self) -> None:
        super().__init__("%(asctime)s %(levelname)s %(name)s: %(message)s")

    def format(self, record: logging.LogRecord) -> str:
        return redact(super().format(record))


class RedactingFilter(logging.Filter):
    """Für fremde Handler: maskiert die Nachricht bereits im Record."""

    def filter(self, record: logging.LogRecord) -> bool:
        try:
            record.msg = redact(record.getMessage())
            record.args = None
        except Exception:  # noqa: S110  # pragma: no cover
            pass
        return True


_configured = False


def setup(level: str | None = None, json_logs: bool | None = None, stream=None) -> None:
    """Richtet das Root-Logging ein (idempotent)."""
    global _configured
    from ..config import get_settings

    st = get_settings()
    lvl = (level or st.LOG_LEVEL or "INFO").upper()
    if json_logs is None:
        json_logs = os.environ.get("LOG_FORMAT", "json").lower() != "text"
    _load_known_secrets()
    handler = logging.StreamHandler(stream or sys.stdout)
    handler.setFormatter(JsonFormatter() if json_logs else TextFormatter())
    handler.addFilter(RedactingFilter())
    root = logging.getLogger()
    for h in list(root.handlers):
        if getattr(h, "_mi_handler", False):
            root.removeHandler(h)
    handler._mi_handler = True  # type: ignore[attr-defined]
    root.addHandler(handler)
    root.setLevel(lvl)
    # Laute Bibliotheken dämpfen; httpx loggt sonst URLs (mit Parametern) auf INFO
    for noisy in ("httpx", "httpcore", "urllib3", "apscheduler", "curl_cffi"):
        logging.getLogger(noisy).setLevel(logging.WARNING)
    _configured = True
