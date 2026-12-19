#!/bin/sh
# Hält den Live-Kursdienst (`python -m mi_worker --stream-only`) am Laufen, ohne Neustart-Schleifen:
#   Exit 0  – kein Kursschlüssel hinterlegt bzw. sauber beendet → nach STREAM_IDLE_SECONDS erneut prüfen
#   Exit 2  – Befehl in dieser Version nicht vorhanden → ebenfalls ruhig warten
#   sonst   – Fehler → nach kurzer Pause neu starten (wachsende Wartezeit, höchstens 5 Minuten)
# So wird ein später in der Oberfläche eingetragener Schlüssel ohne Eingriff wirksam.
idle="${STREAM_IDLE_SECONDS:-300}"
backoff=10
trap 'exit 0' TERM INT
while :; do
  "$@" &
  child=$!
  wait "$child"
  code=$?
  case "$code" in
    0) echo "stream: ohne Kursschlüssel oder beendet – nächste Prüfung in ${idle}s"; backoff=10; sleep "$idle" & wait $! ;;
    2) echo "stream: in dieser Version nicht verfügbar – nächste Prüfung in ${idle}s"; sleep "$idle" & wait $! ;;
    *) echo "stream: Fehler (Exit $code) – Neustart in ${backoff}s" >&2; sleep "$backoff" & wait $!
       backoff=$((backoff * 2)); [ "$backoff" -gt 300 ] && backoff=300 ;;
  esac
done
