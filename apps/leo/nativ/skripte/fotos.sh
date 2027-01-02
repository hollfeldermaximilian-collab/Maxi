#!/bin/zsh
# Fotografiert während des Selbsttests den ganzen Schirm. Läuft nur auf GitHub (pruefen.sh), nie auf einem eigenen Mac.
emulate -R zsh
ort=$1
for n in einrichtung ruf klein gross leihgabe verdeckt hintergrund; do
  for i in {1..700}; do [[ -e $ort/bereit-$n ]] && break; sleep 0.25; done
  [[ -e $ort/bereit-$n ]] || continue
  sleep 0.6
  screencapture -x -t png $ort/schirm-$n.png
  touch $ort/weiter-$n
done
