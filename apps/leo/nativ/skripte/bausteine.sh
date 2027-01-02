#!/bin/zsh
# Stellt bereit, was fürs Repo zu groß ist: das Sprachmodell, die Gewichte für „Hey Leo“ und das Rechenwerk der Stimme.
#
# Dieses Skript lädt nichts ungefragt. Es nimmt die Dateien aus dem Ordner nativ/beilage (oder $LEO_BEILAGE), prüft ihre Summe und packt sie aus.
# Fehlt etwas, sagt es, was, wie groß und woher. Laden darf es nur mit LEO_LADEN=ja; das setzt sonst nur die Prüfung auf GitHub.
emulate -R zsh
setopt no_unset pipe_fail err_exit null_glob
cd -- "${0:A:h:h}"
beilage=${LEO_BEILAGE:-$PWD/beilage} bau=$PWD/bau/bausteine rahmen=$PWD/Geraet/Rahmen
sherpa=https://github.com/k2-fsa/sherpa-onnx/releases/download
modell=sherpa-onnx-supertonic-3-tts-int8-2026-05-11
mkdir -p $bau $rahmen
typeset -a fehlt
frisch=$(mktemp -d $bau/neu.XXXXXX)
trap 'rm -rf -- $frisch' EXIT

# Legt den Pfad der geprüften Datei in $da ab. Ohne Beilage und ohne Erlaubnis zum Laden: 1.
hole() { # Datei, Summe, Größe, Adresse, wofür
  da=$beilage/$1
  if [[ ! -s $da ]]; then
    if [[ ${LEO_LADEN:-} != ja ]]; then fehlt+=("$1 ($3, $5)
          $4"); return 1; fi
    da=$frisch/$1
    curl -fsSL --retry 3 --connect-timeout 20 --max-time 900 -o $da $4 || { print "FEHLT: $1 ließ sich nicht laden."; exit 1 }
  fi
  local ist=$(shasum -a 256 $da | cut -d' ' -f1)
  [[ $ist == $2 ]] || { print "FEHLT: $1 hat eine falsche Prüfsumme und wird nicht benutzt."; exit 1 }
}

# Sprachmodell: Supertonic 3 (int8), gepackt vom Projekt sherpa-onnx. Die Lizenz liegt dem Paket bei und kommt mit in die App.
dateien=(duration_predictor.int8.onnx text_encoder.int8.onnx vector_estimator.int8.onnx vocoder.int8.onnx tts.json unicode_indexer.bin voice.bin LICENSE)
if [[ ! -f $bau/stimme/fertig ]] && hole $modell.tar.bz2 82fa96f91c4ef8abaae3a14a3f4153facf88bed821d1f7331cec2700f432c427 "129 MB" $sherpa/tts-models/$modell.tar.bz2 "Stimme"; then
  mkdir $frisch/offen
  tar -xjf $da -C $frisch/offen $modell/${^dateien}
  rm -rf -- $bau/stimme
  mv $frisch/offen/$modell $bau/stimme
  touch $bau/stimme/fertig
fi

# Rechenwerk: sherpa-onnx (Apache 2.0). Liegt es von einem früheren Bau noch da, hat Xcode es damals schon geprüft, und es wird wieder genommen.
rahmenwerk() { # Ziel, Name, Datei, Summe, Größe, wofür
  [[ -d $rahmen/$1/$2 ]] && return 0
  local f; typeset -a alt
  for f in bau/pakete bau/xcode/SourcePackages bau/Geraet; do [[ -d $f/artifacts ]] && alt+=($f/artifacts/**/$2(/)); done
  mkdir -p $frisch/$1
  if (( $#alt )); then cp -R $alt[1] $frisch/$1/$2
  elif hole $3 $4 $5 $sherpa/xcframework/$3 $6; then unzip -q $da -d $frisch/$1
  else return 0; fi
  [[ -f $frisch/$1/$2/Info.plist ]] || { print "FEHLT: In $3 liegt kein $2."; exit 1 }
  mkdir -p $rahmen/$1
  mv $frisch/$1/$2 $rahmen/$1/$2
}
rahmenwerk mac sherpa-onnx.xcframework sherpa-onnx-v2.0.4-macos-shared-onnxruntime-static.xcframework.zip cbd9bcae9fdb40bae1ed1420ac5d51ee22f1a6c8a472cfe3ed75d41aa9e3a075 "20 MB" "Rechenwerk der Stimme"

# „Hey Leo“: neu setzen, sobald sich der eigene Kopf ändert. Ohne diese Gewichte ginge es weiter, dann sucht die Spracherkennung den Ruf im Text.
ruf=$bau/ruf kopf=$PWD/../quelle/rufwort/kopf.json
if [[ -f $kopf && ! ( -f $ruf/ruf.bin && $ruf/ruf.bin -nt $kopf ) ]] && hole embedding_model.onnx 70d164290c1d095d1d4ee149bc5e00543250a7316b59f31d056cff7bd3075c1f "1,3 MB" https://github.com/dscripka/openWakeWord/releases/download/v0.5.1/embedding_model.onnx "„Hey Leo“"; then
  /usr/bin/python3 -I ${kopf:h}/holen.py $ruf --netz $da > /dev/null || { print "FEHLT: Die Gewichte für „Hey Leo“ ließen sich nicht setzen."; exit 1 }
fi

# Auge: rechnet Hologramme aus Bildern. Es entsteht aus quelle/auge/hole.py (braucht numpy und onnx) und liegt danach als Ordner „auge“ in der Beilage.
augenlicht=$(/usr/bin/python3 -I $PWD/../quelle/auge/pruefe.py $beilage/auge 2>&1) || fehlt+=("auge ($augenlicht), 106 MB, Hologramme aus Bildern
          selbst bauen: python3 apps/leo/quelle/auge/hole.py apps/leo/nativ/beilage/auge")
# Hände: erkennt Hände, Kopf und Körper vor der Kamera, ebenso gebaut (braucht nichts weiter als Python).
handwerk=$(/usr/bin/python3 -I $PWD/../quelle/haende/pruefe.py $beilage/haende 2>&1) || fehlt+=("haende ($handwerk), 15 MB, Steuerung mit den Händen und Formcheck
          selbst bauen: python3 apps/leo/quelle/haende/hole.py apps/leo/nativ/beilage/haende")

(( $#fehlt )) || exit 0
print "FEHLT: Ich lade nichts von selbst. Diese Dateien gehören nach apps/leo/nativ/beilage:"
printf 'FEHLT:   %s\n' $fehlt
exit 1
