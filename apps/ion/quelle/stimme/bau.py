"""Baut Ions Stimme aus dem veröffentlichten Modell: kleiner, schneller und mit eigenen Sprechern.

Aufruf über hole.py. Allein: python3 -I bau.py <Modellordner> <Ordner von onnxruntime-web/dist> <Ziel>

Was geändert wird (die Lizenz des Modells verlangt den Hinweis, siehe apps/ion/LIZENZEN.md):
1. Der Schätzer rechnet nicht mehr fest beide Durchgänge (mit und ohne Vorgabe), sondern genau den verlangten.
   So lässt sich die Führung steuern und auf zwei Rechenkerne verteilen.
2. Die großen Matrizen rechnen mit acht Bit statt mit Fließkomma: Gewichte je Spalte fest, Eingänge bei jeder Rechnung neu
   skaliert. Faltungen der Breite 1 sind solche Matrizen. Im Browser gemessen rund anderthalbmal so schnell. Dafür fällt im
   Tonteil die feste Rundung der Zwischenwerte weg.
3. Die Sprecher sind Mischungen aus den mitgelieferten Stilen: keine Vorgabestimme, keine echte Person.
4. Alles ist gepackt und in Teile geschnitten. Jeder Teil ist ein gültiges, leeres WebAssembly-Modul
   mit den Daten in einem eigenen Abschnitt, weil claude.ai nur bekannte Dateiarten ausliefert.
"""
import hashlib, io, json, pathlib, shutil, sys, zlib

import numpy as np
import onnx
from onnx import TensorProto, helper, numpy_helper

HIER = pathlib.Path(__file__).resolve().parent
TEIL = 24_000_000  # Bytes je Datei, deutlich unter der Grenze von 32 MiB
V = '/vector_estimator/'


def acht_bit(m, ab=60_000):
    """Große Gewichte auf acht Bit je Ausgangszeile, davor ein Knoten, der sie zurückrechnet."""
    g = m.graph
    for i in list(g.initializer):
        a = numpy_helper.to_array(i)
        if a.dtype != np.float32 or a.nbytes < ab or a.ndim < 2:
            continue
        arten = {k.op_type for k in g.node if i.name in k.input}
        if arten == {'MatMul'}: achse = a.ndim - 1
        elif arten in ({'Gather'}, {'Conv'}): achse = 0
        else: continue
        weite = np.abs(a).max(axis=tuple(q for q in range(a.ndim) if q != achse))
        weite[weite == 0] = 1
        weite = (weite / 127).astype(np.float32)
        form = [1] * a.ndim; form[achse] = -1
        q = np.clip(np.round(a / weite.reshape(form)), -127, 127).astype(np.int8)
        n = i.name
        g.initializer.remove(i)
        g.initializer.extend([numpy_helper.from_array(q, n + '_a'), numpy_helper.from_array(weite, n + '_s'),
                              numpy_helper.from_array(np.zeros(len(weite), np.int8), n + '_n')])
        g.node.insert(0, helper.make_node('DequantizeLinear', [n + '_a', n + '_s', n + '_n'], [n], name='DQ_' + n, axis=achse))
    return m


def rohwert(name, vorrat, knoten):
    """Gewicht als Fließkomma, auch wenn es gepackt hinter einem DequantizeLinear liegt; sonst None."""
    if name in vorrat: return numpy_helper.to_array(vorrat[name]).astype(np.float32)
    n = knoten.get(name)
    if n is None or n.op_type != 'DequantizeLinear' or any(q not in vorrat for q in n.input): return None
    a, s = (numpy_helper.to_array(vorrat[q]).astype(np.float32) for q in n.input[:2])
    z = numpy_helper.to_array(vorrat[n.input[2]]).astype(np.float32) if len(n.input) > 2 else np.float32(0)
    achse = next((helper.get_attribute_value(x) for x in n.attribute if x.name == 'axis'), 1)
    if s.size > 1:
        form = [1] * a.ndim; form[achse] = -1
        s = s.reshape(form); z = z.reshape(form) if z.size > 1 else z
    return (a - z) * s


def ohne_zwischenrundung(m):
    """Der Tonteil kommt mit fest auf acht Bit gerundeten Zwischenwerten. Ohne sie klingt er messbar natürlicher."""
    aus = {o: n for n in m.graph.node for o in n.output}
    ersatz = {n.output[0]: aus[n.input[0]].input[0] for n in m.graph.node
              if n.op_type == 'DequantizeLinear' and n.input[0] in aus and aus[n.input[0]].op_type == 'QuantizeLinear'}
    for n in m.graph.node:
        for i, q in enumerate(n.input):
            while q in ersatz: q = ersatz[q]
            n.input[i] = q
    return m


def spitzen():
    """Größter Betrag je Kanal am Eingang der Faltungen des Tonteils, gemessen an acht gesprochenen Sätzen mit allen drei Stimmen.
    Ein Zeichen je Kanal, „P“ ist 1, vier Zeichen weiter ist das Doppelte."""
    zeilen = (z.split(' ') for z in (HIER / 'spitzen.txt').read_text('ascii').splitlines())
    return {n: 2 ** ((np.frombuffer(z.encode(), np.uint8).astype(np.float32) - 80) / 4) for n, z in zeilen}


def rechne_acht_bit(m, laut={}, ab=60_000):
    """Große Matrizen und Faltungen der Breite 1 als DynamicQuantizeLinear, MatMulInteger, Cast, Mul. Das Rechenwerk fasst das zusammen.
    Der Eingang bekommt dabei eine einzige Teilung für alle Kanäle. Wo wenige laute Kanäle alles andere in der Rundung verschwinden ließen
    (im Tonteil hört man das als Rauschen in den Pausen), gleicht „laut“ sie vorher an und die Gewichte nehmen es zurück."""
    g = m.graph
    vorrat, knoten = {i.name: i for i in g.initializer}, {o: n for n in g.node for o in n.output}
    neu, da = [], {}
    lege = lambda name, werte: g.initializer.append(numpy_helper.from_array(werte, name))
    def matrix(ein, name, w, raus):
        """raus = ein @ w; w hat die Form (Eingang, Ausgang)"""
        k = raus + '_'; q = next((q for n, q in laut.items() if f'.{n}.weight' in name), None)
        if q is not None:
            gewicht = np.maximum(np.abs(w).max(axis=1), 1e-6); s = q ** .65 / gewicht ** .35; s = (s / np.exp(np.log(s).mean())).astype(np.float32)
            lege(k + 'l', 1 / s); neu.append(helper.make_node('Mul', [ein, k + 'l'], [k + 'e'])); ein = k + 'e'; w = w * s[:, None]
        if name not in da:
            weite = np.abs(w).max(axis=0); weite[weite == 0] = 1; weite = (weite / 127).astype(np.float32)
            da[name] = name + '_a', name + '_s'
            lege(da[name][0], np.clip(np.round(w / weite), -127, 127).astype(np.int8)); lege(da[name][1], weite)
        a, s = da[name]
        neu.extend([helper.make_node('DynamicQuantizeLinear', [ein], [k + 'q', k + 'qs', k + 'qz']),
                    helper.make_node('MatMulInteger', [k + 'q', a, k + 'qz'], [k + 'i']), helper.make_node('Cast', [k + 'i'], [k + 'f'], to=TensorProto.FLOAT),
                    helper.make_node('Mul', [k + 'qs', s], [k + 'ss']), helper.make_node('Mul', [k + 'f', k + 'ss'], [raus])])
    for n in g.node:
        w = None
        if n.op_type == 'MatMul':
            w = rohwert(n.input[1], vorrat, knoten)
            if w is not None and w.ndim == 2 and w.nbytes >= ab: matrix(n.input[0], n.input[1], w, n.output[0]); continue
        elif n.op_type == 'Conv':
            art = {x.name: helper.get_attribute_value(x) for x in n.attribute}
            if list(art.get('kernel_shape', [])) == [1] and art.get('group', 1) == 1 and not any(art.get('pads', [0])) and list(art.get('strides', [1])) == [1]:
                w = rohwert(n.input[1], vorrat, knoten)
                b = rohwert(n.input[2], vorrat, knoten) if len(n.input) > 2 and n.input[2] else None
            if w is not None and w.nbytes >= ab and (b is not None or len(n.input) < 3):
                k = n.output[0]
                neu.append(helper.make_node('Transpose', [n.input[0]], [k + '_t'], perm=[0, 2, 1]))
                matrix(k + '_t', n.input[1], w[:, :, 0].T, k + '_m')
                if b is not None:
                    if n.input[2] + '_b' not in da: da[n.input[2] + '_b'] = 1; lege(n.input[2] + '_b', b.reshape(-1))
                    neu.append(helper.make_node('Add', [k + '_m', n.input[2] + '_b'], [k + '_p']))
                neu.append(helper.make_node('Transpose', [k + ('_p' if b is not None else '_m')], [k], perm=[0, 2, 1])); continue
        neu.append(n)
    behalte(g, neu)
    onnx.checker.check_model(m)
    return m


def behalte(g, knoten):
    """Nur, was zu den Ausgängen beiträgt"""
    braucht, bleibt = {o.name for o in g.output}, []
    for n in reversed(knoten):
        if any(o in braucht for o in n.output): bleibt.append(n); braucht.update(q for q in n.input if q)
    bleibt.reverse()
    werte = [i for i in g.initializer if i.name in braucht]
    del g.node[:], g.initializer[:], g.value_info[:]
    g.node.extend(bleibt); g.initializer.extend(werte)


def freier_schaetzer(m):
    """Nimmt die fest eingebaute Verdopplung heraus. Eingänge x,t,text,schl,wert,xm,tm; Ausgang v (die Richtung)."""
    g = m.graph
    vorgabe = {i.name: i for i in g.initializer}
    ersatz = {V + 'Tile_1_output_0': 'x', V + 'Tile_3_output_0': 'xm', V + 'Tile_4_output_0': 'tm', V + 'Tile_2_output_0': 't3',
              V + 'Concat_5_output_0': 'text', V + 'Concat_7_output_0': 'wert', V + 'Concat_6_output_0': 'schl'}
    gefunden = set()
    for n in g.node:
        for i, q in enumerate(n.input):
            if q in ersatz: n.input[i] = ersatz[q]; gefunden.add(q)
    if gefunden != set(ersatz): raise SystemExit('Der Schätzer ist anders aufgebaut als erwartet: ' + str(set(ersatz) - gefunden))
    wert = lambda name: numpy_helper.to_array(vorgabe[name])
    eins = lambda teil: next(numpy_helper.to_array(i) for k, i in vorgabe.items() if teil in k)
    schl0 = next(n for n in g.node if n.output[0] == V + 'Expand_2_output_0').input[0]
    leer = dict(schl=wert(V + 'Expand_output_0'), schl0=wert(schl0), wert0=eins('uncond_masker.style_value_special_token'),
                text0=eins('uncond_masker.text_special_token'))
    aus = next(n.output[0] for n in g.node if n.output[0].endswith('proj_out/Mul_output_0'))
    f = lambda n, s: helper.make_tensor_value_info(n, TensorProto.FLOAT, s)
    del g.input[:], g.output[:], g.value_info[:]
    g.input.extend([f('x', ['b', 144, 'l']), f('t', ['b']), f('text', ['b', 256, 'z']), f('schl', ['b', 50, 256]),
                    f('wert', ['b', 50, 256]), f('xm', ['b', 1, 'l']), f('tm', ['b', 1, 'z'])])
    g.output.append(f('v', ['b', 144, 'l']))
    g.initializer.append(numpy_helper.from_array(np.array([-1, 1, 1], dtype=np.int64), 'form_t'))
    g.node.insert(0, helper.make_node('Reshape', ['t', 'form_t'], ['t3'], name='t_form'))
    g.node.append(helper.make_node('Identity', [aus], ['v'], name='raus'))
    behalte(g, list(g.node))
    onnx.checker.check_model(m)
    return m, leer


def sprecher(datei, stimmen):
    """voice.bin des Modells: 6 Zahlen Kopf, dann je Sprecher Klang (50x256) und Rhythmus (8x16). Liefert die Mischungen."""
    b = pathlib.Path(datei).read_bytes()
    k = np.frombuffer(b[:48], dtype=np.int64); a = np.frombuffer(b[48:], dtype=np.float32)
    n = int(k[0] * k[1] * k[2])
    klang, takt = a[:n].reshape(k[:3]), a[n:].reshape(k[3:])
    mische = lambda t, art: sum(t[int(i)] * w for i, w in art.items()).astype(np.float32)
    return [(mische(klang, s['klang']), mische(takt, s.get('takt', s['klang']))) for s in stimmen]


def fuer_sherpa(ziel, gemischt):
    """Dieselben Sprecher im Format von sherpa-onnx, für die eigene App auf Mac und iPhone (sid 0, 1, 2)."""
    n = len(gemischt)
    kopf = np.array([n, 50, 256, n, 8, 16], dtype=np.int64).tobytes()
    pathlib.Path(ziel).write_bytes(kopf + b''.join(k.tobytes() for k, _ in gemischt) + b''.join(t.tobytes() for _, t in gemischt))


def modul(daten, name=b'stimme'):
    """Gültiges WebAssembly-Modul ohne Code: Kennung, Fassung 1, ein eigener Abschnitt (Art 0) mit den Daten."""
    def leb(n):
        o = b''
        while True:
            n, r = n >> 7, n & 127
            o += bytes([r | (128 if n else 0)])
            if not n: return o
    inhalt = leb(len(name)) + name + daten
    return b'\0asm\1\0\0\0' + b'\0' + leb(len(inhalt)) + inhalt


def baue(modell, ort, ziel):
    modell, ort, ziel = map(pathlib.Path, (modell, ort, ziel))
    plan = json.loads((HIER / 'stimmen.json').read_text('utf-8'))
    lade = lambda n: onnx.load(str(modell / f'{n}.int8.onnx'))
    schaetzer, leer = freier_schaetzer(lade('vector_estimator'))
    misch = sprecher(modell / 'voice.bin', plan['stimmen'])
    text = lambda m: m.SerializeToString(deterministic=True)
    stuecke = {
        'wasm': (ort / 'ort-wasm-simd-threaded.wasm').read_bytes(),
        'dauer': text(acht_bit(rechne_acht_bit(lade('duration_predictor')))),
        'text': text(acht_bit(rechne_acht_bit(lade('text_encoder')))),
        'bild': text(acht_bit(rechne_acht_bit(schaetzer))),
        'ton': text(acht_bit(rechne_acht_bit(ohne_zwischenrundung(lade('vocoder')), spitzen()))),
        'zeichen': (modell / 'unicode_indexer.bin').read_bytes(),
        'leer': b''.join(leer[k].astype(np.float32).tobytes() for k in ('schl', 'schl0', 'wert0', 'text0')),
        'stile': b''.join(k.tobytes() + t.tobytes() for k, t in misch),
    }
    ziel.mkdir(parents=True, exist_ok=True)
    for alt in ziel.glob('teil*.wasm'): alt.unlink()
    band, liste = io.BytesIO(), {}
    for n, b in stuecke.items():
        z = zlib.compress(b, 9)
        liste[n] = dict(ab=band.tell(), bytes=len(z), roh=len(b), sha256=hashlib.sha256(b).hexdigest())
        band.write(z)
    alles, teile = band.getvalue(), []
    for i in range(0, len(alles), TEIL):
        d = modul(alles[i:i + TEIL]); name = f'teil{len(teile) + 1}.wasm'
        (ziel / name).write_bytes(d)
        teile.append(dict(datei=name, bytes=len(d), daten=len(alles[i:i + TEIL]), sha256=hashlib.sha256(d).hexdigest()))
    shutil.copyfile(ort / 'ort.wasm.bundle.min.mjs', ziel / 'ort.js')
    shutil.copyfile(HIER / 'arbeiter.js', ziel / 'arbeiter.js')
    inhalt = dict(bytes=sum(t['bytes'] for t in teile), teile=teile, stuecke=liste,
                  stimmen=[{k: w for k, w in s.items() if k not in ('klang', 'takt')} for s in plan['stimmen']], rechnen=plan['rechnen'])
    (ziel / 'inhalt.json').write_text(json.dumps(inhalt, ensure_ascii=False, indent=1) + '\n', 'utf-8')
    fuer_sherpa(ziel / 'voice-ion.nativ', misch)
    return {n: s['sha256'] for n, s in liste.items()}


if __name__ == '__main__':
    if len(sys.argv) != 4: raise SystemExit(__doc__)
    print(json.dumps(baue(*sys.argv[1:]), indent=1))
