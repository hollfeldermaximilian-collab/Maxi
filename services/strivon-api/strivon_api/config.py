"""Einstellungen aus der Umgebung (docker-compose reicht nur STRIVON-Werte und SMTP durch, nie Geheimnisse der Finanzseite)."""
from __future__ import annotations

import base64
import os
import re
import urllib.parse
from dataclasses import dataclass, field


def _env(name: str, default: str = "") -> str:
    return (os.environ.get(name) or default).strip()


def _int(name: str, default: int) -> int:
    try:
        return int(_env(name) or default)
    except ValueError:
        return default


def _float(name: str, default: float) -> float:
    try:
        return float(_env(name).replace(",", ".") or default)
    except ValueError:
        return default


def _list(value: str) -> list[str]:
    return [x.strip().lower() for x in value.replace(";", ",").split(",") if x.strip()]


@dataclass(frozen=True)
class Settings:
    database_url: str
    data_secret: str
    hosts: tuple[str, ...]
    cookie_secure: bool
    # Anmeldung
    google_client_id: str
    google_client_secret: str
    apple_client_id: str
    apple_team_id: str
    apple_key_id: str
    apple_private_key: str  # PEM
    email_login: bool
    smtp_host: str
    smtp_port: int
    smtp_user: str
    smtp_password: str
    smtp_from: str
    smtp_starttls: bool
    # KI
    ki_key: str
    ki_model: str
    ki_daily_requests: int
    ki_monthly_budget_usd: float
    # Sonstiges
    moderators: tuple[str, ...]
    # Admin-Panel (Kennzahlen in der Web-App unter #admin): Konten mit genau diesen E-Mail-Adressen
    admins: tuple[str, ...]
    push_enabled: bool
    community_enabled: bool
    health_import_enabled: bool
    legal_email: str
    user_quota_bytes: int
    session_days: int
    scheduler: bool
    # Fertiger Apple-Kurzbefehl als iCloud-Link (Health-Import mit einem Tipp installieren); leer = Bauanleitung
    health_shortcut_url: str
    # iOS-App (App Store): Bundle-ID (= Empfänger der „Mit Apple anmelden“-Tokens, APNs-Topic)
    ios_bundle_id: str = "de.strivon.app"
    # APNs (Push an die iOS-App): Token-Schlüssel (.p8) von developer.apple.com › Keys mit „Apple Push Notifications service“
    apns_key_id: str = ""
    apns_team_id: str = ""
    apns_private_key: str = ""  # PEM (aus STRIVON_APNS_KEY_P8 oder der Datei STRIVON_APNS_KEY_FILE)
    apns_sandbox: bool = False  # an = alle Geräte über die Sandbox (nur zum Testen mit Xcode-Builds)
    extra: dict = field(default_factory=dict)

    @property
    def google(self) -> bool:
        return bool(self.google_client_id and self.google_client_secret)

    @property
    def apple(self) -> bool:
        return bool(self.apple_client_id and self.apple_team_id and self.apple_key_id and self.apple_private_key)

    @property
    def smtp(self) -> bool:
        """Ein Postfach zum Versenden ist eingetragen (eigenes STRIVON_SMTP_* oder das der Finanzseite SMTP_*)."""
        return bool(self.smtp_host and self.smtp_from)

    @property
    def email(self) -> bool:
        return self.email_login and self.smtp

    @property
    def ki(self) -> bool:
        return bool(self.ki_key)

    @property
    def apns(self) -> bool:
        """Push an die iOS-App geht nur mit Key ID, Team ID, privatem Schlüssel und Bundle-ID (Topic)."""
        return bool(self.apns_key_id and self.apns_team_id and self.apns_private_key and self.ios_bundle_id)

    @property
    def configured(self) -> bool:
        """Ohne Datenbank-Zugang und Datenschlüssel gibt es keine Konten (ehrlich: dann bleibt alles lokal)."""
        return bool(self.database_url and len(self.data_secret) >= 32)


def _apple_key() -> str:
    raw = _env("STRIVON_APPLE_KEY_P8")
    if not raw:
        return ""
    if "BEGIN" in raw:
        return raw.replace("\\n", "\n")
    try:
        return base64.b64decode(raw).decode()
    except (ValueError, UnicodeDecodeError):
        return ""


def _p8(raw: str) -> str:
    """Schlüssel als PEM, als PEM mit \\n oder base64-kodiert – sonst leer."""
    raw = (raw or "").strip()
    if not raw:
        return ""
    if "BEGIN" in raw:
        return raw.replace("\\n", "\n")
    try:
        out = base64.b64decode(raw).decode()
    except (ValueError, UnicodeDecodeError):
        return ""
    return out if "BEGIN" in out else ""


def _apns_key() -> str:
    key = _p8(_env("STRIVON_APNS_KEY_P8"))
    if key:
        return key
    path = _env("STRIVON_APNS_KEY_FILE") or _env("APNS_KEY_FILE")
    if not path:
        return ""
    try:
        with open(path, encoding="utf-8") as f:
            return _p8(f.read(16384))
    except OSError:
        return ""


def _bundle_id(raw: str) -> str:
    v = (raw or "").strip()
    return v if re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9.-]{1,154}", v) else "de.strivon.app"


def _database_url() -> str:
    url = _env("STRIVON_DATABASE_URL")
    if url:
        return url
    pw = _env("STRIVON_DB_PASSWORD")
    if not pw:
        return ""
    host, name = _env("STRIVON_DB_HOST", "db"), _env("STRIVON_DB_NAME", "mi")
    return f"postgresql://strivon:{urllib.parse.quote(pw, safe='')}@{host}:5432/{urllib.parse.quote(name, safe='')}"


def _shortcut_url(raw: str) -> str:
    """Nur echte iCloud-Kurzbefehl-Links (https://www.icloud.com/shortcuts/<ID>), sonst leer."""
    m = re.fullmatch(r"https://(?:www\.)?icloud\.com/shortcuts/([0-9A-Za-z]{16,64})/?", raw.strip())
    return f"https://www.icloud.com/shortcuts/{m[1]}" if m else ""


def load() -> Settings:
    hosts = [h for h in _list(_env("STRIVON_HOSTS")) if h and h != "strivon.localhost" and not h.startswith("www.")]
    smtp_host = _env("STRIVON_SMTP_HOST") or _env("SMTP_HOST")
    own_smtp = bool(_env("STRIVON_SMTP_HOST"))
    pick = (lambda k, d="": _env(f"STRIVON_{k}", d)) if own_smtp else (lambda k, d="": _env(k, d))
    return Settings(
        database_url=_database_url(),
        data_secret=_env("STRIVON_DATA_SECRET"),
        hosts=tuple(dict.fromkeys(hosts)),
        cookie_secure=_env("STRIVON_COOKIE_SECURE", "true").lower() != "false",
        google_client_id=_env("STRIVON_GOOGLE_CLIENT_ID"),
        google_client_secret=_env("STRIVON_GOOGLE_CLIENT_SECRET"),
        apple_client_id=_env("STRIVON_APPLE_CLIENT_ID"),
        apple_team_id=_env("STRIVON_APPLE_TEAM_ID"),
        apple_key_id=_env("STRIVON_APPLE_KEY_ID"),
        apple_private_key=_apple_key(),
        # E-Mail-Code: "auto" (Standard) und "an" = an, sobald ein Postfach da ist; nur "aus" schaltet ab
        email_login=_env("STRIVON_EMAIL_LOGIN", "auto").lower() not in ("aus", "nein", "false", "0"),
        smtp_host=smtp_host,
        smtp_port=_int("STRIVON_SMTP_PORT" if own_smtp else "SMTP_PORT", 587),
        smtp_user=pick("SMTP_USER"),
        smtp_password=pick("SMTP_PASSWORD"),
        smtp_from=pick("SMTP_FROM"),
        smtp_starttls=pick("SMTP_STARTTLS", "true").lower() != "false",
        ki_key=_env("STRIVON_KI_SCHLUESSEL"),
        ki_model=_env("STRIVON_KI_MODELL", "claude-opus-5-5"),
        ki_daily_requests=_int("STRIVON_KI_TAGESLIMIT", 40),
        ki_monthly_budget_usd=_float("STRIVON_KI_MONATSBUDGET_USD", 20.0),
        moderators=tuple(_list(_env("STRIVON_MODERATOREN"))),
        admins=tuple(_list(_env("STRIVON_ADMIN_EMAILS"))),
        push_enabled=_env("STRIVON_PUSH", "an").lower() not in ("aus", "nein", "false", "0"),
        community_enabled=_env("STRIVON_COMMUNITY", "an").lower() not in ("aus", "nein", "false", "0"),
        health_import_enabled=_env("STRIVON_HEALTH_IMPORT", "an").lower() not in ("aus", "nein", "false", "0"),
        legal_email=_env("STRIVON_LEGAL_EMAIL"),
        user_quota_bytes=_int("STRIVON_SPEICHER_MB", 200) * 1024 * 1024,
        session_days=_int("STRIVON_SITZUNG_TAGE", 180),
        scheduler=_env("STRIVON_PLANER", "an").lower() not in ("aus", "nein", "false", "0"),
        health_shortcut_url=_shortcut_url(_env("STRIVON_HEALTH_SHORTCUT_URL")),
        ios_bundle_id=_bundle_id(_env("STRIVON_IOS_BUNDLE_ID")),
        apns_key_id=_env("STRIVON_APNS_KEY_ID") or _env("APNS_KEY_ID"),
        apns_team_id=_env("STRIVON_APNS_TEAM_ID") or _env("APNS_TEAM_ID") or _env("STRIVON_APPLE_TEAM_ID"),
        apns_private_key=_apns_key(),
        apns_sandbox=(_env("STRIVON_APNS_SANDBOX") or _env("APNS_SANDBOX")).lower() in ("an", "ja", "true", "1"),
    )


_settings: Settings | None = None


def settings() -> Settings:
    global _settings
    if _settings is None:
        _settings = load()
    return _settings


def reload() -> Settings:
    global _settings
    _settings = load()
    return _settings
