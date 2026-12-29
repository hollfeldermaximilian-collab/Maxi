#!/bin/zsh
# Holt, was fürs Repo zu groß ist, nach bau/bausteine, falls es noch fehlt: das Sprachmodell und die Gewichte für „Hey Ion“. Die Prüfsummen müssen stimmen.
# Supertonic 3 (int8), gepackt vom Projekt sherpa-onnx. Lizenz liegt dem Paket bei und kommt mit in die App.
emulate -R zsh
setopt no_unset pipe_fail err_exit
cd -- "${0:A:h:h}"
name=sherpa-onnx-supertonic-3-tts-int8-2026-05-11
quelle=https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/$name.tar.bz2
summe=82fa96f91c4ef8abaae3a14a3f4153facf88bed821d1f7331cec2700f432c427
ziel=$PWD/bau/bausteine/stimme
dateien=(duration_predictor.int8.onnx text_encoder.int8.onnx vector_estimator.int8.onnx vocoder.int8.onnx tts.json unicode_indexer.bin voice.bin LICENSE)
mkdir -p $PWD/bau/bausteine
# „Hey Ion“: neu setzen, sobald sich der eigene Kopf ändert. Ohne Netz geht es weiter, dann sucht die Spracherkennung den Ruf im Text.
ruf=$PWD/bau/bausteine/ruf kopf=$PWD/../quelle/rufwort/kopf.json
if [[ -f $kopf && ! ( -f $ruf/ruf.bin && $ruf/ruf.bin -nt $kopf ) ]]; then
  /usr/bin/python3 -I ${kopf:h}/holen.py $ruf > /dev/null || print "FEHLT: Die Gewichte für „Hey Ion“ ließen sich nicht holen."
fi
[[ -f $ziel/fertig ]] && exit 0
frisch=$(mktemp -d $PWD/bau/bausteine/neu.XXXXXX)
trap 'rm -rf -- $frisch' EXIT
curl -fsSL --retry 3 --connect-timeout 20 --max-time 900 -o $frisch/paket $quelle
ist=$(shasum -a 256 $frisch/paket | cut -d' ' -f1)
[[ $ist == $summe ]] || { print "FEHLT: Das Sprachmodell hat eine falsche Prüfsumme und wird nicht benutzt."; exit 1 }
mkdir $frisch/offen
tar -xjf $frisch/paket -C $frisch/offen $name/${^dateien}
rm -rf -- $ziel
mv $frisch/offen/$name $ziel
touch $ziel/fertig
