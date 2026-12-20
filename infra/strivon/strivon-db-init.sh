#!/bin/sh
# Legt in der vorhandenen PostgreSQL die Rolle "strivon" mit eigenem Schema "strivon" an (idempotent).
# Läuft als Einmal-Dienst strivon-db-init vor strivon-api, angemeldet als Datenbank-Verwalter der Finanzseite.
# Die Rolle darf nur ihr eigenes Schema benutzen (keine Superuser-Rechte, kein Zugriff auf die Finanzdaten).
# Das Schema liegt in derselben Datenbank und ist damit in den verschlüsselten Sicherungen (scripts/backup.sh)
# enthalten; nach einer Wiederherstellung setzt dieses Skript die Besitzrechte wieder auf "strivon".
set -eu

if [ -z "${STRIVON_DB_PASSWORD:-}" ]; then
  echo "strivon-db-init: STRIVON_DB_PASSWORD fehlt - STRIVON-Konten bleiben aus (update-server.sh legt ihn an)."
  exit 0
fi

i=0
until pg_isready -q; do
  i=$((i + 1))
  if [ "$i" -ge 60 ]; then
    echo "strivon-db-init: Datenbank nicht erreichbar." >&2
    exit 1
  fi
  sleep 1
done

psql -X -q -v ON_ERROR_STOP=1 <<'SQL'
\getenv pw STRIVON_DB_PASSWORD
SELECT format('CREATE ROLE strivon LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD %L', :'pw')
  WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'strivon') \gexec
SELECT format('ALTER ROLE strivon LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD %L', :'pw') \gexec
SELECT format('GRANT CONNECT ON DATABASE %I TO strivon', current_database()) \gexec
CREATE SCHEMA IF NOT EXISTS strivon AUTHORIZATION strivon;
ALTER SCHEMA strivon OWNER TO strivon;
REVOKE ALL ON SCHEMA strivon FROM PUBLIC;
SELECT format('ALTER TABLE strivon.%I OWNER TO strivon', tablename) FROM pg_tables WHERE schemaname = 'strivon' \gexec
SELECT format('ALTER SEQUENCE strivon.%I OWNER TO strivon', sequencename) FROM pg_sequences WHERE schemaname = 'strivon' \gexec
ALTER ROLE strivon SET search_path = strivon;
SQL

echo "strivon-db-init: Rolle und Schema strivon bereit."
