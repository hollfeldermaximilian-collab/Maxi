#!/usr/bin/env bash
# Prüft auf einem Windows-Rechner, was hier entsteht: pruefen.sh [logik] [app]. Die Logik mit den echten Modellen, die App über zwei Selbsttestläufe (frisch und wie nach einem Neustart).
# Der Selbsttest fragt nichts, sendet nichts und beendet sich. Er braucht eine Anmeldung am Schreibtisch und legt alles in bau/selbsttest ab, Bilder zusätzlich in $AUS.
# Das Protokoll auf GitHub ist öffentlich: hier steht nichts Persönliches.
. "$(dirname -- "${BASH_SOURCE[0]}")/hilfen.sh"
(( $# )) || set -- logik app
schlecht=0

logik() {
  local teile=$PWD/bau/Teile
  command -v cygpath > /dev/null && teile=$(cygpath -m "$teile")
  LEO_PROBE_MODELLE=$teile dotnet test Proben -c Release -p:RestoreLockedMode=true --logger "console;verbosity=normal" > bau/logik.txt 2>&1 || schlecht=1
  grep -vE '^\s*(Passed|Bestanden|Determining|Restored) ' bau/logik.txt | tail -n 60
  ansage leo-pc-logik "$(grep -E '(Total tests|Passed|Failed|Gesamtzahl|Bestanden|Fehler)[^:]*: *[0-9]+' bau/logik.txt | tr -s ' ' | tr '\n' ' ')$( ((schlecht)) && echo ' Fehlgeschlagen.')"
}
app() {
  local ordner=bau/selbsttest aus=${AUS:-bau/bilder} lauf code
  rm -rf -- $ordner; mkdir -p $ordner "$aus"
  for lauf in 1 2; do
    code=0
    if (( lauf == 1 )); then set --; else set -- --leise; fi
    # Bleibt er hängen, beendet ihn die Uhr.
    timeout 560 bau/pruefung/Leo/Leo.exe --selbsttest $ordner --schirm "$@" || code=$?
    # Ohne -X utf8 bricht die Ausgabe auf Windows am ersten Zeichen ab, das dort nicht in den Zeichensatz passt, etwa einem Pfeil.
    "$py" -I -X utf8 - $ordner/ergebnis$lauf.json $code > $ordner/lauf$lauf.txt <<'P' || schlecht=1
import json, pathlib, sys
d = pathlib.Path(sys.argv[1])
if not d.exists(): sys.exit(print(f'FEHL  Lauf ohne Ergebnis, beendet mit {sys.argv[2]}') or 1)
e = json.loads(d.read_text(encoding='utf-8'))
for p in e['punkte']: print('hinw ' if p['hinweis'] else 'gut  ' if p['gut'] else 'FEHL ', p['name'] + (': ' + str(p['wert']) if p['wert'] != '' else ''))
if not e['fertig']: print(f'FEHL  Mitten im Lauf abgebrochen, beendet mit {sys.argv[2]}')
sys.exit(not e['gut'])
P
    echo "== Selbsttest, Lauf $lauf"; cat $ordner/lauf$lauf.txt
    ansage leo-pc-selbsttest-$lauf "$(grep -c '^gut ' $ordner/lauf$lauf.txt || true) gut, $(grep -c '^hinw' $ordner/lauf$lauf.txt || true) Hinweise, $(grep -c '^FEHL' $ordner/lauf$lauf.txt || true) Fehler
$(grep -E '^(hinw|FEHL|gut   (Rechnet|Last|Abspielen|Neben|Klicken))' $ordner/lauf$lauf.txt | cut -c1-300 || true)"
  done
  if [[ -s $ordner/Daten/protokoll.txt ]]; then echo "== Protokoll der App"; tail -n 60 $ordner/Daten/protokoll.txt; fi
  cp $ordner/*.png $ordner/*.wav "$aus"/ 2> /dev/null || true
  local f
  for f in $ordner/*.klein; do [[ -s $f ]] && echo "BILD pc-$(basename "$f" .klein) $(tr -d '\r\n' < "$f")"; done
}
for was; do case $was in logik|app) $was;; *) halt "Unbekannt: $was";; esac; done
if (( schlecht )); then ansage leo-pc-pruefung "Es gab Fehler, siehe Protokoll."; else ansage leo-pc-pruefung "Alles gut."; fi
exit $schlecht
