#!/usr/bin/env python3
"""Baut die Handerkennung: stellt den Ordner zusammen, mit dem L.E.O. auf dem Geraet Haende, Kopf und Koerperhaltung vor der Kamera findet.

python3 haende/hole.py <ziel> [--lager <ordner>] [--nur-code]

Holt vier freie Bausteine (Pruefsummen unten) und legt sie gepackt ab:
  arbeiter.js        MediaPipe Tasks Vision mit Lader und haende/arbeiter.js in einer Datei, Apache 2.0
  werk.wasm          MediaPipe Tasks Vision, Rechenwerk, Apache 2.0
  hand.wasm          Hand Landmarker (21 Punkte je Hand), Apache 2.0
  kopf.wasm          BlazeFace Short Range (wo ein Gesicht ist, nicht wessen), Apache 2.0
  koerper.wasm       Pose Landmarker lite, BlazePose GHUM (33 Punkte des Koerpers fuer den Formcheck), Apache 2.0. Wird erst geladen, wenn jemand den Formcheck will.
Die Endung .wasm steht nur fuer Binaerdaten. Die Bibliothek meldet ihre Nutzung sonst an einen Server von Google; diese Stelle
wird hier stillgelegt, und der Arbeiter spricht ohnehin nur mit seinem eigenen Ordner. Nichts davon gehoert ins Repository.
"""
import argparse, gzip, hashlib, io, json, pathlib, re, tarfile, urllib.request
hier = pathlib.Path(__file__).parent
V = '1.5.0'
MODELL = 'https://storage.googleapis.com/mediapipe-models/'
QUELLEN = {
    'vision.tgz': (f'https://registry.npmjs.org/@mediapipe/tasks-vision/-/tasks-vision-{V}.tgz', 'a7c5ae711487d0d68b30d8d725d8fd468f89b3573a80d37d22879cab57db1350'),
    'hand.task': (MODELL + 'hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task', 'fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1'),
    'kopf.tflite': (MODELL + 'face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite', 'b4578f35940bf5a1a655214a1cce5cab13eba73c1297cd78e1a04c2380b0152f'),
    'koerper.task': (MODELL + 'pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task', '59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a'),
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


def genau(text, alt, neu):
    """ersetzt genau eine Stelle; steht sie nicht genau einmal da, hat sich die Bibliothek geaendert"""
    if text.count(alt) != 1:
        raise SystemExit(f'Stelle {text.count(alt)}-mal gefunden: {alt[:60]}')
    return text.replace(alt, neu)


def bibliothek(lies):
    b = re.sub(r'\n?//# sourceMappingURL=\S+\s*$', '', lies('vision_bundle.mjs').decode('utf-8'))
    # die Nutzungsmeldung an den Hersteller: Absender stilllegen und Adresse streichen
    b = genau(b, 'async send(t,e,r){', 'async send(t,e,r){e?.();return;')
    b = genau(b, 'https://odml.pa.googleapis.com/v1/log', '')
    b = genau(b, 'https://www.gstatic.com/mediapipe/tasks-{task}/' + V, '.')
    m = re.search(r'export\{([^}]*)\};?\s*$', b)
    namen = dict(reversed(p.strip().split(' as ')) for p in m[1].split(','))
    b = b[:m.start()] + 'return{' + ','.join(f'{n}:{namen[n]}' for n in ('HandLandmarker', 'FaceDetector', 'PoseLandmarker')) + '}'
    if re.search(r'https?://', b):
        raise SystemExit('In der Bibliothek steht noch eine fremde Adresse')
    l = lies('wasm/vision_wasm_internal.js').decode('utf-8')
    return f'const LADER=(()=>{{{l}\nreturn ModuleFactory}})();\nconst{{HandLandmarker,FaceDetector,PoseLandmarker}}=(()=>{{{b}}})();'


def packen(b):
    a = io.BytesIO()
    with gzip.GzipFile(fileobj=a, mode='wb', compresslevel=9, mtime=0) as z:
        z.write(b)
    return a.getvalue()


def main():
    a = argparse.ArgumentParser()
    a.add_argument('ziel', type=pathlib.Path)
    a.add_argument('--lager', type=pathlib.Path, default=pathlib.Path.home() / '.cache' / 'leo-haende')
    a.add_argument('--nur-code', action='store_true')
    o = a.parse_args()
    o.ziel.mkdir(parents=True, exist_ok=True)
    with tarfile.open(fileobj=io.BytesIO(holen('vision.tgz', o.lager))) as t:
        lies = lambda n: t.extractfile('package/' + n).read()
        code = genau((hier / 'arbeiter.js').read_text('utf-8'), '/*BIBLIOTHEK*/', bibliothek(lies))
        (o.ziel / 'arbeiter.js').write_text(code, 'utf-8')
        print('arbeiter.js', len(code.encode('utf-8')), 'Bytes')
        if o.nur_code:
            return
        teile = {'werk.wasm': lies('wasm/vision_wasm_internal.wasm'), 'hand.wasm': holen('hand.task', o.lager), 'kopf.wasm': holen('kopf.tflite', o.lager), 'koerper.wasm': holen('koerper.task', o.lager)}
    liste = []
    for n, b in teile.items():
        z = packen(b)
        (o.ziel / n).write_bytes(z)
        liste.append({'datei': n, 'bytes': len(z), 'sha256': summe(z)})
        print(n, len(z), 'Bytes')
    (o.ziel / 'inhalt.json').write_text(json.dumps({'teile': liste, 'bytes': sum(t['bytes'] for t in liste)}), 'utf-8')


main()
