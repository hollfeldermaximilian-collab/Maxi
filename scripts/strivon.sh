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
# Konten (Dienst strivon-api: Anmeldung, Synchronisierung, KI, Push, Community, Health-Import):
#   malinpaulainvestieren strivon konten               Stand der Konten anzeigen
#   malinpaulainvestieren strivon anmeldung google     Google-Anmeldung einrichten (fragt Client-ID und Secret)
#   malinpaulainvestieren strivon anmeldung apple      Apple-Anmeldung einrichten (Services ID, Team ID, Key ID, .p8)
#   malinpaulainvestieren strivon anmeldung email      eigenes SMTP-Postfach für E-Mail-Code und „Passwort vergessen“
#   malinpaulainvestieren strivon anmeldung WEG --aus  diesen Anmeldeweg ausschalten
#   (Konto mit E-Mail + Passwort geht immer, ohne Einrichtung. Der E-Mail-Code ist automatisch an, sobald ein
#    Postfach da ist – auch das der Finanzseite; „anmeldung email --aus“ schaltet ihn ab.)
#   malinpaulainvestieren strivon ki                   Claude-API-Schlüssel und Grenzen eintragen (--aus = abschalten)
#   malinpaulainvestieren strivon gifs                 GIF-Suche im Chat (GIPHY-API-Schlüssel, --aus = abschalten)
#   malinpaulainvestieren strivon push an|aus|neu      tägliche Coach-Nachricht per Push (neu = neue Schlüssel)
#   malinpaulainvestieren strivon moderation a@b.de    wer Community-Beiträge entfernen darf (mehrere mit Komma)
#   malinpaulainvestieren strivon admin a@b.de         Admin-Panel freischalten (Zahlen zu Konten, Aktivität …; in der
#                                                      Web-App unter Profil › Admin). Das Konto muss es schon geben.
#   malinpaulainvestieren strivon admin --aus a@b.de   wieder entfernen · ohne Adresse: Liste zeigen
#   malinpaulainvestieren strivon testmail a@b.de      Test-E-Mail über das Postfach der Anmeldecodes
#   malinpaulainvestieren strivon verbindung strava    Apps zum Verbinden einrichten: strava, polar, whoop, oura, fitbit,
#                                                      withings (fragt Client-ID und Secret, zeigt die Rückruf-Adresse;
#                                                      --aus = abschalten). Garmin, Suunto, Coros, Wahoo: über Strava.
#   malinpaulainvestieren strivon kurzbefehl LINK      fertigen Apple-Health-Kurzbefehl (iCloud-Link) für alle hinterlegen
#                                                      (--aus = entfernen; die App zeigt dann wieder die Bauanleitung)
#
# STRIVON ist kostenlos. Testkonten melden sich mit einem Zugangscode an (ein Code = immer dasselbe Testkonto):
#   malinpaulainvestieren strivon code neu 5 [NOTIZ]   5 neue Zugangscodes – erscheinen nur jetzt, gleich notieren
#   malinpaulainvestieren strivon code liste           alle Codes: Kennung, Zustand, Konto, zuletzt, erratbar (ohne Klartext)
#   malinpaulainvestieren strivon code sperren KENNUNG Code sperren und das Testkonto abmelden
#   malinpaulainvestieren strivon code zuruecksetzen JONAS  Code wieder frei (Testkonto dazu wird gelöscht)
#
# Freunde-Chats (Einmal-Fotos): gemeldete Inhalte prüfen
#   malinpaulainvestieren strivon chat meldungen [alle]          offene (bzw. alle) Meldungen
#   malinpaulainvestieren strivon chat meldung ID loeschen|erledigt   Nachricht löschen bzw. Meldung abhaken
#   malinpaulainvestieren strivon chat meldung ID bild > bild.jpg     gemeldetes Foto ansehen (Datei danach löschen)
#
# Konten sperren (Null Toleranz – Meldungen binnen 24 Stunden prüfen: chat meldungen und Moderations-Reiter der App):
#   malinpaulainvestieren strivon konto sperren KONTO-ID|E-MAIL [GRUND]  Konto mit allen Daten löschen; Adresse,
#                                                      Google/Apple-Kennung und Testcode können sich nicht neu anmelden
#   malinpaulainvestieren strivon konto gesperrt       alle Sperren (Kennung, seit, Grund) – Adressen nur als Prüfsumme
#   malinpaulainvestieren strivon konto entsperren KENNUNG|E-MAIL  Sperre aufheben
#
# iOS-App (App Store): Push über APNs, Anmeldung in der App.
#   malinpaulainvestieren strivon ios                  einrichten: Bundle-ID, APNs-Key (Key ID, Team ID, .p8)
#   malinpaulainvestieren strivon ios stand            nur den Stand anzeigen
#   malinpaulainvestieren strivon ios --aus            APNs-Schlüssel entfernen
#   malinpaulainvestieren strivon apns test a@b.de     Test-Mitteilung an alle iPhones dieses Kontos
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
# Geheime Eingabe (ohne Anzeige); leer = bisheriger Wert bleibt
ask_geheim() {
  local __var="$1" prompt="$2" vorhanden="${3:-}" ans=""
  if [ -n "$vorhanden" ]; then printf '    %s [vorhanden, Enter = behalten]: ' "$prompt" > /dev/tty; else printf '    %s: ' "$prompt" > /dev/tty; fi
  IFS= read -rs ans < /dev/tty || ans=""
  printf '\n' > /dev/tty
  printf -v "$__var" '%s' "${ans:-$vorhanden}"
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
      rm -f "$BACKUP"; BACKUP=""; ok "Übernommen."
      # Die Konten kennen ihre erlaubten Adressen (Domain, Hauptdomain) – mit den neuen Einstellungen neu erstellen
      if [ -n "$("${COMPOSE[@]}" ps -q strivon-api 2>/dev/null || true)" ]; then
        "${COMPOSE[@]}" up -d --no-deps strivon-api >/dev/null 2>&1 || warn "Konten-Dienst nicht neu gestartet (malinpaulainvestieren logs strivon-api)"
      fi
      return 0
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
  printf '%sKonten%s (Anmeldung, Synchronisierung, KI, Push)\n' "$B" "$N"
  if [ -n "$("${COMPOSE[@]}" ps -q --status running strivon-api 2>/dev/null || true)" ]; then
    konten_bericht || warn "Keine Antwort vom Konten-Dienst (malinpaulainvestieren logs strivon-api)"
    info "Einrichten: malinpaulainvestieren strivon anmeldung google|apple|email, strivon ki, strivon push an"
  else
    warn "Konten-Dienst läuft nicht (starten mit: malinpaulainvestieren update)"
  fi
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
      ok "https://$MI zeigt wieder die Finanzseite."
      info "STRIVON im Browser (mit Anmeldung, auf Android installierbar): https://$MI/strivon/"
      info "Die iPhone-App läuft weiter: Konten unter https://$MI/konto/, Datenschutzerklärung unter https://$MI/strivon/datenschutz.html." ;;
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

# ------------------------------------------------------------------ Konten (strivon-api)
# Adressen, unter denen STRIVON mit Anmeldung läuft (nur HTTPS; die IP-Vorschau hat keine Konten).
# Die Hauptdomain gehört immer dazu: Zeigt sie die Finanzseite, erreicht die iPhone-App dort trotzdem /konto/*.
konten_adressen() {
  local d mi; d="$(env_get STRIVON_DOMAIN)"; mi="$(env_get MI_DOMAIN)"
  [ -z "$d" ] || printf '%s\n' "$d"
  [ -z "$mi" ] || printf '%s\n' "$mi"
}
konten_geheimnisse() {
  local key
  for key in STRIVON_DB_PASSWORD STRIVON_DATA_SECRET; do
    [ -z "$(env_get "$key")" ] || continue
    env_set "$key" "$(openssl rand -hex 32)"
    ok "$key erzeugt"
    if [ "$key" = STRIVON_DATA_SECRET ]; then
      warn "STRIVON_DATA_SECRET wie BACKUP_PASSPHRASE außerhalb des Servers aufbewahren (Passwortmanager) -"
      warn "ohne ihn sind gespeicherte STRIVON-Daten, auch in Sicherungen, nicht lesbar."
    fi
  done
}
konten_bericht() {
  "${COMPOSE[@]}" exec -T strivon-api python -m strivon_api.cli bericht 2>/dev/null | sed 's/^/    /'
}
# Konten-Dienst mit den aktuellen Einstellungen (neu) starten und auf die Datenbank warten
konten_neustart() {
  konten_geheimnisse
  info "Starte den Konten-Dienst mit der neuen Einstellung …"
  "${COMPOSE[@]}" up -d strivon-db-init strivon-api >/dev/null 2>&1 \
    || die "Konten-Dienst startet nicht – Protokoll: malinpaulainvestieren logs strivon-api"
  for _ in $(seq 1 30); do
    if "${COMPOSE[@]}" exec -T strivon-api python -m strivon_api.cli gesund >/dev/null 2>&1; then
      ok "Konten-Dienst läuft."; konten_bericht; return 0
    fi
    sleep 2
  done
  warn "Konten-Dienst antwortet noch nicht. Protokoll: malinpaulainvestieren logs strivon-api (Strg+C beendet)"
}
konten_vorbereiten() {
  need_root; need_install
  [ -e /dev/tty ] || die "Kein Terminal für Rückfragen."
  konten_geheimnisse
  if [ -z "$(konten_adressen)" ]; then
    warn "Noch keine HTTPS-Adresse für STRIVON: Anmelden geht nur über eine Domain (nicht über die IP-Vorschau)."
    info "Zuerst: malinpaulainvestieren strivon domain <name>  oder  malinpaulainvestieren strivon hauptdomain"
  fi
}
ja_nein() { case "$1" in j|J|ja|Ja|JA) return 0 ;; *) return 1 ;; esac; }

cmd_konten() {
  need_root; need_install
  printf '%sSTRIVON-Konten%s\n' "$B" "$N"
  if [ -z "$("${COMPOSE[@]}" ps -q --status running strivon-api 2>/dev/null || true)" ]; then
    warn "Der Konten-Dienst läuft nicht. Starten mit: malinpaulainvestieren update"
    return 0
  fi
  konten_bericht || warn "Keine Antwort vom Konten-Dienst (malinpaulainvestieren logs strivon-api)"
  local a; a="$(konten_adressen | tr '\n' ' ')"
  info "Anmeldung möglich unter: ${a:-keiner Adresse (erst Domain setzen)}"
}

anmeldung_google() {
  local adressen="$1" d id secret
  printf '%sGoogle-Anmeldung%s – in der Google Cloud Console (console.cloud.google.com):\n' "$B" "$N"
  info "1. Projekt anlegen › APIs & Dienste › OAuth-Zustimmungsbildschirm: Extern, App-Name STRIVON,"
  info "   Support-E-Mail, Link zu den Datenschutzhinweisen; Bereiche openid, email, profile; danach veröffentlichen."
  info "2. Anmeldedaten › Anmeldedaten erstellen › OAuth-Client-ID › Typ \"Webanwendung\"."
  info "3. Autorisierte Weiterleitungs-URIs (genau so eintragen):"
  while IFS= read -r d; do [ -z "$d" ] || info "     https://$d/konto/anmelden/google/zurueck"; done <<< "$adressen"
  ask id "Client-ID (endet auf .apps.googleusercontent.com)" "$(env_get STRIVON_GOOGLE_CLIENT_ID)"
  [[ "$id" =~ ^[A-Za-z0-9._-]+\.apps\.googleusercontent\.com$ ]] || die "Das sieht nicht wie eine Google-Client-ID aus."
  ask_geheim secret "Clientschlüssel (Client Secret)" "$(env_get STRIVON_GOOGLE_CLIENT_SECRET)"
  [[ "$secret" =~ ^[A-Za-z0-9_-]{10,}$ ]] || die "Clientschlüssel fehlt oder hat ein unerwartetes Format."
  env_set STRIVON_GOOGLE_CLIENT_ID "$id"; env_set STRIVON_GOOGLE_CLIENT_SECRET "$secret"
  ok "Google-Anmeldung eingetragen."
}

anmeldung_apple() {
  local adressen="$1" d cid team kid p8
  printf '%sApple-Anmeldung%s – braucht das Apple Developer Program (99 € im Jahr), developer.apple.com:\n' "$B" "$N"
  info "1. Certificates, Identifiers & Profiles › Identifiers › App ID anlegen (z. B. de.deinname.strivon)"
  info "   mit \"Sign in with Apple\"."
  info "2. Identifiers › Services IDs › neue Services ID (z. B. de.deinname.strivon.web) = die Client-ID."
  info "   Dort \"Sign in with Apple\" › Configure: Primary App ID aus 1., dann eintragen:"
  while IFS= read -r d; do [ -z "$d" ] || info "     Domain: $d   Return URL: https://$d/konto/anmelden/apple/zurueck"; done <<< "$adressen"
  info "3. Keys › neuer Key mit \"Sign in with Apple\" › .p8-Datei herunterladen (geht nur einmal), auf den"
  info "   Server kopieren (z. B. /root/AuthKey.p8) und die Key ID notieren."
  info "4. Die Team ID steht unter Membership details."
  ask cid "Services ID (Client-ID)" "$(env_get STRIVON_APPLE_CLIENT_ID)"
  [[ "$cid" =~ ^[A-Za-z0-9.-]+$ ]] || die "Ungültige Services ID."
  ask team "Team ID (10 Zeichen)" "$(env_get STRIVON_APPLE_TEAM_ID)"
  [[ "$team" =~ ^[A-Z0-9]{10}$ ]] || die "Die Team ID hat 10 Zeichen (Großbuchstaben und Ziffern)."
  ask kid "Key ID (10 Zeichen)" "$(env_get STRIVON_APPLE_KEY_ID)"
  [[ "$kid" =~ ^[A-Z0-9]{10}$ ]] || die "Die Key ID hat 10 Zeichen (Großbuchstaben und Ziffern)."
  ask p8 "Pfad zur .p8-Datei (Enter = bisherigen Schlüssel behalten)" ""
  if [ -n "$p8" ]; then
    [ -f "$p8" ] || die "Datei nicht gefunden: $p8"
    grep -q "BEGIN PRIVATE KEY" "$p8" || die "Das ist keine .p8-Schlüsseldatei von Apple."
    env_set STRIVON_APPLE_KEY_P8 "$(base64 -w0 < "$p8")"
    info "Schlüssel übernommen. Die Datei $p8 kannst du jetzt löschen (vorher sicher aufbewahren)."
  elif [ -z "$(env_get STRIVON_APPLE_KEY_P8)" ]; then
    die "Ohne .p8-Schlüssel geht die Apple-Anmeldung nicht."
  fi
  env_set STRIVON_APPLE_CLIENT_ID "$cid"; env_set STRIVON_APPLE_TEAM_ID "$team"; env_set STRIVON_APPLE_KEY_ID "$kid"
  ok "Apple-Anmeldung eingetragen."
}

anmeldung_email() {
  local eigen=ja antwort host port user pw from
  printf '%sAnmeldung per E-Mail-Code%s – STRIVON schickt einen 6-stelligen Code (10 Minuten gültig).\n' "$B" "$N"
  info "Dasselbe Postfach verschickt auch die Codes für „Passwort vergessen“ (Konto mit E-Mail + Passwort)."
  if [ -n "$(env_get SMTP_HOST)" ] && [ -n "$(env_get SMTP_FROM)" ]; then
    info "Es gibt schon ein Postfach der Finanzseite ($(env_get SMTP_FROM))."
    ask antwort "Dieses Postfach auch für STRIVON benutzen? (ja/nein)" "ja"
    ! ja_nein "$antwort" || eigen=nein
  fi
  if [ "$eigen" = ja ]; then
    info "Zugangsdaten des Postfachs (SMTP) stehen beim E-Mail-Anbieter, z. B. Nexthosting › E-Mail › Postfach."
    ask host "SMTP-Server (z. B. smtp.example.org)" "$(env_get STRIVON_SMTP_HOST)"
    valid_domain "${host,,}" || die "Ungültiger SMTP-Server: $host"
    ask port "Port (587 = STARTTLS, 465 = SSL)" "$(env_get STRIVON_SMTP_PORT)"
    [[ "$port" =~ ^[0-9]{2,5}$ ]] || die "Ungültiger Port: $port"
    ask user "Benutzername (meist die E-Mail-Adresse)" "$(env_get STRIVON_SMTP_USER)"
    ask_geheim pw "Passwort des Postfachs" "$(env_get STRIVON_SMTP_PASSWORD)"
    ask from "Absender (z. B. STRIVON <noreply@deine-domain.de>)" "$(env_get STRIVON_SMTP_FROM)"
    [[ "$from" == *@*.* ]] || die "Der Absender braucht eine E-Mail-Adresse."
    env_set STRIVON_SMTP_HOST "${host,,}"; env_set STRIVON_SMTP_PORT "$port"; env_set STRIVON_SMTP_USER "$user"
    env_set STRIVON_SMTP_PASSWORD "$pw"; env_set STRIVON_SMTP_FROM "$from"; env_set STRIVON_SMTP_STARTTLS true
  else
    env_set STRIVON_SMTP_HOST ""
  fi
  env_set STRIVON_EMAIL_LOGIN an
  ok "Anmeldung per E-Mail-Code eingetragen."
  info "Testen: malinpaulainvestieren strivon testmail deine@adresse.de"
}

cmd_anmeldung() {
  local weg="${1:-}" aus="${2:-}"
  case "$weg" in google|apple|email) ;; e-mail) weg=email ;; *) die "Anmeldeweg angeben: google, apple oder email" ;; esac
  [ -z "$aus" ] || [ "$aus" = --aus ] || die "Unbekannt: $aus (nur --aus)"
  konten_vorbereiten
  if [ "$aus" = --aus ]; then
    case "$weg" in
      google) env_set STRIVON_GOOGLE_CLIENT_ID ""; env_set STRIVON_GOOGLE_CLIENT_SECRET "" ;;
      apple) env_set STRIVON_APPLE_CLIENT_ID ""; env_set STRIVON_APPLE_TEAM_ID ""; env_set STRIVON_APPLE_KEY_ID ""
             env_set STRIVON_APPLE_KEY_P8 "" ;;
      email) env_set STRIVON_EMAIL_LOGIN aus ;;
    esac
    ok "Anmeldung über $weg ausgeschaltet (bestehende Konten bleiben erhalten)."
    konten_neustart; return 0
  fi
  tty_leeren
  "anmeldung_$weg" "$(konten_adressen)"
  konten_neustart
}

cmd_ki() {
  [ -z "${1:-}" ] || [ "$1" = --aus ] || die "Unbekannt: $1 (ohne Zusatz = einrichten, --aus = abschalten)"
  konten_vorbereiten
  if [ "${1:-}" = --aus ]; then
    env_set STRIVON_KI_SCHLUESSEL ""; ok "KI ausgeschaltet (Schlüssel entfernt)."; konten_neustart; return 0
  fi
  local modell key tag budget
  modell="$(env_get STRIVON_KI_MODELL)"; modell="${modell:-claude-opus-5-5}"
  printf '%sKI über die Claude-API%s – Coach, Essensfoto, Nährwerttabelle, KI-Ziele, Coach-Nachricht.\n' "$B" "$N"
  info "Schlüssel: console.anthropic.com › API Keys (eigenes Konto mit Zahlungsmittel). Abgerechnet wird je Nutzung;"
  info "$modell kostet 4 \$ je 1 Mio. Eingabe- und 20 \$ je 1 Mio. Ausgabe-Token (eine Coach-Antwort oder ein"
  info "Essensfoto meist ein bis wenige Cent). In der Console zusätzlich ein Ausgabenlimit setzen."
  info "Texte und Fotos gehen zur Auswertung an Anthropic (USA); STRIVON speichert sie nicht, gezählt werden nur"
  info "Anfragen und Token je Person und Tag (für die Grenzen)."
  tty_leeren
  ask_geheim key "API-Schlüssel (beginnt mit sk-ant-)" "$(env_get STRIVON_KI_SCHLUESSEL)"
  [[ "$key" =~ ^sk-ant-[A-Za-z0-9_-]{20,}$ ]] || die "Das sieht nicht wie ein Anthropic-API-Schlüssel aus."
  tag="$(env_get STRIVON_KI_TAGESLIMIT)"; budget="$(env_get STRIVON_KI_MONATSBUDGET_USD)"
  ask tag "Höchstens Anfragen je Person und Tag" "${tag:-40}"
  [[ "$tag" =~ ^[0-9]{1,4}$ ]] && [ "$tag" -ge 1 ] || die "Bitte eine Zahl ab 1."
  ask budget "Höchstens Kosten je Monat für alle zusammen (US-Dollar)" "${budget:-20}"
  [[ "$budget" =~ ^[0-9]{1,6}([.,][0-9]{1,2})?$ ]] || die "Bitte einen Betrag, z. B. 20."
  budget="${budget/,/.}"
  env_set STRIVON_KI_SCHLUESSEL "$key"; env_set STRIVON_KI_TAGESLIMIT "$tag"; env_set STRIVON_KI_MONATSBUDGET_USD "$budget"
  ok "KI eingetragen: $tag Anfragen je Person und Tag, höchstens $budget \$ im Monat (geschätzt aus den Token-Zahlen)."
  konten_neustart
}

cmd_gifs() {
  [ -z "${1:-}" ] || [ "$1" = --aus ] || die "Unbekannt: $1 (ohne Zusatz = einrichten, --aus = abschalten)"
  konten_vorbereiten
  if [ "${1:-}" = --aus ]; then
    env_set STRIVON_GIPHY_KEY ""; ok "GIF-Suche ausgeschaltet (eigene STRIVON-Sticker gehen weiter)."; konten_neustart; return 0
  fi
  local key
  printf '%sGIF-Suche im Chat über GIPHY%s (optional – die eigenen STRIVON-Sticker gehen immer).
' "$B" "$N"
  info "Schlüssel: developers.giphy.com › Create an App › API (kostenlos, eigenes Konto). Suche und GIF-Bilder laufen"
  info "über diesen Server, GIPHY sieht weder IP-Adressen noch Konten der Nutzer; Jugendschutz-Stufe „g“."
  tty_leeren
  ask_geheim key "GIPHY-API-Schlüssel" "$(env_get STRIVON_GIPHY_KEY)"
  [[ "$key" =~ ^[A-Za-z0-9]{20,64}$ ]] || die "Das sieht nicht wie ein GIPHY-API-Schlüssel aus."
  env_set STRIVON_GIPHY_KEY "$key"
  ok "GIF-Suche eingetragen."
  konten_neustart
}

cmd_push() {
  case "${1:-}" in an|aus|neu) ;; *) die "an, aus oder neu angeben, z. B.: malinpaulainvestieren strivon push an" ;; esac
  konten_vorbereiten
  case "$1" in
    an) env_set STRIVON_PUSH an; ok "Coach-Nachricht per Push eingeschaltet (Uhrzeit wählt jede Person in der App)."; konten_neustart ;;
    aus) env_set STRIVON_PUSH aus; ok "Push ausgeschaltet."; konten_neustart ;;
    neu)
      local antwort
      info "Neue Push-Schlüssel machen alle bisherigen Abos ungültig – jede Person muss Push in der App neu einschalten."
      tty_leeren; ask antwort "Wirklich neue Schlüssel erzeugen? (ja/nein)" "nein"
      ja_nein "$antwort" || { info "Nichts geändert."; return 0; }
      "${COMPOSE[@]}" exec -T strivon-api python -m strivon_api.cli vapid-neu >/dev/null || die "Konnte keine neuen Schlüssel erzeugen."
      ok "Neue Push-Schlüssel erzeugt." ;;
  esac
}

cmd_moderation() {
  need_root; need_install
  local liste="${1:-}" m jetzt
  if [ -z "$liste" ]; then
    jetzt="$(env_get STRIVON_MODERATOREN)"
    info "Moderation: ${jetzt:-niemand}"
    info "Ändern: malinpaulainvestieren strivon moderation du@example.org,andere@example.org  (--aus = niemand)"
    return 0
  fi
  [ "$liste" != --aus ] || liste=""
  liste="${liste// /}"; liste="${liste,,}"
  for m in ${liste//,/ }; do valid_email "$m" || die "Ungültige E-Mail: $m"; done
  env_set STRIVON_MODERATOREN "$liste"
  ok "Moderation: ${liste:-niemand} (gilt für Konten mit genau dieser bestätigten E-Mail-Adresse)"
  konten_neustart
}

cmd_admin() {
  need_root; need_install
  local email="${1:-}" aus="" jetzt neu m
  if [ "$email" = --aus ]; then aus=1; email="${2:-}"; fi
  jetzt="$(env_get STRIVON_ADMIN_EMAILS)"
  if [ -z "$email" ]; then
    [ -z "$aus" ] || die "Adresse angeben: malinpaulainvestieren strivon admin --aus du@example.org"
    info "Admin-Panel: ${jetzt:-niemand}"
    info "Eintragen: malinpaulainvestieren strivon admin du@example.org   (--aus du@example.org = entfernen)"
    info "Ansehen: in der Web-App mit diesem Konto anmelden › Profil › Admin (Adresse endet auf #admin)"
    return 0
  fi
  email="${email// /}"; email="${email,,}"
  valid_email "$email" || die "Ungültige E-Mail: $email"
  neu=""
  for m in ${jetzt//,/ }; do [ "$m" = "$email" ] || neu="${neu:+$neu,}$m"; done
  if [ -n "$aus" ]; then
    [ "$neu" != "$jetzt" ] || { info "$email war nicht eingetragen."; return 0; }
    env_set STRIVON_ADMIN_EMAILS "$neu"
    ok "$email entfernt. Admin-Panel: ${neu:-niemand}"
  else
    # Nur ein bestehendes Konto freischalten – sonst könnte jemand anderes die Adresse zuerst registrieren
    "${COMPOSE[@]}" exec -T strivon-api python -m strivon_api.cli admin konto "$email" 2>/dev/null | sed 's/^/    /' \
      || die "Kein STRIVON-Konto mit $email – erst in der App oder Web-App ein Konto mit genau dieser Adresse anlegen."
    neu="${neu:+$neu,}$email"
    env_set STRIVON_ADMIN_EMAILS "$neu"
    ok "Admin-Panel für $email freigeschaltet: Web-App › Profil › Admin (neu anmelden ist nicht nötig)."
  fi
  konten_neustart
}

cmd_testmail() {
  need_root; need_install
  local an="${1:-}"
  valid_email "$an" || die "E-Mail-Adresse angeben: malinpaulainvestieren strivon testmail du@example.org"
  if "${COMPOSE[@]}" exec -T strivon-api python -m strivon_api.cli testmail "$an"; then ok "Test-E-Mail an $an gesendet."
  else die "Versand fehlgeschlagen – Zugangsdaten prüfen: malinpaulainvestieren strivon anmeldung email"; fi
}

cmd_kurzbefehl() {
  local link="${1:-}" jetzt
  need_root; need_install
  if [ -z "$link" ]; then
    jetzt="$(env_get STRIVON_HEALTH_SHORTCUT_URL)"
    info "Fertiger Apple-Health-Kurzbefehl: ${jetzt:-keiner hinterlegt}"
    info "So geht's: Kurzbefehl einmal nach der Anleitung in der App bauen (STRIVON › Apple Health verbinden),"
    info "in der Kurzbefehle-App teilen › „iCloud-Link kopieren“ und hier eintragen:"
    info "  malinpaulainvestieren strivon kurzbefehl https://www.icloud.com/shortcuts/…   (--aus = entfernen)"
    info "Den Schlüssel im Kurzbefehl vorher als „Importfrage“ einrichten – dein eigener Schlüssel darf nicht mitgeteilt werden."
    return 0
  fi
  if [ "$link" = --aus ]; then
    env_set STRIVON_HEALTH_SHORTCUT_URL ""; ok "Kurzbefehl-Link entfernt."; konten_neustart; return 0
  fi
  [[ "$link" =~ ^https://(www\.)?icloud\.com/shortcuts/[0-9A-Za-z]{16,64}/?$ ]] \
    || die "Das ist kein iCloud-Kurzbefehl-Link (https://www.icloud.com/shortcuts/…)."
  env_set STRIVON_HEALTH_SHORTCUT_URL "$link"
  ok "Kurzbefehl hinterlegt – in der App lässt er sich jetzt mit einem Tipp laden."
  konten_neustart
}

# Verbundene Apps: je Anbieter einmal eine (kostenlose) Entwickler-App anlegen; jede Person verbindet dann ihr Konto.
verbindung_anleitung() {
  local app="$1" adressen="$2" d
  case "$app" in
    strava)
      printf '%sStrava%s – kostenlos unter https://www.strava.com/settings/api (mit deinem Strava-Konto):\n' "$B" "$N"
      info "1. „Create & Manage Your App“: Application Name STRIVON, Category „Training“, Website = deine Adresse."
      info "2. „Authorization Callback Domain“ (nur der Name, ohne https://):"
      while IFS= read -r d; do [ -z "$d" ] || info "     $d"; done <<< "$adressen"
      info "3. Client ID (Zahl) und Client Secret abschreiben."
      info "Hinweis: Neue Strava-Apps dürfen zuerst nur 1 Person verbinden (dich). Für mehr Personen bei Strava die"
      info "Freigabe beantragen (Formular „Developer Program“ auf derselben Seite)."
      info "Garmin, Suunto, Coros, Wahoo und Zwift laden automatisch zu Strava hoch – so kommen auch diese Daten an." ;;
    polar)
      printf '%sPolar%s – kostenlos unter https://admin.polaraccesslink.com (mit einem Polar-Flow-Konto anmelden):\n' "$B" "$N"
      info "1. „Create client“: Name STRIVON, Rechte für Trainings, Schlaf und Nightly Recharge."
      info "2. Redirect-URL genau so eintragen:" ;;
    whoop)
      printf '%sWHOOP%s – kostenlos unter https://developer-dashboard.whoop.com:\n' "$B" "$N"
      info "1. Team anlegen › „Create App“: Name STRIVON; Scopes read:profile, read:workout, read:sleep, read:recovery, offline."
      info "2. Redirect URL genau so eintragen:" ;;
    oura)
      printf '%sOura%s – kostenlos unter https://cloud.ouraring.com/oauth/applications:\n' "$B" "$N"
      info "1. „New Application“: Name STRIVON, Scopes personal, daily, heartrate, workout."
      info "2. Redirect URI genau so eintragen:" ;;
    fitbit)
      printf '%sFitbit%s – kostenlos unter https://dev.fitbit.com/apps/new (mit Fitbit- bzw. Google-Konto):\n' "$B" "$N"
      info "1. OAuth 2.0 Application Type „Server“, Default Access Type „Read Only“, Name STRIVON."
      info "2. Redirect URL genau so eintragen:" ;;
    withings)
      printf '%sWithings%s – kostenlos unter https://developer.withings.com/dashboard/:\n' "$B" "$N"
      info "1. „Create an application“ › Public API integration, Name STRIVON."
      info "2. Callback URL genau so eintragen:" ;;
  esac
  [ "$app" = strava ] || while IFS= read -r d; do [ -z "$d" ] || info "     https://$d/konto/verbindungen/$app/rueckruf"; done <<< "$adressen"
}

cmd_verbindung() {
  local app="${1:-}" aus="${2:-}" id secret gross
  case "$app" in strava|polar|whoop|oura|fitbit|withings) ;;
    garmin|suunto|coros|wahoo|zwift) die "$app hat keine offene Schnittstelle – richte Strava ein (malinpaulainvestieren strivon verbindung strava); $app lädt automatisch zu Strava hoch." ;;
    *) die "App angeben: strava, polar, whoop, oura, fitbit oder withings" ;; esac
  [ -z "$aus" ] || [ "$aus" = --aus ] || die "Unbekannt: $aus (nur --aus)"
  gross="${app^^}"
  konten_vorbereiten
  if [ "$aus" = --aus ]; then
    env_set "STRIVON_${gross}_CLIENT_ID" ""; env_set "STRIVON_${gross}_CLIENT_SECRET" ""
    ok "$app abgeschaltet (bestehende Verbindungen ruhen; importierte Daten bleiben in den Konten)."
    konten_neustart; return 0
  fi
  tty_leeren
  verbindung_anleitung "$app" "$(konten_adressen)"
  ask id "Client-ID" "$(env_get "STRIVON_${gross}_CLIENT_ID")"
  [[ "$id" =~ ^[A-Za-z0-9._-]{2,200}$ ]] || die "Die Client-ID fehlt oder hat ein unerwartetes Format."
  ask_geheim secret "Client Secret" "$(env_get "STRIVON_${gross}_CLIENT_SECRET")"
  [[ "$secret" =~ ^[A-Za-z0-9._~+/=-]{8,300}$ ]] || die "Das Client Secret fehlt oder hat ein unerwartetes Format."
  env_set "STRIVON_${gross}_CLIENT_ID" "$id"; env_set "STRIVON_${gross}_CLIENT_SECRET" "$secret"
  ok "$app eingetragen. In der App: Profil › Verbundene Apps › $app › Verbinden."
  konten_neustart
}

# ------------------------------------------------------------------ Testzugänge, Chat-Meldungen
cmd_code() {
  need_root; need_install
  case "${1:-}" in
    neu)
      [[ "${2:-}" =~ ^[0-9]{1,3}$ ]] && [ "$2" -ge 1 ] && [ "$2" -le 500 ] \
        || die "Anzahl 1 bis 500 angeben: malinpaulainvestieren strivon code neu 5 [NOTIZ]"
      printf '%sNeue Zugangscodes für Testkonten%s – nur jetzt sichtbar, gespeichert ist nur eine Prüfsumme:\n' "$B" "$N"
      "${COMPOSE[@]}" exec -T strivon-api python -m strivon_api.cli code neu "$2" "${@:3}" \
        || die "Konnte keine Codes anlegen (läuft der Konten-Dienst? malinpaulainvestieren strivon konten)"
      info "Anmelden: App › Anmelden › Mit Testcode anmelden. Ein Code meldet immer dasselbe Testkonto an." ;;
    liste) "${COMPOSE[@]}" exec -T strivon-api python -m strivon_api.cli code liste || die "Konten-Dienst antwortet nicht." ;;
    sperren)
      [ -n "${2:-}" ] || die "Kennung oder Code angeben: malinpaulainvestieren strivon code sperren STRV-AB12"
      "${COMPOSE[@]}" exec -T strivon-api python -m strivon_api.cli code sperren "$2" || die "Nicht gesperrt." ;;
    zuruecksetzen|zurücksetzen)
      [ -n "${2:-}" ] || die "Code angeben: malinpaulainvestieren strivon code zuruecksetzen JONAS"
      "${COMPOSE[@]}" exec -T strivon-api python -m strivon_api.cli code zuruecksetzen "$2" || die "Nicht zurückgesetzt." ;;
    *) die "neu, liste, sperren oder zuruecksetzen angeben (malinpaulainvestieren strivon hilfe)" ;;
  esac
}

cmd_chat() {
  need_root; need_install
  case "${1:-}" in
    meldungen)
      "${COMPOSE[@]}" exec -T strivon-api python -m strivon_api.cli chat meldungen ${2:+"$2"} || die "Konten-Dienst antwortet nicht." ;;
    meldung)
      [[ "${2:-}" =~ ^[0-9]{1,12}$ ]] || die "Nummer angeben: malinpaulainvestieren strivon chat meldung 3 loeschen|erledigt|bild"
      case "${3:-}" in
        loeschen|erledigt) "${COMPOSE[@]}" exec -T strivon-api python -m strivon_api.cli chat meldung "$2" "$3" || die "Nicht geändert." ;;
        bild)
          [ ! -t 1 ] || die "Das Bild als Datei speichern: malinpaulainvestieren strivon chat meldung $2 bild > /root/meldung-$2.jpg"
          "${COMPOSE[@]}" exec -T strivon-api python -m strivon_api.cli chat meldung "$2" bild || die "Kein Bild." ;;
        *) die "loeschen, erledigt oder bild angeben" ;;
      esac ;;
    *) die "meldungen oder meldung angeben (malinpaulainvestieren strivon hilfe)" ;;
  esac
}

cmd_konto() {
  need_root; need_install
  case "${1:-}" in
    sperren)
      [ -n "${2:-}" ] || die "Konto-ID oder E-Mail angeben: malinpaulainvestieren strivon konto sperren KONTO-ID [GRUND]"
      "${COMPOSE[@]}" exec -T strivon-api python -m strivon_api.cli konto sperren "$2" "${@:3}" || die "Nicht gesperrt." ;;
    entsperren)
      [ -n "${2:-}" ] || die "Kennung oder E-Mail angeben: malinpaulainvestieren strivon konto entsperren S1A2B3C4"
      "${COMPOSE[@]}" exec -T strivon-api python -m strivon_api.cli konto entsperren "$2" || die "Nicht geändert." ;;
    gesperrt) "${COMPOSE[@]}" exec -T strivon-api python -m strivon_api.cli konto gesperrt || die "Konten-Dienst antwortet nicht." ;;
    *) die "sperren, gesperrt oder entsperren angeben (malinpaulainvestieren strivon hilfe)" ;;
  esac
}

ios_stand() {
  "${COMPOSE[@]}" exec -T strivon-api python -m strivon_api.cli ios 2>/dev/null | sed 's/^/    /' \
    || warn "Keine Antwort vom Konten-Dienst (malinpaulainvestieren logs strivon-api)"
}

cmd_ios() {
  local bundle kid team p8 sb cur
  case "${1:-}" in
    stand|status) need_root; need_install; printf '%sSTRIVON iOS-App%s\n' "$B" "$N"; ios_stand; return 0 ;;
    --aus)
      konten_vorbereiten
      env_set STRIVON_APNS_KEY_ID ""; env_set STRIVON_APNS_KEY_P8 ""
      ok "APNs-Schlüssel entfernt (Push an die iPhone-App aus)."
      konten_neustart; return 0 ;;
    "") ;;
    *) die "Unbekannt: $1 (ohne Zusatz = einrichten, stand = anzeigen, --aus = abschalten)" ;;
  esac
  konten_vorbereiten
  printf '%sSTRIVON iOS-App%s – braucht das Apple Developer Program, developer.apple.com:\n' "$B" "$N"
  info "1. Bundle-ID = die App ID der iPhone-App (Xcode › Signing, App Store Connect). Standard: de.strivon.app"
  info "2. Certificates, Identifiers & Profiles › Keys › neuer Key mit \"Apple Push Notifications service (APNs)\""
  info "   (ein vorhandener Key mit \"Sign in with Apple\" kann APNs zusätzlich bekommen) › .p8 herunterladen"
  info "   (geht nur einmal), Key ID notieren. Den Schlüssel gleich einfügen (e) oder vorher auf den Server kopieren."
  info "3. Die Team ID steht unter Membership details."
  tty_leeren
  cur="$(env_get STRIVON_IOS_BUNDLE_ID)"; ask bundle "Bundle-ID" "${cur:-de.strivon.app}"
  [[ "$bundle" =~ ^[A-Za-z0-9][A-Za-z0-9.-]{1,154}$ ]] || die "Ungültige Bundle-ID (z. B. de.strivon.app)."
  cur="$(env_get STRIVON_APNS_TEAM_ID)"; [ -n "$cur" ] || cur="$(env_get STRIVON_APPLE_TEAM_ID)"
  ask team "Team ID (10 Zeichen)" "$cur"
  [[ "$team" =~ ^[A-Z0-9]{10}$ ]] || die "Die Team ID hat 10 Zeichen (Großbuchstaben und Ziffern)."
  ask kid "APNs Key ID (10 Zeichen, leer = Push an die App aus)" "$(env_get STRIVON_APNS_KEY_ID)"
  [ -z "$kid" ] || [[ "$kid" =~ ^[A-Z0-9]{10}$ ]] || die "Die Key ID hat 10 Zeichen (Großbuchstaben und Ziffern)."
  if [ -n "$kid" ]; then
    ask p8 "Pfad zur APNs-.p8-Datei, e = Inhalt einfügen (Enter = bisherigen Schlüssel behalten)" ""
    if [ "$p8" = e ] || [ "$p8" = E ]; then
      # Inhalt der .p8 einfügen (ohne Anzeige): .p8 im Editor öffnen, alles kopieren, hier einfügen
      local zeile inhalt="" n=0
      printf '    .p8-Inhalt einfügen (wird nicht angezeigt; Ende mit der Zeile -----END PRIVATE KEY-----):\n' > /dev/tty
      while IFS= read -rs zeile < /dev/tty; do
        inhalt+="${zeile//$'\r'/}"$'\n'; n=$((n + 1))
        case "$zeile" in *"END PRIVATE KEY"*) break ;; esac
        [ "$n" -lt 40 ] || break
      done
      printf '\n' > /dev/tty
      case "$inhalt" in *"BEGIN PRIVATE KEY"*"END PRIVATE KEY"*) ;; *) die "Das ist kein vollständiger .p8-Schlüssel (BEGIN … END PRIVATE KEY)." ;; esac
      env_set STRIVON_APNS_KEY_P8 "$(printf '%s' "$inhalt" | base64 -w0)"
      inhalt=""
      ok "Schlüssel übernommen."
    elif [ -n "$p8" ]; then
      [ -f "$p8" ] || die "Datei nicht gefunden: $p8"
      grep -q "BEGIN PRIVATE KEY" "$p8" || die "Das ist keine .p8-Schlüsseldatei von Apple."
      env_set STRIVON_APNS_KEY_P8 "$(base64 -w0 < "$p8")"
      info "Schlüssel übernommen. Die Datei $p8 kannst du jetzt löschen (vorher sicher aufbewahren)."
    elif [ -z "$(env_get STRIVON_APNS_KEY_P8)" ] && [ -z "$(env_get STRIVON_APNS_KEY_HOST_FILE)" ]; then
      die "Ohne .p8-Schlüssel geht Push an die App nicht (oder Key ID leer lassen)."
    fi
  fi
  ask sb "Alle Geräte über die APNs-Sandbox? Nur für Builds direkt aus Xcode (ja/nein)" \
    "$( [ "$(env_get STRIVON_APNS_SANDBOX)" = an ] && echo ja || echo nein)"
  env_set STRIVON_IOS_BUNDLE_ID "$bundle"; env_set STRIVON_APNS_TEAM_ID "$team"; env_set STRIVON_APNS_KEY_ID "$kid"
  if ja_nein "$sb"; then env_set STRIVON_APNS_SANDBOX an; else env_set STRIVON_APNS_SANDBOX aus; fi
  ok "iOS-App eingetragen."
  info "Mit Apple anmelden in der App nutzt dieselbe Bundle-ID (App ID mit \"Sign in with Apple\")."
  konten_neustart
  ios_stand
}

cmd_apns() {
  need_root; need_install
  [ "${1:-}" = test ] || die "So: malinpaulainvestieren strivon apns test du@example.org"
  valid_email "${2:-}" || die "E-Mail-Adresse angeben: malinpaulainvestieren strivon apns test du@example.org"
  if "${COMPOSE[@]}" exec -T strivon-api python -m strivon_api.cli apns-test "$2" 2>&1 | sed 's/^/    /'; then
    ok "Test-Mitteilung verschickt – sie sollte gleich auf dem iPhone erscheinen."
  else
    die "Nicht zugestellt – Stand: malinpaulainvestieren strivon ios stand"
  fi
}

case "${1:-status}" in
  status) cmd_status ;;
  ios) shift; cmd_ios "${1:-}" ;;
  apns) shift; cmd_apns "${1:-}" "${2:-}" ;;
  code|codes) shift; cmd_code "$@" ;;
  chat) shift; cmd_chat "$@" ;;
  konto) shift; cmd_konto "$@" ;;
  konten) cmd_konten ;;
  anmeldung) shift; cmd_anmeldung "${1:-}" "${2:-}" ;;
  ki) shift; cmd_ki "${1:-}" ;;
  gif|gifs) shift; cmd_gifs "${1:-}" ;;
  push) shift; cmd_push "${1:-}" ;;
  moderation) shift; cmd_moderation "${1:-}" ;;
  admin) shift; cmd_admin "${1:-}" "${2:-}" ;;
  testmail) shift; cmd_testmail "${1:-}" ;;
  verbindung|verbindungen) shift; cmd_verbindung "${1:-}" "${2:-}" ;;
  kurzbefehl) shift; cmd_kurzbefehl "${1:-}" ;;
  domain) shift; cmd_domain "${1:-}" ;;
  hauptdomain) shift; cmd_hauptdomain "${1:-}" ;;
  impressum) cmd_impressum ;;
  sichtbar) shift; cmd_sichtbar "${1:-}" ;;
  hilfe|help|-h|--help) awk 'NR > 1 && /^#/ { sub(/^# ?/, ""); print; next } NR > 1 { exit }' "$(readlink -f "${BASH_SOURCE[0]}")" ;;
  *) die "Unbekannt: $1 (malinpaulainvestieren strivon hilfe)" ;;
esac
