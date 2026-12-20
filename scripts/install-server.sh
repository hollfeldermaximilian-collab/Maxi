#!/usr/bin/env bash
# malinpaulainvestieren – Erstinstallation auf einem frischen Server (Ubuntu 22.04/24.04 oder Debian 12), als root.
#
#   curl -fsSL https://raw.githubusercontent.com/hollfeldermaximilian-collab/maxi/main/scripts/install-server.sh | bash
#
# Das Skript ist idempotent (erneutes Ausführen ist gefahrlos; vorhandene Geheimnisse bleiben erhalten):
#   1. System aktualisieren, Docker (offizielle Quelle), Firewall (22/80/443), fail2ban, automatische
#      Sicherheitsupdates, 2 GB Swap
#   2. Code nach /opt/sharevane holen (git clone bzw. git pull; alternativ --tarball)
#   3. /opt/sharevane/.env anlegen (Geheimnisse werden erzeugt, Rechte 600)
#   4. Images bauen, Datenbank migrieren, Eigentümer-Konto anlegen, alle Dienste starten
#   5. Prüfen: Dienste gesund, Seite über http://<Server-IP>/ erreichbar, DNS/HTTPS-Stand
#
# Eingaben kommen von /dev/tty (funktioniert auch mit `curl … | bash`). Ohne Terminal: Werte per
# Umgebungsvariable bzw. Option übergeben (siehe --help). Doku: docs/INSTALLATION.md
set -Eeuo pipefail

# ── Standardwerte ───────────────────────────────────────────────────────────
REPO_URL="${SV_REPO_URL:-https://github.com/hollfeldermaximilian-collab/maxi.git}"
BRANCH="${SV_BRANCH:-main}"
INSTALL_DIR="${SV_DIR:-/opt/sharevane}"
DOMAIN="${SV_DOMAIN:-}"
DOMAIN_DEFAULT="malinpaulainvestieren.com"
ACME_EMAIL="${SV_EMAIL:-}"
OWNER_USERNAME="${SV_OWNER:-}"
OWNER_EMAIL="${SV_OWNER_EMAIL:-}"
TARBALL=""
DRY_RUN=0
SKIP_SYSTEM=0
NONINTERACTIVE=0
FORCE_OS=0
SWAP_SIZE_GB=2

usage() {
  cat <<'EOF'
malinpaulainvestieren – Server-Installation (als root)

  curl -fsSL https://raw.githubusercontent.com/hollfeldermaximilian-collab/maxi/main/scripts/install-server.sh | bash
  bash scripts/install-server.sh [Optionen]

Optionen:
  --domain NAME        Domain (Standard: malinpaulainvestieren.com; www.NAME leitet dorthin um)
  --email ADRESSE      E-Mail für Let's Encrypt (Zertifikats-Hinweise)
  --owner NAME         Benutzername des Eigentümer-Kontos (Admin)
  --owner-email ADR    E-Mail des Eigentümer-Kontos (optional)
  --repo URL           Git-Repository (Standard: öffentliches GitHub-Repo von malinpaulainvestieren)
  --branch NAME        Zweig (Standard: main)
  --tarball DATEI      Code aus einem hochgeladenen .tar.gz statt git verwenden
  --dir PFAD           Installationsordner (Standard: /opt/sharevane)
  --skip-system        Systemschritte (Pakete, Docker, Firewall, Swap) überspringen
  --non-interactive    keine Rückfragen (Werte per Option/Umgebung; Passwort: MI_OWNER_PASSWORD)
  --force-os           auch auf nicht getesteten Systemen fortfahren
  --dry-run            nur anzeigen, was passieren würde (ändert nichts)
  -h, --help           diese Hilfe

Umgebungsvariablen (Alternative zu Optionen): SV_DOMAIN, SV_EMAIL, SV_OWNER, SV_OWNER_EMAIL,
SV_REPO_URL, SV_BRANCH, SV_DIR, MI_OWNER_PASSWORD, SMTP_HOST/SMTP_PORT/SMTP_USER/SMTP_PASSWORD/SMTP_FROM
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --domain) DOMAIN="${2:?}"; shift 2 ;;
    --email) ACME_EMAIL="${2:?}"; shift 2 ;;
    --owner) OWNER_USERNAME="${2:?}"; shift 2 ;;
    --owner-email) OWNER_EMAIL="${2:?}"; shift 2 ;;
    --repo) REPO_URL="${2:?}"; shift 2 ;;
    --branch) BRANCH="${2:?}"; shift 2 ;;
    --tarball) TARBALL="${2:?}"; shift 2 ;;
    --dir) INSTALL_DIR="${2:?}"; shift 2 ;;
    --skip-system) SKIP_SYSTEM=1; shift ;;
    --non-interactive) NONINTERACTIVE=1; shift ;;
    --force-os) FORCE_OS=1; shift ;;
    --dry-run) DRY_RUN=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unbekannte Option: $1 (siehe --help)" >&2; exit 2 ;;
  esac
done

# ── Ausgabe & Hilfsfunktionen ───────────────────────────────────────────────
if [ -t 1 ]; then B=$'\033[1m'; G=$'\033[32m'; Y=$'\033[33m'; R=$'\033[31m'; N=$'\033[0m'; else B=""; G=""; Y=""; R=""; N=""; fi
STEP=0
step() { STEP=$((STEP + 1)); printf '\n%s[%d] %s%s\n' "$B" "$STEP" "$*" "$N"; }
info() { printf '    %s\n' "$*"; }
ok() { printf '    %s✓%s %s\n' "$G" "$N" "$*"; }
warn() { printf '    %s!%s %s\n' "$Y" "$N" "$*" >&2; }
die() { printf '\n%sFehler:%s %s\n' "$R" "$N" "$*" >&2; exit 1; }
# shellcheck disable=SC2154  # rc wird im Trap selbst gesetzt
trap 'rc=$?; printf "\n%sAbbruch%s in Zeile %s (Exit %s). Das Skript kann gefahrlos erneut gestartet werden.\n" "$R" "$N" "$LINENO" "$rc" >&2' ERR

# Befehl ausführen bzw. im Trockenlauf nur anzeigen
run() {
  if [ "$DRY_RUN" = 1 ]; then printf '    [dry-run] %s\n' "$*"; return 0; fi
  "$@"
}
# Shell-Befehl (mit Umleitungen/Pipes) ausführen bzw. anzeigen
run_sh() {
  if [ "$DRY_RUN" = 1 ]; then printf '    [dry-run] %s\n' "$1"; return 0; fi
  bash -c "$1"
}

# Terminal für Rückfragen (auch bei `curl | bash`, wo stdin das Skript ist)
TTY=""
if [ "$NONINTERACTIVE" = 0 ] && { exec 3<>/dev/tty; } 2>/dev/null; then
  TTY=/dev/tty
  exec 3>&-
fi

# Eingaben verwerfen, die vor der Frage aufgelaufen sind (Tippen oder Terminal-Antworten während langer Schritte)
flush_tty() {
  [ -n "$TTY" ] || return 0
  local _junk
  while IFS= read -r -s -t 0.2 -n 4096 _junk < "$TTY"; do :; done 2>/dev/null || true
}

# ask VAR "Frage" "Standard" – setzt VAR (vorbelegte Werte werden nicht erneut abgefragt)
ask() {
  local __var="$1" prompt="$2" def="${3:-}" ans=""
  if [ -n "${!__var:-}" ]; then return 0; fi
  if [ -z "$TTY" ]; then printf -v "$__var" '%s' "$def"; return 0; fi
  flush_tty
  if [ -n "$def" ]; then printf '    %s [%s]: ' "$prompt" "$def" > "$TTY"; else printf '    %s: ' "$prompt" > "$TTY"; fi
  IFS= read -r ans < "$TTY" || ans=""
  printf -v "$__var" '%s' "${ans:-$def}"
}

# ask_secret VAR "Frage" – verdeckte Eingabe
ask_secret() {
  local __var="$1" prompt="$2" ans=""
  if [ -n "${!__var:-}" ] || [ -z "$TTY" ]; then return 0; fi
  flush_tty
  printf '    %s: ' "$prompt" > "$TTY"
  IFS= read -rs ans < "$TTY" || ans=""
  printf '\n' > "$TTY"
  printf -v "$__var" '%s' "$ans"
}

# confirm "Frage" "j|n" – Rückgabe 0 = ja
confirm() {
  local prompt="$1" def="${2:-n}" ans=""
  if [ -z "$TTY" ]; then [ "$def" = "j" ]; return; fi
  flush_tty
  printf '    %s [%s]: ' "$prompt" "$([ "$def" = j ] && echo "J/n" || echo "j/N")" > "$TTY"
  IFS= read -r ans < "$TTY" || ans=""
  ans="${ans:-$def}"
  case "$ans" in j|J|ja|Ja|y|Y|yes) return 0 ;; *) return 1 ;; esac
}

valid_email() { [[ "$1" =~ ^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$ ]]; }
valid_domain() { [[ "$1" =~ ^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$ ]]; }

rand_hex() { openssl rand -hex "$1"; }
rand_b64() { openssl rand -base64 "$1" | tr -d '\n'; }
rand_urlsafe() { openssl rand -base64 "$1" | tr '+/' '-_' | tr -d '=\n'; }

# .env-Werte lesen/setzen (ohne Escape-Verarbeitung; Werte mit Sonderzeichen werden gequotet)
env_get() {
  local key="$1" file="$2"
  [ -f "$file" ] || return 0
  K="$key" awk 'BEGIN{k=ENVIRON["K"]} index($0, k"=")==1 {v=substr($0, length(k)+2); found=v} END{if (found!="") print found}' "$file" \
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
  local key="$1" val="$2" file="$3" line tmp
  line="$key=$(env_quote "$val")"
  if [ "$DRY_RUN" = 1 ]; then
    case "$key" in *PASSWORD*|*SECRET*|*PASSPHRASE*|*KEY*) printf '    [dry-run] .env: %s=***\n' "$key" ;; *) printf '    [dry-run] .env: %s\n' "$line" ;; esac
    return 0
  fi
  tmp="$(mktemp "$file.XXXXXX")"
  K="$key" L="$line" awk 'BEGIN{k=ENVIRON["K"]; l=ENVIRON["L"]; done=0}
    index($0, k"=")==1 { if (!done) { print l; done=1 }; next }
    { print }
    END { if (!done) print l }' "$file" > "$tmp"
  chmod 600 "$tmp"
  mv "$tmp" "$file"
}
# Nur setzen, wenn noch leer (Geheimnisse bleiben bei erneutem Lauf erhalten)
env_default() {
  local key="$1" val="$2" file="$3"
  [ -n "$(env_get "$key" "$file")" ] || env_set "$key" "$val" "$file"
}

server_ipv4() {
  ip -4 route get 1.1.1.1 2>/dev/null | awk '{for (i = 1; i <= NF; i++) if ($i == "src") { print $(i + 1); exit }}'
}

# Der gesamte Ablauf steckt in main(): bei `curl … | bash` liest bash so erst das ganze Skript,
# bevor etwas läuft – kein Befehl kann versehentlich den Rest des Skripts von stdin verschlucken.
main() {
# ── 0. Vorprüfung ───────────────────────────────────────────────────────────
printf '%smalinpaulainvestieren – Server-Installation%s\n' "$B" "$N"
[ "$DRY_RUN" = 1 ] && info "Trockenlauf: es wird nichts verändert."

step "Vorprüfung"
if [ "$(id -u)" != 0 ]; then
  if [ "$DRY_RUN" = 1 ]; then warn "nicht als root (im Trockenlauf erlaubt)"; else die "Bitte als root ausführen (z. B. nach 'ssh root@<Server-IP>' oder mit 'sudo -i')."; fi
fi
[ -r /etc/os-release ] || die "Betriebssystem nicht erkennbar (/etc/os-release fehlt)."
# shellcheck source=/dev/null
. /etc/os-release
OS_ID="${ID:-?}"; OS_VER="${VERSION_ID:-?}"; OS_CODENAME="${VERSION_CODENAME:-}"
case "$OS_ID:$OS_VER" in
  ubuntu:22.04|ubuntu:24.04|debian:12) ok "Betriebssystem: ${PRETTY_NAME:-$OS_ID $OS_VER}" ;;
  *)
    if [ "$FORCE_OS" = 1 ]; then warn "Nicht getestetes System (${PRETTY_NAME:-$OS_ID $OS_VER}) – fortgesetzt wegen --force-os"
    else die "Nicht unterstütztes System: ${PRETTY_NAME:-$OS_ID $OS_VER}. Unterstützt: Ubuntu 22.04/24.04, Debian 12.
       Bitte den Server mit einem dieser Systeme neu aufsetzen (Nexthosting-Kundenbereich) oder --force-os verwenden."; fi ;;
esac
case "$OS_ID" in ubuntu|debian) ;; *) [ "$FORCE_OS" = 1 ] || die "Nur Ubuntu/Debian werden unterstützt." ;; esac
ARCH="$(uname -m)"
case "$ARCH" in x86_64|aarch64) ok "Architektur: $ARCH" ;; *) die "Nicht unterstützte Architektur: $ARCH" ;; esac
MEM_MB=$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo)
if [ "$MEM_MB" -lt 1800 ]; then die "Zu wenig Arbeitsspeicher (${MEM_MB} MB). Mindestens 4 GB empfohlen."
elif [ "$MEM_MB" -lt 3500 ]; then warn "Arbeitsspeicher ${MEM_MB} MB – empfohlen sind 4 GB (Bauen der Web-App braucht viel Speicher)."
else ok "Arbeitsspeicher: ${MEM_MB} MB"; fi
DISK_GB=$(df -Pk / | awk 'NR==2 {print int($4/1024/1024)}')
if [ "$DISK_GB" -lt 10 ]; then die "Zu wenig freier Speicherplatz (${DISK_GB} GB). Mindestens 20 GB frei nötig."
elif [ "$DISK_GB" -lt 20 ]; then warn "Nur ${DISK_GB} GB frei – empfohlen sind mindestens 20 GB."
else ok "Freier Speicher: ${DISK_GB} GB"; fi

# ── 1. Angaben ──────────────────────────────────────────────────────────────
step "Angaben"
[ -n "$TTY" ] || info "Kein Terminal – es werden Standardwerte bzw. übergebene Werte verwendet."
EXISTING_ENV="$INSTALL_DIR/.env"
if [ -f "$EXISTING_ENV" ]; then
  [ -n "$DOMAIN" ] || DOMAIN="$(env_get MI_DOMAIN "$EXISTING_ENV")"
  [ -n "$ACME_EMAIL" ] || { v="$(env_get MI_TLS "$EXISTING_ENV")"; [ "$v" = internal ] || ACME_EMAIL="$v"; }
  info "Vorhandene Konfiguration gefunden ($EXISTING_ENV) – Geheimnisse bleiben erhalten."
fi
ask DOMAIN "Domain der Seite" "$DOMAIN_DEFAULT"
DOMAIN="$(printf '%s' "$DOMAIN" | tr '[:upper:]' '[:lower:]' | sed -E 's#^https?://##; s#/.*$##; s#^www\.##')"
valid_domain "$DOMAIN" || die "Ungültige Domain: $DOMAIN"
ok "Domain: $DOMAIN (www.$DOMAIN leitet dorthin um)"
while ! valid_email "$ACME_EMAIL"; do
  [ -n "$TTY" ] || die "E-Mail für Let's Encrypt fehlt (Option --email oder SV_EMAIL)."
  [ -z "$ACME_EMAIL" ] || warn "Ungültige E-Mail-Adresse: $ACME_EMAIL"
  ACME_EMAIL=""
  ask ACME_EMAIL "E-Mail für das HTTPS-Zertifikat (Let's Encrypt schickt dorthin nur Ablaufwarnungen)" ""
done
ok "Zertifikats-E-Mail: $ACME_EMAIL"

SMTP_SETUP=0
if [ -n "${SMTP_HOST:-}" ]; then SMTP_SETUP=1
elif [ -f "$EXISTING_ENV" ] && [ -n "$(env_get SMTP_HOST "$EXISTING_ENV")" ]; then info "E-Mail-Versand ist bereits eingerichtet."
elif confirm "E-Mail-Versand (für Registrierung/Passwort vergessen) jetzt einrichten? Geht auch später." n; then
  SMTP_SETUP=1
  ask SMTP_HOST "SMTP-Server (z. B. smtp.example.org)" ""
  ask SMTP_PORT "SMTP-Port" "587"
  ask SMTP_USER "SMTP-Benutzer" ""
  ask_secret SMTP_PASSWORD "SMTP-Passwort (Eingabe unsichtbar)"
  ask SMTP_FROM "Absender (z. B. malinpaulainvestieren <noreply@$DOMAIN>)" "malinpaulainvestieren <noreply@$DOMAIN>"
fi

# ── 2. System ───────────────────────────────────────────────────────────────
export DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a NEEDRESTART_SUSPEND=1
APT_OPTS=(-y -q -o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold)
if [ "$SKIP_SYSTEM" = 1 ]; then
  step "Systemschritte übersprungen (--skip-system)"
else
  step "System aktualisieren und Grundpakete installieren"
  run apt-get update -q
  run apt-get "${APT_OPTS[@]}" upgrade
  run apt-get "${APT_OPTS[@]}" install ca-certificates curl gnupg git openssl jq ufw fail2ban python3-systemd \
    unattended-upgrades iproute2 tar
  ok "Pakete aktuell"

  step "Docker installieren (offizielle Paketquelle)"
  if command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; then
    ok "Docker vorhanden: $(docker --version 2>/dev/null | head -n1)"
  else
    # Alte/inoffizielle Docker-Pakete der Distribution vertragen sich nicht mit docker-ce
    read -r -a old_pkgs <<< "$(dpkg-query -W -f='${Package} ${Status}\n' docker.io docker-doc docker-compose \
      docker-compose-v2 podman-docker containerd runc 2>/dev/null | awk '/ installed$/ {printf "%s ", $1}' || true)"
    [ "${#old_pkgs[@]}" = 0 ] || run apt-get "${APT_OPTS[@]}" remove "${old_pkgs[@]}"
    run install -m 0755 -d /etc/apt/keyrings
    run_sh "curl -fsSL https://download.docker.com/linux/$OS_ID/gpg -o /etc/apt/keyrings/docker.asc"
    run chmod a+r /etc/apt/keyrings/docker.asc
    run_sh "echo \"deb [arch=\$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/$OS_ID $OS_CODENAME stable\" > /etc/apt/sources.list.d/docker.list"
    run apt-get update -q
    run apt-get "${APT_OPTS[@]}" install docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
    ok "Docker installiert"
  fi
  if [ ! -f /etc/docker/daemon.json ]; then
    run install -m 0755 -d /etc/docker
    run_sh "cat > /etc/docker/daemon.json <<'JSON'
{
  \"log-driver\": \"json-file\",
  \"log-opts\": { \"max-size\": \"10m\", \"max-file\": \"5\" },
  \"live-restore\": true
}
JSON"
    run systemctl restart docker
    ok "Docker-Protokolle werden rotiert (10 MB × 5)"
  fi
  run systemctl enable --now docker

  step "Swap (Auslagerungsspeicher)"
  if [ -n "$(swapon --show --noheadings 2>/dev/null)" ]; then
    ok "Swap vorhanden"
  else
    if run_sh "set -e; [ -f /swapfile ] || fallocate -l ${SWAP_SIZE_GB}G /swapfile || dd if=/dev/zero of=/swapfile bs=1M count=$((SWAP_SIZE_GB * 1024)) status=none
        chmod 600 /swapfile; mkswap /swapfile >/dev/null; swapon /swapfile
        grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab"; then
      ok "${SWAP_SIZE_GB} GB Swap eingerichtet"
    else
      warn "Swap konnte nicht eingerichtet werden (bei manchen Server-Typen nicht erlaubt) – es geht auch ohne."
    fi
  fi
  run_sh "printf 'vm.swappiness=10\n' > /etc/sysctl.d/99-sharevane.conf && sysctl -q -p /etc/sysctl.d/99-sharevane.conf" \
    || warn "vm.swappiness konnte nicht gesetzt werden"

  step "Firewall, Schutz vor Passwort-Raten, automatische Sicherheitsupdates"
  SSH_PORT="$(sshd -T 2>/dev/null | awk '$1 == "port" {print $2; exit}' || true)"
  SSH_PORT="${SSH_PORT:-22}"
  run ufw default deny incoming
  run ufw default allow outgoing
  run ufw allow "$SSH_PORT/tcp" comment SSH
  run ufw allow 80/tcp comment HTTP
  run ufw allow 443/tcp comment HTTPS
  run ufw allow 443/udp comment HTTP3
  run ufw --force enable
  ok "Firewall aktiv: offen sind nur SSH ($SSH_PORT), 80 und 443"
  run_sh "cat > /etc/fail2ban/jail.d/sharevane-sshd.local <<EOF
[sshd]
enabled  = true
backend  = systemd
port     = $SSH_PORT
maxretry = 5
findtime = 10m
bantime  = 1h
EOF"
  if run systemctl enable fail2ban && run systemctl restart fail2ban; then
    ok "fail2ban schützt SSH (5 Fehlversuche → 1 h Sperre)"
  else
    warn "fail2ban startet nicht – bitte später prüfen: systemctl status fail2ban"
  fi
  run_sh "cat > /etc/apt/apt.conf.d/20auto-upgrades <<'EOF'
APT::Periodic::Update-Package-Lists \"1\";
APT::Periodic::Unattended-Upgrade \"1\";
APT::Periodic::AutocleanInterval \"7\";
EOF"
  run systemctl enable --now unattended-upgrades || warn "unattended-upgrades konnte nicht aktiviert werden"
  ok "Sicherheitsupdates werden täglich automatisch eingespielt"

  # Andere Webserver auf 80/443 (z. B. vorinstalliertes Apache/nginx) würden Caddy blockieren
  for svc in apache2 nginx lighttpd; do
    if systemctl is-active --quiet "$svc" 2>/dev/null; then
      if confirm "Der Dienst '$svc' belegt Port 80/443. Stoppen und deaktivieren?" j; then
        run systemctl disable --now "$svc"; ok "$svc gestoppt"
      else
        die "Port 80/443 ist durch $svc belegt – malinpaulainvestieren kann so nicht starten."
      fi
    fi
  done
fi
# Sonstige Programme auf 80/443 (eigene Container von malinpaulainvestieren laufen über docker-proxy und sind in Ordnung)
busy="$(ss -Hltnp 2>/dev/null | awk '$4 ~ /:(80|443)$/' | grep -v docker-proxy || true)"
[ -z "$busy" ] || warn "Port 80/443 ist belegt – malinpaulainvestieren startet evtl. nicht: $(printf '%s' "$busy" | head -n1)"
command -v docker >/dev/null 2>&1 || [ "$DRY_RUN" = 1 ] || die "Docker fehlt (ohne --skip-system installieren)."

# ── 3. Code ─────────────────────────────────────────────────────────────────
step "Code holen nach $INSTALL_DIR"
if [ -n "$TARBALL" ]; then
  [ -f "$TARBALL" ] || die "Archiv nicht gefunden: $TARBALL"
  run install -m 0755 -d "$INSTALL_DIR"
  # Oberstes Verzeichnis im Archiv entfernen, falls es genau eines gibt
  if tar -tzf "$TARBALL" | awk -F/ '{sub(/^\.\//, ""); if ($0 == "") next; t[$1] = 1; if (NF > 1) d = 1}
      END {n = 0; for (k in t) n++; exit !(n == 1 && d)}'; then
    run tar -xzf "$TARBALL" -C "$INSTALL_DIR" --strip-components=1
  else
    run tar -xzf "$TARBALL" -C "$INSTALL_DIR"
  fi
  ok "Archiv entpackt"
elif [ -d "$INSTALL_DIR/.git" ]; then
  if [ -n "$(git -C "$INSTALL_DIR" status --porcelain --untracked-files=no 2>/dev/null)" ]; then
    warn "Lokale Änderungen in $INSTALL_DIR – Code wird nicht aktualisiert."
  else
    run git -C "$INSTALL_DIR" fetch --quiet origin "$BRANCH"
    run git -C "$INSTALL_DIR" checkout --quiet "$BRANCH"
    run git -C "$INSTALL_DIR" merge --quiet --ff-only "origin/$BRANCH"
  fi
  ok "Code aktuell ($(git -C "$INSTALL_DIR" rev-parse --short HEAD 2>/dev/null || echo '?'))"
elif [ -e "$INSTALL_DIR" ] && [ -n "$(find "$INSTALL_DIR" -mindepth 1 -maxdepth 1 ! -name .env 2>/dev/null | head -n1)" ]; then
  die "$INSTALL_DIR existiert bereits und ist kein Git-Checkout. Bitte prüfen oder --dir verwenden."
else
  run install -m 0755 -d "$(dirname "$INSTALL_DIR")"
  run rm -rf "$INSTALL_DIR.tmp"
  # Bei privaten Repositories fragt git selbst über das Terminal nach Zugangsdaten.
  run env GIT_TERMINAL_PROMPT=1 git clone --quiet --branch "$BRANCH" "$REPO_URL" "$INSTALL_DIR.tmp"
  if [ "$DRY_RUN" = 0 ]; then
    if [ -d "$INSTALL_DIR" ]; then
      # nur .env darf schon da sein (erneuter Lauf nach Abbruch)
      cp -a "$INSTALL_DIR.tmp/." "$INSTALL_DIR/"; rm -rf "$INSTALL_DIR.tmp"
    else
      mv "$INSTALL_DIR.tmp" "$INSTALL_DIR"
    fi
  fi
  ok "Repository geklont: $REPO_URL ($BRANCH)"
fi
if [ "$DRY_RUN" = 0 ]; then
  [ -f "$INSTALL_DIR/infra/docker-compose.yml" ] || die "infra/docker-compose.yml fehlt in $INSTALL_DIR – falsches Repository?"
fi

# ── 4. Konfiguration ────────────────────────────────────────────────────────
step "Konfiguration ($INSTALL_DIR/.env)"
ENV_FILE="$INSTALL_DIR/.env"
if [ ! -f "$ENV_FILE" ]; then
  if [ -f "$INSTALL_DIR/.env.production.example" ]; then
    run install -m 600 "$INSTALL_DIR/.env.production.example" "$ENV_FILE"
  else
    run install -m 600 /dev/null "$ENV_FILE"
  fi
  [ "$DRY_RUN" = 0 ] || ENV_FILE=/dev/null  # Trockenlauf: Werte nur anzeigen
  info "Neue Konfiguration angelegt"
else
  run chmod 600 "$ENV_FILE"
  info "Vorhandene Konfiguration wird ergänzt"
fi
env_set MI_DOMAIN "$DOMAIN" "$ENV_FILE"
env_set PUBLIC_BASE_URL "https://$DOMAIN" "$ENV_FILE"
env_set MI_TLS "$ACME_EMAIL" "$ENV_FILE"
env_set COOKIE_SECURE true "$ENV_FILE"
env_set APP_ENV production "$ENV_FILE"
env_default MI_BIND_ADDRESS 0.0.0.0 "$ENV_FILE"
env_default REQUIRE_2FA true "$ENV_FILE"
env_default DEMO_MODE false "$ENV_FILE"
env_default POSTGRES_USER mi "$ENV_FILE"
env_default POSTGRES_DB mi "$ENV_FILE"
env_default POSTGRES_PASSWORD "$(rand_hex 24)" "$ENV_FILE"
env_default SECRET_KEY "$(rand_urlsafe 48)" "$ENV_FILE"
env_default BACKUP_PASSPHRASE "$(rand_b64 33)" "$ENV_FILE"
# STRIVON-Konten (docs/STRIVON.md): Passwort der eigenen Datenbank-Rolle und Schlüssel für die Verschlüsselung der Daten
env_default STRIVON_DB_PASSWORD "$(rand_hex 32)" "$ENV_FILE"
env_default STRIVON_DATA_SECRET "$(rand_hex 32)" "$ENV_FILE"
if [ "$SMTP_SETUP" = 1 ]; then
  env_set SMTP_HOST "${SMTP_HOST:-}" "$ENV_FILE"
  env_set SMTP_PORT "${SMTP_PORT:-587}" "$ENV_FILE"
  env_set SMTP_USER "${SMTP_USER:-}" "$ENV_FILE"
  env_set SMTP_PASSWORD "${SMTP_PASSWORD:-}" "$ENV_FILE"
  env_set SMTP_FROM "${SMTP_FROM:-}" "$ENV_FILE"
fi
run chown root:root "$ENV_FILE"
run chmod 600 "$ENV_FILE"
ok "Geheimnisse erzeugt bzw. übernommen (Datei nur für root lesbar)"

# ── 5. Bauen und starten ────────────────────────────────────────────────────
COMPOSE=(docker compose -p sharevane -f "$INSTALL_DIR/infra/docker-compose.yml" --env-file "$INSTALL_DIR/.env")

wait_healthy() {  # wait_healthy <dienst> <sekunden>
  local svc="$1" limit="$2" waited=0 cid state
  [ "$DRY_RUN" = 1 ] && { printf '    [dry-run] warten, bis %s gesund ist\n' "$svc"; return 0; }
  while [ "$waited" -lt "$limit" ]; do
    cid="$("${COMPOSE[@]}" ps -q "$svc" 2>/dev/null | head -n1 || true)"
    if [ -n "$cid" ]; then
      state="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$cid" 2>/dev/null || echo unbekannt)"
      case "$state" in healthy|running) return 0 ;; esac
    fi
    sleep 3; waited=$((waited + 3))
  done
  return 1
}

step "Images laden und bauen (dauert beim ersten Mal 5–15 Minuten)"
run "${COMPOSE[@]}" pull --quiet db redis caddy
run "${COMPOSE[@]}" build --pull
ok "Images gebaut"

step "Datenbank starten und migrieren"
run "${COMPOSE[@]}" up -d db redis
wait_healthy db 180 || die "Datenbank startet nicht. Protokoll: docker compose -p malinpaulainvestieren logs db"
run "${COMPOSE[@]}" run --rm migrate
ok "Datenbankschema aktuell"

step "Eigentümer-Konto (Admin)"
HAS_OWNER=0
if [ "$DRY_RUN" = 0 ]; then
  if "${COMPOSE[@]}" run --rm --no-deps -T api python -m mi_api.cli list-users 2>/dev/null | awk -F'\t' '$3 == "owner" {f=1} END {exit !f}'; then
    HAS_OWNER=1
  fi
fi
if [ "$HAS_OWNER" = 1 ]; then
  ok "Eigentümer-Konto existiert bereits"
else
  while :; do
    ask OWNER_USERNAME "Benutzername für dein Admin-Konto" "admin"
    [[ "$OWNER_USERNAME" =~ ^[A-Za-z0-9._-]{3,64}$ ]] || { [ -n "$TTY" ] || die "Benutzername: 3–64 Zeichen (Buchstaben, Ziffern, . _ -)."; warn "Benutzername: 3–64 Zeichen (Buchstaben, Ziffern, . _ -)."; OWNER_USERNAME=""; continue; }
    if [ -n "$TTY" ] && ! confirm "Admin-Konto mit dem Benutzernamen '$OWNER_USERNAME' anlegen?" j; then OWNER_USERNAME=""; continue; fi
    break
  done
  while :; do
    ask OWNER_EMAIL "E-Mail des Admin-Kontos (optional)" "$ACME_EMAIL"
    [ -z "$OWNER_EMAIL" ] || valid_email "$OWNER_EMAIL" && break
    [ -n "$TTY" ] || die "Ungültige E-Mail-Adresse: $OWNER_EMAIL"
    warn "Ungültige E-Mail-Adresse: $OWNER_EMAIL"; OWNER_EMAIL=""
  done
  if [ "$DRY_RUN" = 1 ]; then
    printf '    [dry-run] Eigentümer %s anlegen (Passwort verdeckt abfragen)\n' "$OWNER_USERNAME"
  else
    tries=0
    while :; do
      tries=$((tries + 1))
      pw="${MI_OWNER_PASSWORD:-}"
      if [ -z "$pw" ]; then
        [ -n "$TTY" ] || die "Kein Terminal: Passwort über MI_OWNER_PASSWORD übergeben."
        info "Passwort: mindestens 12 Zeichen, drei Zeichenarten (klein, groß, Ziffer, Sonderzeichen), ohne Benutzernamen."
        pw1=""; pw2=""
        ask_secret pw1 "Passwort für $OWNER_USERNAME (Eingabe unsichtbar)"
        ask_secret pw2 "Passwort wiederholen"
        if [ "$pw1" != "$pw2" ] || [ -z "$pw1" ]; then warn "Passwörter stimmen nicht überein."; [ "$tries" -lt 5 ] && continue; die "Zu viele Versuche."; fi
        pw="$pw1"
      fi
      owner_args=(create-owner --username "$OWNER_USERNAME")
      [ -z "$OWNER_EMAIL" ] || owner_args+=(--email "$OWNER_EMAIL")
      if MI_OWNER_PASSWORD="$pw" "${COMPOSE[@]}" run --rm --no-deps -T -e MI_OWNER_PASSWORD api python -m mi_api.cli "${owner_args[@]}"; then
        unset pw pw1 pw2
        ok "Eigentümer-Konto '$OWNER_USERNAME' angelegt"
        break
      fi
      unset pw pw1 pw2
      [ -z "${MI_OWNER_PASSWORD:-}" ] || die "Eigentümer konnte nicht angelegt werden (siehe Meldung oben)."
      [ "$tries" -lt 5 ] || die "Eigentümer konnte nicht angelegt werden."
      warn "Bitte erneut versuchen."
    done
  fi
fi

step "Alle Dienste starten"
run "${COMPOSE[@]}" up -d --remove-orphans
run chmod 755 "$INSTALL_DIR/infra/bin/malinpaulainvestieren" "$INSTALL_DIR/infra/bin/sharevane"
run ln -sfn "$INSTALL_DIR/infra/bin/malinpaulainvestieren" /usr/local/bin/malinpaulainvestieren
run ln -sfn "$INSTALL_DIR/infra/bin/sharevane" /usr/local/bin/sharevane  # früherer Name, leitet weiter
for svc in api worker web caddy; do
  if wait_healthy "$svc" 240; then ok "$svc läuft"; else warn "$svc ist noch nicht bereit – Protokoll: docker compose -p malinpaulainvestieren logs $svc"; fi
done

# ── 6. Prüfen ───────────────────────────────────────────────────────────────
step "Prüfen"
IP4="$(server_ipv4 || true)"
if [ "$DRY_RUN" = 1 ]; then
  info "[dry-run] Prüfung von http://${IP4:-<Server-IP>}/ und https://$DOMAIN/ übersprungen"
else
  if curl -fsS -m 10 -o /dev/null "http://127.0.0.1/api/v1/system/health"; then
    ok "malinpaulainvestieren antwortet (http://${IP4:-<Server-IP>}/ – nur ansehen, Anmelden nur per HTTPS)"
  else
    warn "malinpaulainvestieren antwortet lokal noch nicht. Status: docker compose -p malinpaulainvestieren ps"
  fi
  DNS_IPS="$(getent ahostsv4 "$DOMAIN" 2>/dev/null | awk '{print $1}' | sort -u | tr '\n' ' ' || true)"
  if [ -n "$IP4" ] && [[ " $DNS_IPS " == *" $IP4 "* ]]; then
    ok "DNS: $DOMAIN zeigt auf diesen Server ($IP4)"
    info "Warte auf das HTTPS-Zertifikat (bis zu 2 Minuten) …"
    https_ok=0
    for _ in $(seq 1 24); do
      if curl -fsS -m 10 -o /dev/null "https://$DOMAIN/api/v1/system/health" 2>/dev/null; then https_ok=1; break; fi
      sleep 5
    done
    if [ "$https_ok" = 1 ]; then ok "HTTPS funktioniert: https://$DOMAIN"
    else warn "HTTPS noch nicht bereit – Caddy versucht es automatisch weiter. Protokoll: docker compose -p malinpaulainvestieren logs caddy"; fi
  else
    warn "DNS: $DOMAIN zeigt noch nicht auf diesen Server (aktuell: ${DNS_IPS:-kein Eintrag}, Server: ${IP4:-?})."
    info "Bei Nexthosting im DNS der Domain eintragen: A-Record '@' → ${IP4:-<Server-IP>} und A-Record 'www' → ${IP4:-<Server-IP>}."
    info "Caddy holt das HTTPS-Zertifikat automatisch, sobald der Eintrag wirkt (meist wenige Minuten;"
    info "nach längerer Wartezeit beschleunigt 'malinpaulainvestieren restart caddy' den nächsten Versuch)."
  fi
fi

# ── Zusammenfassung ─────────────────────────────────────────────────────────
VERSION="$(git -C "$INSTALL_DIR" rev-parse --short HEAD 2>/dev/null || echo '?')"
cat <<EOF

${B}${G}Fertig.${N} malinpaulainvestieren (Version $VERSION) ist installiert in $INSTALL_DIR.

  Adresse:          https://$DOMAIN   (sobald der DNS-Eintrag auf ${IP4:-diesen Server} zeigt)
  Vorab ansehen:    http://${IP4:-<Server-IP>}/   (nur lesen – Anmelden geht nur über HTTPS)
  Konfiguration:    $INSTALL_DIR/.env   (nur für root lesbar)

${B}Als Nächstes:${N}
  1. DNS bei Nexthosting (falls noch nicht geschehen): A-Record '@' und A-Record 'www' → ${IP4:-<Server-IP>}
  2. https://$DOMAIN öffnen, mit dem Admin-Konto anmelden und die Zwei-Faktor-Anmeldung einrichten.
  3. Einstellungen › Persönliches: Impressumsangaben eintragen (Pflicht für eine öffentliche Seite).
  4. Einstellungen › Datenquellen & Schlüssel: Schlüssel des Kursanbieters eintragen.
  5. WICHTIG: SECRET_KEY, BACKUP_PASSPHRASE und STRIVON_DATA_SECRET zusätzlich außerhalb des Servers
     aufbewahren (Passwortmanager). Ohne sie sind Sicherungen nicht wiederherstellbar. Anzeigen mit:
       grep -E '^(SECRET_KEY|BACKUP_PASSPHRASE|STRIVON_DATA_SECRET)=' $INSTALL_DIR/.env

${B}Bedienung:${N}
  malinpaulainvestieren status          Zustand der Dienste
  malinpaulainvestieren logs caddy      Protokoll (z. B. HTTPS-Zertifikat), Strg+C beendet
  malinpaulainvestieren update          neue Version einspielen
  malinpaulainvestieren backup jetzt    Sicherung sofort erstellen (täglich automatisch um 02:30)
EOF
}

main < /dev/null
