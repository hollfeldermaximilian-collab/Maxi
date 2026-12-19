#!/usr/bin/env bash
# Stellt eine verschlüsselte Sicherung wieder her (Kap. 17: RTO 4 h).
#   scripts/restore.sh <datei|latest> [--target <DATABASE_URL>] --yes
# Ohne --target wird DATABASE_URL überschrieben. ACHTUNG: zerstört den aktuellen Inhalt der Zieldatenbank.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=/dev/null
[ -f "$HERE/_db_url.sh" ] && source "$HERE/_db_url.sh" || source /usr/local/bin/_db_url.sh
: "${BACKUP_PASSPHRASE:?BACKUP_PASSPHRASE fehlt}"
BACKUP_DIR="${BACKUP_DIR:-$HERE/../data/backups}"
file="${1:-}"; shift || true
target=""; yes=0
while [ $# -gt 0 ]; do
  case "$1" in
    --target) target="$2"; shift 2 ;;
    --yes) yes=1; shift ;;
    *) echo "Unbekannte Option $1" >&2; exit 2 ;;
  esac
done
[ -n "$file" ] || { echo "Nutzung: restore.sh <datei|latest> [--target URL] --yes" >&2; exit 2; }
if [ "$file" = "latest" ]; then
  file="$(ls -1t "$BACKUP_DIR"/mi-*.dump.enc 2>/dev/null | head -n1 || true)"
  [ -n "$file" ] || { echo "Keine Sicherung in $BACKUP_DIR" >&2; exit 1; }
fi
[ -f "$file" ] || { echo "Datei nicht gefunden: $file" >&2; exit 1; }
if [ -f "$file.sha256" ]; then
  (cd "$(dirname "$file")" && sha256sum -c --status "$(basename "$file").sha256") \
    || { echo "Prüfsumme stimmt nicht – Sicherung beschädigt" >&2; exit 1; }
fi
[ "$yes" = 1 ] || { echo "Wiederherstellung überschreibt die Zieldatenbank. Mit --yes bestätigen." >&2; exit 3; }

[ -n "$target" ] && export DATABASE_URL="$target"
mi_resolve_db
work="$(mktemp -d)"; trap 'rm -rf "$work"' EXIT
openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass env:BACKUP_PASSPHRASE -in "$file" -out "$work/dump" \
  || { echo "Entschlüsselung fehlgeschlagen (falsche Passphrase?)" >&2; exit 1; }

if [ -n "$SQLITE_PATH" ]; then
  if [ -f "$SQLITE_PATH" ]; then cp "$SQLITE_PATH" "$SQLITE_PATH.vor-restore.$(date +%s)"; fi
  mkdir -p "$(dirname "$SQLITE_PATH")"
  cp "$work/dump" "$SQLITE_PATH"
  rm -f "$SQLITE_PATH-wal" "$SQLITE_PATH-shm"
  echo "SQLite wiederhergestellt: $SQLITE_PATH"
  exit 0
fi

conn=(); [ -n "$PG_URL" ] && conn=(--dbname="$PG_URL")
psqlc() { if [ -n "$PG_URL" ]; then psql -v ON_ERROR_STOP=1 -qAt "$PG_URL" "$@"; else psql -v ON_ERROR_STOP=1 -qAt "$@"; fi; }
ts_ext=$(psqlc -c "SELECT count(*) FROM pg_extension WHERE extname='timescaledb'" || echo 0)
[ "$ts_ext" = "1" ] && psqlc -c "SELECT timescaledb_pre_restore();" >/dev/null
pg_restore --clean --if-exists --no-owner --no-privileges --exit-on-error "${conn[@]}" "$work/dump"
[ "$ts_ext" = "1" ] && psqlc -c "SELECT timescaledb_post_restore();" >/dev/null
echo "PostgreSQL wiederhergestellt aus $(basename "$file")"
