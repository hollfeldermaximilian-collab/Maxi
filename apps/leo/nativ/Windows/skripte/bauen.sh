#!/usr/bin/env bash
# Baut Leo für Windows (x64): bauen.sh [fertig] [pruefung]. Ergebnis fertig/Leo mit Leo.exe und allem, was dazugehört, und bau/pruefung/Leo mit der Prüffassung.
# Übersetzt auch unter Linux. Was fehlt, sagt bausteine.sh.
. "$(dirname -- "${BASH_SOURCE[0]}")/hilfen.sh"
skripte/bausteine.sh
(( $# )) || set -- fertig

# Die Seite wird frisch aus den Quellen gesetzt, damit App und Web nie auseinanderlaufen. Gebaut wird in einer Kopie.
rm -rf -- bau/seite bau/Teile/Seite
mkdir -p bau/seite
cp -R ../../quelle bau/seite/quelle
"$py" bau/seite/quelle/bau.py
"$py" -I ../skripte/seite.py bau/seite/index.html ../schrift bau/Teile/Seite/index.html
cp ../schrift/OFL.txt bau/Teile/Seite/Schrift-Lizenz.txt
for was in auge haende; do cp -R "${LEO_BEILAGE:-beilage}/$was" "bau/Teile/Seite/$was"; done
cp ../../LIZENZEN.md bau/Teile/Lizenzen.txt
# Die Aufnahme zum Hochfahren gehört nicht ins Repo. Liegt sie auf diesem Rechner, kommt sie mit.
for klang in "${LEO_KLANG:-}" ../../klang/auftakt.mp3; do
  [[ -s $klang ]] || continue
  mkdir -p bau/Teile/Seite/klang; cp -- "$klang" bau/Teile/Seite/klang/auftakt.mp3; break
done

for was; do
  case $was in fertig) ziel=fertig/Leo dazu=();; pruefung) ziel=bau/pruefung/Leo dazu=(-p:Pruefung=ja);; *) halt "Unbekannt: $was";; esac
  rm -rf -- "$ziel"
  dotnet publish App -c Release -v q -o "$ziel" ${dazu[@]+"${dazu[@]}"} -p:RestoreLockedMode=true
  # Beschreibungen für Entwickler und eine zweite Kopie des Laders braucht niemand.
  rm -rf -- "$ziel"/*.xml "$ziel"/*.pdb "$ziel/runtimes"
  cp bau/ruf.dll "$ziel/ruf.dll"
  cp -R bau/Teile "$ziel/Teile"
  rm -f -- "$ziel"/Teile/*/fertig
  for f in Leo.exe ruf.dll sherpa-onnx-c-api.dll onnxruntime.dll WebView2Loader.dll Teile/{Seite/{index.html,auge/{arbeiter.js,ort.js,inhalt.json,ort.wasm,frei.wasm,tiefe.wasm,frei-klein.wasm,tiefe-klein.wasm},haende/{arbeiter.js,inhalt.json,werk.wasm,hand.wasm,kopf.wasm,koerper.wasm}},Lizenzen.txt,ruf.bin,gehoer/{encoder,decoder,joiner}.onnx,gehoer/tokens.txt,stimme/{stimme.json,voice.bin,tts.json,unicode_indexer.bin,LICENSE,{duration_predictor,text_encoder,vector_estimator,vocoder}.int8.onnx}}; do
    [[ -s $ziel/$f ]] || halt "In $ziel fehlt $f."
  done
  echo "gut     $ziel, $(du -sm "$ziel" | cut -f1) MB"
done
