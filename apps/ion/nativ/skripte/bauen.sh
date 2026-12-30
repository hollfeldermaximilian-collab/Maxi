#!/bin/zsh
# Baut Ion auf einem Mac mit Xcode: ohne Zusatzprogramme, ohne Administratorrechte. Alles Erzeugte bleibt in bau/ und fertig/.
#
#   bauen.sh kern         Logik übersetzen und prüfen
#   bauen.sh geraet       gemeinsamen Teil für Mac, Simulator und iPhone übersetzen
#   bauen.sh mac          Ion für den Mac bauen, Ergebnis: fertig/Ion.app
#   bauen.sh kurzbefehl   Kurzbefehl „Ion“ fürs iPhone erzeugen und von Apple unterschreiben lassen; braucht ein angemeldetes Apple-Konto
#   bauen.sh iphone       Ion für Simulator und iPhone bauen, ohne Signatur
#   bauen.sh selbsttest   eigene Prüffassung der Mac-App bauen und starten; sie fragt nichts, sendet nichts und beendet sich selbst
#   bauen.sh alles        kern, geraet, mac, iphone, selbsttest
#
# Aus dem Netz holt dieses Skript nichts. Was fürs Repo zu groß ist, muss beiliegen; was fehlt, nennt bausteine.sh mit Größe und Herkunft.
# Je Schritt eine Zeile, bei Fehlern die Fehlerzeilen. Das volle Protokoll steht in bau/protokoll.txt.
# Angaben für die Signatur (sonst neutrale Vorgaben):
#   ION_KENNUNG   Anfang der Bundle-Kennungen, Vorgabe app.ion
#   ION_ARCHS     Bauarten der Mac-App, Vorgabe die dieses Macs; „arm64 x86_64“ läuft auf allen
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
  bausteine || return
  schritt "Geräteteil: Mac" paket build Geraet -Xswiftc -continue-building-after-errors
  schritt "Geräteteil: iPhone-Simulator" im_paket 'generic/platform=iOS Simulator' $(uname -m)
  schritt "Geräteteil: iPhone" im_paket 'generic/platform=iOS' arm64
}

bausteine() { schritt "Bausteine" skripte/bausteine.sh }

# Nur die Prüfsumme des Zertifikats, nie der Name darin. „-“ heißt: gilt auf diesem Mac, Freigaben gehen beim nächsten Neubau verloren.
signatur() {
  if [[ -n ${ION_SIGNATUR:-} ]]; then print -r -- $ION_SIGNATUR; return; fi
  local z; z=$(security find-identity -v -p codesigning 2>/dev/null | sed -nE 's/^ *[0-9]+\) ([0-9A-F]{40}) "Apple Development.*/\1/p' | head -1)
  print -r -- ${z:--}
}
# Von innen nach außen, wie es das System verlangt.
unterschreibe() { # App, Zertifikat
  local f
  for f in $1/Contents/Frameworks/*(N); do codesign --force --timestamp=none --sign $2 $f || return 1; done
  codesign --force --timestamp=none --sign $2 --entitlements Angaben/Mac.entitlements $1 && codesign --verify --deep --strict $1
}
xcmac() { xc -project Ion.xcodeproj -scheme Ion-Mac -destination 'generic/platform=macOS' CODE_SIGN_STYLE=Manual CODE_SIGN_IDENTITY=- "$@" build }
mac() {
  bausteine || return
  schritt "Mac-App" xcmac -configuration Release ARCHS="${ION_ARCHS:-$(uname -m)}" ONLY_ACTIVE_ARCH=NO ION_KENNUNG=$kennung || return
  rm -rf -- $fertig/Ion.app
  ditto $bau/xcode/Build/Products/Release/Ion.app $fertig/Ion.app
  local s=$(signatur)
  if ! schritt "Mac-App: Signatur" unterschreibe $fertig/Ion.app $s && [[ $s != - ]]; then
    schlecht=0
    print "        Mit dem Zertifikat ging es nicht. Ich unterschreibe nur für diesen Mac."
    schritt "Mac-App: Signatur nur für diesen Mac" unterschreibe $fertig/Ion.app - || return
  fi
  print -r -- "        fertig/Ion.app ($(du -sh $fertig/Ion.app | cut -f1 | tr -d ' '))"
}

# Der Kurzbefehl enthält nichts Persönliches. Zum Unterschreiben schickt ihn „shortcuts“ an Apple.
kurzbefehl() {
  local wo=$bau/kurzbefehl
  mkdir -p $wo
  schritt "Kurzbefehl: erzeugen" /usr/bin/python3 -I kurzbefehl/erzeugen.py $wo/roh.shortcut || return
  schritt "Kurzbefehl: Unterschrift" shortcuts sign --mode anyone --input $wo/roh.shortcut --output $wo/Ion.shortcut
}

xciphone() { xc -project Ion.xcodeproj -scheme Ion-iPhone "$@" build }
iphone() {
  bausteine || return
  schritt "iPhone-App: Simulator" xciphone -configuration Debug -destination 'generic/platform=iOS Simulator' ARCHS=$(uname -m) ION_KENNUNG=$kennung
  schritt "iPhone-App: Gerät, ohne Signatur" xciphone -configuration Release -destination 'generic/platform=iOS' ION_KENNUNG=$kennung CODE_SIGNING_ALLOWED=NO
}

# Startet die Prüffassung zweimal: wie frisch installiert und danach mit dem, was sie sich gemerkt hat. Sie ist eine eigene App mit eigenen Daten.
selbsttest() {
  bausteine || return
  schritt "Prüffassung der Mac-App" xcmac -configuration Debug ARCHS=$(uname -m) ION_KENNUNG=app.ion.pruefung 'SWIFT_ACTIVE_COMPILATION_CONDITIONS=DEBUG PRUEFUNG' || return
  local app=$bau/xcode/Build/Products/Debug/Ion.app ort=$bau/selbsttest n z
  rm -rf -- $ort
  mkdir -p $ort
  if [[ -n ${ION_FOTOS:-} ]]; then $ION_FOTOS $ort & fi
  for n in 1 2; do
    open -n -W --stdout $ort/lauf$n.txt --stderr $ort/fehler$n.txt $app --args --selbsttest $ort ${ION_FOTOS:+--fotos} ${ION_NETZ:+--netz}
    { print "===== Selbsttest, Lauf $n"; cat $ort/lauf$n.txt $ort/fehler$n.txt } >> $voll
    kurz < $ort/lauf$n.txt
    if [[ ! -s $ort/ergebnis$n.json ]] || grep -q '^FEHL' $ort/lauf$n.txt; then
      schlecht=1
      print "FEHLER  Selbsttest, Lauf $n"
      [[ -s $ort/ergebnis$n.json ]] || tail -15 $ort/fehler$n.txt | kurz
    else print "gut     Selbsttest, Lauf $n"; fi
  done
  print -r -- "        Bilder und Stimme: apps/ion/nativ/bau/selbsttest"
}

case ${1:-} in
  kern) umgebung; kern ;;
  geraet) umgebung; geraet ;;
  mac) umgebung; mac ;;
  kurzbefehl) kurzbefehl ;;
  iphone) umgebung; iphone ;;
  selbsttest) umgebung; selbsttest ;;
  alles) umgebung; kern; geraet; mac; iphone; selbsttest ;;
  *) sed -n '2,16p' $0 | cut -c3-; exit 2 ;;
esac
(( schlecht )) && print "Volles Protokoll: apps/ion/nativ/bau/protokoll.txt"
exit $schlecht
