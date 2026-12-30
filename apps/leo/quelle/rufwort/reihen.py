"""Aus Tönen werden Merkmalsreihen.
python -I reihen.py <Arbeitsordner> gemisch <Teil> <Durchgang> [Rufe]      Rufe und Verwechslungen gemischt in einem Strom, mit Pausen, Räumen, Geräusch
python -I reihen.py <Arbeitsordner> strom <Teil> <Quelle> <Durchgang>      echte Sprache oder Stille am Stück; Durchgang 0 = unverändert, sonst im Raum
Teile: ueben, wahl (nur zum Einstellen), pruefen (bleibt bis zum Schluss unberührt).

Rufe und Verwechslungen müssen in genau derselben Umgebung stehen. Sonst lernt der Kopf die Umgebung (Ruhe, dann ein kurzes Wort) statt des Rufs."""
import sys, os, glob, time, numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import merkmale as M, mischen as Mi
R = 16000; FENSTER = 16                       # so viele Merkmale (je 80 ms) sieht der Kopf auf einmal
ORTE, ANTEIL = ['klar', 'zimmer', 'klasse', 'musik', 'laut'], [.3, .28, .16, .16, .10]
DEUTSCH = ('thorsten', 'gefuehle', 'eva', 'kerstin')
ARTEN, GEWICHT = ['hart', 'hei', 'satz', 'worte', 'rede'], [.42, .26, .06, .12, .14]


def stuecke(z):
    o = np.concatenate([[0], np.cumsum(z['laenge'])]); t = z['ton']; return [t[a:b] for a, b in zip(o[:-1], o[1:])]


def wahlstimme(name, sid):                    # Stimmen, die nur zum Einstellen dienen
    return {'libritts': sid >= 760, 'vctk': sid >= 82, 'kokoro': sid in (5, 13, 24, 31), 'super': sid in (4, 9)}.get(name, False)


def kunst(D, teil, art):
    """künstliche Stimmen eines Teils: [(Ton, Text, Stimme)]"""
    aus = []
    for p in sorted(glob.glob(f"{D}/kunst/{teil}-{art}-*.npz") + (glob.glob(f"{D}/kunst/ueben-{art}-*.npz") if teil == 'wahl' else [])):
        name = os.path.basename(p).split('-')[2]; z = np.load(p); fest = os.path.basename(p).startswith('wahl')
        aus += [(x, str(t), name) for x, t, s in zip(stuecke(z), z['texte'], z['wer']) if teil == 'pruefen' or fest or wahlstimme(name, int(s)) == (teil == 'wahl')]
    return aus


def echte(D, teil, was='echt'):
    """aus echten Aufnahmen zusammengesetzt (fuegen.py): Rufe oder „Hey“ und ein anderes Wort"""
    p = f'{D}/{was}-{teil}.npz'
    if not os.path.exists(p): return []
    z = np.load(p); return [(x, str(t), 'echt') for x, t in zip(stuecke(z), z['texte'])]


def reden(D, teil):
    return stuecke(np.load(D + ('/fleurs-pruefen.npz' if teil == 'pruefen' else '/fleurs-ueben.npz')))


def worte(D, teil, nr, gezielt=False):
    """echte Ausschnitte von je einer Sekunde, von vielen Leuten; harte Schnitte geglättet"""
    z = np.load(D + ('/mswc_de.npz' if gezielt else f'/mswc_dez-{nr % 2}.npz')); w = z['wer'] % 100; m = w >= 72 if teil == 'pruefen' else (w >= 66) & (w < 72) if teil == 'wahl' else w < 66; aus = []; k = np.linspace(0, 1, 400)
    for x, a, b in zip(stuecke(z), m, z['wort']):
        if not a or str(b) == 'leo' or len(x) < 1600: continue
        x = x.astype(np.float32); x[:400] *= k; x[-400:] *= k[::-1]; aus.append((x.astype(np.int16), str(b), 'echt'))
    return aus


def gemisch(A, teil, gang, zahl=6000):
    D = A + '/daten'; g = int(gang); r = np.random.default_rng({'ueben': 100, 'wahl': 200, 'pruefen': 300}[teil] + g); t0 = time.time(); rede = reden(D, teil); ueben = teil == 'ueben'
    K = Mi.Klang(int(r.integers(1 << 30)), D + '/sc/_background_noise_', rede[:400], teil=teil == 'pruefen'); E = M.Merkmale(A + '/dl/embedding_model.onnx')
    P = [e + (0,) for e in kunst(D, teil, 'positiv')] + [e + (1,) for e in kunst(D, teil, 'anrede')] + [e + (0,) for e in echte(D, teil)]; g_ = np.array([3. if s in DEUTSCH and z else 1. for _, _, s, z in P]) if ueben else np.ones(len(P)); P = [P[i] for i in np.argsort(r.exponential(size=len(P)) / g_)[:int(zahl)]]      # deutsche Stimmen mit angehängtem Befehl sind selten und der wichtigste Fall: dreifaches Gewicht
    N = {'hart': kunst(D, teil, 'hart') + kunst(D, teil, 'nah'), 'hei': echte(D, teil, 'hei'), 'satz': kunst(D, teil, 'satz'), 'worte': worte(D, teil, g) + worte(D, teil, 0, True) * 2, 'rede': [(x, '', 'echt') for i, x in enumerate(rede) if teil == 'pruefen' or (i % 9 == 0) == (teil == 'wahl')]}
    ziel = np.array([w if N[a] else 0 for a, w in zip(ARTEN, GEWICHT)]); ziel /= ziel.sum(); stand = {a: 0 for a in ARTEN}; F = FENSTER + 20; X, G, V, O, L, strom, gut, neg, n = [], [], [], [], [], [], [], [], 0

    def naechstes(a):
        if stand[a] % len(N[a]) == 0: N[a] = [N[a][i] for i in r.permutation(len(N[a]))]
        x, t, s = N[a][stand[a] % len(N[a])]; stand[a] += 1
        if a == 'rede': i = r.integers(0, max(1, len(x) - R)); x = x[i:i + int(r.uniform(.5, 4) * R)].astype(np.float32); k = min(400, len(x) // 3); x[:k] *= np.linspace(0, 1, k); x[-k:] *= np.linspace(1, 0, k); x = x.astype(np.int16)
        return x, t, s
    pause = lambda: int(R * [lambda: r.uniform(0, .1), lambda: r.uniform(.1, .5), lambda: r.uniform(.5, 1.5), lambda: r.uniform(1.5, 3.5)][r.choice(4, p=[.22, .28, .28, .22])]())
    i = 0; vorher = False
    while i < len(P):
        teile, spanne, pos = [], [], 0
        while pos < 18 * R:
            p = pause(); teile.append(np.zeros(p, np.float32)); pos += p; ruf = i < len(P) and not vorher and r.random() < .6; art = 'ruf' if ruf else ARTEN[r.choice(5, p=ziel)]
            if ruf: x, t, s, satz = P[i]; i += 1; x = x[:int(r.uniform(1.7, 3) * R)] if satz else x
            else: (x, t, s), satz = naechstes(art), 0
            if ueben and r.random() < .6: x = Mi.verstimmen(r, x, r.uniform(.84, 1.26))      # wenige deutsche Stimmen, also mehr davon machen
            x = x.astype(np.float32); x *= 10 ** (r.uniform(-12, 0) / 20) * 8000 / (np.sqrt((x ** 2).mean()) + 1); teile.append(x); spanne.append((pos, pos + len(x), art, satz, t, s)); pos += len(x); vorher = ruf
        x = np.concatenate(teile); wo = np.zeros(len(x), bool)
        for a, b, *_ in spanne: wo[a:b] = True
        o = r.choice(5, p=ANTEIL); vor = int(2.2 * R); y = K.misch(r, x, ORTE[o], vor, int(1.2 * R), wo); e = E(M.mel(y)[None])[0].astype(np.float16)
        zeit = (np.arange(len(e)) * M.TAKT + M.VORLAUF + 2) / 100 - vor / R; ok = zeit > .1; ok[:FENSTER] = False; rufe = []      # Ende des Gehörten je Merkmal
        for a, b, art, satz, t, s in spanne:
            a, b = a / R, b / R
            if art == 'ruf': g = (zeit > a + .42) & (zeit < min(a + 1.75, b + .3)) if satz else (zeit > b - .06) & (zeit < b + .3); ok &= ~((zeit > (a + .3 if satz else b - .4)) & (zeit < (a + 1.45 if satz else b) + 1.6)); rufe.append((g, satz, t, s))
            else: neg.append((n + int(np.searchsorted(zeit, a + .1)), n + int(np.searchsorted(zeit, b + .5)), ARTEN.index(art), t))
        for g, satz, t, s in rufe:
            z = np.nonzero(g)[0]
            if not len(z) or z[0] < FENSTER: continue
            a = max(0, z[-1] - F + 1); k = min(F, len(e) - a); x, gg, v = np.zeros((F, M.ZAHL), np.float16), np.zeros(F, bool), np.zeros(F, bool); x[:k] = e[a:a + k]; gg[:k] = g[a:a + k]; v[:k] = ok[a:a + k]; gg[:FENSTER - 1] = v[:FENSTER - 1] = False; X.append(x); G.append(gg); V.append(v); O.append(o); L.append((t, s, satz))
        strom.append(e); gut.append(ok); n += len(e)
    np.savez(f'{A}/daten/stroeme/rufe-{teil}-{gang}.npz', X=np.stack(X), G=np.stack(G), V=np.stack(V), ort=np.array(O, np.int8), text=np.array([l[0] for l in L]), stimme=np.array([l[1] for l in L]), satz=np.array([l[2] for l in L]))
    np.savez(f'{A}/daten/stroeme/strom-{teil}-gemisch-{gang}.npz', X=np.concatenate(strom), gut=np.concatenate(gut), neg=np.array([l[:3] for l in neg], np.int64), text=np.array([l[3] for l in neg])); print('gemisch', teil, gang, len(X), 'Rufe', len(neg), 'andere', round(n * .08 / 3600, 1), 'h', round(time.time() - t0), 's')


def strom(A, teil, quelle, gang):
    D = A + '/daten'; g = int(gang); r = np.random.default_rng({'ueben': 1000, 'wahl': 2000, 'pruefen': 3000}[teil] + 17 * g + len(quelle)); rein = g == 0; t0 = time.time(); rede = reden(D, teil)
    K = Mi.Klang(int(r.integers(1 << 30)), D + '/sc/_background_noise_', rede[:400], teil=teil == 'pruefen'); E = M.Merkmale(A + '/dl/embedding_model.onnx')
    if quelle == 'fleurs': S = rede if teil == 'pruefen' else [x for i, x in enumerate(rede) if (i % 9 == 0) == (teil == 'wahl')]
    elif quelle.startswith('fremd'): S = stuecke(np.load(f'{D}/fleurs-{quelle}.npz'))        # andere Sprachen, nur zum Üben
    elif quelle == 'worte': S = [x for x, _, _ in worte(D, teil, g)]
    elif quelle == 'stille': S = [np.zeros(20 * R, np.int16) for _ in range(180 if teil == 'ueben' else 60)]
    r.shuffle(S); aus, paket, s = [], [], 0

    def weg(p):
        x = np.concatenate(p)
        if quelle == 'stille': o = r.integers(len(K.ORTE)); y = K.mikro(r, K.grund(r, len(x), K.ORTE[ORTE[o]][1]))
        elif rein: y = x.astype(np.float32)
        else:
            if teil == 'ueben' and r.random() < .4: x = Mi.verstimmen(r, x, r.uniform(.88, 1.2))
            y = K.misch(r, x, ORTE[r.choice(5, p=ANTEIL)], 0, 0)
        aus.append(E(M.mel(y)[None])[0].astype(np.float16))
    for x in S:
        paket.append(x); s += len(x)
        if s >= 12 * R: weg(paket); paket = []; s = 0
    if s > 2 * R: weg(paket)
    X = np.concatenate(aus); np.savez(f'{A}/daten/stroeme/strom-{teil}-{quelle}-{gang}.npz', X=X); print('strom', teil, quelle, gang, X.shape, round(len(X) * .08 / 3600, 2), 'h', round(time.time() - t0), 's')


if __name__ == '__main__':
    a = sys.argv[1:]; os.makedirs(a[0] + '/daten/stroeme', exist_ok=True); {'gemisch': gemisch, 'strom': strom}[a[1]](a[0], *a[2:])
