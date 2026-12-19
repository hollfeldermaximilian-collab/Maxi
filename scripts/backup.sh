#!/usr/bin/env bash
# Verschlüsselte Datenbanksicherung (Kap. 17: verschlüsselte Backups, RPO 24 h).
#   BACKUP_PASSPHRASE  (Pflicht)  Passphrase für AES-256-CBC/PBKDF2 – getrennt vom Server aufbewahren!
#   BACKUP_DIR         Zielordner (Standard: data/backups bzw. /backups im Container)
#   BACKUP_KEEP        Anzahl aufzubewahrender Sicherungen (Standard 14)
#   DATABASE_URL / PG* Quelle (PostgreSQL per pg_dump, SQLite per Online-Backup-API)
# Ergebnis: mi-<UTC>.dump.enc (+ .sha256) und last.json (Status für die Admin-Oberfläche).
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=/dev/null
[ -f "$HERE/_db_url.sh" ] && source "$HERE/_db_url.sh" || source /usr/local/bin/_db_url.sh
: "${BACKUP_PASSPHRASE:?BACKUP_PASSPHRASE fehlt (siehe docs/BETRIEB.md)}"
BACKUP_DIR="${BACKUP_DIR:-$HERE/../data/backups}"
KEEP="${BACKUP_KEEP:-14}"
umask 077
mkdir -p "$BACKUP_DIR"
mi_resolve_db

ts="$(date -u +%Y%m%dT%H%M%SZ)"
name="mi-${ts}.dump.enc"
out="$BACKUP_DIR/$name"
tmp="$out.part"
started=$(date +%s)
started_at="$(date -u +%FT%TZ)"

fail() {
  local msg="$1"
  rm -f "$tmp"
  # Letzte erfolgreiche Sicherung bleibt in last.json sichtbar, nur Status/Fehler werden gesetzt.
  mi_json_merge "$BACKUP_DIR/last.json" "{\"ok\": false, \"status\": \"fehler\", \"failed_at\": \"$(date -u +%FT%TZ)\", \"error\": \"$(mi_json_escape "$msg")\"}" || true
  chmod 644 "$BACKUP_DIR/last.json" 2>/dev/null || true
  echo "Backup fehlgeschlagen: $msg" >&2
  exit 1
}
trap 'fail "Abbruch in Zeile $LINENO"' ERR

encrypt() { openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt -pass env:BACKUP_PASSPHRASE -out "$tmp"; }

if [ -n "$SQLITE_PATH" ]; then
  kind="sqlite"
  [ -f "$SQLITE_PATH" ] || fail "SQLite-Datei nicht gefunden"
  snap="$(mktemp "$BACKUP_DIR/.snap.XXXXXX")"
  PYBIN="${PYTHON:-python3}"
  "$PYBIN" - "$SQLITE_PATH" "$snap" <<'PY'
import sqlite3, sys
src = sqlite3.connect(sys.argv[1]); dst = sqlite3.connect(sys.argv[2])
with dst:
    src.backup(dst)
dst.close(); src.close()
PY
  encrypt < "$snap"
  rm -f "$snap"
else
  kind="postgresql"
  if [ -n "$PG_URL" ]; then
    pg_dump --format=custom --no-owner --no-privileges --dbname="$PG_URL" | encrypt
  else
    pg_dump --format=custom --no-owner --no-privileges | encrypt
  fi
fi

size=$(stat -c %s "$tmp")
[ "$size" -gt 0 ] || fail "leere Sicherung"
sum=$(sha256sum "$tmp" | cut -d' ' -f1)
mv "$tmp" "$out"
echo "$sum  $name" > "$out.sha256"

# Rotation: nur die neuesten $KEEP Sicherungen behalten
ls -1t "$BACKUP_DIR"/mi-*.dump.enc 2>/dev/null | tail -n +$((KEEP + 1)) | while read -r old; do
  rm -f "$old" "$old.sha256"
done
count=$(ls -1 "$BACKUP_DIR"/mi-*.dump.enc 2>/dev/null | wc -l | tr -d ' ')
dur=$(( $(date +%s) - started ))
trap - ERR
# last.json: Felder wie von /v1/admin/backups erwartet; Restore-Test-Felder bleiben erhalten.
mi_json_merge "$BACKUP_DIR/last.json" "{\"ok\": true, \"status\": \"ok\", \"error\": null, \"file\": \"$name\", \"kind\": \"$kind\", \"started_at\": \"$started_at\", \"finished_at\": \"$(date -u +%FT%TZ)\", \"size_bytes\": $size, \"sha256\": \"$sum\", \"encrypted\": true, \"encryption\": \"aes-256-cbc+pbkdf2(200000)\", \"duration_s\": $dur, \"kept\": $count, \"keep\": $KEEP}"
chmod 644 "$BACKUP_DIR/last.json"  # Status (ohne Geheimnisse) für die API lesbar; Dumps bleiben 600
echo "Backup erstellt: $out ($size Bytes, sha256 $sum)"
