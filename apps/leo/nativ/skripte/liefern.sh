#!/bin/zsh
# Packt fertig/Leo.app als private Testversion: liefern.sh <Zielordner>, Ergebnis Leo-Testversion.dmg. Der Zielordner als ganzer Pfad.
#
# Das Repo ist öffentlich, die Testversion nicht. Deshalb ist das Abbild mit AES-256 verschlüsselt. Das Kennwort entsteht hier bei jedem Lauf neu,
# steht nirgends im Klartext und geht nur verschlüsselt hinaus: Lesen kann es, wer den privaten Teil zu testversion.pub.pem hat.
# Die App ist nur für sich selbst unterschrieben, nicht von Apple beglaubigt. Wie man sie zum ersten Mal öffnet, steht in „Zuerst lesen.txt“ daneben.
emulate -R zsh
setopt no_unset pipe_fail err_exit
cd -- "${0:A:h:h}"
. skripte/ansage.zsh
app=$PWD/fertig/Leo.app oeffentlich=$PWD/skripte/testversion.pub.pem
mkdir -p ${1:?Zielordner fehlt}
dmg=${1:A}/Leo-Testversion.dmg
werk=$(mktemp -d ${TMPDIR:-/tmp}/ion.XXXXXX)
ort=$werk/ort
trap 'hdiutil detach -quiet -force $ort 2>/dev/null; rm -rf -- $werk' EXIT
halt() { print -r -- "FEHLER  $1"; ansage leo-testversion "Nicht geliefert: $1"; exit 1 }

# Liegt alles bei? Beim ersten Start soll nichts nachgeladen werden müssen.
r=$app/Contents/Resources
for f in Seite/index.html Seite/auge/{arbeiter.js,ort.js,inhalt.json,ort.wasm,frei.wasm,tiefe.wasm,frei-klein.wasm,tiefe-klein.wasm} Seite/haende/{arbeiter.js,inhalt.json,werk.wasm,hand.wasm,kopf.wasm,koerper.wasm} Stimme/stimme.json Stimme/voice.bin Stimme/tts.json Stimme/unicode_indexer.bin Stimme/{duration_predictor,text_encoder,vector_estimator,vocoder}.int8.onnx ruf.bin; do
  [[ -s $r/$f ]] || halt "In der App fehlt $f."
done
bauarten=$(lipo -archs $app/Contents/MacOS/Leo)
[[ " $bauarten " == *" arm64 "* ]] || halt "Die App ist nicht für Apple-Chips gebaut ($bauarten)."
codesign --verify --deep --strict $app || halt "Die Unterschrift der App stimmt nicht."

# Ohne Zeichen, die man verwechselt. Es läuft nur über Rohre, nie als Argument eines Programms.
kennwort=$(/usr/bin/python3 -I -c 'import secrets; print("-".join("".join(secrets.choice("abcdefghjkmnpqrstuvwxyz23456789") for _ in range(5)) for _ in range(4)))')
(( $#kennwort == 23 )) || halt "Das Kennwort ließ sich nicht erzeugen."
[[ ${GITHUB_ACTIONS:-} == true ]] && print -r -- "::add-mask::$kennwort"
ssl=/usr/bin/openssl
for f in /opt/homebrew/opt/openssl@3/bin/openssl /usr/local/opt/openssl@3/bin/openssl; do [[ -x $f ]] && { ssl=$f; break }; done
geheim=$(print -rn -- $kennwort | $ssl pkeyutl -encrypt -pubin -inkey $oeffentlich -pkeyopt rsa_padding_mode:oaep -pkeyopt rsa_oaep_md:sha256 | base64 | tr -d '\n') || halt "Das Kennwort ließ sich nicht verschlüsseln."
[[ $#geheim -ge 340 && $geheim != *$kennwort* ]] || halt "Das verschlüsselte Kennwort sieht falsch aus."

mkdir $werk/inhalt $ort
ditto $app $werk/inhalt/Leo.app
ln -s /Applications $werk/inhalt/Programme
cp skripte/zuerst-lesen.txt "$werk/inhalt/Zuerst lesen.txt"
integer n
for n in 1 2 3 4; do
  # Der Suchdienst hält das frische Abbild manchmal noch fest.
  print -rn -- $kennwort | hdiutil create -quiet -ov -volname Leo -srcfolder $werk/inhalt -format UDZO -encryption AES-256 -stdinpass $dmg && break
  (( n < 4 )) || halt "Das Abbild ließ sich nicht packen."
  sleep 5
done
# Verschlüsselte Abbilder beginnen mit dieser Kennung. Ein offenes darf nie hinaus.
[[ $(head -c 8 $dmg) == encrcdsa ]] || { rm -f -- $dmg; halt "Das Abbild ist nicht verschlüsselt." }

# Einmal so benutzen, wie es ankommt: öffnen, herausziehen, starten.
print -rn -- $kennwort | hdiutil attach -quiet -stdinpass -nobrowse -readonly -mountpoint $ort $dmg || halt "Das Abbild lässt sich nicht öffnen."
ditto $ort/Leo.app $werk/Leo.app
hdiutil detach -quiet $ort || hdiutil detach -quiet -force $ort || true
codesign --verify --deep --strict $werk/Leo.app || halt "Nach dem Auspacken stimmt die Unterschrift nicht."
lebt="Start nicht geprüft"
if [[ ${GITHUB_ACTIONS:-} == true ]]; then
  [[ " $bauarten " == *" $(uname -m) "* ]] || halt "Diese App kann der Läufer nicht starten."
  open -n -g $werk/Leo.app || halt "Die App aus dem Abbild lässt sich nicht starten."
  sleep 15
  if pgrep -f ${werk:t}/Leo.app/Contents/MacOS/Leo > /dev/null; then lebt="aus dem Abbild gestartet, läuft nach 15 s ($(uname -m))"; pkill -f ${werk:t}/Leo.app/Contents/MacOS/Leo || true; sleep 1
  else halt "Die App aus dem Abbild ist nach 15 s nicht mehr da."; fi
fi
summe=$(shasum -a 256 $dmg | cut -d' ' -f1)
satz="Leo-Testversion.dmg, $(( $(wc -c < $dmg) / 1000000 )) MB, entpackt $(du -sm $app | cut -f1) MB, $bauarten, $lebt. SHA-256 $summe"
print -r -- "gut     $satz"
ansage leo-testversion $satz
ansage leo-kennwort $geheim
