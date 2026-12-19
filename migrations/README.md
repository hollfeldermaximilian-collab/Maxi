# Migrationen (Alembic)

* Neue Migration nach Modelländerung: `make migration m="kurze beschreibung"`
  (`alembic revision --autogenerate`), Ergebnis prüfen und committen.
* Anwenden: `make migrate` bzw. im Betrieb automatisch durch den Dienst `migrate` (docker compose).
* Prüfen: `scripts/migration_check.sh` – upgrade head → downgrade base → upgrade head und
  `alembic check` (Modelle und Migrationen stimmen überein). Läuft in der CI gegen PostgreSQL.
* Erstmigration: TimescaleDB optional per `op.execute` aktivieren, z. B.
  ```python
  if op.get_bind().dialect.name == "postgresql":
      op.execute("DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name='timescaledb') THEN "
                 "CREATE EXTENSION IF NOT EXISTS timescaledb; "
                 "PERFORM create_hypertable('bars', 'ts', if_not_exists => TRUE, migrate_data => TRUE); END IF; END $$;")
  ```
  Hinweis: Eine Hypertable verlangt, dass `ts` Teil jedes eindeutigen Index ist – beim Primärschlüssel
  (instrument_id, interval, ts) der Fall.
