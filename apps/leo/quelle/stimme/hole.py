#!/usr/bin/env python3
"""Holt das Sprachmodell und das Rechenwerk, prüft beides und baut daraus apps/leo/stimme/.

python3 hole.py [Ziel]      Vorgabe für das Ziel: apps/leo/stimme

Braucht einmalig rund 250 MB Platz, Netz zu github.com und registry.npmjs.org und die Pakete onnx und numpy:
    python3 -m venv umgebung && umgebung/bin/pip install onnx numpy && umgebung/bin/python hole.py
Die fertigen Dateien (zusammen rund 88 MB) gehören nicht ins Repo, sondern neben index.html auf den Server.
"""
import hashlib, pathlib, sys, tarfile, tempfile, urllib.request

HIER = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HIER))
import bau

MODELL = dict(url='https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/sherpa-onnx-supertonic-3-tts-int8-2026-05-11.tar.bz2',
              bytes=128_774_318, sha256='82fa96f91c4ef8abaae3a14a3f4153facf88bed821d1f7331cec2700f432c427',
              nur=['duration_predictor.int8.onnx', 'text_encoder.int8.onnx', 'vector_estimator.int8.onnx', 'vocoder.int8.onnx', 'voice.bin', 'unicode_indexer.bin'])
RECHENWERK = dict(url='https://registry.npmjs.org/onnxruntime-web/-/onnxruntime-web-1.31.1.tgz',
                  bytes=34_586_352, sha256='bdccdb9fbb9ab537247c0c734e9b1d2b1b338b4f2a09faa58f0dc1cfa27c312c',
                  nur=['ort.wasm.bundle.min.mjs', 'ort-wasm-simd-threaded.wasm'])
# Prüfsummen der gebauten Stücke: So fällt auf, wenn ein anderes onnx-Paket etwas anderes baut. „stile“ hängt von stimmen.json ab.
SOLL = {'wasm': '4b884c203b0fa48d057be3332c65513ff85aa3c5bddd6946acc0fab7ecda001d',
        'dauer': 'fa812b6c09d5feff3bd9f14f5c87c1849f9662ba613fe6b277f9ba2c81d98437',
        'text': 'd052f989f823e6afba8e7b0e0bf21590ad07eb69738eced7109383e2f700ad7e',
        'bild': '61de87697142fb988f0e988611a6a435f132318d265bf02eeb688e65d28e2dbb',
        'ton': 'e923d60f53f95eb1ce235f1dc33ec56d9c057823c96fa6f8acf98f32b0da6152',
        'zeichen': '8402ca48e5189a8950138580b0fff64db6f072f24ac07cd54ba8b2fbb9883b30',
        'leer': 'f82fe6e723c2c3c7d2932186c91fc8c69ce041ebd17beda4a2bd0d171d540731'}


def lade(was, ordner):
    """Lädt ein Archiv, vergleicht Größe und Prüfsumme und holt nur die genannten Dateien heraus, ohne deren Pfaden zu trauen."""
    datei = ordner / was['url'].rsplit('/', 1)[1]; summe, n = hashlib.sha256(), 0
    print('lade', datei.name, flush=True)
    with urllib.request.urlopen(was['url'], timeout=120) as r, datei.open('wb') as f:
        while b := r.read(1 << 20):
            f.write(b); summe.update(b); n += len(b)
            if n > was['bytes']: break
    if n != was['bytes'] or summe.hexdigest() != was['sha256']: raise SystemExit(f'{datei.name}: Prüfsumme stimmt nicht, abgebrochen.')
    ziel = ordner / (datei.name + '.inhalt'); ziel.mkdir(); offen = set(was['nur'])
    with tarfile.open(datei) as t:
        for m in t:
            name = m.name.rsplit('/', 1)[-1]
            if m.isfile() and name in offen: (ziel / name).write_bytes(t.extractfile(m).read()); offen.discard(name)
    if offen: raise SystemExit(f'{datei.name}: es fehlt {", ".join(sorted(offen))}')
    datei.unlink()
    return ziel


if __name__ == '__main__':
    if len(sys.argv) > 2 or sys.argv[1:2] in (['-h'], ['--help']): raise SystemExit(__doc__)
    ziel = pathlib.Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else HIER.parent.parent / 'stimme'
    with tempfile.TemporaryDirectory(prefix='ion-stimme-') as t:
        t = pathlib.Path(t); ist = bau.baue(lade(MODELL, t), lade(RECHENWERK, t), ziel)
    anders = [n for n, s in SOLL.items() if ist[n] != s]
    if anders: print('Hinweis: anders gebaut als beim Prüfen der Stimme:', ', '.join(anders))
    for p in sorted(ziel.iterdir()): print(f'{p.stat().st_size:>12,}  {p.name}'.replace(',', '.'))
