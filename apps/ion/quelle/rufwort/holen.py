#!/usr/bin/env python3
"""Stellt die Dateien bereit, die „Hey Ion“ braucht. Braucht nur Python 3.8, kein Paket.

python3 -I holen.py [Ziel] [--netz embedding_model.onnx]      Ziel: Vorgabe ist der Ordner aus/ neben dieser Datei

  Ziel/rufwort/ruf-arbeiter.js, Ziel/rufwort/ruf.wasm    Webseite: so neben index.html ausliefern (Rechnung und Gewichte in einer Datei)
  Ziel/ruf.bin                                           Apps: ins Bündel, dazu ruf.c, ruf.h und Rufwort.swift übersetzen

Die Gewichte haben zwei Teile: das Merkmalsnetz von Google (Apache-2.0, wird hier geladen und an seiner Prüfsumme erkannt) und den
eigenen Kopf aus kopf.json (selbst gelernt, liegt bei)."""
import base64, hashlib, json, os, pathlib, struct, sys, tempfile, urllib.request
HIER = pathlib.Path(__file__).resolve().parent
QUELLE = 'https://github.com/dscripka/openWakeWord/releases/download/v0.5.1/embedding_model.onnx'
SOLL, GROESSE = '70d164290c1d095d1d4ee149bc5e00543250a7316b59f31d056cff7bd3075c1f', 1326578
TEILE = ['mu', 'sd', 'e', 'eb', 'w0', 'b0', 'w1', 'b1', 'w2', 'b2', 'o', 'ob']


def zahl(b, i):                               # Zahl veränderlicher Länge (Protocol Buffers)
    w = s = 0
    while True:
        x = b[i]; i += 1; w |= (x & 127) << s; s += 7
        if x < 128: return w, i


def felder(b):
    i = 0
    while i < len(b):
        k, i = zahl(b, i); art = k & 7
        if art == 0: v, i = zahl(b, i)
        elif art == 1: v = b[i:i + 8]; i += 8
        elif art == 2: n, i = zahl(b, i); v = b[i:i + n]; i += n
        elif art == 5: v = b[i:i + 4]; i += 4
        else: raise ValueError('kein ONNX')
        yield k >> 3, v


def netz(b):
    """Gewichte aller Faltungen in Rechenreihenfolge, als 16-Bit-Kommazahlen"""
    g = next(v for k, v in felder(b) if k == 7); werte, folge = {}, []
    for k, v in felder(g):
        if k == 5:
            t = list(felder(v)); name = next(w for n, w in t if n == 8).decode(); roh = b''.join(w for n, w in t if n == 9) or b''.join(w if isinstance(w, (bytes, bytearray)) else b'' for n, w in t if n == 4); werte[name] = (next((w for n, w in t if n == 2), 0), roh)
        elif k == 1:
            t = list(felder(v))
            if next(w for n, w in t if n == 4) == b'Conv': folge += [w.decode() for n, w in t if n == 1][1:]
    aus = b''
    for n in folge:
        art, roh = werte[n]; assert art == 1, n; z = len(roh) // 4; aus += struct.pack(f'<{z}e', *struct.unpack(f'<{z}f', roh))
    assert len(aus) == 2 * 328128, 'anderes Netz'; return aus


def summe(b):
    h = 2166136261
    for x in b: h = ((h ^ x) * 16777619) & 0xFFFFFFFF
    return h


def packen(onnx, kopf):
    """Datei für ruf_laden(): Kennung, Fassung, Länge, Prüfsumme, Schwelle, Schwelle für unsichere Rufe, dann Netz und Kopf als 16-Bit-Kommazahlen"""
    n = netz(onnx); neu = base64.b64decode(kopf.get('netz', '')); r = n[:len(n) - len(neu)] + neu + b''.join(base64.b64decode(kopf['werte'][k]) for k in TEILE)      # neu: die letzten Schichten, für „Hey Ion“ weitergelernt
    return struct.pack('<4sIIIff', b'IONR', 3, len(r) + 24, summe(r), kopf['schwelle'], kopf['unsicher']) + r


def einbetten(wasm, name, inhalt):
    """Gewichte als eigenen Abschnitt an das Programm hängen; Browser überlesen ihn beim Übersetzen"""
    leb = lambda n: bytes([n]) if n < 128 else bytes([n & 127 | 128]) + leb(n >> 7)
    n = name.encode(); r = leb(len(n)) + n + inhalt; return wasm + b'\0' + leb(len(r)) + r


def netz_holen(pfad=None):
    if pfad: b = pathlib.Path(pfad).read_bytes()
    else:
        with urllib.request.urlopen(QUELLE, timeout=60) as a: b = a.read(GROESSE + 1)
    if len(b) != GROESSE or hashlib.sha256(b).hexdigest() != SOLL: raise SystemExit('Das Merkmalsnetz hat nicht die erwartete Prüfsumme. Nichts geschrieben.')
    return b


def main(a):
    da = a.pop(a.index('--netz') + 1) if '--netz' in a else None; a = [x for x in a if x != '--netz']; ziel = pathlib.Path(a[0] if a else HIER / 'aus'); kopf = json.loads((HIER / 'kopf.json').read_text(encoding='utf-8'))
    g = packen(netz_holen(da), kopf)
    if kopf.get('ruf.bin') and hashlib.sha256(g).hexdigest() != kopf['ruf.bin']: raise SystemExit('ruf.bin hat nicht die erwartete Prüfsumme. Nichts geschrieben.')
    for n, b in {'ruf.bin': g, 'rufwort/ruf.wasm': einbetten((HIER / 'ruf.wasm').read_bytes(), 'ion.ruf', g), 'rufwort/ruf-arbeiter.js': (HIER / 'ruf-arbeiter.js').read_bytes()}.items():
        z = ziel / n; z.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.NamedTemporaryFile(dir=z.parent, delete=False) as f: f.write(b)
        os.chmod(f.name, 0o644); os.replace(f.name, z); print(f'{hashlib.sha256(b).hexdigest()}  {len(b):7d}  {z}')


if __name__ == '__main__': main(sys.argv[1:])
