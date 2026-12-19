#!/usr/bin/env bash
# Migrationstest: upgrade head -> downgrade base -> upgrade head -> alembic check.
# Nutzung: DATABASE_URL=postgresql+psycopg://… scripts/migration_check.sh
set -euo pipefail
cd "$(dirname "$0")/.."
ALEMBIC="${ALEMBIC:-.venv/bin/alembic}"
command -v "$ALEMBIC" >/dev/null 2>&1 || ALEMBIC=alembic
if [ -z "${DATABASE_URL:-}" ]; then
  echo "DATABASE_URL fehlt" >&2
  exit 2
fi
if ! ls migrations/versions/*.py >/dev/null 2>&1; then
  echo "Keine Migrationen vorhanden (migrations/versions leer)" >&2
  exit 3
fi
echo "== upgrade head";   "$ALEMBIC" upgrade head
echo "== downgrade base"; "$ALEMBIC" downgrade base
echo "== upgrade head";   "$ALEMBIC" upgrade head
echo "== check (Modelle = Migrationen)"; "$ALEMBIC" check
echo "Migrationstest erfolgreich"
