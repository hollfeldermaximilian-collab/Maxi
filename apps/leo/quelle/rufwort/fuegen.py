"""Echte Stimmen: „Hey“ und „Ion“ (deutsch, dazu Esperanto „ion“, das genauso klingt) aus der freien Wortsammlung MSWC (CC BY 4.0)
mit ähnlicher Tonhöhe zu einem Ruf fügen; „Hey“ + irgendein anderes Wort als Gegenprobe. Sprecher bleiben zwischen Üben und Prüfen getrennt.
python -I fuegen.py <Ordner daten>"""
import sys, re, numpy as np
R = 16000; D = sys.argv[1]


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
    r = np.random.default_rng(7); de, eo = lade('de'), lade('eo')
    hey = [(x, s) for w in ('hei', 'hey') for x, s, d in de.get(w, []) if .12 < d < .8]
    ion = [(x, s, 'ion') for x, s, d in de.get('ion', []) + eo.get('ion', []) if .15 < d] + [(x, s, 'jon') for x, s, d in de.get('jon', []) if d > .15]
    andere = [(x, s, w) for w, l in de.items() if w not in ('hei', 'hey', 'ion', 'ionen', 'jon', 'ian', 'hallo') and not re.match('(ionen|ionis|iod|hei|hai)', w) for x, s, d in l]
    namen = [(x, s, w) for x, s, w in andere if re.match('(john|jonas|johan|jan$|leon|marion|simon|jung|jeder|jemand|ihr|ein|er$|ich|in$|an$|und|ohne|schon|union|region|million|iron|neon|you|okay)', w)]
    F = {}; hoehe = lambda x: F.setdefault(id(x), f0(x)); print('Hey', len(hey), 'Ion', len(ion), {w: sum(i[2] == w for i in ion) for w in set(i[2] for i in ion)}, 'andere', len(andere), 'ähnliche', len(namen))
    for teil, von, bis, n, m in (('ueben', 0, 66, 3600, 4500), ('wahl', 66, 72, 200, 400), ('pruefen', 72, 100, 400, 800)):
        h, i, a, b = ([e for e in L if von <= e[1] < bis] for L in (hey, ion, andere, namen)); print(teil, 'Hey', len(h), 'Ion', len(i), 'andere', len(a), len(b)); T, X = [], []
        while len(T) < n:
            p = h[r.integers(len(h))]; k = [i[j] for j in r.integers(0, len(i), 6)]; fp = hoehe(p[0]); q = min(k, key=lambda e: abs(np.log((hoehe(e[0]) or 1e3) / (fp or 150)))); T.append(verbinden(r, p[0], q[0], fp, hoehe(q[0]))); X.append('hey ' + q[2])
        np.savez(f'{D}/echt-{teil}.npz', ton=np.concatenate(T), laenge=np.array([len(t) for t in T]), texte=np.array(X)); T, X = [], []
        while len(T) < m:
            p = h[r.integers(len(h))]; L = b if r.random() < .75 else a; q = L[r.integers(len(L))]
            if r.random() < .08: T.append((rand(eng(p[0])) / np.abs(p[0]).max() * 28000).astype(np.int16)); X.append('hey'); continue
            T.append(verbinden(r, p[0], q[0], hoehe(p[0]), hoehe(q[0]))); X.append('hey ' + q[2])
        np.savez(f'{D}/hei-{teil}.npz', ton=np.concatenate(T), laenge=np.array([len(t) for t in T]), texte=np.array(X))


main()
