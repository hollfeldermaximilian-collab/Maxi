# malinpaulainvestieren

Öffentliche **Informationsseite** über Aktien, Märkte und andere Anlagen (malinpaulainvestieren.com). Jeder kann sie
ansehen; mit einem kostenlosen Konto lassen sich Watchlists, Alarme und Einstellungen speichern. Über die Seite kann
nichts gekauft werden, und sie gibt keine Anlageberatung: Prognosen und Einordnungen sind Modellergebnisse, kein
Versprechen. Die Plattform sammelt Marktdaten aus rechtmäßig nutzbaren Quellen, rechnet nachvollziehbar und zeigt zu
jedem Wert Quelle und Zeitpunkt. Öffentlich angezeigt werden nur Daten, deren Lizenz das erlaubt.

> Technischer Name in Docker, Pfaden und Befehlen bleibt `sharevane` (z. B. `/opt/sharevane`, `malinpaulainvestieren update`),
> damit Daten-Volumes und Installation erhalten bleiben.

Sie aktualisiert sich serverseitig, auch wenn kein Browser offen ist.

> Keine Renditegarantie, keine echten Orders. Fehlt eine Quelle, steht dort „keine Quelle“. Es werden keine Daten erfunden.

## Was die Plattform kann

| Bereich | Inhalt |
|---|---|
| Übersicht, Märkte | Leitindizes mit Datenfrische, Heatmap, Marktbreite, Sektorrotation, Top-Bewegungen, Börsenzeiten je Handelsplatz, Krypto, Rohstoffe, Devisen und Anleihen |
| Aktien, ETFs, Vergleich | Detailseite mit Chart (1T…MAX, Indikatoren, RSI/MACD), Technik über mehrere Zeiteinheiten, Fundamentaldaten, DCF mit Sensitivität, Vergleich bis 10 Werte |
| Score und Top 10 | Gesamtscore aus 9 Faktoren (15/15/15/15/10/8/7/10/5), tägliche Top-10-Listen, gesperrt bei Datenabdeckung unter 70 % |
| Investmentideen | Ideen mit Szenarien, Versionen und Positionsrechner (Risiko, Stopp, Ziel, CRV). Das Morgenbriefing friert sie ein, der Schlussbericht vergleicht sie mit dem Tagesschluss |
| KI-Analysen, Assistent | Analysekomponenten bis zum Chef-Analysten. Zahlen kommen aus dem Code, Text vom Modell, jede Tatsache hat einen Beleg. Der Assistent hat nur lesende Werkzeuge |
| Nachrichten | Nachrichten, YouTube, Podcasts, Blogs und Reddit mit **Seriositätsbewertung**. Video- und Forenbeiträge zählen als Meinung, bis eine seriöse Quelle bestätigt. **Quellen erscheinen nur, wenn du die Quellenanzeige einschaltest** |
| Wirtschaft, Kalender, Berichte | Makroreihen mit Revisionsständen, Marktregime, Stimmungsradar, institutionelle Daten, Termine, sieben Berichtsarten |
| Screener, Watchlists, Alerts | Filter in normaler Sprache (z. B. „Aktien mit KGV unter 15“), Watchlists, Alarme mit Hysterese und Abkühlzeit, Frühwarnsystem, Zustellung intern, per E-Mail und per Web-Push |
| Portfolio, Risiko | Journal, TWR/MWR, CSV-Import, deutscher Steuerschätzer, VaR/CVaR, Stresstests, Monte Carlo |
| Strategien | Backtests ohne Blick in die Zukunft, Walk-Forward, Paper Trading, Champion/Challenger |
| Admin | Datenquellen, Budget, Jobs, Dead-Letter, Backups, Protokolle, Audit |

Design: Schwarz/Weiß mit Grün und Rot für Gewinn und Verlust, dünne Trennlinien, heller und dunkler Modus,
Suche mit Strg/Cmd+K, für 375, 768 und 1440 px gebaut, Animationen 150–250 ms (aus, wenn im System „Bewegung reduzieren“ eingestellt ist).

## Schnellstart (Entwicklung, ohne Docker)

Voraussetzungen: Python ≥ 3.12, Node.js ≥ 20.

```bash
make venv                                    # .venv + Web-Abhängigkeiten
.venv/bin/python -m mi_api.cli init-db       # SQLite-Tabellen + Instrumentenstamm (nur Entwicklung)
make owner OWNER=ich                         # Owner anlegen (Passwort wird abgefragt)
make dev                                     # API :8000, Worker, Web :3000
```

Dann `http://localhost:3000` öffnen, anmelden und die Zwei-Faktor-Anmeldung einrichten. Krypto (CoinGecko) und
EZB-Referenzkurse laufen ohne Schlüssel. Für Aktien, ETFs und Indizes unter *Einstellungen › Datenquellen*
einen Anbieter-Schlüssel eintragen (siehe [docs/DATENQUELLEN.md](docs/DATENQUELLEN.md)).

Ohne echte Quellen kann ein **Demo-Modus** (`DEMO_MODE=true`) synthetische Daten zeigen. Er ist überall deutlich
gekennzeichnet und wird nie mit echten Daten gemischt.

## Betrieb (Docker, privat über VPN)

```bash
cp .env.example .env && chmod 600 .env       # POSTGRES_PASSWORD, BACKUP_PASSPHRASE, MI_DOMAIN, MI_BIND_ADDRESS setzen
make up                                      # db, redis, migrate, api, worker, web, caddy, backup
docker compose -f infra/docker-compose.yml exec api python -m mi_api.cli create-owner --username ich
```

Die Plattform braucht einen **dauerhaft laufenden Rechner** (VPS oder Heimserver mit Docker). Ein reiner Webspace genügt
nicht. Zugriff nur über VPN oder LAN, keine offenen Ports ins Internet. Tägliche verschlüsselte Sicherung (RPO 24 h,
RTO 4 h). Details: [docs/BETRIEB.md](docs/BETRIEB.md).

## Tests

```bash
make test        # 605 Python-Tests + 68 Web-Unit-Tests
make lint typecheck
make migration-check DATABASE_URL=postgresql+psycopg://…   # Migration hin, zurück, hin + Abgleich
```

E2E (Playwright, 375/768/1440 px) gegen eine laufende Instanz: siehe [docs/TESTBERICHT.md](docs/TESTBERICHT.md).

## Statische Vorschau (ohne Server)

`apps/web/preview/` baut dieselben Seiten und Komponenten als statische Seite – zum Durchklicken ohne
laufenden Server. Die API-Antworten stammen aus einer Aufzeichnung einer echten Instanz im **Demo-Modus**
(`DEMO_MODE=true`, ausschließlich synthetische, als „Demo“ gekennzeichnete Kurse). Die Vorschau ist nur
lesend (alles außer GET wird abgelehnt) und hat keine Live-Verbindung; ein Hinweisband sagt das auf jeder Seite.

```bash
# Aufzeichnung (JSON: {recorded_at, responses: {"/v1/…?query": {status, ct, body}}}) nach
# apps/web/preview/public/data/snapshot.json legen, dann:
cd apps/web && npm run preview:build     # Ergebnis: apps/web/preview/dist (relative Pfade, Hash-Routing)
```

## Dokumentation

| Dokument | Inhalt |
|---|---|
| [docs/ARCHITEKTUR.md](docs/ARCHITEKTUR.md) | Aufbau, Module, Datenfluss, Grundsätze |
| [docs/BETRIEB.md](docs/BETRIEB.md) | Installation, TLS, VPN, Backup, Wiederherstellung, Updates |
| [docs/DATENQUELLEN.md](docs/DATENQUELLEN.md) | Anbieter-Matrix, Lizenzen, Verzögerungen, Seriositätsbewertung |
| [docs/API.md](docs/API.md) | API-Konventionen und alle Endpunkte (`packages/contracts/openapi.json`) |
| [docs/TESTBERICHT.md](docs/TESTBERICHT.md) | Was geprüft ist und wie |
| [docs/RELEASE_MANIFEST.md](docs/RELEASE_MANIFEST.md) | Was fehlt oder abweicht, mit nächstem Schritt |
| [docs/adr/](docs/adr/) | Architekturentscheidungen |
| [docs/CONTRACTS.md](docs/CONTRACTS.md), [docs/bereiche/](docs/bereiche/) | Verträge und Doku der 14 Fachbereiche |
| [docs/STRIVON.md](docs/STRIVON.md) | STRIVON (Fitness-App) auf demselben Server: Domain, Impressum, Updates |

## Repository

```
apps/web            Next.js-Oberfläche
apps/strivon        STRIVON – Fitness-App als statische Webseite (gebaut, nicht von Hand ändern)
services/api        FastAPI (mi_api), CLI
services/worker     Scheduler und Job-Worker (mi_worker)
packages/core       Fachlogik (mi)
packages/contracts  OpenAPI-Schema und TypeScript-Typen
migrations          Alembic (PostgreSQL/TimescaleDB)
infra               Docker Compose, Caddy, Backups
tests               Pytest (unit, integration, live)
docs                Dokumentation
```
