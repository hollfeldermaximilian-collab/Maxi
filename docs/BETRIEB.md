# Betrieb – malinpaulainvestieren

Anleitung für neue Betreiber: von einem leeren Server bis „Quelle konfiguriert, echte Daten mit
Zeitstempel sichtbar“. Die Plattform ist **privat und für eine Person gedacht**. Sie wird nicht
öffentlich ins Internet gestellt, und es gibt keine Registrierung.

| Ziel | Wert |
|---|---|
| RPO (maximal verlorene Daten) | **24 h** (tägliche verschlüsselte Sicherung) |
| RTO (Zeit bis wieder nutzbar) | **4 h** (Restore aus Sicherung, siehe unten; Restore-Test wöchentlich) |
| Zugriff | nur über VPN (empfohlen: Tailscale/WireGuard) oder private LAN-Adresse |

---

## 1. Voraussetzungen

* Linux-Server oder Heimserver, mindestens 2 vCPU, 4 GB RAM und 20 GB SSD (Postgres/Timescale wächst mit den Kursdaten).
* Docker Engine ≥ 24 mit Compose v2 (`docker compose version`).
* VPN mit fester privater Adresse des Servers, z. B. Tailscale (`tailscale ip -4` → `100.x.y.z`).
  **Port 80/443 nicht in der Firewall oder am Router öffnen.**
* Optional: API-Schlüssel der Datenanbieter (Finnhub, Twelve Data, FMP, Alpha Vantage, FRED,
  CoinGecko, Anthropic …). Ohne Schlüssel zeigt die Oberfläche „nicht konfiguriert“ und erfindet keine Daten.

## 2. Installation (Docker, empfohlen)

```bash
git clone <repo> sharevane && cd sharevane
cp .env.example .env && chmod 600 .env
```

In `.env` mindestens setzen:

| Variable | Beispiel/Hinweis |
|---|---|
| `POSTGRES_PASSWORD` | `openssl rand -hex 24` (nur URL-sichere Zeichen) |
| `BACKUP_PASSPHRASE` | `openssl rand -base64 32`. **Zusätzlich im Passwortmanager ablegen**, sonst sind die Sicherungen nach einem Serververlust wertlos |
| `MI_DOMAIN` | Hostname im VPN, z. B. der MagicDNS-Name `mi.tailnet-xyz.ts.net` oder `mi.lan` |
| `MI_BIND_ADDRESS` | VPN-IP des Servers, z. B. `100.101.102.103`. Standard ist `127.0.0.1` (nur lokal) |
| `PUBLIC_BASE_URL` | `https://<MI_DOMAIN>` |
| `TIMEZONE` | `Europe/Berlin` |

Starten:

```bash
docker compose -f infra/docker-compose.yml --env-file .env up -d --build    # oder: make up
docker compose -f infra/docker-compose.yml ps                                # alle Dienste „healthy“?
```

Dienste: `db` (TimescaleDB/PostgreSQL 16), `redis`, `migrate` (einmalig `alembic upgrade head`),
`api` (FastAPI), `worker` (Scheduler und Job-Queue), `web` (Next.js), `caddy` (TLS und Reverse Proxy)
und `backup`. Datenbank und Redis hängen nur am internen Netz `data`: Sie haben keine veröffentlichten
Ports und keinen Internetzugang.

### TLS

Standard ist `MI_TLS=internal`: Caddy erzeugt eine eigene CA. Das Root-Zertifikat liegt im Volume
`caddy_data` unter `pki/authorities/local/root.crt` und wird einmal auf den eigenen Geräten als
vertrauenswürdig importiert:

```bash
docker compose -f infra/docker-compose.yml cp caddy:/data/caddy/pki/authorities/local/root.crt ./mi-root.crt
```

Alternativ stellt Tailscale mit `tailscale cert` gültige Zertifikate für `*.ts.net`-Namen aus.

## 3. Owner-Konto anlegen und 2FA

Es gibt keine Registrierung. Das einzige Konto wird per CLI angelegt:

```bash
docker compose -f infra/docker-compose.yml exec api python -m mi_api.cli create-owner --username <name>
# fragt das Passwort zweimal ab (mindestens 12 Zeichen, drei Zeichenarten)
```

Ohne Docker: `python -m mi_api.cli create-owner --username <name>`.

1. `https://<MI_DOMAIN>/login` im VPN öffnen und anmelden.
2. Unter **Einstellungen › Sicherheit** die Zwei-Faktor-Anmeldung (TOTP) einrichten: QR-Code mit
   einer Authenticator-App scannen, Code bestätigen und die **Wiederherstellungscodes offline
   aufbewahren**.
3. Notfall: `python -m mi_api.cli reset-2fa --username <name>`, `reset-password` oder
   `revoke-sessions --all` (jeweils per `docker compose … exec api`).

## 4. Erste Datenquelle bis zu echten Daten

1. **Einstellungen › Datenquellen**: einen Anbieter-Schlüssel hinterlegen, z. B. Finnhub oder Twelve
   Data. Schlüssel werden serverseitig verschlüsselt gespeichert und nie an den Browser gegeben.
   Für FRED-Makrodaten genügt teils schon der öffentliche CSV-Export, für SEC EDGAR muss
   `SEC_USER_AGENT` gesetzt sein.
2. **Admin › Datenquellen**: „Verbindung testen“ ausführen. Der Status muss „verbunden“ zeigen.
3. **Admin › Betrieb**: Bei „Worker“ muss ein aktiver Worker mit Heartbeat unter 30 s stehen.
   Unter „Zeitpläne“ den passenden Abruf-Job (z. B. Kurse oder Makro) mit **„Jetzt ausführen“** starten.
   Unter „Jobs“ muss er nach kurzer Zeit „erledigt“ sein.
4. Eine Instrumentseite oder **Märkte** öffnen. Die Werte tragen Quelle und Zeitstempel
   (`event_time`) sowie einen Frische-Status. Fehlt eine Quelle, steht dort „keine Quelle“ und kein
   erfundener Wert.

Damit ist die Installation abgeschlossen.

## 5. Zugriff nur privat

* Caddy veröffentlicht 80/443 **nur** auf `MI_BIND_ADDRESS`. Setze diese Variable nie auf `0.0.0.0`
  auf einem Server mit öffentlicher IP.
* Zusätzlich lässt Caddy nur Quellnetze aus `MI_ALLOWED_CIDRS` zu (privat und Tailscale `100.64.0.0/10`).
  Alle anderen Quellen erhalten 403. Das ist eine zweite Schutzschicht und ersetzt nicht das VPN.
* Alle Antworten tragen `X-Robots-Tag: noindex`, `robots.txt` verbietet alles, HSTS ist aktiv und
  `X-Frame-Options` steht auf DENY.
* Jede API-Route außer Login und `GET /api/v1/system/health` verlangt eine Anmeldung. Der
  Health-Endpunkt liefert nur `status`, `db`, `worker_heartbeat_age` und `version`.
* Logs sind JSON. API-Schlüssel, Tokens, Cookies, `Authorization`-Header, `api_key`-Parameter und
  Passwörter in DB-URLs werden vor dem Schreiben geschwärzt (`mi/ops/logging.py`).

## 6. Sicherungen (Backups)

Der Dienst `backup` erstellt täglich um `BACKUP_TIME` (Standard 02:30, Zeitzone `TIMEZONE`) eine Sicherung:

* `pg_dump -Fc`, verschlüsselt mit `openssl enc -aes-256-cbc -pbkdf2 -iter 200000` und der
  Passphrase aus `BACKUP_PASSPHRASE`
* Dateien `mi-<UTC-Zeit>.dump.enc` mit `.sha256`, rotiert auf `BACKUP_KEEP` Stück (Standard 14)
* `last.json` mit Zeit, Größe, Prüfsumme, Dauer und Status; die API zeigt sie unter **Admin**
* wöchentlich (`RESTORE_TEST_WEEKDAY`, Standard Sonntag) ein **Restore-Test** in eine temporäre
  Datenbank mit Plausibilitätsabfragen (Tabellen- und Zeilenzahlen); das Ergebnis steht in
  `restore-test.json` und in `last.json` (`restore_test_ok`)

Manuell: `make backup` bzw. `make restore-test`, oder
`docker compose -f infra/docker-compose.yml exec backup backup.sh`.

**Offsite:** Das Volume `backups` regelmäßig auf ein anderes Gerät kopieren, z. B. per `restic`
oder `rsync` über das VPN. Die Dateien sind verschlüsselt, die Passphrase wird getrennt aufbewahrt.

Ohne Docker (SQLite) gilt: `BACKUP_PASSPHRASE=… scripts/backup.sh` nutzt die SQLite-Online-Backup-API.

## 7. Wiederherstellung (Restore), Ziel 4 h

```bash
# 1. Schreibende Dienste stoppen
docker compose -f infra/docker-compose.yml stop api worker web
# 2. Sicherung prüfen (temporäre DB, Produktivdaten unberührt)
docker compose -f infra/docker-compose.yml exec backup restore_test.sh latest
# 3. Wiederherstellen (überschreibt die Datenbank!)
docker compose -f infra/docker-compose.yml exec backup restore.sh latest --yes
#    oder eine bestimmte Datei: restore.sh /backups/mi-20261219T013000Z.dump.enc --yes
# 4. Migrationen nachziehen und Dienste starten
docker compose -f infra/docker-compose.yml up -d
```

Neuer Server: Repository und `.env` mit derselben `BACKUP_PASSPHRASE` anlegen und
`docker compose … up -d db backup` starten. Die Sicherungsdatei nach
`docker compose … cp <datei> backup:/backups/` kopieren, dann Schritt 3 und 4 ausführen.
`restore.sh` prüft vorher die Prüfsumme und ruft bei TimescaleDB `timescaledb_pre_restore()` und
`timescaledb_post_restore()` auf.

## 8. Monitoring

| Was | Wo |
|---|---|
| Gesamtstatus | `GET /api/v1/system/health` (ohne Anmeldung): `ok` oder `degraded`; HTTP 503, wenn die DB fehlt |
| Kennzahlen | **Admin › Betrieb** bzw. `GET /api/v1/system/metrics`: Datenalter je Anlageklasse und Anbieter, Queue-Lag, Fehlerquote, p50/p95-Laufzeiten, Kosten/Budget, Circuit Breaker |
| Prometheus | `GET /api/v1/system/metrics/prometheus` (angemeldet; Sitzungs-Cookie) |
| Dead-Letter | Jobs, die alle Versuche erschöpft haben, erzeugen einen System-Alert („Job endgültig fehlgeschlagen“). Admin › Betrieb zeigt sie an; wiederholt werden sie per `python -m mi_api.ops_cli jobs-retry ID` |
| Datenabgleich | **Admin › Datenabgleich** (`GET /api/v1/admin/reconcile`): stündlicher Abgleich mit FRED, EZB und CoinGecko/Yahoo sowie interne Konsistenz, siehe [DATENABGLEICH.md](DATENABGLEICH.md) |
| Container | `docker compose … ps` zeigt Healthchecks für db, redis, api, worker (`python -m mi_worker --healthcheck`), web, caddy und backup |
| Logs | `docker compose … logs -f api worker` (JSON; Rotation 10 MB × 5) |

Der Admin-Bereich ist **nur lesend**. Ändernde Betriebsaktionen laufen ausschließlich über die Betriebs-CLI
(im API-Container: `docker compose … exec api python -m mi_api.ops_cli --help`):
`jobs-retry`, `jobs-run`, `schedule-pause`/`schedule-resume`, `circuit-reset`, `quarantine-resolve`,
`source-enable`/`source-disable`, `instrument-add` und `reconcile`. Jede Aktion wird im Audit-Protokoll vermerkt.

Wartungsjobs des Workers: `ops.prune_stream` (alle 5 min, Live-Ereignisse älter als 6 h),
`ops.cleanup_jobs` (stündlich; erledigte Jobs nach 7, fehlgeschlagene nach 30 Tagen) und
`ops.retention` (täglich 03:17; Fehlerlogs 90, Audit 365, API-Nutzung 400 Tage). Die Fristen sind im
Settings-Store unter `ops.retention` einstellbar.

## 9. Updates und Rollback

```bash
make backup                                   # vor jedem Update
git fetch && git checkout <neue-version>
docker compose -f infra/docker-compose.yml --env-file .env up -d --build   # migrate läuft automatisch
```

Rollback:

1. `git checkout <alte-version>`.
2. Enthielt das Update Migrationen, entweder
   `docker compose … run --rm migrate alembic downgrade <revision>` ausführen oder die Sicherung von
   vor dem Update zurückspielen (Abschnitt 7).
3. `docker compose … up -d --build`.

Images lassen sich mit `MI_IMAGE_API` und `MI_IMAGE_WEB` fest versionieren, z. B. `…/api:1.0.0`.

## 10. Betrieb ohne Docker (Entwicklung oder kleiner Einzelrechner)

```bash
make venv
make dev          # API :8000, Worker, Web :3000; SQLite in ./data/mi.db
```

Ein Prozess genügt mit `RUN_WORKER_IN_API=true`: Dann startet die API den Worker mit
(`mi_worker.embedded.attach`). Für den Dauerbetrieb wird PostgreSQL empfohlen
(`DATABASE_URL=postgresql+psycopg://…`, danach `make migrate`).

## 11. Fehlerbehebung

| Symptom | Ursache / Lösung |
|---|---|
| Health `degraded`, `worker_heartbeat_age` hoch | Worker läuft nicht: `docker compose … logs worker`. Verwaiste Jobs übernimmt ein neuer Worker nach 90 s automatisch |
| Jobs bleiben „wartend“ mit Hinweis „Circuit offen“ | Der Anbieter ist wiederholt ausgefallen. Der Breaker öffnet sich zunächst für 60 s, danach bis zu 30 min. Er lässt sich unter Admin › Betrieb › Circuit Breaker zurücksetzen |
| Job „nicht_konfiguriert“ | Schlüssel fehlt: Einstellungen › Datenquellen |
| Budget-Hinweis, Jobs mit Ergebnis `skipped: budget` | Die Budgetgrenze ist erreicht (`BUDGET_MONTHLY_SOFT_USD`/`_HARD_USD`). Kostenpflichtige Läufe dieser Kategorie werden übersprungen, bis das Budget erhöht wird oder der neue Monat beginnt. Nachgeholt werden sie nicht, der nächste Zeitplan-Slot läuft normal |
| Backup `status: fehler` | `last.json` → `error`. Meist Passphrase oder DB-Verbindung; `docker compose … logs backup` |
