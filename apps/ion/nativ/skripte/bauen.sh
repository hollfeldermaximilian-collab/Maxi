#!/bin/zsh
# Baut Ion auf einem Mac mit Xcode: ohne Zusatzprogramme, ohne Administratorrechte. Alles Erzeugte bleibt in bau/ und fertig/.
#
#   bauen.sh kern         Logik übersetzen und prüfen
#   bauen.sh geraet       gemeinsamen Teil für Mac, Simulator und iPhone übersetzen
#   bauen.sh mac          Ion für den Mac bauen, Ergebnis: fertig/Ion.app
#   bauen.sh iphone       Ion für Simulator und iPhone bauen, ohne Signatur
#   bauen.sh selbsttest   eigene Prüffassung der Mac-App bauen und starten; sie fragt nichts, sendet nichts und beendet sich selbst
#   bauen.sh alles        kern, geraet, mac, iphone, selbsttest
#
# Je Schritt eine Zeile, bei Fehlern die Fehlerzeilen. Das volle Protokoll steht in bau/protokoll.txt.
# Angaben für die Signatur (sonst neutrale Vorgaben):
#   ION_KENNUNG   Anfang der Bundle-Kennungen, Vorgabe app.ion
#   ION_SIGNATUR  Zertifikat für den Mac; Vorgabe: das erste „Apple Development“, sonst „-“ (nur für diesen Mac)
emulate -R zsh
setopt no_unset pipe_fail
cd -- "${0:A:h:h}" || exit 1
bau=$PWD/bau fertig=$PWD/fertig
mkdir -p $bau $fertig
voll=$bau/protokoll.txt
: > $voll
integer schlecht=0
kennung=${ION_KENNUNG:-app.ion}

# Kurze Pfade, keine Namen und Kennungen von Geräten.
kurz() { sed -E "s#$PWD/##g; s#$HOME#~#g; /platform:/s/(id|name):[^,}]*/\1:…/g" }
fehlerzeilen() {
  grep -E 'error:|^ld: |^Undefined symbols|^  "_.*referenced from|^Command .* failed|FAILED|^FEHLT' $1 | grep -vE '^ *[0-9]* *\|' | kurz | awk '!da[$0]++' | head -${ION_ZEILEN:-120}
}
schritt() { # Name, Befehl …
  local name=$1 log=$bau/schritt.txt zusatz='' w p; shift
  integer von=$SECONDS code
  "$@" > $log 2>&1; code=$?
  { print -r -- "===== $name, Code $code"; cat $log } >> $voll
  if (( code )); then
    schlecht=1
    print -r -- "FEHLER  $name ($((SECONDS - von)) s)"
    w=$(fehlerzeilen $log)
    if [[ -n $w ]]; then print -r -- $w; else tail -15 $log | kurz; fi
  else
    p=$(sed -nE 's/.*Executed ([0-9]+) tests?, with (.*)failures?.*/, \1 Prüfungen, \2Fehler/p' $log | tail -1)
    w=$(grep -E ': warning: ' $log | grep -vE '^ *[0-9]* *\|' | sort -u | grep -c .)
    (( w )) && zusatz=", $w Warnungen"
    print -r -- "gut     $name ($((SECONDS - von)) s$p$zusatz)"
  fi
  return $code
}

# Alles, was SwiftPM und Xcode sonst in der Bibliothek des Nutzers ablegen, bleibt hier.
paket() { local tun=$1 wo=$2; shift 2; swift $tun --package-path $wo --scratch-path $bau/$wo --cache-path $bau/cache --config-path $bau/konfig --security-path $bau/sicher "$@" }
xc() { xcodebuild -derivedDataPath $bau/xcode -clonedSourcePackagesDirPath $bau/pakete -packageCachePath $bau/cache/xcode -IDEBuildingContinueBuildingAfterErrors=YES COMPILER_INDEX_STORE_ENABLE=NO "$@" }

umgebung() {
  local x; x=$(xcodebuild -version 2>/dev/null | tr '\n' ' ')
  if [[ -z $x ]]; then print "FEHLER  Xcode antwortet nicht. Bitte Xcode einmal öffnen und die Bedingungen annehmen."; exit 1; fi
  print -r -- "$x· macOS $(sw_vers -productVersion) · $(uname -m)"
}

kern() { schritt "Kern: Prüfungen" paket test Kern }

im_paket() { (cd Geraet && xc -scheme IonGeraet -destination $1 ARCHS=$2 CODE_SIGNING_ALLOWED=NO 'OTHER_SWIFT_FLAGS=$(inherited) -continue-building-after-errors' build) }
geraet() {
  schritt "Geräteteil: Mac" paket build Geraet -Xswiftc -continue-building-after-errors
  schritt "Geräteteil: iPhone-Simulator" im_paket 'generic/platform=iOS Simulator' $(uname -m)
  schritt "Geräteteil: iPhone" im_paket 'generic/platform=iOS' arm64
}

case ${1:-} in
  kern) umgebung; kern ;;
  geraet) umgebung; geraet ;;
  *) sed -n '2,15p' $0 | cut -c3-; exit 2 ;;
esac
(( schlecht )) && print "Volles Protokoll: apps/ion/nativ/bau/protokoll.txt"
exit $schlecht
