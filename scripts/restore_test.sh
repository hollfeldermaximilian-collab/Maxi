#!/usr/bin/env bash
# Restore-Test (Kap. 17/18): stellt eine Sicherung in eine TEMPORÄRE Datenbank wieder her,
# prüft Plausibilität (Tabellen, Zeilen, Integrität) und räumt auf. Produktivdaten bleiben unberührt.
#   scripts/restore_test.sh <datei|latest>
# Ergebnis: restore-test.json im BACKUP_DIR.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=/dev/null
[ -f "$HERE/_db_url.sh" ] && source "$HERE/_db_url.sh" || source /usr/local/bin/_db_url.sh
: "${BACKUP_PASSPHRASE:?BACKUP_PASSPHRASE fehlt}"
BACKUP_DIR="${BACKUP_DIR:-$HERE/../data/backups}"
file="${1:-latest}"
if [ "$file" = "latest" ]; then
  file="$(ls -1t "$BACKUP_DIR"/mi-*.dump.enc 2>/dev/null | head -n1 || true)"
  [ -n "$file" ] || { echo "Keine Sicherung in $BACKUP_DIR" >&2; exit 1; }
fi
started=$(date +%s)
result() {  # ok, details-json
  printf '{"ok": %s, "tested_at": "%s", "file": "%s", "duration_seconds": %s, "details": %s}\n' \
    "$1" "$(date -u +%FT%TZ)" "$(basename "$file")" "$(( $(date +%s) - started ))" "$2" > "$BACKUP_DIR/restore-test.json"
  chmod 644 "$BACKUP_DIR/restore-test.json"
  cat "$BACKUP_DIR/restore-test.json"
  mi_json_merge "$BACKUP_DIR/last.json" "{\"restore_test_at\": \"$(date -u +%FT%TZ)\", \"restore_test_ok\": $1, \"restore_test_file\": \"$(basename "$file")\"}" || true
  chmod 644 "$BACKUP_DIR/last.json" 2>/dev/null || true
}
if [ -f "$file.sha256" ]; then
  (cd "$(dirname "$file")" && sha256sum -c --status "$(basename "$file").sha256") \
    || { result false '{"error": "Prüfsumme stimmt nicht"}'; exit 1; }
fi
work="$(mktemp -d)"
tmpdb=""
cleanup() {
  if [ -n "$tmpdb" ]; then psql_admin -c "DROP DATABASE IF EXISTS \"$tmpdb\"" >/dev/null 2>&1 || true; fi
  rm -rf "$work"
}
trap cleanup EXIT
openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass env:BACKUP_PASSPHRASE -in "$file" -out "$work/dump" \
  || { result false '{"error": "Entschlüsselung fehlgeschlagen"}'; exit 1; }

mi_resolve_db
if [ -n "$SQLITE_PATH" ] || head -c 15 "$work/dump" | grep -q "SQLite format 3"; then
  out=$("${PYTHON:-python3}" - "$work/dump" <<'PY'
import json, sqlite3, sys
c = sqlite3.connect(sys.argv[1])
ok = c.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
tables = [r[0] for r in c.execute("SELECT name FROM sqlite_master WHERE type='table'")]
rows = {t: c.execute(f'SELECT count(*) FROM "{t}"').fetchone()[0] for t in ("users", "instruments", "jobs", "transactions") if t in tables}
print(json.dumps({"ok": ok and len(tables) > 0, "kind": "sqlite", "integrity": ok, "tables": len(tables), "rows": rows}))
PY
)
  okv=$(printf '%s' "$out" | python3 -c "import json,sys; print('true' if json.load(sys.stdin)['ok'] else 'false')")
  result "$okv" "$out"
  [ "$okv" = true ]
  exit $?
fi

# PostgreSQL: Admin-Verbindung zur Wartungsdatenbank "postgres"
admin_url=""
if [ -n "$PG_URL" ]; then admin_url="$(printf '%s' "$PG_URL" | sed -E 's#/[^/?]+(\?|$)#/postgres\1#')"; fi
psql_admin() { if [ -n "$admin_url" ]; then psql -v ON_ERROR_STOP=1 -qAt "$admin_url" "$@"; else PGDATABASE=postgres psql -v ON_ERROR_STOP=1 -qAt "$@"; fi; }
tmpdb="mi_restore_test_$(date +%s)"
psql_admin -c "CREATE DATABASE \"$tmpdb\"" >/dev/null
if [ -n "$admin_url" ]; then test_url="$(printf '%s' "$PG_URL" | sed -E "s#/[^/?]+(\?|$)#/$tmpdb\1#")"; else test_url=""; fi
psql_test() { if [ -n "$test_url" ]; then psql -v ON_ERROR_STOP=1 -qAt "$test_url" "$@"; else PGDATABASE="$tmpdb" psql -v ON_ERROR_STOP=1 -qAt "$@"; fi; }
has_ts=$(psql_test -c "SELECT count(*) FROM pg_available_extensions WHERE name='timescaledb'" || echo 0)
if [ "$has_ts" = "1" ]; then
  psql_test -c "CREATE EXTENSION IF NOT EXISTS timescaledb" >/dev/null 2>&1 || true
  psql_test -c "SELECT timescaledb_pre_restore()" >/dev/null 2>&1 || true
fi
if [ -n "$test_url" ]; then
  pg_restore --no-owner --no-privileges --exit-on-error --dbname="$test_url" "$work/dump" 2> "$work/err" || {
    result false "{\"error\": \"pg_restore fehlgeschlagen\", \"stderr\": \"$(mi_json_escape "$(tail -c 500 "$work/err")")\"}"; exit 1; }
else
  PGDATABASE="$tmpdb" pg_restore --no-owner --no-privileges --exit-on-error --dbname="$tmpdb" "$work/dump" 2> "$work/err" || {
    result false "{\"error\": \"pg_restore fehlgeschlagen\", \"stderr\": \"$(mi_json_escape "$(tail -c 500 "$work/err")")\"}"; exit 1; }
fi
[ "$has_ts" = "1" ] && psql_test -c "SELECT timescaledb_post_restore()" >/dev/null 2>&1 || true
tables=$(psql_test -c "SELECT count(*) FROM information_schema.tables WHERE table_schema='public'")
rows="{"
sep=""
for t in users instruments jobs transactions alembic_version; do
  exists=$(psql_test -c "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_name='$t'")
  if [ "$exists" = "1" ]; then
    n=$(psql_test -c "SELECT count(*) FROM \"$t\"")
    rows="$rows$sep\"$t\": $n"; sep=", "
  fi
done
rows="$rows}"
if [ "$tables" -gt 0 ]; then ok=true; else ok=false; fi
result "$ok" "{\"kind\": \"postgresql\", \"tables\": $tables, \"rows\": $rows}"
[ "$ok" = true ]
