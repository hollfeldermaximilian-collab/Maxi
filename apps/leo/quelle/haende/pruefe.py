#!/usr/bin/env python3
"""python3 haende/pruefe.py <ordner>: Liegt die Handerkennung vollstaendig da, stimmt jede Pruefsumme, spricht der Arbeiter mit niemandem? Sagt sonst, was fehlt, und endet mit 1."""
import hashlib, json, pathlib, re, sys
o = pathlib.Path(sys.argv[1])
try:
    teile = {t['datei']: t['sha256'] for t in json.loads((o / 'inhalt.json').read_text('utf-8'))['teile']}
except (OSError, ValueError, KeyError, TypeError):
    raise SystemExit('inhalt.json fehlt oder ist unlesbar')
fehlt = [n for n in ('arbeiter.js',) if not (o / n).is_file()] + [n for n in ('werk.wasm', 'hand.wasm', 'kopf.wasm', 'koerper.wasm') if n not in teile or not (o / n).is_file() or hashlib.sha256((o / n).read_bytes()).hexdigest() != teile[n]]
if fehlt:
    raise SystemExit('fehlt oder ist beschaedigt: ' + ', '.join(fehlt))
if re.search(r'odml\.pa\.googleapis|gstatic\.com', (o / 'arbeiter.js').read_text('utf-8')):
    raise SystemExit('arbeiter.js nennt noch einen fremden Server')
