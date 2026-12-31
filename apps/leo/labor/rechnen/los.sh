#!/bin/bash
set -u
hier="$(cd "$(dirname "$0")" && pwd)"; W="$(mktemp -d)"
cp -R "$1" "$W/auge"; cp "$hier/seite.html" "$W/"
curl -sL -m 30 -o "$W/foto.jpg" "https://upload.wikimedia.org/wikipedia/commons/thumb/8/85/Tour_Eiffel_Wikimedia_Commons_%28cropped%29.jpg/500px-Tour_Eiffel_Wikimedia_Commons_%28cropped%29.jpg"; ls -l "$W/foto.jpg"; file "$W/foto.jpg"
python3 "$hier/spur.py" "$hier/../../quelle" "$W/auge/arbeiter.js"
(cd "$W" && python3 -m http.server 8123 --bind 127.0.0.1 >/dev/null 2>&1) & sleep 2
swiftc -swift-version 5 -O -o "$W/fenster" "$hier/fenster.swift" && "$W/fenster" "http://127.0.0.1:8123/seite.html"
kill %1
