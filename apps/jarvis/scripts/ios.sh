#!/usr/bin/env bash
# Baut Jarvis auf einem Mac (GitHub, Codemagic oder eigener).
#   scripts/ios.sh pruefen      Simulator, ohne Signatur
#   scripts/ios.sh probefahrt   danach: im Simulator starten, Fragen stellen, Bilder nach $AUS
#   scripts/ios.sh testflight   signiert bauen und zu App Store Connect hochladen
#                               (braucht ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_P8 oder ASC_KEY_P8_BASE64, APPLE_TEAM_ID)
set -euo pipefail
cd "$(dirname "$0")/.."
TMP="${RUNNER_TEMP:-${TMPDIR:-/tmp}}/jarvis"
AUS="${AUS:-$TMP/bilder}"
ID="${JARVIS_BUNDLE_ID:-de.strivon.jarvis}"
mkdir -p "$TMP" "$AUS"

projekt() {
  command -v xcodegen >/dev/null || brew install --quiet xcodegen
  xcodegen generate --quiet
}

bauen() { # Protokoll, Erfolgszeile, xcodebuild-Argumente …
  local log="$1" ok="$2"; shift 2
  xcodebuild -project Jarvis.xcodeproj -scheme Jarvis -derivedDataPath "$TMP/dd" JARVIS_BUNDLE_ID="$ID" "$@" > "$log" 2>&1 || true
  grep -E "error:|/jarvis/(App|Bildschirm|Gemeinsam|Kern)/[^ ]*: warning:|$ok|BUILD FAILED|ARCHIVE FAILED" "$log" | sort -u | head -150 || true
  grep -q "$ok" "$log" || { grep -nE "[Pp]rovisioning|[Ss]igning|App Group" "$log" | head -40; exit 1; }
}

pruefen() {
  xcodebuild -version
  projekt
  bauen "$TMP/bau.log" "BUILD SUCCEEDED" -configuration Debug -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' ARCHS="$(uname -m)" CODE_SIGNING_ALLOWED=NO build
  test -d "$TMP/dd/Build/Products/Debug-iphonesimulator/Jarvis.app/PlugIns/JarvisBildschirm.appex"
}

# Hängt der Hauptfaden? Im Ruhezustand wartet er auf Nachrichten (mach_msg), sonst steht hier, womit er beschäftigt ist.
hauptfaden() ( # Name, Prozess. Reine Auskunft: darf den Lauf nie abbrechen.
  set +eo pipefail
  echo "== $1 (Prozess $2)"
  kill -0 "$2" 2>/dev/null || { echo "App läuft nicht mehr"; ls -t ~/Library/Logs/DiagnosticReports/Jarvis* 2>/dev/null | head -1 | xargs -I{} head -c 3000 {}; return; }
  ps -o %cpu=,etime= -p "$2" | sed 's/^/Rechenlast und Laufzeit: /'
  sample "$2" 1 -file "$TMP/$1.sample" > "$TMP/$1.sample.log" 2>&1 || tail -2 "$TMP/$1.sample.log"
  awk '/main-thread|Main Thread/{f=1} f{print; if (++n>=140) exit}' "$TMP/$1.sample" 2>/dev/null | sed -E 's/  \[0x[0-9a-f,x]+\]//g; s/^ +//' | cut -c1-150 |
    awk '{z[NR]=$0}END{for(i=1;i<=NR;i++)if(i<=3||/x/&&(i%6==0)||z[i]~/Jarvis|mach_msg|semaphore|xpc|psynch/)print z[i]}' | head -30
)

probefahrt() {
  local app="$TMP/dd/Build/Products/Debug-iphonesimulator/Jarvis.app" geraet
  geraet=$(xcrun simctl list devices available -j | python3 -c '
import json,sys
d=[(k,g) for k,v in json.load(sys.stdin)["devices"].items() if "iOS" in k for g in v if g["name"].startswith("iPhone")]
print(sorted(d,key=lambda x:[int(t) for t in x[0].split("iOS-")[1].split("-")])[-1][1]["udid"])')
  xcrun simctl boot "$geraet" 2>/dev/null || true
  xcrun simctl bootstatus "$geraet" -b >/dev/null
  xcrun simctl status_bar "$geraet" override --time 9:41 --batteryState charged --batteryLevel 100 || true
  printf 'BEGIN:VCARD\nVERSION:3.0\nN:;Papa ❤️;;;\nFN:Papa ❤️\nTEL;TYPE=CELL:0171 1234567\nEND:VCARD\n' > "$TMP/papa.vcf"
  xcrun simctl addmedia "$geraet" "$TMP/papa.vcf" || true
  xcrun simctl install "$geraet" "$app"
  xcrun simctl privacy "$geraet" grant contacts "$ID" || true
  bild() { # Name, Wartezeit, Startargumente …
    local name="$1" warten="$2"; shift 2
    xcrun simctl terminate "$geraet" "$ID" 2>/dev/null || true
    local pid=""; pid=$(xcrun simctl launch --stderr="$TMP/$name.log" "$geraet" "$ID" "$@" | awk '{print $NF}')
    sleep "$warten"
    hauptfaden "$name" "$pid" || true
    xcrun simctl io "$geraet" screenshot "$AUS/$name.png" >/dev/null 2>&1
    grep -h "Apples Modell" "$TMP/$name.log" | cut -c1-600 || true
    if [ -n "${BILDER_INS_PROTOKOLL:-}" ]; then # wo die Artefakte nicht erreichbar sind
      sips -Z 900 -s format jpeg -s formatOptions 55 "$AUS/$name.png" --out "$TMP/$name.jpg" >/dev/null
      echo "BILD $name $(base64 -i "$TMP/$name.jpg" | tr -d '\n')"
    fi
  }
  bild 1-einrichtung 25
  bild 2-start 12 -eingerichtet YES
  bild 3-wetter 25 -eingerichtet YES -probefrage "Wie wird das Wetter in München?"
  # Ein langer Verlauf, wie nach Tagen des Gebrauchs. Damit blieb die App einmal beim Start hängen.
  local daten; daten=$(xcrun simctl get_app_container "$geraet" "$ID" data)
  xcrun simctl terminate "$geraet" "$ID" 2>/dev/null || true
  python3 -c '
import json,sys,time,uuid
z=[{"id":str(uuid.uuid4()).upper(),"wer":["nutzer","jarvis"][i%2],"text":["Und wie ging es weiter?","Darf ich anmerken, dass dies eine längere Antwort ist, wie sie im Alltag vorkommt. "*4][i%2],"zeit":time.time()-978307200-600+i} for i in range(80)]
json.dump(z,open(sys.argv[1],"w"))' "$daten/Library/Application Support/Jarvis/verlauf.json"
  bild 4-papa 20 -eingerichtet YES -probefrage "Ruf Papa an"
  bild 5-einstellungen 12 -eingerichtet YES -probeblatt einstellungen
  # Was Jarvis zuletzt geantwortet hat, zum Nachlesen im Protokoll
  python3 -c '
import json,sys
for z in json.load(open(sys.argv[1]))[-4:]: print(z["wer"]+": "+z["text"])' "$daten/Library/Application Support/Jarvis/verlauf.json"
}

testflight() {
  local fehlt="" n
  for n in ASC_KEY_ID ASC_ISSUER_ID APPLE_TEAM_ID; do [ -n "${!n:-}" ] || fehlt="$fehlt $n"; done
  [ -n "${ASC_KEY_P8:-}${ASC_KEY_P8_BASE64:-}" ] || fehlt="$fehlt ASC_KEY_P8"
  if [ -n "$fehlt" ]; then echo "::error::Es fehlen:$fehlt (siehe docs/IOS.md, Schritt 3)"; exit 1; fi

  local key="$TMP/AuthKey_${ASC_KEY_ID}.p8" rumpf
  trap 'rm -f "$TMP"/AuthKey_*.p8' EXIT
  ( umask 077; if [ -n "${ASC_KEY_P8:-}" ]; then printf '%s\n' "$ASC_KEY_P8"; else printf '%s' "$ASC_KEY_P8_BASE64" | tr -d ' \r\n' | base64 --decode; fi > "$key" )
  if ! grep -qx -- "-----BEGIN PRIVATE KEY-----" "$key"; then
    # Beim Einfügen am iPhone gehen die Zeilenumbrüche verloren.
    rumpf=$(tr -d ' \r\n\t' < "$key" | sed -e 's/-----BEGINPRIVATEKEY-----//' -e 's/-----ENDPRIVATEKEY-----//')
    { echo "-----BEGIN PRIVATE KEY-----"; echo "$rumpf" | fold -w 64; echo "-----END PRIVATE KEY-----"; } > "$key"
  fi
  openssl pkey -in "$key" -noout 2>/dev/null || { echo "::error::ASC_KEY_P8 ist kein gültiger Schlüssel."; exit 1; }

  { python3 -m venv "$TMP/asc" && "$TMP/asc/bin/pip" install --quiet pyjwt cryptography && "$TMP/asc/bin/python" scripts/zertifikate.py "$key"; } \
    || echo "Zertifikate nicht aufgeräumt; es geht trotzdem weiter."

  local auth=(-allowProvisioningUpdates -authenticationKeyPath "$key" -authenticationKeyID "$ASC_KEY_ID" -authenticationKeyIssuerID "$ASC_ISSUER_ID")
  local version build; version="${JARVIS_VERSION:-1.0.0}"; build=$(date -u +%y%m%d%H%M)
  projekt
  bauen "$TMP/archiv.log" "ARCHIVE SUCCEEDED" -configuration Release -destination 'generic/platform=iOS' -archivePath "$TMP/Jarvis.xcarchive" "${auth[@]}" \
    DEVELOPMENT_TEAM="$APPLE_TEAM_ID" MARKETING_VERSION="$version" CURRENT_PROJECT_VERSION="$build" archive

  cat > "$TMP/export.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>method</key><string>app-store-connect</string>
<key>destination</key><string>upload</string>
<key>teamID</key><string>${APPLE_TEAM_ID}</string>
<key>signingStyle</key><string>automatic</string>
<key>uploadSymbols</key><true/>
<key>manageAppVersionAndBuildNumber</key><false/>
</dict></plist>
PLIST
  xcodebuild -exportArchive -archivePath "$TMP/Jarvis.xcarchive" -exportOptionsPlist "$TMP/export.plist" -exportPath "$TMP/export" "${auth[@]}"
  echo "Hochgeladen: Build $build. Nach der Verarbeitung (meist 10–30 min) in App Store Connect › TestFlight."
}

case "${1:-}" in
  pruefen|probefahrt|testflight) "$1" ;;
  *) sed -n 2,7p "$0"; exit 1 ;;
esac
