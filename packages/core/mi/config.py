"""Zentrale Konfiguration (Umgebungsvariablen / .env).

Alles, was zur Laufzeit in der Oberfläche geändert werden kann (Intervalle,
Gewichtungen, API-Schlüssel), liegt zusätzlich im Settings-Store
(mi/settings_store.py) und überschreibt die Werte hier.
"""
from __future__ import annotations

import os
import secrets
from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=(".env", "../.env"), extra="ignore")

    APP_NAME: str = "malinpaulainvestieren"
    APP_ENV: str = "production"  # production | development
    LOG_LEVEL: str = "INFO"
    TIMEZONE: str = "Europe/Berlin"

    DATA_DIR: str = str(Path(__file__).resolve().parents[3] / "data")
    DATABASE_URL: str | None = None  # Standard: SQLite in DATA_DIR
    REDIS_URL: str | None = None  # optional: verteilt Live-Ereignisse zwischen API und Worker

    SECRET_KEY: str | None = None  # wird beim ersten Start erzeugt und in DATA_DIR gespeichert
    PUBLIC_BASE_URL: str = "http://localhost:8000"
    COOKIE_SECURE: bool | None = None  # None = automatisch (https in PUBLIC_BASE_URL)
    SESSION_DAYS: int = 14

    # Prozessrollen: Scheduler/Worker laufen im eigenen Dienst (services/worker).
    # Für Einzelprozess-Betrieb kann der API-Prozess den Worker mitstarten.
    RUN_WORKER_IN_API: bool = False
    WORKER_CONCURRENCY: int = 4
    SESSION_IDLE_MINUTES: int = 120
    # Sitzungen registrierter Nutzer (Rolle "user"): länger, da ohne Verwaltungsrechte
    USER_SESSION_DAYS: int = 30
    USER_SESSION_IDLE_MINUTES: int = 4320  # 3 Tage

    # Öffentliche Registrierung (Konten mit Rolle "user"). Ohne SMTP bleibt sie geschlossen
    # (außer APP_ENV=development/test: Bestätigungslinks landen dann im Log). Im privaten Modus immer zu.
    REGISTRATION_OPEN: bool = True

    # Private Seite (Standard): Ohne Anmeldung ist nichts erreichbar außer dem Code-Bildschirm,
    # der Inhaber-Anmeldung und den Rechtstexten. Gäste kommen nur mit einem Börsenpass (Einmal-Code,
    # vom Inhaber vergeben) hinein; das Gerät bleibt GUEST_SESSION_DAYS lang gemerkt (bei jeder
    # Nutzung verlängert). Mit PRIVATE_MODE=false gilt wieder die öffentliche Seite mit Registrierung.
    PRIVATE_MODE: bool = True
    GUEST_SESSION_DAYS: int = 365
    START_ACCESS_CODES: int = 10

    # Anbieterkennzeichnung (§ 5 DDG) – NIE im Code erfinden; leer = Warnung für den Admin
    IMPRESSUM_NAME: str | None = None
    IMPRESSUM_ANSCHRIFT: str | None = None
    IMPRESSUM_EMAIL: str | None = None
    IMPRESSUM_TELEFON: str | None = None
    IMPRESSUM_VERANTWORTLICH: str | None = None  # § 18 Abs. 2 MStV

    # Datenanbieter (Schlüssel können auch in der Oberfläche hinterlegt werden)
    ANTHROPIC_API_KEY: str | None = None
    FINNHUB_API_KEY: str | None = None
    ALPHAVANTAGE_API_KEY: str | None = None
    TWELVEDATA_API_KEY: str | None = None
    FMP_API_KEY: str | None = None
    POLYGON_API_KEY: str | None = None  # Massive/Polygon
    FRED_API_KEY: str | None = None  # optional; ohne Schlüssel nur fredgraph.csv
    COINGECKO_API_KEY: str | None = None  # Demo-Key optional
    YOUTUBE_API_KEY: str | None = None  # YouTube Data API v3 (offiziell, Google Cloud Console)
    REDDIT_CLIENT_ID: str | None = None  # Reddit-API (eigene App, nur lesend, optional)
    REDDIT_CLIENT_SECRET: str | None = None
    SEC_USER_AGENT: str | None = None  # Pflicht für SEC EDGAR, z. B. "MI privat name@example.com"
    # Inoffizielle, öffentliche Yahoo-Chart-Endpunkte: KEINE Lizenz, nur private Nutzung,
    # standardmäßig aus und in der Oberfläche als "inoffiziell" gekennzeichnet.
    ENABLE_YAHOO_PUBLIC: bool = False

    # Monatsbudget (USD) für Daten, KI, Hosting, Speicher – weiche/harte Grenze
    BUDGET_MONTHLY_SOFT_USD: float = 40.0
    BUDGET_MONTHLY_HARD_USD: float = 60.0

    # Broker-Orders sind nicht implementiert und standardmäßig deaktiviert (Kap. 18)
    ENABLE_BROKER_ORDERS: bool = False

    # Web-Push (VAPID) – optional
    VAPID_PUBLIC_KEY: str | None = None
    VAPID_PRIVATE_KEY: str | None = None
    VAPID_SUBJECT: str | None = None

    # E-Mail-Benachrichtigungen
    SMTP_HOST: str | None = None
    SMTP_PORT: int = 587
    SMTP_USER: str | None = None
    SMTP_PASSWORD: str | None = None
    SMTP_FROM: str | None = None
    SMTP_STARTTLS: bool = True

    # Demonstrationsmodus: synthetische Daten, in der Oberfläche dauerhaft markiert.
    DEMO_MODE: bool = False

    @property
    def data_path(self) -> Path:
        p = Path(self.DATA_DIR)
        p.mkdir(parents=True, exist_ok=True)
        return p

    @property
    def database_url(self) -> str:
        if self.DATABASE_URL:
            url = self.DATABASE_URL
            if url.startswith("postgres://"):
                url = "postgresql+psycopg://" + url[len("postgres://"):]
            elif url.startswith("postgresql://"):
                url = "postgresql+psycopg://" + url[len("postgresql://"):]
            return url
        return f"sqlite:///{self.data_path / 'mi.db'}"

    @property
    def is_sqlite(self) -> bool:
        return self.database_url.startswith("sqlite")

    @property
    def secret_key(self) -> str:
        if self.SECRET_KEY:
            return self.SECRET_KEY
        f = self.data_path / "secret.key"
        if not f.exists():
            f.write_text(secrets.token_urlsafe(48))
            os.chmod(f, 0o600)
        return f.read_text().strip()

    @property
    def cookie_secure(self) -> bool:
        if self.COOKIE_SECURE is not None:
            return self.COOKIE_SECURE
        return self.PUBLIC_BASE_URL.startswith("https://")


@lru_cache
def get_settings() -> Settings:
    return Settings()
