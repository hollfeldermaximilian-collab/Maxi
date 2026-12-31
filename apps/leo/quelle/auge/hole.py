#!/usr/bin/env python3
"""Baut das Auge: stellt den Ordner zusammen, mit dem L.E.O. auf dem Geraet Bilder freistellt und ihre Tiefe schaetzt.

python3 auge/hole.py <ziel> [--lager <ordner>] [--nur-code]

Holt drei freie Bausteine (Pruefsummen unten), rechnet die Gewichte auf acht Bit und legt sie gepackt ab:
  ort.js, ort.wasm   ONNX Runtime Web, MIT
  frei.wasm          Gegenstand vom Hintergrund trennen: silueta (U2-Net verkleinert), Apache 2.0
  tiefe.wasm         Tiefe schaetzen: Depth Anything V2 Small, Apache 2.0
  frei-klein.wasm    dieselben zwei fuer Geraete ohne tauglichen Grafikchip und fuers Handy: Sie rechnen durchgehend
  tiefe-klein.wasm   mit acht Bit, brauchen halb so viel Speicher und sind auf dem Prozessor schneller
  arbeiter.js        js/02-gestalt.js und auge/arbeiter.js in einer Datei
Die Endung .wasm steht nur fuer Binaerdaten. Braucht: numpy, onnx. Nichts davon gehoert ins Repository.
"""
import argparse, gzip, hashlib, io, json, pathlib, tarfile, urllib.request
hier = pathlib.Path(__file__).parent
ORT = '1.31.1'
QUELLEN = {
    'silueta.onnx': ('https://github.com/danielgatis/rembg/releases/download/v0.0.0/silueta.onnx', '75da6c8d2f8096ec743d071951be73b4a8bc7b3e51d9a6625d63644f90ffeedb'),
    'tiefe.onnx': ('https://github.com/fabio-sim/Depth-Anything-ONNX/releases/download/v2.0.0/depth_anything_v2_vits_dynamic.onnx', '46c4e8eeda3a27f34701831b6a2ec7753d7b38779b215acb5633424703deed8f'),
    'ort.tgz': (f'https://registry.npmjs.org/onnxruntime-web/-/onnxruntime-web-{ORT}.tgz', 'bdccdb9fbb9ab537247c0c734e9b1d2b1b338b4f2a09faa58f0dc1cfa27c312c'),
}
summe = lambda b: hashlib.sha256(b).hexdigest()


def holen(name, lager):
    adr, soll = QUELLEN[name]
    p = lager / name
    if not p.exists():
        lager.mkdir(parents=True, exist_ok=True)
        p.write_bytes(urllib.request.urlopen(adr, timeout=300).read())
    b = p.read_bytes()
    if summe(b) != soll:
        raise SystemExit(f'{name}: Pruefsumme stimmt nicht ({summe(b)})')
    return b


def freistellen(roh):
    """Die Datei rechnet mit ConvInteger, das kann kein Grafikchip. Daraus wird Conv; die Gewichte bleiben acht Bit und werden beim Laden einmal umgerechnet."""
    import onnx
    from onnx import helper as H, TensorProto as T
    m = onnx.load_from_string(roh)
    g, aus, wer = m.graph, {k: n for n in m.graph.node for k in n.output}, {}
    for n in g.node:
        for k in n.input:
            wer.setdefault(k, []).append(n)
    weg, neu, vorn = set(), {}, []
    for n in g.node:
        if n.op_type != 'ConvInteger':
            continue
        q = aus[n.input[0]]
        c = wer[n.output[0]][0]
        mal = wer[c.output[0]][0]
        assert (q.op_type, c.op_type, mal.op_type) == ('DynamicQuantizeLinear', 'Cast', 'Mul')
        s = aus[next(k for k in mal.input if k != c.output[0])]
        stufe = next(k for k in s.input if k != q.output[1])
        w, z = n.input[1], n.input[3]
        vorn += [H.make_node('Cast', [w], [w + '_a'], to=T.FLOAT), H.make_node('Cast', [z], [w + '_b'], to=T.FLOAT),
                 H.make_node('Sub', [w + '_a', w + '_b'], [w + '_c']), H.make_node('Mul', [w + '_c', stufe], [w + '_f'])]
        k = H.make_node('Conv', [q.input[0], w + '_f'], [mal.output[0]], name=n.name + '_g')
        k.attribute.extend(n.attribute)
        neu[id(n)] = k
        weg |= {id(c), id(mal), id(s), id(q)}
    rest = [neu.get(id(n), n) for n in g.node if id(n) not in weg]
    del g.node[:]
    g.node.extend(vorn + rest)
    del g.output[1:]
    noetig = {k for n in g.node for k in n.input}
    werte = [t for t in g.initializer if t.name in noetig]
    del g.initializer[:]
    g.initializer.extend(werte)
    ops = [p for p in m.opset_import if p.domain in ('', 'ai.onnx')]
    del m.opset_import[:]
    m.opset_import.extend(ops)
    onnx.checker.check_model(m)
    return m.SerializeToString()


def achtbit(roh):
    """Grosse Gewichte je Kanal auf acht Bit, beim Laden einmal zurueckgerechnet: ein Viertel der Groesse, Abweichung unter einem halben Prozent der Spanne."""
    import numpy as np
    import onnx
    from onnx import helper as H, numpy_helper as h, TensorProto as T
    m = onnx.load_from_string(roh)
    g, werte, vorn = m.graph, [], []
    for t in g.initializer:
        w = h.to_array(t)
        if t.data_type == T.FLOAT and w.ndim >= 2 and w.size > 4096:
            achse = tuple(range(1, w.ndim)) if w.ndim == 4 else tuple(range(w.ndim - 1))
            s = np.maximum(np.abs(w).max(axis=achse, keepdims=True), 1e-9) / 127
            werte += [h.from_array(np.round(w / s).clip(-127, 127).astype(np.int8), t.name + '_q'), h.from_array(s.astype(np.float32), t.name + '_s')]
            vorn += [H.make_node('Cast', [t.name + '_q'], [t.name + '_c'], to=T.FLOAT), H.make_node('Mul', [t.name + '_c', t.name + '_s'], [t.name])]
        else:
            werte.append(t)
    alt = list(g.node)
    del g.initializer[:]
    g.initializer.extend(werte)
    del g.node[:]
    g.node.extend(vorn + alt)
    return m.SerializeToString()


def nur_noetig(m):
    """Was zum ersten Ausgang nichts beitraegt, faellt weg."""
    g = m.graph
    del g.output[1:]
    soll, behalten = {g.output[0].name}, []
    for n in reversed(g.node):
        if soll & set(n.output):
            behalten.append(n)
            soll |= set(n.input)
    del g.node[:]
    g.node.extend(reversed(behalten))
    werte = [t for t in g.initializer if t.name in soll]
    del g.initializer[:]
    g.initializer.extend(werte)
    return m


def freistellen_klein(roh):
    """silueta rechnet von Haus aus mit acht Bit. Auf dem Prozessor bleibt es dabei, nur die sechs Nebenausgaenge fallen weg."""
    import onnx
    m = nur_noetig(onnx.load_from_string(roh))
    onnx.checker.check_model(m)
    return m.SerializeToString()


def tiefe_klein(roh):
    """Die grossen Matrizen rechnen mit acht Bit statt zurueckgerechnet zu werden: je Spalte eine eigene Stufe, die Eingabe bekommt ihre bei jedem Lauf."""
    import numpy as np
    import onnx
    from onnx import helper as H, numpy_helper as h, TensorProto as T
    m = onnx.load_from_string(roh)
    g = m.graph
    W, neu, fertig, mehr = {t.name: t for t in g.initializer}, [], set(), []
    for n in g.node:
        w = h.to_array(W[n.input[1]]) if n.op_type == 'MatMul' and n.input[1] in W else None
        if w is None or w.ndim != 2 or w.size <= 4096:
            neu.append(n)
            continue
        q, b = n.output[0], n.input[1]
        if b not in fertig:
            s = np.maximum(np.abs(w).max(axis=0), 1e-9) / 127
            mehr += [h.from_array(np.round(w / s).clip(-127, 127).astype(np.int8), b + '_q'), h.from_array(s.astype(np.float32), b + '_s')]
            fertig.add(b)
        neu += [H.make_node('DynamicQuantizeLinear', [n.input[0]], [q + '_e', q + '_m', q + '_n']), H.make_node('MatMulInteger', [q + '_e', b + '_q', q + '_n'], [q + '_i']),
                H.make_node('Cast', [q + '_i'], [q + '_f'], to=T.FLOAT), H.make_node('Mul', [q + '_m', b + '_s'], [q + '_k']), H.make_node('Mul', [q + '_f', q + '_k'], [q])]
    werte = [t for t in g.initializer if t.name not in fertig] + mehr
    del g.initializer[:]
    g.initializer.extend(werte)
    del g.node[:]
    g.node.extend(neu)
    return achtbit(m.SerializeToString())


def packen(b):
    a = io.BytesIO()
    with gzip.GzipFile(fileobj=a, mode='wb', compresslevel=9, mtime=0) as z:
        z.write(b)
    return a.getvalue()


def main():
    a = argparse.ArgumentParser()
    a.add_argument('ziel', type=pathlib.Path)
    a.add_argument('--lager', type=pathlib.Path, default=pathlib.Path.home() / '.cache' / 'leo-auge')
    a.add_argument('--nur-code', action='store_true')
    o = a.parse_args()
    o.ziel.mkdir(parents=True, exist_ok=True)
    code = (hier / 'arbeiter.js').read_text('utf-8').replace('/*GESTALT*/', (hier.parent / 'js' / '02-gestalt.js').read_text('utf-8').strip())
    (o.ziel / 'arbeiter.js').write_text(code, 'utf-8')
    if o.nur_code:
        return
    with tarfile.open(fileobj=io.BytesIO(holen('ort.tgz', o.lager))) as t:
        lies = lambda n: t.extractfile('package/dist/' + n).read()
        (o.ziel / 'ort.js').write_bytes(lies('ort.webgpu.bundle.min.mjs'))
        teile = {'ort.wasm': lies('ort-wasm-simd-threaded.asyncify.wasm')}
    s, t = holen('silueta.onnx', o.lager), holen('tiefe.onnx', o.lager)
    teile |= {'frei.wasm': freistellen(s), 'tiefe.wasm': achtbit(t), 'frei-klein.wasm': freistellen_klein(s), 'tiefe-klein.wasm': tiefe_klein(t)}
    liste = []
    for n, b in teile.items():
        z = packen(b)
        (o.ziel / n).write_bytes(z)
        liste.append({'datei': n, 'bytes': len(z), 'sha256': summe(z)})
        print(n, len(z), 'Bytes')
    (o.ziel / 'inhalt.json').write_text(json.dumps({'teile': liste, 'bytes': sum(t['bytes'] for t in liste)}), 'utf-8')


main()
