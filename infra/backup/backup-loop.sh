#!/usr/bin/env bash
# Läuft dauerhaft im Backup-Container: täglich um BACKUP_TIME (lokale Zeit, TZ) eine
# verschlüsselte Sicherung, sonntags danach ein Restore-Test in eine temporäre Datenbank.
set -uo pipefail
: "${BACKUP_PASSPHRASE:?BACKUP_PASSPHRASE fehlt}"
BACKUP_TIME="${BACKUP_TIME:-02:30}"
RESTORE_TEST_WEEKDAY="${RESTORE_TEST_WEEKDAY:-7}"  # 1=Mo … 7=So
export BACKUP_DIR="${BACKUP_DIR:-/backups}"
mkdir -p "$BACKUP_DIR"
echo "Backup-Dienst aktiv: täglich ${BACKUP_TIME} (${TZ:-UTC}), Restore-Test an Wochentag ${RESTORE_TEST_WEEKDAY}"
last_day=""
while true; do
  now_hm=$(date +%H:%M)
  today=$(date +%F)
  if [ "$now_hm" = "$BACKUP_TIME" ] && [ "$today" != "$last_day" ]; then
    last_day="$today"
    if backup.sh; then
      if [ "$(date +%u)" = "$RESTORE_TEST_WEEKDAY" ]; then
        restore_test.sh latest || echo "Restore-Test fehlgeschlagen" >&2
      fi
    else
      echo "Backup fehlgeschlagen" >&2
    fi
  fi
  sleep 30
done
