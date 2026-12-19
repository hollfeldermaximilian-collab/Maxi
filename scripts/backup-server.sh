#!/usr/bin/env bash
# malinpaulainvestieren – Sicherungen auf dem Server bedienen (als root). Kurzbefehl: malinpaulainvestieren backup …
#
# Täglich um BACKUP_TIME (Standard 02:30) sichert der Dienst "backup" die Datenbank verschlüsselt
# (AES-256, Schlüssel BACKUP_PASSPHRASE aus .env) ins Docker-Volume sharevane_backups; 14 Stück
# (BACKUP_KEEP) werden aufgehoben, wöchentlich läuft eine Probe-Wiederherstellung.
#
#   malinpaulainvestieren backup jetzt                    Sicherung sofort erstellen
#   malinpaulainvestieren backup liste                    vorhandene Sicherungen anzeigen
#   malinpaulainvestieren backup test                     Probe-Wiederherstellung in eine Wegwerf-Datenbank
#   malinpaulainvestieren backup kopieren <ordner>        Sicherungen auf den Server-Datenträger kopieren
#                                             (von dort z. B. per scp auf den eigenen Rechner holen)
#   malinpaulainvestieren backup wiederherstellen <datei|latest>
#                                             Datenbank aus einer Sicherung ERSETZEN (fragt nach)
set -Eeuo pipefail
DIR="${SV_DIR:-$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/.." && pwd)}"
COMPOSE=(docker compose -p sharevane -f "$DIR/infra/docker-compose.yml" --env-file "$DIR/.env")
hilfe() { sed -n '2,16p' "$(readlink -f "${BASH_SOURCE[0]}")" | sed 's/^# \{0,1\}//'; }

cmd="${1:-hilfe}"; shift || true
case "$cmd" in
  jetzt) "${COMPOSE[@]}" exec -T backup backup.sh ;;
  liste) "${COMPOSE[@]}" exec -T backup sh -c 'ls -lh /backups | grep -E "\.enc$|last\.json" || echo "Noch keine Sicherung."; cat /backups/last.json 2>/dev/null || true' ;;
  test) "${COMPOSE[@]}" exec -T backup restore_test.sh ;;
  kopieren)
    ziel="${1:?Zielordner angeben, z. B. /root/sicherungen}"
    install -m 0700 -d "$ziel"
    cid="$("${COMPOSE[@]}" ps -q backup)"
    [ -n "$cid" ] || { echo "Sicherungsdienst läuft nicht." >&2; exit 1; }
    docker cp "$cid:/backups/." "$ziel/"
    chmod -R go-rwx "$ziel"
    echo "Kopiert nach $ziel. Auf den eigenen Rechner holen: scp -r root@<Server-IP>:$ziel ."
    echo "Die Dateien sind verschlüsselt – ohne BACKUP_PASSPHRASE aus $DIR/.env nicht lesbar." ;;
  wiederherstellen)
    datei="${1:?Datei angeben (siehe: malinpaulainvestieren backup liste) oder latest}"
    echo "ACHTUNG: Die aktuelle Datenbank wird durch die Sicherung '$datei' ersetzt."
    printf 'Zum Fortfahren WIEDERHERSTELLEN eintippen: ' > /dev/tty
    IFS= read -r antwort < /dev/tty
    [ "$antwort" = WIEDERHERSTELLEN ] || { echo "Abgebrochen."; exit 1; }
    "${COMPOSE[@]}" stop api worker worker-stream
    "${COMPOSE[@]}" exec -T backup restore.sh "$datei" --yes
    "${COMPOSE[@]}" run --rm migrate
    "${COMPOSE[@]}" up -d
    echo "Wiederhergestellt. Angemeldete Sitzungen können ungültig sein – bitte neu anmelden." ;;
  hilfe|help|-h|--help) hilfe ;;
  *) echo "Unbekannter Befehl: $cmd" >&2; hilfe; exit 2 ;;
esac
