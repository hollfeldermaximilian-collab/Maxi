"""Echte Sprache aus freien Sammlungen zurechtlegen. Alles bleibt außerhalb des Repos; ins Modell geht nur, was lernen.py daraus zieht.

FLEURS de_de (CC BY 4.0), Archiv: https://storage.googleapis.com/xtreme_translations/FLEURS102/de_de.tar.gz
  python -I sammeln.py fleurs <entpackter Ordner de_de> <Ordner daten>              nach Sätzen getrennt: üben und prüfen
  curl …/FLEURS102/en_us.tar.gz | python -I sammeln.py fremd <Ziel.npz> <Stunden>     andere Sprachen nur zum Üben, als Strom (hört auf, wenn es reicht)
MSWC, Multilingual Spoken Words Corpus (CC BY 4.0), Archive: https://storage.googleapis.com/public-datasets-mswc/{audio,alignments,splits}/<Sprache>.tar.gz
  curl <audio> | python -I sammeln.py worte <neuer Ordner> <Anteil Zufall> <wort[:höchstens]> …      gesuchte Wörter und eine Zufallsauswahl behalten
  curl <alignments> | gzip -dc | python -I sammeln.py grenzen <Ordner>/liste.tsv <daten>/grenzen_<Sprache>.tsv      wo im Ausschnitt das Wort liegt
  python -I sammeln.py entpacken <Ordner> <splits.csv oder -> <grenzen.tsv oder -> <Ziel.npz> [alles|wort|zufall] [Teil] [von]"""
import sys, os, io, csv, re, time, zlib, tarfile, collections, numpy as np
R = 16000


def fleurs(q, z):
    import soundfile as sf
    T = {k: ([], []) for k in ('ueben', 'pruefen')}
    for teil in ('train', 'dev', 'test'):
        for l in open(f'{q}/{teil}.tsv', encoding='utf8'):
            f = l.rstrip('\n').split('\t'); k = 'pruefen' if teil != 'train' or zlib.crc32(f[2].encode()) % 100 < 38 else 'ueben'
            x, r = sf.read(f'{q}/audio/{teil}/{f[1]}', dtype='float32'); assert r == R; T[k][0].append((x * 32767).clip(-32768, 32767).astype(np.int16)); T[k][1].append(f[2])
    for k, (t, s) in T.items():
        np.savez(f'{z}/fleurs-{k}.npz', ton=np.concatenate(t), laenge=np.array([len(a) for a in t]), texte=np.array(s)); print(k, len(t), 'Aufnahmen', round(sum(map(len, t)) / R / 3600, 2), 'h', len(set(s)), 'Sätze')


def fremd(ziel, stunden):
    import soundfile as sf
    T, n = [], 0
    with tarfile.open(fileobj=sys.stdin.buffer, mode='r|gz', bufsize=1 << 20) as t:
        for m in t:
            t.members = []
            if not m.isfile() or '/train/' not in m.name or not m.name.endswith('.wav'): continue
            x, r = sf.read(io.BytesIO(t.extractfile(m).read()), dtype='float32'); assert r == R; x = x if x.ndim == 1 else x.mean(1); T.append((x * 32767).clip(-32768, 32767).astype(np.int16)); n += len(x)
            if n > float(stunden) * 3600 * R: break
    np.savez(ziel, ton=np.concatenate(T), laenge=np.array([len(x) for x in T])); print(len(T), 'Aufnahmen', round(n / R / 3600, 2), 'h', flush=True); os._exit(0)      # den Rest des Archivs nicht mehr lesen


def worte(ziel, anteil, *suche):
    w = {a.partition(':')[0]: int(a.partition(':')[2] or 10 ** 9) for a in suche}; os.makedirs(ziel); C = collections.Counter(); n = o = 0
    with open(ziel + '/toene.bin', 'wb') as aus, open(ziel + '/liste.tsv', 'w', encoding='utf8') as v, tarfile.open(fileobj=sys.stdin.buffer, mode='r|gz', bufsize=1 << 20) as t:
        for m in t:
            t.members = []
            if not m.isfile() or not m.name.endswith('.opus'): continue
            n += 1; p = m.name.split('/'); wort = p[-2]; art = 'wort' if wort in w and C[wort] < w[wort] else 'zufall' if zlib.crc32((wort + '/' + p[-1]).encode()) / 2 ** 32 < float(anteil) else None
            if art: C[wort] += art == 'wort'; d = t.extractfile(m).read(); aus.write(d); v.write(f'{art}\t{wort}\t{p[-1]}\t{o}\t{len(d)}\n'); o += len(d)
    print(n, 'Dateien,', o >> 20, 'MB behalten', dict(C))


def grenzen(liste, ziel):
    """liest das Archiv selbst: tarfile braucht für Millionen kleiner Dateien Stunden, das hier eine halbe Minute"""
    brauch = collections.defaultdict(set); E = sys.stdin.buffer; buf, p, n, lang = b'', 0, 0, None
    for l in open(liste, encoding='utf8'):
        a, w, f, _, _ = l.rstrip('\n').split('\t')
        if a == 'wort': brauch[f.rsplit('.', 1)[0].encode()].add(w)

    def mehr(k):
        nonlocal buf, p
        if len(buf) - p < k: buf = buf[p:] + E.read(max(1 << 25, k)); p = 0
        return len(buf) - p >= k
    with open(ziel, 'w', encoding='utf8') as z:
        while mehr(512):
            if buf[p] == 0: p += 512; continue
            g = int(buf[p + 124:p + 135].strip(b'\0 ') or b'0', 8); typ = buf[p + 156:p + 157]; name = buf[p:p + 100].split(b'\0', 1)[0]; p += 512; v = (g + 511) & ~511
            if not mehr(v): break
            if typ in (b'L', b'x'): d = buf[p:p + g]; lang = d.rstrip(b'\0') if typ == b'L' else (re.search(rb'path=([^\n]*)', d) or [0, b''])[1]; p += v; continue
            if lang: name, lang = lang, None
            k = name.rsplit(b'/', 1)[-1]
            if k.endswith(b'.TextGrid') and k[:-9] in brauch:
                k = k[:-9]; s = buf[p:p + g].decode('utf8', 'replace'); i = s.find('"words"'); j = s.find('item [2]', i)
                for a, b, w in re.findall(r'xmin = ([\d.]+)\s+xmax = ([\d.]+)\s+text = "([^"]*)"', s[i:j if j > 0 else None]):
                    if w in brauch[k]: z.write(f'{k.decode()}\t{w}\t{a}\t{b}\n'); n += 1
            p += v
    print(n, 'Wörter')


def entpacken(q, splits, gr, ziel, nur='alles', teil='0', von='1'):
    """Opus zu 16 kHz; Sprecher nur als gekürzter Zufallsschlüssel, um Üben und Prüfen zu trennen"""
    import soundfile as sf
    from scipy.signal import resample_poly
    L = [l.rstrip('\n').split('\t') for l in open(q + '/liste.tsv', encoding='utf8')]; wer, G = {}, {}; t0 = time.time()
    if splits != '-':
        brauch = {(w, f) for _, w, f, _, _ in L}
        with open(splits, encoding='utf8') as d:
            next(d)
            for z in d:
                f = z.split(','); w, _, n = f[-5].rpartition('/') if len(f) >= 6 else ('', '', '')
                if (w, n) in brauch: wer[(w, n)] = zlib.crc32(f[-2].encode())
    if gr != '-':
        for l in open(gr, encoding='utf8'): k, w, a, b = l.rstrip('\n').split('\t'); G.setdefault((k, w), (float(a), float(b)))
    B = open(q + '/toene.bin', 'rb').read(); T, W, K, P, D, Q = [], [], [], [], [], []; kap = {'ueben': 72000, 'wahl': 10800, 'pruefen': 44000}; zahl = dict.fromkeys(kap, 0); fehler = 0
    for i, (a, w, f, o, l) in enumerate(L):
        if nur != 'alles' and a != nur: continue
        if a == 'zufall':
            g = wer.get((w, f), 0) % 100; k = 'ueben' if g < 66 else 'wahl' if g < 72 else 'pruefen'; zahl[k] += 1
            if zahl[k] > kap[k] or i % int(von) != int(teil): continue
        try: x, r = sf.read(io.BytesIO(B[int(o):int(o) + int(l)]), dtype='float32')
        except Exception: fehler += 1; continue
        if x.ndim > 1: x = x.mean(1)
        if r != R: x = resample_poly(x, 1, r // R)
        n = f.rsplit('.', 1)[0]; g = G.get((n, w)); T.append((x * 32767).clip(-32768, 32767).astype(np.int16)); W.append(w); K.append(a == 'wort'); P.append(wer.get((w, f), zlib.crc32(f.encode()))); D.append(g[1] - g[0] if g else 0); Q.append(n)
    np.savez(ziel, ton=np.concatenate(T), laenge=np.array([len(t) for t in T]), wort=np.array(W), gezielt=np.array(K), wer=np.array(P, np.int64), dauer=np.array(D, np.float32), datei=np.array(Q)); print(len(T), 'Stücke', fehler, 'Fehler', round(sum(map(len, T)) / R / 3600, 1), 'h', round(time.time() - t0), 's')


if __name__ == '__main__': {'fleurs': fleurs, 'fremd': fremd, 'worte': worte, 'grenzen': grenzen, 'entpacken': entpacken}[sys.argv[1]](*sys.argv[2:])
