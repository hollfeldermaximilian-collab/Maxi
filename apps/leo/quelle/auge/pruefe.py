#!/usr/bin/env python3
"""python3 auge/pruefe.py <ordner>: Liegt das Auge vollstaendig da, und stimmt jede Pruefsumme? Sagt sonst, was fehlt, und endet mit 1."""
import hashlib, json, pathlib, sys
o = pathlib.Path(sys.argv[1])
try:
    teile = {t['datei']: t['sha256'] for t in json.loads((o / 'inhalt.json').read_text('utf-8'))['teile']}
except (OSError, ValueError, KeyError, TypeError):
    raise SystemExit('inhalt.json fehlt oder ist unlesbar')
fehlt = [n for n in ('arbeiter.js', 'ort.js') if not (o / n).is_file()] + [n for n in ('ort.wasm', 'frei.wasm', 'tiefe.wasm', 'frei-klein.wasm', 'tiefe-klein.wasm') if n not in teile or not (o / n).is_file() or hashlib.sha256((o / n).read_bytes()).hexdigest() != teile[n]]
if fehlt:
    raise SystemExit('fehlt oder ist beschaedigt: ' + ', '.join(fehlt))
