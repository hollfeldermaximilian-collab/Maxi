#!/usr/bin/env bash
# malinpaulainvestieren – neue Versionen automatisch einspielen (als root). Kurzbefehl: malinpaulainvestieren autoupdate …
#
#   malinpaulainvestieren autoupdate status    Stand anzeigen: an/aus, letzte Prüfung, letztes Update, nächster Lauf
#   malinpaulainvestieren autoupdate an        einschalten (systemd-Timer, schaut alle 10 Minuten nach)
#   malinpaulainvestieren autoupdate aus       ausschalten (bleibt aus, auch nach „malinpaulainvestieren update“)
#   malinpaulainvestieren autoupdate jetzt     sofort einmal nachschauen (wie der Timer)
#
# Gibt es auf GitHub (origin/main) einen neuen Stand, wird er übernommen – nur als Vorspulen (fast-forward):
#   - nur die Web-App, Doku oder iOS-Projekt geändert → Code holen, fertig (Caddy liefert die neuen Dateien sofort aus)
#   - sonst → komplettes „malinpaulainvestieren update“ (Bauen, Migrieren, Neustart, Gesundheitsprüfung; Sicherung
#     vorher bei Datenbank-Änderungen und sonst höchstens einmal am Tag)
# Lokale Änderungen, ein anderer Zweig oder ein laufendes Update → nichts tun. Antwortet die Seite nach einem
# fehlgeschlagenen Update nicht mehr, wird automatisch auf den vorherigen Stand zurückgesetzt.
# Protokoll: journalctl -u malinpaulainvestieren-autoupdate
set -Eeuo pipefail

DIR="${SV_DIR:-$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/.." && pwd)}"
STATE_DIR="$DIR/.update"
STATE="$STATE_DIR/autoupdate.state"
AUS_MARKER="$STATE_DIR/autoupdate-aus"
LOCK="$STATE_DIR/update.lock"
UNIT=malinpaulainvestieren-autoupdate
UNIT_DIR="${SV_SYSTEMD_DIR:-/etc/systemd/system}"
BRANCH=main
# Pfade, die weder ein Image noch einen Dienst betreffen: dafür reicht „Code holen“ (apps/strivon ist per
# Bind-Mount direkt in Caddy eingebunden, siehe infra/docker-compose.yml).
LEICHT='^(apps/strivon/|apps/strivon-ios/|docs/|tests/|\.github/|[^/]+\.md$)'
# Änderungen an der Datenbank-Struktur: davor immer sichern. Sonst höchstens eine zusätzliche Sicherung pro Tag,
# damit häufige Updates die aufbewahrten Sicherungen (BACKUP_KEEP, Standard 14) nicht verdrängen.
DB_RELEVANT='^(migrations/|alembic\.ini$|services/strivon-api/strivon_api/db\.py$|infra/docker-compose\.yml$|infra/strivon/)'
SICHERUNG_ABSTAND=86400
MAX_VERSUCHE=3          # so oft wird derselbe fehlerhafte Stand höchstens versucht …
PAUSE_NACH_FEHLER=1800  # … mit mindestens so vielen Sekunden Abstand

hilfe() { sed -n '2,15p' "$(readlink -f "${BASH_SOURCE[0]}")" | sed 's/^# \{0,1\}//'; }
log() { printf '%s\n' "$*"; }
jetzt() { date '+%Y-%m-%d %H:%M:%S %Z'; }
g() { git -C "$DIR" "$@"; }

state_get() { [ -f "$STATE" ] && sed -n "s/^$1=//p" "$STATE" | tail -n 1 || true; }
state_set() { # state_set key wert [key wert …]
  local tmp; tmp="$(mktemp "$STATE_DIR/.state.XXXXXX")"
  [ ! -f "$STATE" ] || cp "$STATE" "$tmp"
  while [ $# -ge 2 ]; do
    grep -v "^$1=" "$tmp" > "$tmp.n" || true; mv "$tmp.n" "$tmp"
    printf '%s=%s\n' "$1" "$2" >> "$tmp"; shift 2
  done
  chmod 600 "$tmp"; mv "$tmp" "$STATE"
}
geprueft() { state_set letzte_pruefung "$(jetzt)" letzte_pruefung_ergebnis "$1"; log "$1"; }

hat_systemd() { command -v systemctl >/dev/null 2>&1 && [ -d /run/systemd/system ]; }
root_noetig() { [ "$(id -u)" = 0 ] || { echo "Bitte als root ausführen." >&2; exit 1; }; }
gesund() { curl -fsS -m 5 -o /dev/null http://127.0.0.1/api/v1/system/health 2>/dev/null; }

# ---------- an / aus ----------
schreibe_unit() { # schreibe_unit datei inhalt → 0, wenn geändert
  local f="$UNIT_DIR/$1"
  [ -f "$f" ] && [ "$(cat "$f")" = "$2" ] && return 1
  printf '%s\n' "$2" > "$f.tmp"; chmod 644 "$f.tmp"; mv "$f.tmp" "$f"
}

an() {
  root_noetig
  hat_systemd || { echo "systemd fehlt – automatische Updates gehen nur auf einem Server mit systemd." >&2; exit 1; }
  [ -d "$DIR/.git" ] || { echo "Keine Git-Installation in $DIR – automatische Updates brauchen git." >&2; exit 1; }
  install -m 0700 -d "$STATE_DIR"
  local geaendert=0
  schreibe_unit "$UNIT.service" "[Unit]
Description=malinpaulainvestieren: neue Version von GitHub (main) automatisch einspielen
After=network-online.target docker.service
Wants=network-online.target

[Service]
Type=oneshot
Environment=SV_DIR=$DIR
ExecStart=/usr/bin/env bash $DIR/scripts/autoupdate.sh lauf
Nice=10
TimeoutStartSec=2h" && geaendert=1
  schreibe_unit "$UNIT.timer" "[Unit]
Description=malinpaulainvestieren: alle 10 Minuten nach einer neuen Version schauen

[Timer]
OnCalendar=*:0/10
RandomizedDelaySec=90
AccuracySec=30s

[Install]
WantedBy=timers.target" && geaendert=1
  [ "$geaendert" = 0 ] || systemctl daemon-reload
  rm -f "$AUS_MARKER"
  # Ab jetzt gilt der aktuelle Stand als eingespielt (falls noch nichts vermerkt ist)
  [ -s "$STATE_DIR/deployed" ] || g rev-parse HEAD > "$STATE_DIR/deployed"
  systemctl enable --now --quiet "$UNIT.timer"
  if [ "${1:-}" != --leise ] || [ "$geaendert" = 1 ]; then
    log "Automatische Updates sind an: alle 10 Minuten wird nach einer neuen Version auf GitHub (main) geschaut."
    log "  Stand: malinpaulainvestieren autoupdate status · Ausschalten: malinpaulainvestieren autoupdate aus"
  fi
}

aus() {
  root_noetig
  install -m 0700 -d "$STATE_DIR"
  date '+%Y-%m-%d %H:%M:%S %Z' > "$AUS_MARKER"
  if hat_systemd && [ -f "$UNIT_DIR/$UNIT.timer" ]; then systemctl disable --now --quiet "$UNIT.timer" || true; fi
  log "Automatische Updates sind aus. Neue Versionen nur noch mit: malinpaulainvestieren update"
  log "  Wieder einschalten: malinpaulainvestieren autoupdate an"
}

status() {
  local zustand="aus"
  if [ -f "$AUS_MARKER" ]; then zustand="aus (ausgeschaltet am $(cat "$AUS_MARKER"))"
  elif hat_systemd && systemctl is-active --quiet "$UNIT.timer" 2>/dev/null; then zustand="an (alle 10 Minuten)"
  elif hat_systemd && [ -f "$UNIT_DIR/$UNIT.timer" ]; then zustand="eingerichtet, Timer läuft aber nicht – einschalten: malinpaulainvestieren autoupdate an"
  else zustand="noch nicht eingeschaltet – geschieht beim nächsten Update (malinpaulainvestieren update) oder mit: malinpaulainvestieren autoupdate an"; fi
  echo "Automatische Updates: $zustand"
  if hat_systemd && systemctl is-active --quiet "$UNIT.timer" 2>/dev/null; then
    local naechste; naechste="$(systemctl show "$UNIT.timer" -p NextElapseUSecRealtime --value 2>/dev/null || true)"
    [ -z "$naechste" ] || echo "Nächste Prüfung:      $naechste"
  fi
  if hat_systemd && systemctl is-active --quiet "$UNIT.service" 2>/dev/null; then echo "Gerade aktiv:         ja (Update läuft)"; fi
  local v
  v="$(state_get letzte_pruefung)"; echo "Letzte Prüfung:       ${v:-noch keine}${v:+ – $(state_get letzte_pruefung_ergebnis)}"
  v="$(state_get letztes_update)"; echo "Letztes Update:       ${v:-noch keines automatisch}${v:+ – $(state_get letztes_update_info)}"
  [ ! -d "$DIR/.git" ] || echo "Laufender Stand:      $(g log -1 --format='%h %s (%cd)' --date=format:'%d.%m.%Y %H:%M' 2>/dev/null || echo '?')"
  v="$(state_get fehler_ziel)"
  if [ -n "$v" ]; then
    echo "Fehlgeschlagen:       ${v:0:12} ($(state_get fehler_anzahl)× versucht, zuletzt $(state_get fehler_meldung))"
    echo "                      Nächster Versuch automatisch (höchstens ${MAX_VERSUCHE}×) oder sofort mit: malinpaulainvestieren update"
  fi
  echo "Protokoll:            journalctl -u $UNIT -n 100 --no-pager"
}

# ---------- ein Lauf (Timer) ----------
lauf() {
  root_noetig
  install -m 0700 -d "$STATE_DIR"
  [ ! -f "$AUS_MARKER" ] || { log "Automatische Updates sind ausgeschaltet – nichts zu tun."; return 0; }
  [ -d "$DIR/.git" ] || { log "Keine Git-Installation in $DIR – nichts zu tun."; return 0; }
  # Nie gleichzeitig mit einem anderen Update (auch nicht mit einem von Hand gestarteten)
  exec 9>>"$LOCK"
  if ! flock -n 9; then geprueft "Übersprungen: es läuft gerade ein Update."; return 0; fi
  export SV_UPDATE_LOCK_HELD=1

  local kopf zweig ziel deployed rollback
  kopf="$(g rev-parse HEAD)"
  zweig="$(g symbolic-ref --quiet --short HEAD || true)"
  rollback="$(state_get auto_rollback)"
  if [ -z "$zweig" ]; then
    # Losgelöster Stand: nach einem automatischen Zurücksetzen weiter (neuer Stand auf GitHub), sonst pausieren
    if [ -z "$rollback" ] || [ "$rollback" != "$kopf" ]; then
      geprueft "Pausiert: Der Server steht auf einem festen Stand (${kopf:0:12}, z. B. nach update --rollback). Weiter mit: malinpaulainvestieren update"
      return 0
    fi
  elif [ "$zweig" != "$BRANCH" ]; then
    geprueft "Pausiert: Der Server steht auf dem Zweig $zweig – automatisch eingespielt wird nur $BRANCH."
    return 0
  fi
  if [ -n "$(g status --porcelain --untracked-files=no)" ]; then
    geprueft "Übersprungen: lokale Änderungen in $DIR (git -C $DIR status) – nichts verändert."
    return 0
  fi
  if ! timeout 120 git -C "$DIR" fetch --quiet origin "$BRANCH" 2>&1; then
    geprueft "Übersprungen: GitHub nicht erreichbar (git fetch fehlgeschlagen)."
    return 0
  fi
  ziel="$(g rev-parse "origin/$BRANCH")"
  deployed="$(cat "$STATE_DIR/deployed" 2>/dev/null || true)"
  g cat-file -e "${deployed:-x}^{commit}" 2>/dev/null || deployed="$kopf"
  if [ "$deployed" = "$ziel" ] && [ "$kopf" = "$ziel" ]; then
    [ -z "$(state_get fehler_ziel)$(state_get auto_rollback)" ] || state_set fehler_ziel "" fehler_anzahl 0 auto_rollback ""
    geprueft "Aktuell (${ziel:0:12})."
    return 0
  fi
  # Nur vorspulen: der lokale Zweig muss in origin/main enthalten sein
  if ! g merge-base --is-ancestor "$BRANCH" "$ziel"; then
    geprueft "Übersprungen: Der lokale Zweig $BRANCH ist nicht in origin/$BRANCH enthalten (kein reines Vorspulen möglich)."
    return 0
  fi
  # Derselbe Stand ist schon schiefgegangen? Höchstens MAX_VERSUCHE-mal, mit Pause dazwischen.
  if [ "$(state_get fehler_ziel)" = "$ziel" ]; then
    if [ -n "$rollback" ]; then
      geprueft "Wartet: Stand ${ziel:0:12} wurde nach einem Fehler automatisch zurückgenommen – erst ein neuer Stand auf GitHub oder: malinpaulainvestieren update"
      return 0
    fi
    local n t; n="$(state_get fehler_anzahl)"; t="$(state_get fehler_zeit)"
    if [ "${n:-0}" -ge "$MAX_VERSUCHE" ]; then
      geprueft "Wartet: Stand ${ziel:0:12} ist ${n}× fehlgeschlagen – erst ein neuer Stand auf GitHub oder: malinpaulainvestieren update"
      return 0
    fi
    if [ $(( $(date +%s) - ${t:-0} )) -lt "$PAUSE_NACH_FEHLER" ]; then
      geprueft "Wartet: Stand ${ziel:0:12} ist zuletzt fehlgeschlagen – nächster Versuch frühestens $((PAUSE_NACH_FEHLER / 60)) Minuten danach."
      return 0
    fi
  fi

  local dateien leicht=1
  if [ "$zweig" = "$BRANCH" ] && dateien="$(g diff --name-only "$deployed" "$ziel")"; then
    [ -z "$(printf '%s\n' "$dateien" | grep -v '^$' | grep -Ev "$LEICHT" || true)" ] || leicht=0
  else leicht=0; fi
  log "Neuer Stand auf GitHub: ${deployed:0:12} → ${ziel:0:12}"
  g log --oneline --no-decorate "$deployed..$ziel" 2>/dev/null | head -n 10 | sed 's/^/  /' || true

  if [ "$leicht" = 1 ]; then
    log "Nur Web-App/Doku geändert – Code holen genügt (keine Sicherung, kein Neustart nötig)."
    g merge --quiet --ff-only "$ziel"
    printf '%s\n' "$ziel" > "$STATE_DIR/deployed"
    state_set letztes_update "$(jetzt)" letztes_update_info "${ziel:0:12} (nur Web-App/Doku)" \
      fehler_ziel "" fehler_anzahl 0 auto_rollback ""
    geprueft "Aktualisiert auf ${ziel:0:12} (nur Web-App/Doku)."
    return 0
  fi

  local opts=() letzte; letzte="$(state_get letzte_sicherung)"
  if grep -Eq "$DB_RELEVANT" <<< "${dateien:-}" || [ "$zweig" != "$BRANCH" ]; then
    log "Komplettes Update mit Sicherung vorher (Datenbank-Änderung möglich) …"
  elif [ $(( $(date +%s) - ${letzte:-0} )) -ge "$SICHERUNG_ABSTAND" ]; then
    log "Komplettes Update mit Sicherung vorher …"
  else
    opts=(--skip-backup)
    log "Komplettes Update ohne zusätzliche Sicherung (keine Datenbank-Änderung, letzte Update-Sicherung jünger als 24 h;"
    log "die tägliche Sicherung läuft unverändert weiter) …"
  fi
  [ "${#opts[@]}" -gt 0 ] || state_set letzte_sicherung "$(date +%s)"
  local rc=0
  SV_AUTOUPDATE=1 bash "$DIR/scripts/update-server.sh" --dir "$DIR" "${opts[@]}" || rc=$?
  if [ "$rc" = 0 ]; then
    state_set letztes_update "$(jetzt)" letztes_update_info "${ziel:0:12} (komplett)" \
      fehler_ziel "" fehler_anzahl 0 auto_rollback ""
    geprueft "Aktualisiert auf ${ziel:0:12} (komplett)."
    return 0
  fi

  local n=0; [ "$(state_get fehler_ziel)" != "$ziel" ] || n="$(state_get fehler_anzahl)"
  n=$(( ${n:-0} + 1 ))
  state_set fehler_ziel "$ziel" fehler_anzahl "$n" fehler_zeit "$(date +%s)" fehler_meldung "$(jetzt), Exit $rc"
  log "Update auf ${ziel:0:12} fehlgeschlagen (Exit $rc, Versuch $n von $MAX_VERSUCHE)."
  # Läuft die Seite noch? Dann bleibt alles, wie es ist (z. B. Bauen fehlgeschlagen: die alten Dienste laufen weiter).
  local ok=0
  for _ in 1 2 3 4 5 6; do if gesund; then ok=1; break; fi; sleep 5; done
  if [ "$ok" = 1 ]; then
    geprueft "Fehlgeschlagen (Exit $rc) – die Seite läuft weiter. Nächster Versuch später."
    return 0
  fi
  log "Die Seite antwortet nicht – zurück zur vorherigen Version …"
  if SV_AUTOUPDATE=1 bash "$DIR/scripts/update-server.sh" --dir "$DIR" --rollback; then
    state_set auto_rollback "$(g rev-parse HEAD)"
    printf '%s\n' "$(g rev-parse HEAD)" > "$STATE_DIR/deployed"
    geprueft "Fehlgeschlagen (Exit $rc) – automatisch auf $(g rev-parse --short=12 HEAD) zurückgesetzt. Neuer Versuch, sobald ein neuer Stand auf GitHub liegt."
  else
    geprueft "Fehlgeschlagen (Exit $rc), Zurücksetzen ebenfalls – bitte prüfen: malinpaulainvestieren status"
  fi
  return 0
}

main() {
  local cmd="${1:-status}"; shift || true
  case "$cmd" in
    an|ein|on) an "$@" ;;
    aus|off) aus ;;
    status) status ;;
    lauf) lauf ;;
    jetzt)
      root_noetig
      if hat_systemd && [ -f "$UNIT_DIR/$UNIT.service" ] && [ ! -f "$AUS_MARKER" ]; then
        systemctl start "$UNIT.service" || true
        journalctl -u "$UNIT" -n 30 --no-pager -o cat 2>/dev/null || true
      else lauf; fi ;;
    hilfe|help|-h|--help) hilfe ;;
    *) echo "Unbekannter Befehl: $cmd" >&2; hilfe; exit 2 ;;
  esac
}

main "$@" < /dev/null; exit $?
