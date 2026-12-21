#!/usr/bin/env bash
# malinpaulainvestieren – neue Version auf dem Server einspielen (als root), ohne Datenverlust.
#
#   malinpaulainvestieren update                 (Kurzbefehl, nach der Installation vorhanden)
#   bash /opt/sharevane/scripts/update-server.sh [Optionen]
#
# Ablauf: Sicherung der Datenbank → neuer Code (git pull bzw. --tarball) → fehlende Einstellungen
# aus .env.production.example ergänzen (Geheimnisse bleiben unverändert, fehlende STRIVON-Geheimnisse werden
# einmalig erzeugt) → Images bauen →
# Datenbank migrieren → Dienste neu starten → Gesundheitsprüfung.
# Geht etwas schief: `--rollback` setzt den Code auf den Stand vor dem letzten Update zurück.
# Danach sind automatische Updates an (scripts/autoupdate.sh, alle 10 Minuten), außer sie wurden mit
# „malinpaulainvestieren autoupdate aus“ bewusst ausgeschaltet. Zwei Updates laufen nie gleichzeitig (.update/update.lock).
set -Eeuo pipefail

INSTALL_DIR="${SV_DIR:-}"
BRANCH=""
TARBALL=""
DRY_RUN=0
SKIP_BACKUP=0
ROLLBACK=0
PREV_REV=""
NEUSTART_SEIT=""
# Bash liest ein laufendes Skript aus der alten Datei weiter. Ändert das Update dieses Skript, läuft der Rest mit der
# neuen Fassung weiter (SV_UPDATE_FORTSETZUNG), sonst würden Korrekturen erst beim übernächsten Update greifen.
SELF="$(readlink -f "${BASH_SOURCE[0]}")"
SELF_SUM="$(sha256sum < "$SELF" 2>/dev/null || true)"
FORTSETZUNG="${SV_UPDATE_FORTSETZUNG:-}"
unset SV_UPDATE_FORTSETZUNG

usage() {
  cat <<'TXT'
malinpaulainvestieren – Update (als root)

  bash scripts/update-server.sh [Optionen]

Optionen:
  --branch NAME      anderen Zweig einspielen (Standard: aktueller Zweig)
  --tarball DATEI    Code aus einem hochgeladenen .tar.gz statt git
  --dir PFAD         Installationsordner (Standard: Ordner dieses Skripts bzw. /opt/sharevane)
  --skip-backup      keine Sicherung vor dem Update (nicht empfohlen)
  --rollback         Code auf den Stand vor dem letzten Update zurücksetzen und neu starten
  --dry-run          nur anzeigen, was passieren würde
  -h, --help         diese Hilfe
TXT
}

while [ $# -gt 0 ]; do
  case "$1" in
    --branch) BRANCH="${2:?}"; shift 2 ;;
    --tarball) TARBALL="${2:?}"; shift 2 ;;
    --dir) INSTALL_DIR="${2:?}"; shift 2 ;;
    --skip-backup) SKIP_BACKUP=1; shift ;;
    --rollback) ROLLBACK=1; shift ;;
    --dry-run) DRY_RUN=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unbekannte Option: $1 (siehe --help)" >&2; exit 2 ;;
  esac
done

if [ -t 1 ]; then B=$'\033[1m'; G=$'\033[32m'; Y=$'\033[33m'; R=$'\033[31m'; N=$'\033[0m'; else B=""; G=""; Y=""; R=""; N=""; fi
STEP=0
step() { STEP=$((STEP + 1)); printf '\n%s[%d] %s%s\n' "$B" "$STEP" "$*" "$N"; }
info() { printf '    %s\n' "$*"; }
ok() { printf '    %s✓%s %s\n' "$G" "$N" "$*"; }
warn() { printf '    %s!%s %s\n' "$Y" "$N" "$*" >&2; }
die() { printf '\n%sFehler:%s %s\n' "$R" "$N" "$*" >&2; exit 1; }
# shellcheck disable=SC2154  # rc wird im Trap selbst gesetzt
trap 'rc=$?; printf "\n%sAbbruch%s in Zeile %s (Exit %s).\n" "$R" "$N" "$LINENO" "$rc" >&2; [ -z "$PREV_REV" ] || printf "Zurück zur vorherigen Version: malinpaulainvestieren update --rollback\n" >&2' ERR
run() {
  if [ "$DRY_RUN" = 1 ]; then printf '    [dry-run] %s\n' "$*"; return 0; fi
  "$@"
}

# Letzte Fehlermeldungen des Webservers (Caddy), z. B. eine nicht lesbare Einstellung
caddy_meldungen() {
  local seit=(); [ -z "$NEUSTART_SEIT" ] || seit=(--since "$NEUSTART_SEIT")
  { "${COMPOSE[@]}" logs --no-color "${seit[@]}" --tail 60 caddy 2>&1 || true; } | grep -iE 'error|fatal' | tail -n 3 | cut -c1-300 \
    | sed 's/^/      /' || true
}

health_check() {
  if [ "$DRY_RUN" = 1 ]; then info "[dry-run] Gesundheitsprüfung übersprungen"; return 0; fi
  info "Warte auf die Antwort der Seite (bis zu 2 Minuten) …"
  local fehler=""
  for _ in $(seq 1 40); do
    if fehler="$(curl -fsS -m 5 -o /dev/null http://127.0.0.1/api/v1/system/health 2>&1)"; then
      ok "malinpaulainvestieren antwortet"; return 0
    fi
    sleep 3
  done
  warn "malinpaulainvestieren antwortet nach 2 Minuten noch nicht (${fehler:-keine Meldung})."
  if [[ "$fehler" == *"Failed to connect"* || "$fehler" == *"reset by peer"* ]]; then
    warn "Der Webserver (Caddy) nimmt keine Verbindungen an. Seine letzten Meldungen:"
    caddy_meldungen
    warn "Ganzes Protokoll: malinpaulainvestieren logs caddy (Strg+C beendet)"
  else
    warn "Zustand: malinpaulainvestieren status · Protokolle: malinpaulainvestieren logs api"
  fi
  [ -z "$PREV_REV" ] || warn "Zurück zur vorherigen Version: malinpaulainvestieren update --rollback"
  return 1
}

# Nie zwei Updates gleichzeitig (auch nicht mit dem automatischen). Die Sperre (fd 9) bleibt über den Neustart
# mit der neuen Skript-Fassung (exec) und für das Rollback durch scripts/autoupdate.sh erhalten (SV_UPDATE_LOCK_HELD).
sperre_nehmen() {
  [ "$DRY_RUN" = 0 ] && [ -z "${SV_UPDATE_LOCK_HELD:-}" ] || return 0
  command -v flock >/dev/null 2>&1 || { warn "flock fehlt – ohne Sperre gegen gleichzeitige Updates weiter."; return 0; }
  install -m 0700 -d "$STATE_DIR"
  exec 9>>"$STATE_DIR/update.lock"
  if ! flock -n 9; then
    info "Gerade läuft ein automatisches Update – warte, bis es fertig ist (höchstens 30 Minuten) …"
    flock -w 1800 9 || die "Es läuft noch ein anderes Update. Stand: malinpaulainvestieren autoupdate status"
  fi
  export SV_UPDATE_LOCK_HELD=1
}

# Eingespielter Stand für die Automatik (scripts/autoupdate.sh vergleicht ihn mit GitHub)
eingespielt_merken() {
  [ "$DRY_RUN" = 0 ] && [ "$IS_GIT" = 1 ] || return 0
  install -m 0700 -d "$STATE_DIR"
  git -C "$INSTALL_DIR" rev-parse HEAD > "$STATE_DIR/deployed"
}

# Automatische Updates einschalten bzw. ihre systemd-Dateien auffrischen – außer bewusst ausgeschaltet
autoupdate_einschalten() {
  [ "$DRY_RUN" = 0 ] && [ "$IS_GIT" = 1 ] && [ -f "$INSTALL_DIR/scripts/autoupdate.sh" ] || return 0
  if [ -f "$STATE_DIR/autoupdate-aus" ]; then
    info "Automatische Updates bleiben aus (einschalten: malinpaulainvestieren autoupdate an)"; return 0
  fi
  command -v systemctl >/dev/null 2>&1 && [ -d /run/systemd/system ] || return 0
  if SV_DIR="$INSTALL_DIR" bash "$INSTALL_DIR/scripts/autoupdate.sh" an --leise > /dev/null; then
    [ -n "${SV_AUTOUPDATE:-}" ] || ok "Automatische Updates an: neue Versionen von GitHub kommen von selbst (alle 10 Minuten)."
    [ -n "${SV_AUTOUPDATE:-}" ] || info "Stand: malinpaulainvestieren autoupdate status · Ausschalten: malinpaulainvestieren autoupdate aus"
  else
    warn "Automatische Updates konnten nicht eingeschaltet werden: malinpaulainvestieren autoupdate an"
  fi
}

main() {
  if [ -z "$INSTALL_DIR" ]; then
    here="$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/.." && pwd)"
    if [ -f "$here/infra/docker-compose.yml" ] && [ -f "$here/.env" ]; then INSTALL_DIR="$here"; else INSTALL_DIR=/opt/sharevane; fi
  fi
  ENV_FILE="$INSTALL_DIR/.env"
  STATE_DIR="$INSTALL_DIR/.update"
  COMPOSE=(docker compose -p sharevane -f "$INSTALL_DIR/infra/docker-compose.yml" --env-file "$ENV_FILE")

  printf '%smalinpaulainvestieren – Update%s (%s)\n' "$B" "$N" "$INSTALL_DIR"
  [ "$DRY_RUN" = 0 ] || info "Trockenlauf: es wird nichts verändert."
  if [ "$(id -u)" != 0 ] && [ "$DRY_RUN" = 0 ]; then die "Bitte als root ausführen."; fi
  [ -f "$INSTALL_DIR/infra/docker-compose.yml" ] || die "Keine Installation in $INSTALL_DIR gefunden (--dir angeben)."
  [ -f "$ENV_FILE" ] || [ "$DRY_RUN" = 1 ] || die "$ENV_FILE fehlt – zuerst scripts/install-server.sh ausführen."
  command -v docker >/dev/null 2>&1 || [ "$DRY_RUN" = 1 ] || die "Docker fehlt."
  IS_GIT=0; [ ! -d "$INSTALL_DIR/.git" ] || IS_GIT=1
  sperre_nehmen

  if [ "$ROLLBACK" = 1 ]; then
    step "Zurück zur vorherigen Version"
    [ "$IS_GIT" = 1 ] || die "Rollback geht nur bei einer Git-Installation. Bei --tarball das vorherige Archiv erneut einspielen."
    prev="$(cat "$STATE_DIR/previous" 2>/dev/null || true)"
    [ -n "$prev" ] || die "Kein vorheriger Stand gespeichert."
    info "Code → ${prev:0:12}"
    run git -C "$INSTALL_DIR" checkout --quiet --detach "$prev"
    warn "Datenbank-Migrationen werden NICHT automatisch zurückgenommen. Startet die alte Version mit dem"
    warn "neuen Schema nicht, die Sicherung von vor dem Update einspielen: malinpaulainvestieren backup liste"
    run "${COMPOSE[@]}" build
    run "${COMPOSE[@]}" up -d --remove-orphans
    health_check
    eingespielt_merken
    info "Das nächste Update (malinpaulainvestieren update) kehrt auf den Zweig main zurück."
    return 0
  fi

  if [ -n "$FORTSETZUNG" ]; then
    PREV_REV="${FORTSETZUNG#weiter:}"; STEP=2
    ok "Weiter mit der neuen Fassung des Update-Skripts (Sicherung und Code sind schon da)"
  else
    [ "$IS_GIT" = 0 ] || PREV_REV="$(git -C "$INSTALL_DIR" rev-parse HEAD)"

    step "Sicherung vor dem Update"
    if [ "$SKIP_BACKUP" = 1 ]; then
      warn "übersprungen (--skip-backup)"
    elif [ "$DRY_RUN" = 0 ] && [ -z "$("${COMPOSE[@]}" ps -q --status running backup 2>/dev/null || true)" ]; then
      warn "Sicherungsdienst läuft nicht – keine Sicherung vor dem Update möglich."
    else
      run "${COMPOSE[@]}" exec -T backup backup.sh
      ok "Sicherung erstellt"
    fi

    step "Neuen Code holen"
    if [ -n "$TARBALL" ]; then
      [ -f "$TARBALL" ] || die "Archiv nicht gefunden: $TARBALL"
      if tar -tzf "$TARBALL" | awk -F/ '{sub(/^\.\//, ""); if ($0 == "") next; t[$1] = 1; if (NF > 1) d = 1}
          END {n = 0; for (k in t) n++; exit !(n == 1 && d)}'; then
        run tar -xzf "$TARBALL" -C "$INSTALL_DIR" --strip-components=1 --exclude='*/.env'
      else
        run tar -xzf "$TARBALL" -C "$INSTALL_DIR" --exclude='.env' --exclude='./.env'
      fi
      ok "Archiv entpackt (.env bleibt unverändert)"
    elif [ "$IS_GIT" = 1 ]; then
      [ -z "$(git -C "$INSTALL_DIR" status --porcelain --untracked-files=no)" ] \
        || die "Lokale Änderungen in $INSTALL_DIR – bitte prüfen (git -C $INSTALL_DIR status)."
      cur="$(git -C "$INSTALL_DIR" symbolic-ref --quiet --short HEAD || echo main)"
      BRANCH="${BRANCH:-$cur}"
      run git -C "$INSTALL_DIR" fetch --quiet origin "$BRANCH"
      run git -C "$INSTALL_DIR" checkout --quiet "$BRANCH"
      run git -C "$INSTALL_DIR" merge --quiet --ff-only "origin/$BRANCH"
      NEW_REV="$(git -C "$INSTALL_DIR" rev-parse HEAD)"
      if [ "$NEW_REV" = "$PREV_REV" ]; then
        ok "Code bereits aktuell (${NEW_REV:0:12}) – Dienste werden trotzdem neu gebaut und gestartet."
      else
        ok "${PREV_REV:0:12} → ${NEW_REV:0:12}"
        git -C "$INSTALL_DIR" log --oneline --no-decorate "$PREV_REV..$NEW_REV" | head -n 15 | sed 's/^/      /' || true
      fi
      run install -m 0700 -d "$STATE_DIR"
      [ "$DRY_RUN" = 1 ] || printf '%s\n' "$PREV_REV" > "$STATE_DIR/previous"
    else
      die "Keine Git-Installation – neue Version bitte mit --tarball DATEI einspielen."
    fi
    # Hat das Update dieses Skript geändert, den Rest mit der neuen Fassung ausführen
    if [ "$DRY_RUN" = 0 ] && [ "$(sha256sum < "$SELF" 2>/dev/null || true)" != "$SELF_SUM" ]; then
      info "Das Update-Skript selbst wurde erneuert – weiter mit der neuen Fassung …"
      exec env SV_UPDATE_FORTSETZUNG="weiter:$PREV_REV" bash "$SELF" --dir "$INSTALL_DIR"
    fi
  fi

  step "Einstellungen ergänzen"
  added=0
  if [ -f "$INSTALL_DIR/.env.production.example" ] && [ -f "$ENV_FILE" ]; then
    while IFS= read -r line; do
      key="${line%%=*}"
      ! grep -q "^${key}=" "$ENV_FILE" || continue
      case "$key" in *PASSWORD*|*SECRET*|*PASSPHRASE*) continue ;; esac  # Geheimnisse nie aus der Vorlage
      # Kommentar am Zeilenende nicht übernehmen: Docker liest "KEY=   # Text" als Wert "# Text"
      if [[ "$line" =~ ^([A-Z][A-Z0-9_]*=)([^\"\'#[:space:]]([^\"\'#]*[^\"\'#[:space:]])?)?[[:space:]]+#.*$ ]]; then
        line="${BASH_REMATCH[1]}${BASH_REMATCH[2]}"
      fi
      if [ "$DRY_RUN" = 1 ]; then printf '    [dry-run] .env += %s\n' "$line"; else printf '%s\n' "$line" >> "$ENV_FILE"; fi
      added=$((added + 1))
    done < <(grep -E '^[A-Z][A-Z0-9_]*=' "$INSTALL_DIR/.env.production.example")
    [ "$DRY_RUN" = 1 ] || chmod 600 "$ENV_FILE"
  fi
  ok "$added neue Einstellung(en) mit Standardwert ergänzt"
  # Früher ergänzte Zeilen der Form "KEY=   # Text" reparieren (Docker hätte "# Text" als Wert gelesen)
  if [ -f "$ENV_FILE" ] && grep -Eq '^[A-Z][A-Z0-9_]*=[[:space:]]+#' "$ENV_FILE"; then
    if [ "$DRY_RUN" = 1 ]; then info "[dry-run] Kommentar-Werte in .env leeren"
    else sed -i -E 's/^([A-Z][A-Z0-9_]*=)[[:space:]]+#.*$/\1/' "$ENV_FILE"; chmod 600 "$ENV_FILE"; ok "Einstellungen ohne Wert repariert (Kommentar entfernt)"; fi
  fi
  # STRIVON-Konten: eigene Geheimnisse einmalig erzeugen (vorhandene Werte bleiben unverändert)
  if [ -f "$ENV_FILE" ]; then
    for key in STRIVON_DB_PASSWORD STRIVON_DATA_SECRET; do
      ! grep -Eq "^${key}=.+" "$ENV_FILE" || continue
      if [ "$DRY_RUN" = 1 ]; then info "[dry-run] $key erzeugen"; continue; fi
      val="$(openssl rand -hex 32)"
      if grep -q "^${key}=" "$ENV_FILE"; then sed -i "s/^${key}=.*\$/${key}=${val}/" "$ENV_FILE"
      else printf '%s=%s\n' "$key" "$val" >> "$ENV_FILE"; fi
      chmod 600 "$ENV_FILE"
      ok "$key für die STRIVON-Konten erzeugt"
      if [ "$key" = STRIVON_DATA_SECRET ]; then
        warn "STRIVON_DATA_SECRET wie BACKUP_PASSPHRASE außerhalb des Servers aufbewahren (Passwortmanager) –"
        warn "ohne ihn sind gespeicherte STRIVON-Daten, auch in Sicherungen, nicht lesbar. Anzeigen mit:"
        warn "  grep -E '^(SECRET_KEY|BACKUP_PASSPHRASE|STRIVON_DATA_SECRET)=' $ENV_FILE"
      fi
    done
  fi
  # STRIVON E-Mail-Code: früherer Vorlagen-Standard „aus“ einmalig auf „auto“ (an, sobald ein Postfach da ist).
  # Die Markierung sorgt dafür, dass ein späteres „malinpaulainvestieren strivon anmeldung email --aus“ bleibt.
  if [ -f "$ENV_FILE" ] && ! grep -q '^# strivon-email-auto$' "$ENV_FILE"; then
    if [ "$DRY_RUN" = 1 ]; then info "[dry-run] STRIVON_EMAIL_LOGIN: aus → auto"
    else
      if grep -q '^STRIVON_EMAIL_LOGIN=aus$' "$ENV_FILE"; then
        sed -i 's/^STRIVON_EMAIL_LOGIN=aus$/STRIVON_EMAIL_LOGIN=auto/' "$ENV_FILE"
        ok "STRIVON: Anmeldung per E-Mail-Code automatisch an, sobald ein Postfach eingetragen ist"
      fi
      [ -z "$(tail -c1 "$ENV_FILE")" ] || printf '\n' >> "$ENV_FILE"
      printf '# strivon-email-auto\n' >> "$ENV_FILE"; chmod 600 "$ENV_FILE"
    fi
  fi
  # Anzeigename: frühere Standards „malinpaulainvestieren“ / „Malin Paula Investieren“ → „malinpaulainvestieren“
  # (selbst gewählte Namen bleiben)
  if [ -f "$ENV_FILE" ] && grep -Eq '^APP_NAME="?(malinpaulainvestieren|Malin Paula Investieren)"?$' "$ENV_FILE"; then
    if [ "$DRY_RUN" = 1 ]; then info "[dry-run] APP_NAME → malinpaulainvestieren"
    else sed -i 's/^APP_NAME=.*$/APP_NAME="malinpaulainvestieren"/' "$ENV_FILE"; ok "Anzeigename: malinpaulainvestieren"; fi
  fi

  step "Images bauen"
  run "${COMPOSE[@]}" pull --quiet db redis caddy
  run "${COMPOSE[@]}" build --pull
  ok "gebaut"

  step "Datenbank migrieren"
  run "${COMPOSE[@]}" up -d db redis
  run "${COMPOSE[@]}" run --rm migrate
  ok "Schema aktuell"

  step "Dienste neu starten"
  NEUSTART_SEIT="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  run "${COMPOSE[@]}" up -d --remove-orphans
  # Caddy liest seine Einstellungen nur beim Start: geänderte Caddyfile (z. B. STRIVON) ohne Neustart übernehmen
  if run "${COMPOSE[@]}" exec -T caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1; then
    ok "Webserver-Einstellungen geladen"
  else
    warn "Webserver-Einstellungen nicht neu geladen. Letzte Meldungen von Caddy:"
    caddy_meldungen
  fi
  if [ -f "$INSTALL_DIR/infra/bin/malinpaulainvestieren" ]; then
    run chmod 755 "$INSTALL_DIR/infra/bin/malinpaulainvestieren" "$INSTALL_DIR/infra/bin/sharevane"
    run ln -sfn "$INSTALL_DIR/infra/bin/malinpaulainvestieren" /usr/local/bin/malinpaulainvestieren
  fi
  [ ! -f "$INSTALL_DIR/infra/bin/sharevane" ] || run ln -sfn "$INSTALL_DIR/infra/bin/sharevane" /usr/local/bin/sharevane
  health_check
  eingespielt_merken
  if [ "$DRY_RUN" = 0 ]; then
    ok_konten=0
    for _ in $(seq 1 20); do
      if "${COMPOSE[@]}" exec -T strivon-api python -m strivon_api.cli gesund >/dev/null 2>&1; then ok_konten=1; break; fi
      sleep 3
    done
    if [ "$ok_konten" = 1 ]; then ok "STRIVON-Konten bereit (Einrichtung: malinpaulainvestieren strivon konten)"
    else warn "STRIVON-Konten antworten nicht – Protokoll: malinpaulainvestieren logs strivon-api (die App bleibt lokal nutzbar)"; fi
  fi
  step "Kurse und Geschäftszahlen auffrischen"
  # Holt sofort alle Kurse (und Geschäftszahlen, die älter als ~1 Tag sind), statt auf die Abrufintervalle zu warten.
  # Nicht kritisch: Schlägt es fehl, holt der Abrufdienst alles in den nächsten Minuten selbst.
  if run "${COMPOSE[@]}" exec -T api python -m mi_api.cli kurse; then ok "Kurse aktuell"
  else warn "Sofortabruf nicht vollständig – Details: malinpaulainvestieren kurse --nur-pruefen"; fi
  run docker image prune -f
  autoupdate_einschalten
  printf '\n%s%sUpdate fertig.%s Bei Problemen: malinpaulainvestieren update --rollback\n' "$B" "$G" "$N"
}

main < /dev/null
