# Bereich F-OPS – Betrieb, Worker, Scheduler, Monitoring, Infrastruktur

Pflichtenheft Kap. 05, 17, 18 und 19. Betreiberanleitung: [docs/BETRIEB.md](../BETRIEB.md). Entscheidungen: [docs/adr/](../adr/).

## Bausteine

| Pfad | Inhalt |
|---|---|
| `services/worker/mi_worker/` | `python -m mi_worker` (Optionen `--once`, `--queues`, `--no-scheduler`, `--concurrency`, `--init-db`, `--healthcheck`). Dazu `scheduler.py`, `runner.py` und `embedded.py` (`attach(app)` für den Betrieb in einem Prozess) |
| `mi/ops/registry.py` | lädt `mi.jobs.JOB_MODULES` (fehlende werden übersprungen, defekte protokolliert); Intervall aus Settings `intervals[setting]`; Cron über APScheduler `CronTrigger.from_crontab(tz)` |
| `mi/ops/circuit.py` | `breaker(provider)` mit `allow()/success()/failure()/reset()/snapshot()`. Die Abkühlzeit verdoppelt sich je Öffnung (60 s … 30 min). Der Zustand liegt persistent in `circuit_states` und wird asynchron geschrieben |
| `mi/ops/logging.py` | `setup()`: JSON-Logs (`LOG_FORMAT=json/text`) mit Redaktion von Schlüsseln, Tokens, Cookies, `Authorization`, `api_key`-Parametern, `sk-…`-Schlüsseln, Passwörtern in DB-URLs und bekannten Secret-Werten |
| `mi/ops/metrics.py` | Datenalter (Anlageklasse/Anbieter), Queue-Lag, Fehlerquote, p50/p95, Kosten und Budget, Anbieter-Latenz, Worker, Circuits; Ausgabe auch im Prometheus-Format |
| `mi/ops/jobs.py` | Wartungsjobs `ops.prune_stream` (5 min), `ops.cleanup_jobs` (stündlich), `ops.retention` (täglich 03:17 Europe/Berlin) |
| `mi/ops/config.py` | Settings-Store-Bereich `ops` (worker, circuit, retention, market_hours_any, health) |
| `mi/models_ops.py` | `worker_heartbeats`, `circuit_states`, `schedule_states` |
| `mi_api/routers/system.py` | Endpunkte siehe unten |
| `alembic.ini`, `migrations/` | `env.py` nutzt `mi.models_all` und die URL aus den Settings (oder `-x url=`); Batch-Modus für SQLite. Es gibt noch keine Migration, die Erstmigration erzeugt der Koordinator |
| `infra/` | Dockerfiles (api, web, backup), `docker-compose.yml`, `caddy/Caddyfile`, `backup/backup-loop.sh` |
| `scripts/` | `backup.sh`, `restore.sh`, `restore_test.sh`, `_db_url.sh`, `migration_check.sh` |
| `.github/workflows/ci.yml`, `Makefile`, `.env.example`, `.dockerignore` | CI, Befehle und Konfiguration |
| `apps/web/components/ops/AdminOperations.tsx` | Admin › Betrieb mit den Bereichen Kennzahlen, Übersicht, Jobs, Dead-Letter, Zeitpläne, Circuit Breaker und Metriken |

### Scheduler

* Der Scheduler läuft im Worker und unabhängig vom Browser. Er tickt alle 5 s und erzeugt je fälligem
  Slot genau einen Job mit `idem_key = name@<slot-iso>`; der Zustand liegt in `schedule_states`.
* Nach einem Ausfall gibt es **höchstens einen Nachhol-Lauf** (nur der letzte verpasste Slot). Cron-Jobs
  laufen beim Erststart nur nach, wenn der Slot jünger als 24 h ist (sonst `erststart_alt`).
* `market_hours`: `"any"` bezieht sich auf die Börsen aus `ops.market_hours_any`, eine Liste auf die
  angegebenen MICs, jeweils über `mi.data.calendar`. Außerhalb der Handelszeit wird der Slot mit
  `markt_geschlossen` übersprungen und nicht nachgeholt.
* Ein Intervall von 0 im Settings-Store bedeutet `deaktiviert`. Pausieren und Fortsetzen pro Zeitplan
  geht über die Admin-API.

### Claimer und Runner

* PostgreSQL: `FOR UPDATE SKIP LOCKED`. SQLite: atomares `UPDATE … WHERE status='queued'` je ID.
  Geclaimt werden nur Jobs, die in diesem Worker registriert sind.
* Je Queue gibt es einen Thread-Pool (`WORKER_CONCURRENCY`, Settings `ops.worker.concurrency[queue]`, z. B. `llm: 2`).
* Weitere Bestandteile: Heartbeats (Worker und laufende Jobs), weiches Timeout (das Ergebnis wird
  verworfen), Übernahme verwaister `running`-Jobs nach 90 s und Retry mit `backoff_seconds` (exponentiell
  mit Jitter).
* Nach erschöpften Versuchen kommt der Job in den Dead-Letter (`dead`) und es wird
  `raise_alert(category="system", kind="job_dead_letter")` ausgelöst. Nicht wiederholbare
  `ProviderError` gehen sofort in den Dead-Letter.
* `NotConfigured` beendet den Job als `done` mit `{"status":"nicht_konfiguriert"}`.
* Budget: Bei `cost_category` wird `budget.allow()` geprüft. Ist das Budget erreicht, wird der Lauf
  übersprungen (`skipped: budget`).
* Circuit Breaker: Ist der Breaker des Job-`provider` offen, wird der Job zurückgestellt. Das kostet
  keinen Versuch. Dasselbe gilt für `CircuitOpen` aus dem Adapter. Erfolg und Fehler meldet nur der
  Adapter (`with_retries`).
* Ergebnis und Jobstatus werden in **derselben Transaktion** festgeschrieben. Bestätigte Jobs gehen
  bei einem Neustart nicht verloren, unbestätigte laufen erneut.
* Ereignisse auf Kanal `jobs` (`{id, name, status, …}` bei Abschluss, Wiederholung und Dead-Letter). Beim Herunterfahren gibt der
  Worker laufende Jobs frei, ohne dass ein Versuch verbraucht wird.

## Endpunkte (`/v1/system`)

| Methode | Pfad | Zugriff | Zweck |
|---|---|---|---|
| GET | `/health` | **öffentlich** | `status` ok/degraded, `db`, `worker_heartbeat_age`, `version`, `time`; HTTP 503 nur ohne DB |
| GET | `/metrics` | angemeldet | Kennzahlen als JSON |
| GET | `/metrics/prometheus` | angemeldet | Prometheus-Textformat |
| GET | `/workers` | angemeldet | Worker mit Heartbeat und geladenen Modulen |
| GET | `/circuits` | angemeldet | Zustand je Anbieter |
| GET | `/jobs?status&name&queue&cursor&limit` | Admin | Jobliste (Page-Vertrag) |
| GET | `/jobs/registry` | Admin | registrierte Jobs, Modul-Ladestatus |
| GET | `/jobs/{id}` | Admin | Details (Payload, Ergebnis, geschwärzter Fehler) |
| POST | `/jobs/{id}/retry` | Admin + CSRF | nur `dead` oder `failed`, sonst 409; wird auditiert |
| POST | `/jobs/run` `{name, payload}` | Admin + CSRF | sofort einreihen (202, Priorität 1); wird auditiert |
| GET | `/schedules` | Admin | Zeitpläne mit nächster Ausführung und letztem Hinweis |
| POST | `/schedules/{name}/pause` · `/resume` | Admin + CSRF | wird auditiert |
| POST | `/circuits/{provider}/reset` | Admin + CSRF | wird auditiert |
| GET | `/dead-letter?limit` | Admin | Kurzliste `dead` und `failed` |

## Tests

* `tests/unit/ops` (Scheduler, Runner, Circuit, Logging, Metriken) und `tests/integration/ops` (System-API): **34 bestanden**.
  Abgedeckt sind:
  * kein Doppeljob pro Slot und höchstens ein Nachhol-Lauf
  * Retry/Backoff, Dead-Letter mit Alert, verwaiste Jobs, Timeout verwirft das Ergebnis
  * Neustart verliert keine bestätigten Jobs, Freigabe beim Herunterfahren
  * Breaker öffnet, schließt und verdoppelt die Abkühlzeit; der Zustand ist persistent
  * offener Breaker und `CircuitOpen` stellen zurück; keine Doppelzählung durch den Worker
  * Budget-Skip, Log-Redaktion (URL, Header, JSON, Bearer, DB-URL)
  * Health ohne Anmeldung und minimal; Metrics nur mit Anmeldung; Admin-Flows mit CSRF
* `tests/integration/ops/test_postgres_queue.py` (mit `MI_TEST_PG_URL`): **2 bestanden** gegen PostgreSQL 16.
  Geprüft werden 4 parallele Worker über 60 Jobs ohne Überschneidung (SKIP LOCKED) und `run_once`.
* Alembic gegen PostgreSQL 16: eine Probe-Migration aus allen Modellen, danach `scripts/migration_check.sh`
  (upgrade, downgrade, upgrade, `alembic check` ohne Differenz) – grün. Die Probe-Migration wurde wieder gelöscht.
* Backup/Restore gegen PostgreSQL 16 und SQLite:
  * Verschlüsselung, Rotation (`BACKUP_KEEP`), `last.json` und Fehlerstatus geprüft
  * `restore.sh` verlangt `--yes`, erkennt eine falsche Passphrase und spielt Daten nachweislich zurück
  * `restore_test.sh` (temporäre DB, 72 Tabellen) ist grün
* Infrastruktur:
  * `caddy validate` meldet „Valid configuration“
  * `docker compose config` ist gültig; Pflichtvariablen werden erzwungen
  * `docker build --check` meldet für alle drei Dockerfiles keine Warnungen
* Web: `tsc --noEmit` ohne Fehler, `eslint` für `components/ops` sauber.

## Bekannte Einschränkungen und nicht erfüllte Anforderungen

* **Docker-Images nicht vollständig gebaut:** In dieser Umgebung sind `deb.debian.org` und
  `dl-cdn.alpinelinux.org` gesperrt, deshalb schlägt `apt-get` bzw. `apk` fehl. Images gebaut und
  gestartet werden also erst in der CI bzw. beim Betreiber. Geprüft wurden Compose-Konfiguration,
  Caddyfile und Dockerfile-Lint.
* **Erstmigration fehlt** (gehört dem Koordinator): `scripts/migration_check.sh` und der CI-Job
  `migrations` scheitern bis dahin mit Exit 3. Das TimescaleDB-Snippet für die Hypertables steht in
  `migrations/README.md`.
* `apscheduler` fehlt in `pyproject.toml`, ist aber in `.venv` vorhanden (siehe Request).
* Timeouts sind „weich“: Ein hängender Thread läuft weiter, sein Ergebnis wird jedoch verworfen und der
  Job erneut eingeplant. Harte Abbrüche wären nur mit Prozess-Isolation möglich.
* Mit SQLite können Heartbeat-Schreibvorgänge kurz auf Job-Transaktionen warten. Für den Betrieb gilt
  PostgreSQL (ADR 0001/0002).
* E2E-Tests (Playwright) liegen bei F-WEB-SHELL. Der CI-Job startet API, Worker und Web und legt
  einen Owner mit maskiertem Zufallspasswort an (`E2E_USERNAME`/`E2E_PASSWORD`).
* Prometheus-Scrape braucht eine Sitzung (Cookie). Ein Token für Scraper ist nicht vorgesehen
  (Single-User).
* Offsite-Kopie der Backups beschreibt BETRIEB.md (restic/rsync), sie ist nicht automatisiert.
