#!/usr/bin/env bash
# STRIVON (Fitness-App, apps/strivon) auf dem Server einstellen – als root, über den Kurzbefehl:
#
#   malinpaulainvestieren strivon                      Stand anzeigen (Adresse, Impressum, Sichtbarkeit, DNS)
#   malinpaulainvestieren strivon domain strivon-app.de   eigene Domain setzen (HTTPS kommt automatisch)
#   malinpaulainvestieren strivon domain --entfernen   Domain wieder entfernen (nur IP-Vorschau)
#   malinpaulainvestieren strivon impressum            Impressum eintragen (fragt Name, Anschrift, E-Mail …)
#   malinpaulainvestieren strivon sichtbar ja|nein     Suchmaschinen erlauben bzw. sperren
#
# Jede Änderung wird vorher von Caddy geprüft; startet der Webserver danach nicht, wird sie zurückgenommen.
# Die Finanzseite (MI_DOMAIN) bleibt davon unberührt. Doku: docs/STRIVON.md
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
    | sed -E "s/[[:space:]]+#.*$//; s/^'(.*)'\$/\\1/; s/^\"(.*)\"\$/\\1/"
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

# Eingabe vom Terminal (auch wenn stdin umgeleitet ist)
ask() {
  local __var="$1" prompt="$2" def="${3:-}" ans=""
  if [ -n "$def" ]; then printf '    %s [%s]: ' "$prompt" "$def" > /dev/tty; else printf '    %s: ' "$prompt" > /dev/tty; fi
  IFS= read -r ans < /dev/tty || ans=""
  printf -v "$__var" '%s' "${ans:-$def}"
}

need_root() { [ "$(id -u)" = 0 ] || die "Bitte als root ausführen."; }
need_install() {
  [ -f "$ENV_FILE" ] || die "$ENV_FILE fehlt – ist das die Server-Installation? (SHAREVANE_DIR setzen)"
  [ -d "$DIR/apps/strivon" ] || die "apps/strivon fehlt – zuerst: malinpaulainvestieren update"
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
apply_change() {
  local envs=() k
  for k in STRIVON_DOMAIN STRIVON_TLS STRIVON_ROBOTS_TAG STRIVON_ROBOTS_DISALLOW STRIVON_LEGAL_NAME STRIVON_LEGAL_ADDRESS \
           STRIVON_LEGAL_EMAIL STRIVON_LEGAL_PHONE STRIVON_LEGAL_HOST; do
    local v; v="$(env_get "$k")"
    case "$k" in STRIVON_DOMAIN) v="${v:-strivon.localhost}" ;; STRIVON_TLS) v="${v:-internal}" ;;
                 STRIVON_ROBOTS_TAG) v="${v:-noindex, nofollow}" ;; STRIVON_ROBOTS_DISALLOW) v="${v:-/}" ;; esac
    envs+=(-e "$k=$v")
  done
  info "Prüfe die neue Einstellung …"
  if ! "${COMPOSE[@]}" exec -T "${envs[@]}" caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1; then
    rollback; die "Caddy lehnt die Einstellung ab (nichts geändert). Details: malinpaulainvestieren logs caddy"
  fi
  info "Starte den Webserver mit der neuen Einstellung neu …"
  "${COMPOSE[@]}" up -d caddy >/dev/null
  for _ in $(seq 1 20); do
    if curl -fsS -m 5 -o /dev/null http://127.0.0.1/strivon/; then
      rm -f "$BACKUP"; BACKUP=""; ok "Übernommen."; return 0
    fi
    sleep 2
  done
  rollback; die "Webserver antwortet nach der Änderung nicht. Details: malinpaulainvestieren logs caddy"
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
  printf '%sSTRIVON%s (%s)\n' "$B" "$N" "$(head -n 1 "$DIR/apps/strivon/BUILD.txt" 2>/dev/null || echo "apps/strivon")"
  if curl -fsS -m 5 -o /dev/null http://127.0.0.1/strivon/; then ok "Vorschau: http://${ip:-<Server-IP>}/strivon/"
  else warn "Vorschau antwortet nicht (malinpaulainvestieren logs caddy)"; fi
  if [ -n "$d" ]; then
    info "Domain: https://$d  (Zertifikat-E-Mail: ${tls:-fehlt})"
    local resolved; resolved="$({ getent ahostsv4 "$d" 2>/dev/null || true; } | awk 'NR==1{print $1}')"
    if [ -z "$resolved" ]; then warn "DNS: $d zeigt noch nirgendwohin."; dns_hint "$d"
    elif [ -n "$ip" ] && [ "$resolved" != "$ip" ]; then warn "DNS: $d zeigt auf $resolved, der Server hat $ip."; dns_hint "$d"
    else ok "DNS: $d → $resolved"; fi
  else
    info "Domain: noch keine (setzen mit: malinpaulainvestieren strivon domain <name>)"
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
    env_set STRIVON_DOMAIN """"; env_set STRIVON_TLS ""
    apply_change
    local ip; ip="$(server_ipv4)"
    info "STRIVON ist nur noch über die Vorschau erreichbar: http://${ip:-<Server-IP>}/strivon/"; return 0
  fi
  d="${d,,}"; d="${d#https://}"; d="${d#http://}"; d="${d%%/*}"; d="${d#www.}"
  valid_domain "$d" || die "Ungültige Domain: $d"
  mi="$(env_get MI_DOMAIN)"
  if [ "$d" = "$mi" ] || [ "$d" = "www.$mi" ]; then
    die "$d ist die Adresse der Finanzseite. STRIVON braucht eine eigene Domain (oder eine Subdomain wie fitness.$mi)."
  fi
  tls="$(env_get STRIVON_TLS)"
  if [ -z "$tls" ] || [ "$tls" = internal ]; then tls="$(env_get MI_TLS)"; fi
  if ! valid_email "$tls"; then ask tls "E-Mail für das HTTPS-Zertifikat (Let's Encrypt)" ""; fi
  valid_email "$tls" || die "Ungültige E-Mail: $tls"
  begin_change
  env_set STRIVON_DOMAIN "$d"; env_set STRIVON_TLS "$tls"
  apply_change
  ok "STRIVON-Adresse: https://$d (www.$d leitet dorthin um)"
  dns_hint "$d"
}

cmd_impressum() {
  need_root; need_install
  [ -e /dev/tty ] || die "Kein Terminal für Rückfragen."
  local name street city mail phone host addr
  printf '%sImpressum für STRIVON%s – Pflichtangaben nach § 5 DDG. Leer lassen = bisheriger Wert.\n' "$B" "$N"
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
  begin_change
  env_set STRIVON_LEGAL_NAME "$name"; env_set STRIVON_LEGAL_ADDRESS "$street; $city"
  env_set STRIVON_LEGAL_EMAIL "$mail"; env_set STRIVON_LEGAL_PHONE "$phone"; env_set STRIVON_LEGAL_HOST "$host"
  apply_change
  ok "Impressum hinterlegt – sichtbar in der App unter Profil › Hilfe › Rechtliches."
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
  impressum) cmd_impressum ;;
  sichtbar) shift; cmd_sichtbar "${1:-}" ;;
  hilfe|help|-h|--help) awk 'NR > 1 && /^#/ { sub(/^# ?/, ""); print; next } NR > 1 { exit }' "$(readlink -f "${BASH_SOURCE[0]}")" ;;
  *) die "Unbekannt: $1 (malinpaulainvestieren strivon hilfe)" ;;
esac
