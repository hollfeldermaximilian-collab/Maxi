#!/usr/bin/env bash
# ruf.c für den Browser übersetzen (nur nötig, wenn ruf.c geändert wurde). Übersetzer: pip install ziglang==0.17.1
# Aufruf: bauen.sh [Python mit ziglang]
set -e; hier="$(cd "$(dirname "$0")" && pwd)"; aus=()
for f in ruf_platz ruf_laden ruf_leeren ruf_ton ruf_wert ruf_schwelle ruf_schwelle_setzen ruf_zweite_stufe ruf_pegel ruf_innen __heap_base; do aus+=("-Wl,--export=$f"); done
"${1:-python3}" -I -m ziglang cc -target wasm32-freestanding -O3 -ffast-math -msimd128 -mbulk-memory -nostdlib -Wl,--no-entry "${aus[@]}" -Wl,--strip-all -o "$hier/ruf.wasm" "$hier/ruf.c"
ls -l "$hier/ruf.wasm"
