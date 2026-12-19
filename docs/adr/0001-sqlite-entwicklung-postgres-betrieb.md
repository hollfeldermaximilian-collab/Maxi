# ADR 0001 – SQLite in der Entwicklung, PostgreSQL/TimescaleDB im Betrieb

* Status: angenommen
* Datum: 2026-12-19

## Kontext
Die Plattform soll ohne Infrastruktur lokal startbar sein, im Dauerbetrieb aber Zeitreihen
(Kurse, Makro, Kennzahlen) über Jahre effizient halten, gleichzeitige Worker erlauben und
verschlüsselt gesichert werden (Kap. 17).

## Entscheidung
* Ein gemeinsames SQLAlchemy-2-Modell (`mi.models_all`) für beide Datenbanken; Unterschiede nur
  über `mi.db.is_sqlite()` (z. B. Claim-Strategie der Queue, Batch-Migrationen).
* Entwicklung/Tests: SQLite (WAL) in `DATA_DIR`, Tabellen per `create_all`.
* Betrieb: PostgreSQL 16 mit TimescaleDB (Docker-Image `timescale/timescaledb`), Schema
  ausschließlich über Alembic (`migrations/`), Hypertables für große Zeitreihen in der Erstmigration.
* CI prüft `upgrade head → downgrade base → upgrade head` gegen echtes PostgreSQL.

## Konsequenzen
* + Kein Setup für Entwickler, identischer Code-Pfad.
* + Postgres: `FOR UPDATE SKIP LOCKED`, Kompression/Retention über Timescale, `pg_dump`-Backups.
* − Dialekt-Unterschiede (JSON, Zeitzonen, Sperren) müssen getestet werden – deshalb
  PostgreSQL-Tests in CI (`MI_TEST_PG_URL`).
* Zeitstempel werden durchgängig als naive UTC gespeichert und mit „Z“ serialisiert.
