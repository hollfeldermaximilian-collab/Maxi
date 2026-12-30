#!/usr/bin/env python3
"""Holt das deutsche Hörmodell und das Rechenwerk, prüft beides und packt daraus apps/leo/gehoer/.

python3 hole.py [Ziel]      Vorgabe für das Ziel: apps/leo/gehoer

Braucht Netz zu github.com und registry.npmjs.org, sonst nichts. Die fertigen Dateien (rund 60 MB) gehören nicht ins Repo,
sondern neben index.html auf den Server. Am Modell wird nichts geändert, es wird nur gepackt und in Teile geschnitten:
Jeder Teil ist ein gültiges, leeres WebAssembly-Modul mit den Daten in einem eigenen Abschnitt, weil claude.ai nur bekannte Dateiarten ausliefert.
"""
import hashlib, importlib.util, json, pathlib, shutil, sys, tempfile, zlib

HIER = pathlib.Path(__file__).resolve().parent
TEIL = 24_000_000
MODELL = dict(url='https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-streaming-zipformer-de-kroko-2025-08-06.tar.bz2',
              bytes=57_565_698, sha256='9e27b783c20e67b0d0f13a258c1861fce199917c969d9176a438bee38df64962',
              nur=['encoder.onnx', 'decoder.onnx', 'joiner.onnx', 'tokens.txt'])


def modul(daten, name=b'gehoer'):
    def leb(n):
        o = bytearray()
        while True:
            b = n & 127; n >>= 7
            o.append(b | (128 if n else 0))
            if not n: return bytes(o)
    k = leb(len(name)) + name
    return b'\0asm\1\0\0\0' + b'\0' + leb(len(k) + len(daten)) + k + daten


def packe(modell, ort, ziel):
    ziel.mkdir(parents=True, exist_ok=True)
    for alt in ziel.glob('teil*.wasm'): alt.unlink()
    band, liste = bytearray(), {}
    for n, p in dict(wasm=ort / 'ort-wasm-simd-threaded.wasm', kodierer=modell / 'encoder.onnx', dekodierer=modell / 'decoder.onnx', verbinder=modell / 'joiner.onnx', zeichen=modell / 'tokens.txt').items():
        b = p.read_bytes(); z = zlib.compress(b, 9)
        liste[n] = dict(ab=len(band), bytes=len(z), roh=len(b), sha256=hashlib.sha256(b).hexdigest()); band += z
    teile = []
    for i in range(0, len(band), TEIL):
        d = modul(bytes(band[i:i + TEIL])); name = f'teil{len(teile) + 1}.wasm'; (ziel / name).write_bytes(d)
        teile.append(dict(datei=name, bytes=len(d), daten=len(band[i:i + TEIL]), sha256=hashlib.sha256(d).hexdigest()))
    (ziel / 'inhalt.json').write_text(json.dumps(dict(bytes=sum(t['bytes'] for t in teile), teile=teile, stuecke=liste), indent=1), encoding='utf-8')
    shutil.copy(ort / 'ort.wasm.bundle.min.mjs', ziel / 'ort.js')
    for n in ('arbeiter.js', 'kern.js', 'ton.js'): shutil.copy(HIER / n, ziel / n)


if __name__ == '__main__':
    if len(sys.argv) > 2 or sys.argv[1:2] in (['-h'], ['--help']): raise SystemExit(__doc__)
    ziel = pathlib.Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else HIER.parent.parent / 'gehoer'
    # Laden, Prüfen und das Rechenwerk sind dieselben wie bei der Stimme
    sys.modules.setdefault('bau', type(sys)('bau')); q = importlib.util.spec_from_file_location('stimmholer', HIER.parent / 'stimme' / 'hole.py'); h = importlib.util.module_from_spec(q); q.loader.exec_module(h)
    with tempfile.TemporaryDirectory(prefix='ion-gehoer-') as t:
        t = pathlib.Path(t); packe(h.lade(MODELL, t), h.lade(h.RECHENWERK, t), ziel)
    for p in sorted(ziel.iterdir()): print(f'{p.stat().st_size:>12,}  {p.name}'.replace(',', '.'))
