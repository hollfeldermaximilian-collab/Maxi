#!/usr/bin/env bash
# Eigenes Gehirn für Jarvis: OpenJarvis (Stanford) auf Mac oder Linux, mit den Verbesserungen aus patches/.
#   ./einrichten.sh                   laden, verbessern, installieren (nach ~/jarvis-gehirn, sonst nichts)
#   ./einrichten.sh start [Modell]    starten und Adresse samt Schlüssel für die App zeigen
# Ohne Modellangabe: qwen3:8b über Ollama (kostenlos, https://ollama.com, vorher `ollama pull qwen3:8b`).
# Mit gesetztem ANTHROPIC_API_KEY geht auch: ./einrichten.sh start claude-opus-5-6
set -euo pipefail
HIER="$(cd "$(dirname "$0")" && pwd)"
ZIEL="${JARVIS_ZIEL:-$HOME/jarvis-gehirn}"
QUELLE="${JARVIS_QUELLE:-https://github.com/open-jarvis/OpenJarvis}"
STAND=0052dc0b165339688336fb8644a19cb76ae528fd   # hierauf sind die Verbesserungen geprüft
PORT="${JARVIS_PORT:-8000}"
export OPENJARVIS_HOME="$ZIEL/daten"

einrichten() {
  local p
  for p in git uv openssl; do command -v "$p" >/dev/null || { echo "Es fehlt: $p (uv: https://docs.astral.sh/uv/)"; exit 1; }; done
  mkdir -p "$ZIEL" "$OPENJARVIS_HOME"
  if [ ! -d "$ZIEL/code/.git" ]; then
    git init -q "$ZIEL/code"
    git -C "$ZIEL/code" remote add origin "$QUELLE"
  fi
  if [ ! -f "$ZIEL/code/.jarvis-verbessert" ]; then
    git -C "$ZIEL/code" fetch -q --depth 1 origin "$STAND"
    git -C "$ZIEL/code" checkout -q --detach "$STAND"
    for p in "$HIER"/patches/*.patch; do git -C "$ZIEL/code" apply "$p"; echo "Verbessert: $(basename "$p" .patch)"; done
    touch "$ZIEL/code/.jarvis-verbessert"
  fi
  [ -d "$ZIEL/python" ] || uv venv -q --python 3.13 "$ZIEL/python"
  uv pip install -q --python "$ZIEL/python/bin/python" -e "$ZIEL/code[server,inference-cloud]"
  [ -f "$OPENJARVIS_HOME/config.toml" ] || cp "$HIER/config.toml" "$OPENJARVIS_HOME/config.toml"
  [ -f "$ZIEL/schluessel" ] || ( umask 077; echo "oj_sk_$(openssl rand -hex 24)" > "$ZIEL/schluessel" )
  echo "Eingerichtet in $ZIEL. Weiter mit: $0 start"
}

start() {
  [ -f "$ZIEL/schluessel" ] || { echo "Bitte zuerst: $0"; exit 1; }
  local modell="${1:-qwen3:8b}" motor=ollama name
  case "$modell" in claude-*)
    motor=cloud
    [ -n "${ANTHROPIC_API_KEY:-}" ] || { echo "Für $modell bitte zuerst ANTHROPIC_API_KEY setzen."; exit 1; } ;;
  esac
  OPENJARVIS_API_KEY="$(cat "$ZIEL/schluessel")"; export OPENJARVIS_API_KEY
  name="$(hostname -s | tr '[:upper:]' '[:lower:]')"
  cat <<TEXT
In der App unter Einstellungen › Gehirn › Mein OpenJarvis:
  Adresse:   http://$name.local:$PORT
  Schlüssel: $OPENJARVIS_API_KEY
  Modell:    $modell
Nur im eigenen WLAN verwenden: Die Verbindung ist dort unverschlüsselt. Unterwegs per Tailscale oder https.
Beenden mit Strg+C.
TEXT
  cd "$OPENJARVIS_HOME"
  exec "$ZIEL/python/bin/jarvis" serve --host "${JARVIS_HOST:-0.0.0.0}" --port "$PORT" -e "$motor" -m "$modell"
}

case "${1:-einrichten}" in
  einrichten) einrichten ;;
  start) start "${2:-}" ;;
  *) sed -n 2,6p "$0"; exit 1 ;;
esac
