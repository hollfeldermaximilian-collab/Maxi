#!/usr/bin/env bash
# Trägt die Server-Adresse in die App ein (nach `npx cap sync ios`).
# Aufruf: bash scripts/native-config.sh https://malinpaulainvestieren.com [sandbox]
#   sandbox = nur für Entwickler-Builds aus Xcode (Push über Apples Test-Server); TestFlight/App Store: weglassen.
# Schreibt ios/App/App/public/js/native-config.js – die Web-Version liefert dieselbe Datei mit leerer Adresse.
set -euo pipefail
cd "$(dirname "$0")/.."
url="${1:-}"
sandbox=false
[ "${2:-}" = "sandbox" ] && sandbox=true
url="${url%/}"
if ! [[ "$url" =~ ^https://[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:[0-9]{1,5})?$ ]]; then
  echo "Server-Adresse ungültig: '$url' (erwartet z. B. https://malinpaulainvestieren.com, nur https, ohne Pfad)" >&2
  exit 1
fi
target="ios/App/App/public/js/native-config.js"
if [ ! -d "$(dirname "$target")" ]; then
  echo "Zuerst 'npx cap sync ios' ausführen (Ordner $(dirname "$target") fehlt)." >&2
  exit 1
fi
printf "// Erzeugt von apps/strivon-ios/scripts/native-config.sh – nicht von Hand ändern.\nexport const NATIVE_SERVER = '%s';\nexport const NATIVE_APNS_SANDBOX = %s;\n" "$url" "$sandbox" > "$target"
echo "Server für die App: $url"
