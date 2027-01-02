"""Misst den fertigen Erkenner so, wie er läuft: Ton hinein, Rufe heraus, gerechnet mit ruf.c und ruf.bin.
python -I pruefen.py <Arbeitsordner> rufe|saetze|rede <wahl|pruefen> <ruf.so> <ruf.bin>     rechnen und die Rohwerte ablegen
python -I pruefen.py <Arbeitsordner> zeigen <wahl|pruefen> <Rohwert,Rohwert,…>              auswerten; 0 ist die Schwelle in ruf.bin
ruf.so: gcc -O3 -ffast-math -march=x86-64-v2 -shared -fPIC -o ruf.so ruf.c                  Stimmen und Aufnahmen des Teils „pruefen“ kamen beim Lernen nicht vor."""
import sys, os, re, ctypes, time, threading, numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import mischen as Mi, reihen as Re
R, TAKT = 16000, 1280; ORTE = ['klar', 'zimmer', 'klasse', 'musik', 'laut']
ARTEN = ['„Hey Leo“ allein, künstliche Stimmen', '„Hey Leo“ mit Befehl, künstliche Stimmen', 'echtes „Hey“ und künstliches „Leo“, gefügt', 'echtes „Hey“ und echtes „Leo“ (nur drei Aufnahmen), gefügt']
GEFRAGT = ['leo', 'der leo', 'hallo leo', 'hey leute', 'hey, geht los', 'hey levi', 'hey lena', 'hey, leiser bitte', 'galileo', 'video']
NACHBARN = {'„Hey Leon …“': r'hey,? leon\b', '„Hey Leonie …“': r'hey,? leonie\b', '„Hey Theo …“': r'hey,? theo\b', '„Hey Leonard/Leopold/Leonora“': r'hey,? leo(nard|pold|nora|nardo|nor)\b', '„Hey Lea“': r'hey,? leah?\b', '„Hey Neo/Cleo/Rio/Mio/Deo“': r'hey,? (neo|cleo|rio|mio|deo|geo|timeo)\b'}      # echte Vornamen, die den Ruf am ehesten auslösen


class Kern:
    def __init__(s, so, gewichte):
        s.l = ctypes.CDLL(so); s.l.ruf_wert.restype = s.l.ruf_schwelle.restype = ctypes.c_float; s.l.ruf_schwelle_setzen.argtypes = [ctypes.c_void_p, ctypes.c_float]; s.b = ctypes.create_string_buffer(s.l.ruf_platz() + 16)
        s.p = ctypes.c_void_p((ctypes.addressof(s.b) + 15) & ~15); g = open(gewichte, 'rb').read(); assert s.l.ruf_laden(s.p, g, len(g)) == 1; s.l.ruf_innen.restype = ctypes.POINTER(ctypes.c_float)

    def werte(s, x):
        """Rohwert je 80 ms (−99, solange nicht gerechnet wird); ohne Sperre, damit sich jede Schwelle nachrechnen lässt"""
        s.l.ruf_leeren(s.p); s.l.ruf_schwelle_setzen(s.p, 2.); x = np.ascontiguousarray(x, np.float32); n = len(x) // TAKT; w = np.full(n, -99., np.float32); a = x.ctypes.data; f = s.l.ruf_ton; innen = s.l.ruf_innen(s.p, 2); wert = s.l.ruf_wert
        for i in range(n):
            f(s.p, ctypes.c_void_p(a + 4 * TAKT * i), TAKT)
            if wert(s.p) > 0: w[i] = innen[0]
        return w


def meldungen(w, schwelle, sperre=12):
    """so viele Rufe, wie ruf.c meldet: danach eine Sekunde Ruhe"""
    n, letzte = 0, -99
    for i in np.nonzero(w > schwelle)[0]:
        if i - letzte > sperre: n += 1; letzte = i
    return n


def grenze(n):
    """obere Grenze der erwarteten Zahl bei n gezählten, zu 95 % sicher (Poisson)"""
    lo, hi = 0., n * 3 + 20
    for _ in range(60):
        m = (lo + hi) / 2; p = t = np.exp(-m)
        for k in range(1, n + 1): t *= m / k; p += t
        lo, hi = (m, hi) if p > .05 else (lo, m)
    return hi


def reden(D, teil): return [x for i, x in enumerate(Re.reden(D, teil)) if teil == 'pruefen' or i % 9 == 0]


def rufe(D, teil, k, K, r):
    """jeder Ruf in klarer Umgebung und jeder vierte an jedem anderen Ort"""
    L = [(x, n, 0) for x, _, n in Re.kunst(D, teil, 'positiv')] + [(x, n, 1) for x, _, n in Re.kunst(D, teil, 'anrede')] + [(x, n, 2 + ('beides' in t)) for x, t, n in Re.echte(D, teil)]; hoch = np.full((len(L), 5), np.nan); spaet = np.zeros(len(L)); vor = 1.4
    for i, (x, n, a) in enumerate(L):
        for o, ort in enumerate(ORTE):
            if o and (i + o) % 4: continue
            y = K.misch(r, x[:int(2.2 * R)] if a == 1 else x, ort, int(vor * R), int(.7 * R)) / 32768; w = k.werte(y); von = int((vor + .35) * R / TAKT); e = vor + (1.75 if a == 1 else len(x) / R + .45); z = w[von:int(e * R / TAKT) + 1]; hoch[i, o] = z.max()
            if not o: spaet[i] = (von + z.argmax() + 1) * TAKT / R - vor - len(x) / R
    return {'hoch': hoch, 'art': np.array([l[2] for l in L]), 'stimme': np.array([l[1] for l in L]), 'spaet': spaet}


def saetze(D, teil, k, K, r):
    """gemeine Wörter und Sätze einzeln, abwechselnd klar und im Zimmer; echtes „Hey“ mit einem anderen Wort"""
    H = Re.kunst(D, teil, 'hart'); E = Re.echte(D, teil, 'hei'); mess = lambda L: np.array([k.werte(K.misch(r, x, ORTE[i % 2], R, int(.7 * R)) / 32768).max() for i, (x, _, _) in enumerate(L)])
    return {'hart': mess(H), 'text': np.array([t for _, t, _ in H]), 'wer': np.array([n for _, _, n in H]), 'hei': mess(E), 'heitext': np.array([t for _, t, _ in E])}


def rede(D, teil, k, K, r):
    """echte Sprache am Stück: gelesene Sätze unverändert, ein Drittel davon im Raum, dazu kurze Ausschnitte vieler Sprecher ohne Punkt und Komma"""
    F = reden(D, teil); G = [K.misch(r, x, ORTE[1 + i % 4], 0, 0) / 32768 for i, x in enumerate(np.array_split(np.concatenate(F[::3]), max(1, sum(map(len, F[::3])) // (20 * R))))]; W = []
    for g in (0, 1): W += [x for x, _, _ in Re.worte(D, teil, g)][:7500]
    r.shuffle(W); T = {'gelesene Sätze': np.concatenate(F).astype(np.float32) / 32768, 'dieselben im Raum': np.concatenate(G), 'Ausschnitte vieler Sprecher': np.concatenate(W).astype(np.float32) / 32768}; aus = {}; schloss = threading.Lock(); offen = [(n, i, x) for n, y in T.items() for i, x in enumerate(np.array_split(y, max(1, len(y) // (1800 * R))))]

    def arbeite(kern):
        while True:
            with schloss:
                if not offen: return
                n, i, x = offen.pop(0)
            aus[n, i] = kern.werte(x)
    f = [threading.Thread(target=arbeite, args=(q,)) for q in (k, Kern(*k.woher))]; [t.start() for t in f]; [t.join() for t in f]
    return {n: np.concatenate([aus[a] for a in sorted(aus) if a[0] == n]) for n in T}


def zeigen(D, teil, schwellen):
    m = {s: dict(np.load(f'{D}/messung-{teil}-{s}.npz')) for s in ('rufe', 'saetze', 'rede')}; q = lambda v: f'{100 * np.mean(v):.1f} %' if len(v) else '–'; h, art, stimme = (m['rufe'][n] for n in ('hoch', 'art', 'stimme')); H = m['saetze']; text = np.array([str(t).strip(' .,!?').lower() for t in H['text']])
    print(f'{len(h)} Rufe von {len(set(stimme))} Stimmquellen, {len(text)} gemeine Sätze ({len(set(text))} verschiedene), ' + ', '.join(f'{n} {len(w) * .08 / 3600:.1f} h' for n, w in m['rede'].items()))
    for th in schwellen:
        t = h > th; print(f'\nRohwert über {th:.2f}')
        for a, name in enumerate(ARTEN): print(f'  {name} ({(art == a).sum()}): ' + ', '.join(f'{o} {q(t[(art == a) & ~np.isnan(h[:, i]), i])}' for i, o in enumerate(ORTE)))
        print('  je Stimme, klar: ' + ', '.join(f'{s} {q(t[stimme == s, 0])}' for s in sorted(set(stimme)))); g = (art != 1) & t[:, 0]; print(f"  Meldung nach dem Ende des Rufs: in der Mitte {np.median(m['rufe']['spaet'][g]):.2f} s, in 95 % bis {np.quantile(m['rufe']['spaet'][g], .95):.2f} s") if g.any() else None
        w = H['hart']; print(f'  gemeine Sätze: {q(w > th)} lösen aus; verlangt: ' + ', '.join(f'„{a}“ {(w[text == a] > th).sum()}/{(text == a).sum()}' for a in GEFRAGT)); s = sorted(((np.mean(w[text == a] > th), (w[text == a] > th).sum(), (text == a).sum(), a) for a in set(text)), reverse=True); print('  am häufigsten: ' + ', '.join(f'{a} {n}/{z}' for p, n, z, a in s if n > 1)[:700])
        for name, m_ in NACHBARN.items(): x = np.array([bool(re.match(m_, a)) for a in text]); print(f'    {name}: {q(w[x] > th)} von {x.sum()}')
        x = np.array([bool(re.match(r'hey,? (leon|leonie|theo)\b', a)) for a in text]); print(f'    Leon, Leonie und Theo zusammen: {q(w[x] > th)} von {x.sum()}; je Stimme: ' + ', '.join(f"{s} {q(w[x & (H['wer'] == s)] > th)}" for s in sorted(set(H['wer']))))
        for name, x in (('„hey …“', [a.startswith(('hey', 'hei', 'hallo', 'okay', 'hi ')) for a in text]), ('andere Wörter und Sätze', [not a.startswith(('hey', 'hei', 'hallo', 'okay', 'hi ')) for a in text])): x = np.array(x); print(f'    davon {name}: {q(w[x] > th)} von {x.sum()}')
        e = H['hei'] > th; print(f'  echtes „Hey“ und ein anderes Wort: {q(e)} von {len(e)}: ' + ', '.join(sorted({str(a) for a in H['heitext'][e]}))[:300])
        for n, w in m['rede'].items(): std = len(w) * .08 / 3600; c = meldungen(w, th); print(f'  {n}: {c} in {std:.1f} h = {c / std:.2f} je Stunde (zu 95 % höchstens {grenze(c) / std:.2f})')


def main(A, was, teil, *a):
    D = A + '/daten'
    if was == 'zeigen': return zeigen(D, teil, [float(x) for x in a[0].split(',')])
    t0 = time.time(); k = Kern(*a); k.woher = a; r = np.random.default_rng({'rufe': 77, 'saetze': 78, 'rede': 79}[was] + (teil == 'wahl') * 10); K = Mi.Klang(5, D + '/sc/_background_noise_', reden(D, teil)[:400], teil=teil == 'pruefen')
    np.savez(f'{D}/messung-{teil}-{was}.npz', **{'rufe': rufe, 'saetze': saetze, 'rede': rede}[was](D, teil, k, K, r)); print(was, teil, round(time.time() - t0), 's', flush=True)


if __name__ == '__main__': main(*sys.argv[1:])
