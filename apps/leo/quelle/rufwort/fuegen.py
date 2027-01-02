"""Echtes „Hey“ aus der freien Wortsammlung MSWC (CC BY 4.0) mit ähnlicher Tonhöhe vor ein zweites Wort fügen. „Leo“ kommt dort nur dreimal vor, zu wenig zum Üben:
Rufe zum Üben sind echtes „Hey“ + künstliches „Leo“ (erzeugen.py, Art „wort“), Gegenproben ebenso echtes „Hey“ + künstliches „Leon“, „Theo“ … oder + irgendein echtes Wort.
So kann das Modell nicht lernen, dass echte Stimmen nie rufen. Die drei echten „Leo“ dienen nur zum Prüfen. Sprecher bleiben zwischen Üben und Prüfen getrennt.
Silben aus anderen Wörtern („Le“ aus „leben“ + „o“ aus „Otto“) und „Leon“ ohne n sind erprobt und verworfen: ein Hörer versteht dann nie oder fast nie „Leo“.
python -I fuegen.py <Ordner daten>"""
import sys, os, re, numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
R = 16000; D = sys.argv[1] if len(sys.argv) > 1 else '.'
NAH = '(leon|leonie|leone|leos|leonhard|theo|theos|neo|rio|galileo|mario|video|radio|studio|audio|ohio|lea|lion|leonardo|leopold)$'; MIT_L = '(le|lä|li|lo|la|lu|hal|heil|hel)'


def lade(sprache):
    z = np.load(f'{D}/mswc_{sprache}.npz'); o = np.concatenate([[0], np.cumsum(z['laenge'])]); G = {}
    for l in open(f'{D}/grenzen_{sprache}.tsv', encoding='utf8'):
        k, w, a, b = l.rstrip('\n').split('\t'); G.setdefault((k, w), (float(a), float(b)))
    aus = {}; ton = z['ton']
    for i in np.nonzero(z['gezielt'])[0]:
        w, k = str(z['wort'][i]), str(z['datei'][i]); g = G.get((k, w)); x = ton[o[i]:o[i + 1]]
        if g is None or len(x) < R * .9: continue
        d = min(.95, g[1] - g[0]); m = len(x) / 2; a, b = int(max(0, m - d / 2 * R - .02 * R)), int(min(len(x), m + d / 2 * R + .02 * R)); aus.setdefault(w, []).append((x[a:b].astype(np.float32), int(z['wer'][i]) % 100, d))
    return aus


def zufall():
    """gesuchte Wörter der Zufallsauswahl, ohne die Stille drumherum: [(Ton, Sprecher, Wort)]"""
    aus = []
    for n in (0, 1):
        z = np.load(f'{D}/mswc_dez-{n}.npz'); o = np.concatenate([[0], np.cumsum(z['laenge'])]); ton = z['ton']
        for i, (w, s) in enumerate(zip(z['wort'], z['wer'])):
            if re.match(f'{NAH}|{MIT_L}', str(w)):
                x = ton[o[i]:o[i + 1]].astype(np.float32); l = np.nonzero(np.abs(x) > 40)[0]
                if len(l) > 1600: aus.append((x[max(0, l[0] - 80):l[-1] + 80], int(s) % 100, str(w)))
    return aus


def kunst(teil):
    """künstliche Einzelwörter: Rufname und andere"""
    import reihen; L = [(x.astype(np.float32), t) for x, t, _ in reihen.kunst(D, teil, 'wort')]; return [x for x, t in L if t == 'Leo'], [(x, 0, t.lower()) for x, t in L if t != 'Leo']


def f0(x):
    """Tonhöhe über die Selbstähnlichkeit, 0 wenn stimmlos"""
    x = x - x.mean(); n = 1024; best = []
    for a in range(0, len(x) - n, 256):
        s = x[a:a + n] * np.hanning(n); e = (s ** 2).sum()
        if e < 1e4 * n / 100: continue
        c = np.fft.irfft(np.abs(np.fft.rfft(s, 2 * n)) ** 2)[:n]; k = c[40:230] / c[0]; j = int(k.argmax())
        if k[j] > .45: best.append(R / (j + 40))
    return float(np.median(best)) if best else 0.


def rand(x, n=160):
    x = x.copy(); n = min(n, len(x) // 3); k = np.linspace(0, 1, n); x[:n] *= k; x[-n:] *= k[::-1]; return x


def eng(x):
    """Stille am Rand abschneiden"""
    h = np.sqrt(np.convolve(x ** 2, np.ones(160) / 160, 'same')); l = np.nonzero(h > h.max() * .06)[0]; return x[max(0, l[0] - 160):l[-1] + 240]


def dehnen(x, f): n = int(len(x) / f); return np.interp(np.arange(n) * f, np.arange(len(x)), x)


def verbinden(r, a, b, fa, fb):
    """a und b auf ähnliche Höhe und Lautstärke bringen und mit kurzer Überblendung oder Pause aneinanderlegen"""
    if fa and fb and .7 < fa / fb < 1.4: f = (fa / fb) ** .5; a, b = dehnen(a, 1 / f), dehnen(b, f)
    a, b = rand(eng(a)), rand(eng(b)); a /= np.abs(a).max() + 1; b *= r.uniform(.65, 1.1) / (np.abs(b).max() + 1); p = r.integers(-500, 1600)
    if p < 0: y = np.concatenate([a, np.zeros(len(b) + p)]); y[len(a) + p:] += b
    else: y = np.concatenate([a, np.zeros(p), b])
    return (y / np.abs(y).max() * 30000).astype(np.int16)


def main():
    r = np.random.default_rng(7); de, eo = lade('de'), lade('eo'); Z = zufall(); F = {}; hoehe = lambda x: F.setdefault(id(x), f0(x)); hey = [(x, s) for w in ('hei', 'hey') for x, s, d in de.get(w, []) if .12 < d < .8]; echt = [x for x, _, w in Z if w == 'leo']
    alle = [(x, s, w) for w, l in de.items() for x, s, d in l if not re.match('(hei|hey|hai|hallo)', w)] + Z + [(x, s, 'leon') for x, s, d in eo.get('leon', [])]
    nah = [e for e in alle if re.match(NAH, e[2])]; mit_l = [e for e in alle if re.match(MIT_L, e[2]) and not re.match(NAH, e[2]) and e[2] != 'leo']; andere = [e for e in alle if e[2] in de and not re.match(NAH, e[2])]
    for teil, von, bis, n, m in (('ueben', 0, 66, 3000, 4500), ('wahl', 66, 72, 200, 400), ('pruefen', 72, 100, 340, 800)):
        h, A, W, B = ([e for e in L if von <= e[1] < bis] for L in (hey, nah, mit_l, andere)); leo, sonst = kunst(teil); print(teil, 'Hey', len(h), 'künstliche Leo', len(leo), 'künstliche andere', len(sonst), 'echte: nah', len(A), 'mit L', len(W), 'andere', len(B), flush=True); T, X = [], []

        def passend(L, f, ton=lambda e: e):          # aus sechs das mit der ähnlichsten Höhe
            return min((L[j] for j in r.integers(0, len(L), 6)), key=lambda e: abs(np.log((hoehe(ton(e)) or 1e3) / (f or 150))))
        while len(T) < n: p = h[r.integers(len(h))][0]; f = hoehe(p); q = passend(leo, f); T.append(verbinden(r, p, q, f, hoehe(q))); X.append('hey leo')
        for i in range(60 if teil == 'pruefen' else 0): p = h[r.integers(len(h))][0]; q = echt[i % len(echt)]; T.append(verbinden(r, p, q, hoehe(p), hoehe(q))); X.append('hey leo, beides echt')
        np.savez(f'{D}/echt-{teil}.npz', ton=np.concatenate(T), laenge=np.array([len(t) for t in T]), texte=np.array(X)); T, X = [], []
        while len(T) < m:
            p = h[r.integers(len(h))][0]; f = hoehe(p); z = r.random()
            if z < .06: T.append((rand(eng(p)) / np.abs(p).max() * 28000).astype(np.int16)); X.append('hey'); continue
            q = passend(sonst if z < .45 else A if z < .58 else W if z < .82 else B, f, lambda e: e[0]); T.append(verbinden(r, p, q[0], f, hoehe(q[0]))); X.append('hey ' + q[2] + ('' if z >= .45 else ' (künstlich)'))
        np.savez(f'{D}/hei-{teil}.npz', ton=np.concatenate(T), laenge=np.array([len(t) for t in T]), texte=np.array(X))


if __name__ == '__main__': main()
