#!/usr/bin/env bash
# Stellt nach bau/Teile, was fürs Repo zu groß ist: Stimme, Gehör, die Gewichte für „Hey Leo“ und den Baustein ruf.dll. Dieselben Fassungen wie in der Mac-App.
#
# Dieses Skript lädt nichts ungefragt. Es nimmt die Dateien aus Windows/beilage (oder $LEO_BEILAGE), prüft ihre Summe und packt sie aus.
# Fehlt etwas, sagt es, was, wie groß und woher. Laden darf es nur mit LEO_LADEN=ja; das setzt sonst nur die Prüfung auf GitHub.
. "$(dirname -- "${BASH_SOURCE[0]}")/hilfen.sh"
beilage=${LEO_BEILAGE:-beilage} teile=bau/Teile rufwort=../../quelle/rufwort
sherpa=https://github.com/k2-fsa/sherpa-onnx/releases/download
mkdir -p "$teile" bau/geholt
fehlt=()

# Legt den Pfad der geprüften Datei in $da ab. Ohne Beilage und ohne Erlaubnis zum Laden: 1.
hole() { # Datei, Summe, Größe, Adresse, wofür
  da=$beilage/$1
  if [[ ! -s $da ]]; then
    if [[ ${LEO_LADEN:-} != ja ]]; then fehlt+=("$1 ($3, $5)  $4"); return 1; fi
    da=bau/geholt/$1
    [[ -s $da ]] || curl -fsSL --retry 3 --connect-timeout 20 --max-time 900 -o "$da" "$4" || halt "$1 ließ sich nicht laden."
  fi
  [[ $(summe "$da") == "$2" ]] || { [[ $da == bau/geholt/* ]] && rm -f -- "$da"; halt "$1 hat eine falsche Prüfsumme und wird nicht benutzt."; }
}
# Nimmt nur die genannten Dateien heraus, ohne Pfade.
packAus() { # Paket, Ziel, Dateien …
  rm -rf -- "$2.neu"; mkdir -p "$2.neu"
  "$py" -I - "$@" <<'P'
import pathlib, shutil, sys, tarfile
paket, ziel, namen = sys.argv[1], pathlib.Path(sys.argv[2] + '.neu'), sys.argv[3:]
with tarfile.open(paket, 'r:bz2') as t:
    da = {m.name.split('/')[-1]: m for m in t if m.isfile() and m.name.count('/') == 1}
    for n in namen:
        with t.extractfile(da[n]) as q, open(ziel / n, 'wb') as z: shutil.copyfileobj(q, z)
P
  touch "$2.neu/fertig"; rm -rf -- "$2"; mv -- "$2.neu" "$2"
}

m=sherpa-onnx-supertonic-3-tts-int8-2026-05-11.tar.bz2
if [[ ! -f $teile/stimme/fertig ]] && hole $m 82fa96f91c4ef8abaae3a14a3f4153facf88bed821d1f7331cec2700f432c427 "129 MB" $sherpa/tts-models/$m "Stimme"; then
  packAus "$da" $teile/stimme {duration_predictor,text_encoder,vector_estimator,vocoder}.int8.onnx tts.json unicode_indexer.bin voice.bin LICENSE
fi
m=sherpa-onnx-streaming-zipformer-de-kroko-2025-08-06.tar.bz2
if [[ ! -f $teile/gehoer/fertig ]] && hole $m 9e27b783c20e67b0d0f13a258c1861fce199917c969d9176a438bee38df64962 "58 MB" $sherpa/asr-models/$m "Gehör"; then
  packAus "$da" $teile/gehoer {encoder,decoder,joiner}.onnx tokens.txt README.md
fi
# „Hey Leo“: neu setzen, sobald sich der eigene Kopf ändert.
if [[ ! ( -s $teile/ruf.bin && $teile/ruf.bin -nt $rufwort/kopf.json ) ]] && hole embedding_model.onnx 70d164290c1d095d1d4ee149bc5e00543250a7316b59f31d056cff7bd3075c1f "1,3 MB" https://github.com/dscripka/openWakeWord/releases/download/v0.5.1/embedding_model.onnx "„Hey Leo“"; then
  "$py" -I $rufwort/holen.py bau/ruf --netz "$da" > /dev/null || halt "Die Gewichte für „Hey Leo“ ließen sich nicht setzen."
  cp bau/ruf/ruf.bin $teile/ruf.bin; touch $teile/ruf.bin
fi
# Auge: rechnet Hologramme aus Bildern. Es entsteht aus quelle/auge/hole.py (braucht numpy und onnx) und liegt danach als Ordner „auge“ in der Beilage.
augenlicht=$("$py" -I ../../quelle/auge/pruefe.py "$beilage/auge" 2>&1) || fehlt+=("auge ($augenlicht), 106 MB, Hologramme aus Bildern; selbst bauen: python3 apps/leo/quelle/auge/hole.py apps/leo/nativ/Windows/beilage/auge")
# Hände: erkennt Hände, Kopf und Körper vor der Kamera, ebenso gebaut (braucht nichts weiter als Python).
handwerk=$("$py" -I ../../quelle/haende/pruefe.py "$beilage/haende" 2>&1) || fehlt+=("haende ($handwerk), 15 MB, Steuerung mit den Händen und Formcheck; selbst bauen: python3 apps/leo/quelle/haende/hole.py apps/leo/nativ/Windows/beilage/haende")
if (( ${#fehlt[@]} )); then
  echo "FEHLT: Ich lade nichts von selbst. Diese Dateien gehören nach apps/leo/nativ/Windows/beilage:"
  printf 'FEHLT:   %s\n' "${fehlt[@]}"
  exit 1
fi
cp ../stimme.json $teile/stimme/stimme.json
[[ ! -f ../../quelle/stimme/stimmen.json ]] || cp ../../quelle/stimme/stimmen.json $teile/stimme/stimme.json

# Derselbe Rechenkern wie auf dem Mac und im Browser, hier als Bibliothek für Windows. Sie darf nur brauchen, was jedes Windows hat.
if [[ ! ( -s bau/ruf.dll && bau/ruf.dll -nt $rufwort/ruf.c ) ]]; then
  cc=${LEO_CC:-x86_64-w64-mingw32-gcc}
  command -v "$cc" > /dev/null || cc=gcc
  command -v "$cc" > /dev/null || halt "Zum Bauen von „Hey Leo“ fehlt ein C-Übersetzer (gcc aus MinGW-w64)."
  "$cc" -O3 -ffast-math -shared -static-libgcc -s -o bau/ruf.dll $rufwort/ruf.c
  "$py" -I - bau/ruf.dll <<'P'
import struct, sys
d = open(sys.argv[1], 'rb').read()
u16, u32 = (lambda o: struct.unpack_from('<H', d, o)[0]), (lambda o: struct.unpack_from('<I', d, o)[0])
pe = u32(60)
assert d[:2] == b'MZ' and d[pe:pe + 4] == b'PE\0\0' and u16(pe + 4) == 0x8664, 'ruf.dll ist nicht für 64-Bit-Windows'
opt = pe + 24; tafel = opt + u16(pe + 20)
teile = [struct.unpack_from('<8sIIII', d, tafel + 40 * i) for i in range(u16(pe + 6))]
ort = lambda r: next(r - v + o for _, _, v, g, o in teile if v <= r < v + g)
name = lambda r: d[ort(r):d.index(b'\0', ort(r))].decode()
aus, ein = ort(u32(opt + 112)), ort(u32(opt + 120))
da = {name(u32(ort(u32(aus + 32)) + 4 * i)) for i in range(u32(aus + 24))}
soll = {'ruf_platz', 'ruf_laden', 'ruf_leeren', 'ruf_ton', 'ruf_wert', 'ruf_zweite_stufe'}
assert soll <= da, 'In ruf.dll fehlt ' + ', '.join(soll - da)
braucht = set()
while u32(ein + 12): braucht.add(name(u32(ein + 12)).lower()); ein += 20
fremd = {b for b in braucht if not (b in ('kernel32.dll', 'msvcrt.dll', 'ucrtbase.dll') or b.startswith('api-ms-win-crt-'))}
assert not fremd, 'ruf.dll braucht ' + ', '.join(fremd)
print('ruf.dll braucht nur', ', '.join(sorted(braucht))[:160])
P
fi
