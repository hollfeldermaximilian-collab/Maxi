#!/usr/bin/env bash
# Packt fertig/Leo als private Testversion: liefern.sh <Zielordner>, Ergebnis Leo-Testversion-PC.zip.
#
# Das Repo ist öffentlich, die Testversion nicht. In der ZIP-Datei liegen deshalb nur die Anleitung und ein Archiv, das sich selbst auspackt und mit AES-256
# verschlüsselt ist, auch die Dateinamen. So braucht der PC kein weiteres Programm: Verschlüsselte ZIP-Dateien dieser Stärke öffnet Windows nicht selbst.
# Das Kennwort entsteht hier bei jedem Lauf neu, steht nirgends im Klartext und geht nur verschlüsselt hinaus: Lesen kann es, wer den privaten Teil zu
# ../skripte/testversion.pub.pem hat. Dasselbe Verfahren wie bei der Mac-App.
. "$(dirname -- "${BASH_SOURCE[0]}")/hilfen.sh"
halt() { echo "FEHLER  $1"; ansage leo-pc-testversion "Nicht geliefert: $1"; exit 1; }
ziel=${1:?Zielordner fehlt} app=fertig/Leo oeffentlich=../skripte/testversion.pub.pem
command -v cygpath > /dev/null && ziel=$(cygpath -u "$ziel")
mkdir -p "$ziel"
werk=bau/lieferung; rm -rf -- $werk; mkdir -p $werk/hinaus $werk/probe
sieben=7z modul=
for d in "/c/Program Files/7-Zip" "/c/ProgramData/chocolatey/tools"; do [[ -s $d/7z.sfx && -x $d/7z.exe ]] && { sieben=$d/7z.exe modul=$d/7z.sfx; break; }; done
[[ -s $app/Leo.exe && -s $app/Teile/ruf.bin ]] || halt "fertig/Leo fehlt, erst bauen.sh."
[[ -n $modul || ${GITHUB_ACTIONS:-} != true ]] || halt "7-Zip mit 7z.sfx fehlt auf diesem Rechner."

# Ohne Zeichen, die man verwechselt.
kennwort=$("$py" -I -c 'import secrets; print("-".join("".join(secrets.choice("abcdefghjkmnpqrstuvwxyz23456789") for _ in range(5)) for _ in range(4)), end="")')
(( ${#kennwort} == 23 )) || halt "Das Kennwort ließ sich nicht erzeugen."
[[ ${GITHUB_ACTIONS:-} == true ]] && echo "::add-mask::$kennwort"
geheim=$(printf %s "$kennwort" | openssl pkeyutl -encrypt -pubin -inkey $oeffentlich -pkeyopt rsa_padding_mode:oaep -pkeyopt rsa_oaep_md:sha256 | base64 | tr -d '\r\n') || halt "Das Kennwort ließ sich nicht verschlüsseln."
[[ ${#geheim} -ge 340 && $geheim != *"$kennwort"* ]] || halt "Das verschlüsselte Kennwort sieht falsch aus."

# 7-Zip nimmt das Kennwort nur als Argument zuverlässig an. Der Rechner gehört in dieser Stunde uns allein und wird danach weggeworfen.
exe=$werk/hinaus/Leo-auspacken.exe
( cd fertig && "$sieben" a -bso0 -bsp0 -t7z -mx=5 -mhe=on ${modul:+-sfx"$( (cygpath -w "$modul") 2> /dev/null || echo "$modul")"} "-p$kennwort" "../$exe" Leo ) || halt "Das Archiv ließ sich nicht packen."
# Ein offenes darf nie hinaus: Ohne das richtige Kennwort zeigt es nicht einmal die Dateinamen.
if "$sieben" l -bso0 -bsp0 -pfalsch $exe > /dev/null 2>&1; then rm -f -- $exe; halt "Das Archiv ist nicht verschlüsselt."; fi

# Einmal so benutzen, wie es ankommt: auspacken, einrichten, starten.
"$sieben" x -bso0 -bsp0 -y "-p$kennwort" -o$werk/probe $exe || halt "Das Archiv lässt sich nicht auspacken."
( cd fertig/Leo && find . -type f -exec sha256sum {} + | sort ) > $werk/soll.txt
( cd $werk/probe/Leo && find . -type f -exec sha256sum {} + | sort ) > $werk/ist.txt
cmp -s $werk/soll.txt $werk/ist.txt || halt "Nach dem Auspacken stimmt der Inhalt nicht."
lebt="Start nicht geprüft"
if [[ ${GITHUB_ACTIONS:-} == true ]]; then
  # An seinem festen Platz fragt Leo nicht mehr nach dem Einrichten, sondern trägt sich ein und läuft.
  platz=$(cygpath -u "$LOCALAPPDATA")/Programs/Leo
  mkdir -p "$(dirname "$platz")"; rm -rf -- "$platz"; mv $werk/probe/Leo "$platz"
  "$platz/Leo.exe" --leise & 
  sleep 25
  if tasklist //fi "imagename eq Leo.exe" | grep -qi "Leo.exe"; then lebt="ausgepackt, eingerichtet und gestartet, läuft nach 25 s"; else cat "$(cygpath -u "$LOCALAPPDATA")/Leo/protokoll.txt" 2> /dev/null || true; halt "Die ausgepackte App ist nach 25 s nicht mehr da."; fi
  [[ -s $(cygpath -u "$APPDATA")/Microsoft/Windows/Start\ Menu/Programs/L.E.O..lnk ]] && lebt+=", steht im Startmenü"
  taskkill //f //im Leo.exe > /dev/null 2>&1 || true
fi

cp skripte/zuerst-lesen.txt "$werk/hinaus/Zuerst lesen.txt"
zip=$ziel/Leo-Testversion-PC.zip; rm -f -- "$zip"
"$py" -I - $werk/hinaus "$( (cygpath -m "$zip") 2> /dev/null || echo "$zip")" <<'P'
import pathlib, sys, zipfile
with zipfile.ZipFile(sys.argv[2], 'w', zipfile.ZIP_STORED) as z:
    # Der Editor von Windows erkennt UTF-8 am sichersten mit dieser Marke und Zeilenenden, wie er sie kennt.
    for d in sorted(pathlib.Path(sys.argv[1]).iterdir()):
        if d.suffix == '.txt': z.writestr(d.name, '\ufeff' + '\r\n'.join(d.read_text(encoding='utf-8').splitlines()) + '\r\n')
        else: z.write(d, d.name)
P
satz="Leo-Testversion-PC.zip, $(( $(wc -c < "$zip") / 1000000 )) MB, entpackt $(du -sm $app | cut -f1) MB, x64, $lebt. SHA-256 $(summe "$zip")"
echo "gut     $satz"
ansage leo-pc-testversion "$satz"
ansage leo-pc-kennwort "$geheim"
