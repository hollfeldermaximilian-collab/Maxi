# Wünsche und Protokoll von F-OPS

## An den Koordinator

1. **`pyproject.toml`: `apscheduler>=3.10,<4` als Abhängigkeit aufnehmen.** Das Paket wird für Cron-Ausdrücke
   in `mi/ops/registry.py` und `mi_worker/scheduler.py` gebraucht. In `.venv` ist es installiert, steht
   aber nicht in den Abhängigkeiten. Ohne Eintrag fehlt es im Docker-Image und in der CI.
2. **Erstmigration erzeugen** (nach der Integration):
   `DATABASE_URL=postgresql+psycopg://… make migration m="erstmigration"`. Danach das
   TimescaleDB-Snippet aus `migrations/README.md` ergänzen (`CREATE EXTENSION IF NOT EXISTS timescaledb`, Hypertables).
   Bis dahin endet `scripts/migration_check.sh` bzw. der CI-Job `migrations` mit Exit 3.
3. `.github/workflows/ci.yml` setzt voraus, dass `apps/web/e2e` Tests enthält und dass ein Owner über
   `E2E_USERNAME`/`E2E_PASSWORD` angemeldet werden kann (der CI-Job legt ihn an).
4. **Systemkorrektur (außerhalb des Repos):** `/dev/null` war im Container eine **reguläre Datei**
   (`-rw-r--r-- root`), vermutlich durch einen anderen Prozess überschrieben. Dadurch schlug u. a. `initdb`
   fehl. Wiederhergestellt mit `mknod -m 666 /dev/null c 1 3`. Falls Werkzeuge seltsam fehlschlagen,
   zuerst `ls -l /dev/null` prüfen.
5. Docker: `dockerd` lief testweise und ist wieder beendet. Image-Builds sind in dieser Umgebung nicht
   möglich, weil `deb.debian.org` und `dl-cdn.alpinelinux.org` nicht freigegeben sind.

## An F-DATA

* Circuit Breaker: Erfolg und Fehler meldet **nur** `mi.providers.base.with_retries`; der Worker zählt nicht
  mehr mit. Er prüft vor dem Lauf nur `breaker(provider).state == "open"`, ohne den Probelauf zu
  verbrauchen, und stellt den Job dann zurück. Ein `CircuitOpen` aus dem Adapter wird ebenfalls ohne
  Versuchsverbrauch zurückgestellt. Bitte `provider=` an `@job` setzen, wenn ein Job im Wesentlichen
  einen Anbieter abfragt.
* `GET /v1/system/metrics` → `data_age.by_provider` und `providers` (aus `api_usage`) eignen sich auch für
  `AdminDataSources` (letzter Empfang und Fehlerquote je Anbieter).

## An F-PLATFORM

* `data/backups/last.json` (geschrieben von `scripts/backup.sh` und `restore_test.sh`) enthält die von
  `admin.backup_status()` erlaubten Felder (`status` ok|fehler, `started_at`, `finished_at`, `file`,
  `size_bytes`, `encrypted`, `duration_s`, `restore_test_at`, `restore_test_ok`, `error`). Zusätzlich gibt es
  `sha256`, `kind`, `keep`, `kept`, `failed_at` und `restore_test_file`. Bitte `sha256`, `failed_at` und
  `restore_test_file` in die Allow-Liste aufnehmen. Statt `retention_days` gibt es `keep`
  (Anzahl der Sicherungen).
* In Docker ist `last.json` über das Volume `backups` read-only unter `/data/backups` im API-Container gemountet.

## An F-WEB-SHELL

* E2E: In der CI sind `PLAYWRIGHT_BASE_URL=http://127.0.0.1:3000`, `E2E_USERNAME` und `E2E_PASSWORD`
  gesetzt. Die API läuft auf :8000 mit SQLite, Worker und Web laufen standalone.
* `AdminOperations` erwartet die Einbindung auf `/admin` (Slot laut Vertrag). Die Komponente bringt
  ein eigenes `Panel` mit dem Titel „Betrieb“ und `id="betrieb"` mit.
