#!/usr/bin/env bash
# STRIVON (Fitness-App, apps/strivon) auf dem Server einstellen – als root, über den Kurzbefehl:
#
#   malinpaulainvestieren strivon                      Stand anzeigen (Adresse, Impressum, Sichtbarkeit, DNS)
#   malinpaulainvestieren strivon hauptdomain          STRIVON auf der Hauptdomain (MI_DOMAIN) zeigen statt der
#                                                      Finanzseite (erklärt die Folgen, fragt nach, fragt ein
#                                                      fehlendes Impressum ab; --ja = ohne Rückfrage)
#   malinpaulainvestieren strivon hauptdomain --aus    Hauptdomain zeigt wieder die Finanzseite
#   malinpaulainvestieren strivon domain strivon-app.de   zusätzlich eine eigene Domain setzen (HTTPS automatisch)
#   malinpaulainvestieren strivon domain --entfernen   Domain wieder entfernen (nur IP-Vorschau)
#   malinpaulainvestieren strivon impressum            Impressum eintragen (fragt Name, Anschrift, E-Mail …)
#   malinpaulainvestieren strivon sichtbar ja|nein     Suchmaschinen erlauben bzw. sperren
#
# Jede Änderung wird vorher von Caddy geprüft; startet der Webserver danach nicht, wird sie zurückgenommen.
# Was die Hauptdomain zeigt, ändert nur `hauptdomain`. Die Finanz-Dienste und ihre Daten bleiben immer erhalten.
# Doku: docs/STRIVON.md
set -Eeuo pipefail

DIR="${SHAREVANE_DIR:-$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/.." && pwd)}"
ENV_FILE="$DIR/.env"
COMPOSE=(docker compose -p sharevane -f "$DIR/infra/docker-compose.yml" --env-file "$ENV_FILE")

if [ -t 1 ]; then B=$'\033[1m'; G=$'\033[32m'; Y=$'\033[33m'; R=$'\033[31m'; N=$'\033[0m'; else B=""; G=""; Y=""; R=""; N=""; fi
info() { printf '    %s\n' "$*"; }
ok() { printf '    %s✓%s %s\n' "$G" "$N" "$*"; }
warn() { printf '    %s!%s %s\n' "$Y" "$N" "$*" >&2; }
die() { printf '\n%sFehler:%s %s\n' "$R" "$N" "$*" >&2; exit 1; }

valid_domain() { [[ "$1" =~ ^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$ ]]; }
valid_email() { [[ "$1" =~ ^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$ ]]; }

# .env lesen/schreiben (wie install-server.sh; Werte mit Sonderzeichen werden gequotet)
env_get() {
  local key="$1"
  [ -f "$ENV_FILE" ] || return 0
  K="$key" awk 'BEGIN{k=ENVIRON["K"]} index($0, k"=")==1 {v=substr($0, length(k)+2); found=v} END{if (found!="") print found}' "$ENV_FILE" \
    | sed -E "/^'/{s/^'([^']*)'.*\$/\\1/;b};/^\"/{s/^\"(.*)\"[[:space:]]*(#.*)?\$/\\1/;b};s/[[:space:]]+#.*\$//"
}
env_quote() {
  local v="$1"
  if [[ "$v" =~ ^[A-Za-z0-9@._:/+=,-]*$ ]]; then printf '%s' "$v"; return; fi
  if [[ "$v" != *"'"* ]]; then printf "'%s'" "$v"; return; fi
  v="${v//\\/\\\\}"; v="${v//\"/\\\"}"; v="${v//\$/\\\$}"
  printf '"%s"' "$v"
}
env_set() {
  local key="$1" val="$2" line tmp
  line="$key=$(env_quote "$val")"
  tmp="$(mktemp "$ENV_FILE.XXXXXX")"
  K="$key" L="$line" awk 'BEGIN{k=ENVIRON["K"]; l=ENVIRON["L"]; done=0}
    index($0, k"=")==1 { if (!done) { print l; done=1 }; next }
    { print }
    END { if (!done) print l }' "$ENV_FILE" > "$tmp"
  chmod 600 "$tmp"
  mv "$tmp" "$ENV_FILE"
}

server_ipv4() {
  { ip -4 route get 1.1.1.1 2>/dev/null || true; } | awk '{for (i = 1; i <= NF; i++) if ($i == "src") { print $(i + 1); exit }}'
}

# Eingaben, die getippt wurden, bevor die Frage erschien (z. B. während eines Updates), verwerfen –
# sonst beantworten sie die nächste Rückfrage.
tty_leeren() {
  python3 -c 'import termios; termios.tcflush(0, termios.TCIFLUSH)' < /dev/tty 2>/dev/null && return 0
  local _; while IFS= read -r -t 0.05 _ < /dev/tty 2>/dev/null; do :; done; return 0
}
# Eingabe vom Terminal (auch wenn stdin umgeleitet ist)
ask() {
  local __var="$1" prompt="$2" def="${3:-}" ans=""
  if [ -n "$def" ]; then printf '    %s [%s]: ' "$prompt" "$def" > /dev/tty; else printf '    %s: ' "$prompt" > /dev/tty; fi
  IFS= read -r ans < /dev/tty || ans=""
  printf -v "$__var" '%s' "${ans:-$def}"
}

# Docker liest "KEY=   # Text" als Wert "# Text" (dann startet Caddy nicht). Solche Zeilen und Kommentare hinter
# ungequoteten STRIVON-Werten entfernen – gequotete Werte bleiben unberührt.
BEREINIGT=0
env_bereinigen() {
  local muster='^(MI_SEITE|STRIVON_[A-Z_]+)=([^"'"'"'#[:space:]]([^"'"'"'#]*[^"'"'"'#[:space:]])?)?[[:space:]]+#'
  grep -Eq "$muster" "$ENV_FILE" || return 0
  sed -i -E "s/${muster}.*\$/\\1=\\2/" "$ENV_FILE"
  chmod 600 "$ENV_FILE"
  BEREINIGT=1
  ok "Kommentare aus den STRIVON-Einstellungen in $ENV_FILE entfernt"
}

# Webserver (Caddy): Zustand, letzte Fehlermeldungen, Neustart mit den aktuellen Einstellungen
caddy_status() { "${COMPOSE[@]}" ps -q --status "$1" caddy 2>/dev/null || true; }
caddy_laeuft() { [ -n "$(caddy_status running)" ]; }
seite_antwortet() { curl --noproxy "*" -fsS -m 5 -o /dev/null http://127.0.0.1/strivon/ 2>/dev/null; }
# caddy_fehler [SEIT] – nur Meldungen ab SEIT (UTC-Zeitpunkt), damit keine alten Fehler gezeigt werden
caddy_fehler() {
  local seit=(); [ -z "${1:-}" ] || seit=(--since "$1")
  { "${COMPOSE[@]}" logs --no-color "${seit[@]}" --tail 60 caddy 2>&1 || true; } | grep -iE 'error|fatal' | tail -n 3 | cut -c1-300 \
    | sed 's/^/      /' || true
}
# Ein laufender Caddy behält die Werte, mit denen er erstellt wurde: nach einer Bereinigung der .env oder wenn er
# ständig neu startet, mit den aktuellen Einstellungen neu erstellen.
caddy_heilen() {
  if [ "$BEREINIGT" = 1 ]; then info "Starte den Webserver mit den bereinigten Einstellungen neu …"
  elif [ -n "$(caddy_status restarting)" ]; then info "Der Webserver startet ständig neu – erstelle ihn mit den aktuellen Einstellungen neu …"
  else return 0; fi
  local seit; seit="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  "${COMPOSE[@]}" up -d caddy >/dev/null 2>&1 || true
  for _ in $(seq 1 15); do
    if seite_antwortet; then ok "Webserver läuft."; return 0; fi
    sleep 2
  done
  warn "Webserver antwortet weiterhin nicht. Letzte Meldungen von Caddy:"
  caddy_fehler "$seit"
  return 0
}

need_root() { [ "$(id -u)" = 0 ] || die "Bitte als root ausführen."; }
need_install() {
  [ -f "$ENV_FILE" ] || die "$ENV_FILE fehlt – ist das die Server-Installation? (SHAREVANE_DIR setzen)"
  env_bereinigen
  [ -d "$DIR/apps/strivon" ] || die "apps/strivon fehlt – zuerst: malinpaulainvestieren update"
  caddy_heilen
}

# Änderungen sicher übernehmen: Sicherung der .env → Prüfung durch Caddy → Neustart nur von Caddy → Kontrolle.
BACKUP=""
begin_change() { BACKUP="$(mktemp "$ENV_FILE.strivon-vorher.XXXXXX")"; cp -p "$ENV_FILE" "$BACKUP"; }
rollback() {
  [ -n "$BACKUP" ] && [ -f "$BACKUP" ] || return 0
  mv "$BACKUP" "$ENV_FILE"; BACKUP=""
  "${COMPOSE[@]}" up -d caddy >/dev/null 2>&1 || true
  warn "Änderung zurückgenommen – alter Stand ist wieder aktiv."
}
# apply_change [PRÜFUNG] – PRÜFUNG ist eine Funktion, die nach dem Neustart zusätzlich bestehen muss.
apply_change() {
  local check="${1:-}" envs=() k
  for k in MI_SEITE STRIVON_DOMAIN STRIVON_TLS STRIVON_ROBOTS_TAG STRIVON_ROBOTS_DISALLOW STRIVON_LEGAL_NAME STRIVON_LEGAL_ADDRESS \
           STRIVON_LEGAL_EMAIL STRIVON_LEGAL_PHONE STRIVON_LEGAL_HOST; do
    local v; v="$(env_get "$k")"
    case "$k" in MI_SEITE) v="${v:-finanz}" ;; STRIVON_DOMAIN) v="${v:-strivon.localhost}" ;; STRIVON_TLS) v="${v:-internal}" ;;
                 STRIVON_ROBOTS_TAG) v="${v:-noindex, nofollow}" ;; STRIVON_ROBOTS_DISALLOW) v="${v:-/}" ;; esac
    envs+=(-e "$k=$v")
  done
  # Prüfen geht nur in einem laufenden Caddy; läuft er nicht, prüft der Start selbst (und bei Fehler: Rücknahme).
  if caddy_laeuft; then
    info "Prüfe die neue Einstellung …"
    local meldung
    if ! meldung="$("${COMPOSE[@]}" exec -T "${envs[@]}" caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile 2>&1)"; then
      printf '%s\n' "$meldung" | grep -iE 'error' | tail -n 2 | cut -c1-300 | sed 's/^/      /' || true
      rollback; die "Caddy lehnt die Einstellung ab (nichts geändert)."
    fi
  else
    info "Webserver läuft gerade nicht – die Einstellung wird beim Start geprüft."
  fi
  info "Starte den Webserver mit der neuen Einstellung neu …"
  local seit; seit="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  "${COMPOSE[@]}" up -d caddy >/dev/null
  for _ in $(seq 1 20); do
    if seite_antwortet && { [ -z "$check" ] || "$check"; }; then
      rm -f "$BACKUP"; BACKUP=""; ok "Übernommen."; return 0
    fi
    sleep 2
  done
  warn "Webserver antwortet nach der Änderung nicht wie erwartet. Letzte Meldungen von Caddy:"
  caddy_fehler "$seit"
  rollback; die "Änderung zurückgenommen. Ganzes Protokoll: malinpaulainvestieren logs caddy (Strg+C beendet)"
}
# shellcheck disable=SC2154  # rc wird im Trap selbst gesetzt
trap 'rc=$?; [ $rc -eq 0 ] || rollback' EXIT

dns_hint() {
  local d="$1" ip; ip="$(server_ipv4)"
  printf '\n%sDNS-Einträge bei deinem Domain-Anbieter:%s\n' "$B" "$N"
  info "Typ A   Name @     Wert ${ip:-<Server-IP>}"
  info "Typ A   Name www   Wert ${ip:-<Server-IP>}"
  info "(Vorhandene A-/AAAA-Einträge für @ und www, z. B. Parkseiten, vorher löschen.)"
  info "Sobald die Einträge wirken (meist Minuten, selten bis 24 h), holt der Server das HTTPS-Zertifikat selbst."
}

cmd_status() {
  need_root; need_install
  local d tls robots name addr mail ip
  d="$(env_get STRIVON_DOMAIN)"; tls="$(env_get STRIVON_TLS)"; robots="$(env_get STRIVON_ROBOTS_TAG)"
  name="$(env_get STRIVON_LEGAL_NAME)"; addr="$(env_get STRIVON_LEGAL_ADDRESS)"; mail="$(env_get STRIVON_LEGAL_EMAIL)"
  ip="$(server_ipv4)"
  local mi seite; mi="$(env_get MI_DOMAIN)"; seite="$(env_get MI_SEITE)"
  printf '%sSTRIVON%s (%s)\n' "$B" "$N" "$(head -n 1 "$DIR/apps/strivon/BUILD.txt" 2>/dev/null || echo "apps/strivon")"
  if curl --noproxy "*" -fsS -m 5 -o /dev/null http://127.0.0.1/strivon/; then ok "Vorschau: http://${ip:-<Server-IP>}/strivon/"
  else warn "Vorschau antwortet nicht (malinpaulainvestieren logs caddy)"; fi
  if [ "$seite" = strivon ]; then ok "Hauptdomain: https://$mi zeigt STRIVON (zurück: malinpaulainvestieren strivon hauptdomain --aus)"
  else info "Hauptdomain: https://$mi zeigt die Finanzseite (STRIVON dort zeigen: malinpaulainvestieren strivon hauptdomain)"; fi
  if [ -n "$d" ]; then
    info "Domain: https://$d  (Zertifikat-E-Mail: ${tls:-fehlt})"
    local resolved; resolved="$({ getent ahostsv4 "$d" 2>/dev/null || true; } | awk 'NR==1{print $1}')"
    if [ -z "$resolved" ]; then warn "DNS: $d zeigt noch nirgendwohin."; dns_hint "$d"
    elif [ -n "$ip" ] && [ "$resolved" != "$ip" ]; then warn "DNS: $d zeigt auf $resolved, der Server hat $ip."; dns_hint "$d"
    else ok "DNS: $d → $resolved"; fi
  else
    info "Eigene Domain: keine (optional: malinpaulainvestieren strivon domain <name>)"
  fi
  if [ -n "$name" ] && [ -n "$addr" ] && [ -n "$mail" ]; then ok "Impressum: $name, $mail"
  else warn "Impressum unvollständig – vor dem öffentlichen Start: malinpaulainvestieren strivon impressum"; fi
  case "${robots:-noindex, nofollow}" in *noindex*) info "Suchmaschinen: gesperrt (freigeben: malinpaulainvestieren strivon sichtbar ja)" ;;
    *) info "Suchmaschinen: erlaubt" ;; esac
}

cmd_domain() {
  need_root; need_install
  local d="${1:-}" mi tls
  [ -n "$d" ] || die "Domain angeben, z. B.: malinpaulainvestieren strivon domain strivon-app.de"
  if [ "$d" = "--entfernen" ]; then
    begin_change
    env_set STRIVON_DOMAIN ""; env_set STRIVON_TLS ""
    apply_change
    local ip; ip="$(server_ipv4)"
    info "STRIVON ist nur noch über die Vorschau erreichbar: http://${ip:-<Server-IP>}/strivon/"; return 0
  fi
  d="${d,,}"; d="${d#https://}"; d="${d#http://}"; d="${d%%/*}"; d="${d#www.}"
  valid_domain "$d" || die "Ungültige Domain: $d"
  mi="$(env_get MI_DOMAIN)"
  if [ "$d" = "$mi" ] || [ "$d" = "www.$mi" ]; then
    die "$d ist die Hauptdomain. Für STRIVON darauf: malinpaulainvestieren strivon hauptdomain"
  fi
  tls="$(env_get STRIVON_TLS)"
  if [ -z "$tls" ] || [ "$tls" = internal ]; then tls="$(env_get MI_TLS)"; fi
  if ! valid_email "$tls"; then tty_leeren; ask tls "E-Mail für das HTTPS-Zertifikat (Let's Encrypt)" ""; fi
  valid_email "$tls" || die "Ungültige E-Mail: $tls"
  begin_change
  env_set STRIVON_DOMAIN "$d"; env_set STRIVON_TLS "$tls"
  apply_change
  ok "STRIVON-Adresse: https://$d (www.$d leitet dorthin um)"
  dns_hint "$d"
}

# Impressum abfragen (setzt L_NAME, L_ADDR, L_MAIL, L_PHONE, L_HOST) bzw. speichern
impressum_fragen() {
  [ -e /dev/tty ] || die "Kein Terminal für Rückfragen."
  local name street city mail phone host addr
  printf '%sImpressum für STRIVON%s – Pflichtangaben nach § 5 DDG. Leer lassen = bisheriger Wert.\n' "$B" "$N"
  tty_leeren
  name="$(env_get STRIVON_LEGAL_NAME)"; addr="$(env_get STRIVON_LEGAL_ADDRESS)"
  street="${addr%%;*}"; city=""; [[ "$addr" == *";"* ]] && city="$(printf '%s' "${addr#*;}" | sed 's/^ *//')"
  mail="$(env_get STRIVON_LEGAL_EMAIL)"; phone="$(env_get STRIVON_LEGAL_PHONE)"; host="$(env_get STRIVON_LEGAL_HOST)"
  ask name "Vor- und Nachname (bzw. Firma)" "$name"
  ask street "Straße und Hausnummer" "$street"
  ask city "PLZ und Ort" "$city"
  ask mail "E-Mail-Adresse" "$mail"
  ask phone "Telefon (optional)" "$phone"
  ask host "Hosting-Anbieter für die Datenschutzhinweise (optional)" "$host"
  [ -n "$name" ] && [ -n "$street" ] && [ -n "$city" ] || die "Name und vollständige Anschrift sind Pflicht."
  valid_email "$mail" || die "Ungültige E-Mail: $mail"
  L_NAME="$name"; L_ADDR="$street; $city"; L_MAIL="$mail"; L_PHONE="$phone"; L_HOST="$host"
}
impressum_speichern() {
  env_set STRIVON_LEGAL_NAME "$L_NAME"; env_set STRIVON_LEGAL_ADDRESS "$L_ADDR"
  env_set STRIVON_LEGAL_EMAIL "$L_MAIL"; env_set STRIVON_LEGAL_PHONE "$L_PHONE"; env_set STRIVON_LEGAL_HOST "$L_HOST"
}
impressum_komplett() { [ -n "$(env_get STRIVON_LEGAL_NAME)" ] && [ -n "$(env_get STRIVON_LEGAL_ADDRESS)" ] && [ -n "$(env_get STRIVON_LEGAL_EMAIL)" ]; }

cmd_impressum() {
  need_root; need_install
  impressum_fragen
  begin_change; impressum_speichern; apply_change
  ok "Impressum hinterlegt – sichtbar in der App unter Profil › Hilfe › Rechtliches."
}

# Prüfungen nach dem Umschalten: antwortet die Hauptdomain mit STRIVON bzw. mit der Finanzseite?
MI=""
haupt_zeigt_strivon() {
  local body; body="$(curl --noproxy "*" -fsSk -m 10 --resolve "$MI:443:127.0.0.1" "https://$MI/manifest.webmanifest" 2>/dev/null || true)"
  [[ "$body" == *'"name": "STRIVON"'* ]]
}
haupt_zeigt_finanz() {
  local code; code="$(curl --noproxy "*" -sk -m 10 --resolve "$MI:443:127.0.0.1" -o /dev/null -w '%{http_code}' "https://$MI/" 2>/dev/null || true)"
  [ -n "$code" ] && [ "$code" != 000 ] && ! haupt_zeigt_strivon
}

cmd_hauptdomain() {
  need_root; need_install
  MI="$(env_get MI_DOMAIN)"; [ -n "$MI" ] || die "MI_DOMAIN fehlt in $ENV_FILE."
  case "${1:-}" in
    --aus)
      begin_change; env_set MI_SEITE finanz; apply_change haupt_zeigt_finanz
      local ip; ip="$(server_ipv4)"
      ok "https://$MI zeigt wieder die Finanzseite. STRIVON bleibt unter http://${ip:-<Server-IP>}/strivon/ erreichbar." ;;
    ""|--ja)
      if [ "$(env_get MI_SEITE)" = strivon ]; then ok "https://$MI zeigt bereits STRIVON."; return 0; fi
      printf '\n%sVor dem Umschalten:%s\n' "$B" "$N"
      info "- Die Finanzseite ist danach praktisch nicht mehr nutzbar: Anmelden (Börsenpass, Inhaber, Gäste) geht"
      info "  nur über https://$MI. Über die Server-IP ist sie nur noch ohne Anmeldung erreichbar."
      info "- Links in Alarm-, Bestätigungs- und Passwort-Mails sowie Push-Nachrichten führen zur STRIVON-Startseite."
      info "- Die Finanz-Dienste laufen weiter (Kursabrufe, Nachrichten, Alarme, Sicherungen) und belasten den Server."
      info "- Zurück jederzeit: malinpaulainvestieren strivon hauptdomain --aus"
      if [ "${1:-}" != --ja ]; then
        { : > /dev/tty; } 2>/dev/null || die "Ohne Terminal bitte bestätigen mit: malinpaulainvestieren strivon hauptdomain --ja"
        local antwort; tty_leeren; ask antwort "Jetzt umschalten? (ja/nein)" "nein"
        case "$antwort" in j|J|ja|Ja|JA) ;; nein|n|N|Nein|NEIN) info "Nichts geändert."; return 0 ;;
          *) info "Nichts geändert (Antwort war nicht: ja)."; return 0 ;; esac
      fi
      if ! impressum_komplett; then
        info "Vor dem Umschalten braucht STRIVON ein Impressum (Pflicht für eine öffentliche Webseite)."
        impressum_fragen
        begin_change; impressum_speichern; apply_change   # Impressum zuerst sichern (bleibt auch bei Rücknahme)
      fi
      begin_change
      env_set MI_SEITE strivon
      apply_change haupt_zeigt_strivon
      ok "https://$MI zeigt jetzt STRIVON (www.$MI leitet dorthin um)."
      info "Die Finanz-Dienste laufen im Hintergrund weiter, ihre Daten bleiben erhalten (Anmelden dort geht nicht mehr)."
      info "Zurück zur Finanzseite: malinpaulainvestieren strivon hauptdomain --aus" ;;
    *) die "Unbekannt: $1 (ohne Zusatz = STRIVON zeigen, --ja = ohne Rückfrage, --aus = Finanzseite)" ;;
  esac
}

cmd_sichtbar() {
  need_root; need_install
  case "${1:-}" in
    ja)
      local name; name="$(env_get STRIVON_LEGAL_NAME)"
      [ -n "$name" ] || die "Erst das Impressum eintragen: malinpaulainvestieren strivon impressum"
      begin_change; env_set STRIVON_ROBOTS_TAG "all"; env_set STRIVON_ROBOTS_DISALLOW "/legal.json"; apply_change
      ok "Suchmaschinen dürfen STRIVON aufnehmen." ;;
    nein)
      begin_change; env_set STRIVON_ROBOTS_TAG "noindex, nofollow"; env_set STRIVON_ROBOTS_DISALLOW "/"; apply_change
      ok "Suchmaschinen gesperrt." ;;
    *) die "ja oder nein angeben, z. B.: malinpaulainvestieren strivon sichtbar ja" ;;
  esac
}

case "${1:-status}" in
  status) cmd_status ;;
  domain) shift; cmd_domain "${1:-}" ;;
  hauptdomain) shift; cmd_hauptdomain "${1:-}" ;;
  impressum) cmd_impressum ;;
  sichtbar) shift; cmd_sichtbar "${1:-}" ;;
  hilfe|help|-h|--help) awk 'NR > 1 && /^#/ { sub(/^# ?/, ""); print; next } NR > 1 { exit }' "$(readlink -f "${BASH_SOURCE[0]}")" ;;
  *) die "Unbekannt: $1 (malinpaulainvestieren strivon hilfe)" ;;
esac
