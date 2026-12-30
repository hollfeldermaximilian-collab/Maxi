#!/bin/zsh
# Prüft auf einem Mac von GitHub, was hier entsteht: derselbe Bau wie auf dem eigenen Mac (bauen.sh), dazu Bilder nach $AUS und verkleinert ins Protokoll.
# Das Protokoll ist öffentlich: hier steht nichts Persönliches.
emulate -R zsh
setopt no_unset pipe_fail
cd -- "${0:A:h:h}" || exit 1
integer schlecht=0
. skripte/ansage.zsh

aus=${AUS:-$PWD/bau/bilder}
mkdir -p $aus
# Verkleinert ins Protokoll, damit man die Bilder auch ohne Herunterladen ansehen kann.
bild() { # Datei, Name
  [[ -s $1 ]] || { print "Kein Bild $2"; return }
  cp $1 $aus/$2.${1:e}
  sips -Z 900 -s format jpeg -s formatOptions 55 $1 --out $aus/klein-$2.jpg > /dev/null 2>&1 && print "BILD $2 $(base64 -i $aus/klein-$2.jpg | tr -d '\n')"
}

# Prüffassung laufen lassen und dabei den ganzen Schirm fotografieren.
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

if (( schlecht )); then
  for f in ~/Library/Logs/DiagnosticReports/Ion*.ips(N); do print "== Absturz"; head -c 6000 $f | grep -vE '"(crashReporterKey|deviceIdentifierForVendor|bootSessionUUID|sleepWakeUUID)"' | cut -c1-200 | head -60; done
fi
satz="Alles gut."
(( schlecht )) && satz="Es gab Fehler, siehe Protokoll."
ansage ion-pruefung $satz
exit $schlecht
