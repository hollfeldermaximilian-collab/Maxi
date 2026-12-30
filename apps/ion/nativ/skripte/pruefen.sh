#!/bin/zsh
# Prüft auf einem Mac von GitHub, was hier entsteht: derselbe Bau wie auf dem eigenen Mac (bauen.sh), dazu Bilder nach $AUS und verkleinert ins Protokoll.
# Das Protokoll ist öffentlich: hier steht nichts Persönliches.
emulate -R zsh
setopt no_unset pipe_fail
cd -- "${0:A:h:h}" || exit 1
integer schlecht=0
. skripte/ansage.zsh

# Schnittstellen nachsehen, die sich nur auf einem Mac nachlesen lassen: Rahmenwerk, Suchwort.
auszug() {
  local w=$(xcrun --sdk ${3:-macosx} --show-sdk-path)/System/Library/Frameworks/$1.framework/Modules/$1.swiftmodule
  print "== $1 ($2)"
  local d; for d in $w/*-apple-${4:-macos}.swiftinterface; do grep -vE '^ *(#|//)|_ *: *Swift.Sendable|^$|func hash|hashValue|static func ==' $d | grep -E -- $2 | cut -c1-260 | awk '!da[$0]++' | head -${5:-60}; break; done
}
if [[ -n ${AUSZUEGE:-} ]]; then
  auszug FoundationModels 'supportsLocale|enum (Availability|UnavailableReason)|case (device|apple|model|unavail|avail)|class LanguageModelSession|init\(model|streamResponse|struct (Snapshot|ResponseStream)|var content|GenerationError|case [a-zA-Z]+\(Foundation' macosx macos 60
  auszug AppIntents 'IntentModes|protocol (AudioPlaybackIntent|AudioRecordingIntent|ForegroundContinuableIntent|LiveActivityIntent|SystemIntent)|supportedModes|continueInForeground|openAppWhenRun' iphoneos ios 60
fi

aus=${AUS:-$PWD/bau/bilder}
mkdir -p $aus
# Verkleinert ins Protokoll, damit man die Bilder auch ohne Herunterladen ansehen kann.
bild() { # Datei, Name
  [[ -s $1 ]] || { print "Kein Bild $2"; return }
  cp $1 $aus/$2.${1:e}
  sips -Z 900 -s format jpeg -s formatOptions 55 $1 --out $aus/klein-$2.jpg > /dev/null 2>&1 && print "BILD $2 $(base64 -i $aus/klein-$2.jpg | tr -d '\n')"
}

# Mac: Prüffassung laufen lassen und dabei den ganzen Schirm fotografieren.
ION_FOTOS=$PWD/skripte/fotos.sh skripte/bauen.sh selbsttest || schlecht=1
for f in bau/selbsttest/*.png(N); do bild $f mac-${f:t:r}; done
[[ -s bau/selbsttest/stimme.wav ]] && cp bau/selbsttest/stimme.wav $aus/
# Das Wichtigste auch in die Anmerkungen des Laufs: Zahlen, Hinweise und Fehler, dazu Abrufe, Rechenzeit und Last.
for n in 1 2; do
  lauf=bau/selbsttest/lauf$n.txt
  [[ -s $lauf ]] || { ansage ion-selbsttest-$n "Kein Ergebnis."; continue }
  ansage ion-selbsttest-$n "$(grep -c '^gut ' $lauf) gut, $(grep -c '^hinw' $lauf) Hinweise, $(grep -c '^FEHL' $lauf) Fehler
$(grep -E '^(hinw|FEHL|gut   (Netz|Rechnet|Last))' $lauf | cut -c1-300)"
done

for t in ${=TEILE:-mac iphone}; do skripte/bauen.sh $t || schlecht=1; done

# iPhone: im Simulator starten, einmal frisch, einmal eingerichtet.
app=bau/xcode/Build/Products/Debug-iphonesimulator/Ion.app
typeset -a iphone
if [[ -d $app ]]; then
  geraet=$(xcrun simctl list devices available -j | python3 -c '
import json,sys,re
l=[(tuple(map(int,re.findall(r"\d+",k.split("iOS")[-1]))),("Pro" in d["name"] and "Max" not in d["name"]),d["udid"]) for k,v in json.load(sys.stdin)["devices"].items() if "iOS" in k for d in v if d["name"].startswith("iPhone")]
print(max(l)[2] if l else "")')
  if [[ -n $geraet ]]; then
    xcrun simctl bootstatus $geraet -b > /dev/null 2>&1
    xcrun simctl status_bar $geraet override --time 9:41 --batteryState charged --batteryLevel 100 --wifiBars 3 --cellularBars 4 2>/dev/null
    xcrun simctl install $geraet $app || schlecht=1
    for wie in frisch eingerichtet; do
      zusatz=(); [[ $wie == eingerichtet ]] && zusatz=(--eingerichtet)
      xcrun simctl launch --terminate-running-process $geraet app.ion.iphone $zusatz > bau/start.txt 2>&1 || { schlecht=1; print "FEHLER  iPhone-App startet nicht ($wie)"; tail -3 bau/start.txt }
      sleep 14
      pid=$(sed -nE 's/^app\.ion\.iphone: ([0-9]+)$/\1/p' bau/start.txt)
      if [[ -n $pid ]] && kill -0 $pid 2>/dev/null; then print "gut     iPhone-App läuft nach 14 s ($wie)"; iphone+=("$wie läuft"); else schlecht=1; print "FEHLER  iPhone-App ist nicht mehr da ($wie)"; iphone+=("$wie abgestürzt"); fi
      xcrun simctl io $geraet screenshot bau/iphone-$wie.png > /dev/null 2>&1
      bild bau/iphone-$wie.png iphone-$wie
    done
    for f in ~/Library/Logs/DiagnosticReports/Ion*.ips(N); do print "== Absturz"; head -c 6000 $f | grep -vE '"(crashReporterKey|deviceIdentifierForVendor|bootSessionUUID|sleepWakeUUID)"' | cut -c1-200 | head -60; done
  else print "Kein iPhone-Simulator auf diesem Mac"; fi
fi
satz="Alles gut."
(( schlecht )) && satz="Es gab Fehler, siehe Protokoll."
(( $#iphone )) || iphone=("nicht gestartet")
ansage ion-pruefung "$satz iPhone-App im Simulator: ${(j:, :)iphone}."
exit $schlecht
