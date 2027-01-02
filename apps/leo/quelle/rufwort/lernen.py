"""Lernt den eigenen Kopf, der aus den Merkmalen von zwei Sekunden „Hey Leo“ heraushört, und misst ihn.
python -I lernen.py <Arbeitsordner> lernen <Name> [Runden] [Samen]          Kopf allein, das Merkmalsnetz bleibt, wie es ist
python -I lernen.py <Arbeitsordner> fein <Name> <Anfang> [Runden] [Samen]   Kopf und die letzten fünf Schichten des Merkmalsnetzes gemeinsam weiterlernen
python -I lernen.py <Arbeitsordner> messen <Name,Name,…> <wahl|pruefen>     mehrere Namen: Mittel der Rohwerte
python -I lernen.py <Arbeitsordner> ausgeben <Name> <Schwelle> <unsicher ab> <kopf.json>      beide als Rohwert aus „messen“; die erste liegt danach bei 0,5"""
import os, sys, glob, time, json, base64
os.environ.setdefault('XLA_FLAGS', '--xla_cpu_multi_thread_eigen=true intra_op_parallelism_threads=2')
import numpy as np, jax, jax.numpy as jnp, optax
B, T, WEIT = 96, 16, (1, 2, 4)                # Breite; Merkmale auf einmal; Abstände der drei Schichten
VOR = 4; F = T + VOR                          # so viele Merkmale früher brauchen die letzten Schichten des Netzes als Anlauf
TEILE = ['mu', 'sd', 'e', 'eb', 'w0', 'b0', 'w1', 'b1', 'w2', 'b2', 'o', 'ob']; SCHICHTEN = [f'{a}{i}' for i in range(15, 20) for a in ('c', 'd')]


def anlegen(samen, mu, sd):
    k = jax.random.split(jax.random.PRNGKey(samen), 6); he = lambda s, a, b: jax.random.normal(s, (a, b)) * np.sqrt(2 / a)
    p = {'e': he(k[0], len(mu), B), 'eb': jnp.zeros(B), 'o': he(k[1], 2 * B, 1) * .1, 'ob': jnp.full(1, -4.)}
    for i in range(3): p[f'w{i}'] = he(k[2 + i], 3 * B, B); p[f'b{i}'] = jnp.zeros(B)
    return p, {'mu': jnp.asarray(mu), 'sd': jnp.asarray(sd)}


def google(pfad):
    """die letzten fünf Faltungen des Merkmalsnetzes als Anfangswerte: Gewichte [3 Nachbarn x 96 Eingänge, 96 Ausgänge]"""
    import onnx
    from onnx import numpy_helper as nh
    g = onnx.load(pfad).graph; I = {i.name: nh.to_array(i) for i in g.initializer}; F = [n for n in g.node if n.op_type == 'Conv']; p = {}
    for l in range(15, 20): w = I[F[l].input[1]]; p[f'c{l}'] = jnp.asarray(w.reshape(96, 96, 3).transpose(2, 1, 0).reshape(288, 96)); p[f'd{l}'] = jnp.asarray(I[F[l].input[2]]) if len(F[l].input) > 2 else jnp.zeros(96)
    return p


def vorn(p, x):
    """x [Stapel, Zeit, 480] -> [Stapel, Zeit-4, 480]: der Ausgang des Merkmalsnetzes (erste 96), wenn die letzten Schichten mitgelernt sind"""
    if 'c15' not in p: return x[:, VOR:]
    n, s, _ = x.shape; h = x[:, :, 96:].reshape(n, 2 * s, 2, 96); a = lambda y: jnp.maximum(jax.nn.leaky_relu(y, .2), -.4); null = jnp.zeros_like(h[:, :, :1])
    for l in (15, 17):
        q = jnp.concatenate([jnp.zeros_like(h[:, :, :1]), h, jnp.zeros_like(h[:, :, :1])], 2); h = a(jnp.concatenate([q[:, :, :-2], q[:, :, 1:-1], q[:, :, 2:]], -1) @ p[f'c{l}'] + p[f'd{l}'])
        h = a(jnp.concatenate([h[:, :-2], h[:, 1:-1], h[:, 2:]], -1) @ p[f'c{l + 1}'] + p[f'd{l + 1}'])
    h = h.reshape(n, s - 2, 4, 96).max(2); h = jnp.concatenate([h[:, :-2], h[:, 1:-1], h[:, 2:]], -1) @ p['c19'] + p['d19']; return jnp.concatenate([h, x[:, VOR:, 96:]], -1)


def netz(p, f, x, s=None):
    """x [Stapel, Zeit, 480] -> Rohwert je Zeitpunkt [Stapel, Zeit-19]; s: Zufall fürs Ausblenden beim Lernen"""
    h = (vorn(p, x) - f['mu']) / f['sd']
    if s is not None:
        a, b, s = jax.random.split(s, 3); h = h + .15 * jax.random.normal(a, h.shape); h = h * jax.random.bernoulli(b, .85, (h.shape[0], 1, h.shape[2])) / .85
    h = jax.nn.relu(h @ p['e'] + p['eb'])
    for i, d in enumerate(WEIT):
        g = jnp.concatenate([h[:, :-2 * d], h[:, d:-d], h[:, 2 * d:]], -1)
        if s is not None: s, a = jax.random.split(s); g = g * jax.random.bernoulli(a, .85, (g.shape[0], 1, g.shape[2])) / .85
        h = jax.nn.relu(g @ p[f'w{i}'] + p[f'b{i}']) + h[:, 2 * d:]
    return (jnp.concatenate([h[:, :-1], h[:, 1:]], -1) @ p['o'] + p['ob'])[..., 0]


@jax.jit
def _werte(p, f, x): return netz(p, f, x)


def bewerte(p, f, X, stueck=8192):
    """Rohwerte für einen langen Strom; die ersten 19 Zeitpunkte haben keinen Wert"""
    aus = np.full(len(X), -20., np.float32); n = len(X); X = np.asarray(X)
    for a in range(0, n - F + 1, stueck):
        t = X[a:a + stueck + F - 1].astype(np.float32); k = len(t)
        if k < stueck + F - 1: t = np.concatenate([t, np.zeros((stueck + F - 1 - k, X.shape[1]), np.float32)])
        z = np.asarray(_werte(p, f, t[None]))[0]; m = min(stueck, n - F + 1 - a); aus[a + F - 1:a + F - 1 + m] = z[:m]
    return aus


def lade(A, teil, art):
    return [(os.path.basename(p)[:-4], np.load(p)) for p in sorted(glob.glob(f'{A}/daten/stroeme/{art}-{teil}-*.npz'))]


def stroeme(A, teil):
    """alles, was kein Ruf ist: [(Name, Merkmale, gilt als Gegenbeispiel)]"""
    aus = []
    for n, z in lade(A, teil, 'strom'):
        X = z['X']; ok = z['gut'].copy() if 'gut' in z.files else np.ones(len(X), bool); ok[:F] = False; aus.append((n, X, ok))
    return aus


def kopf(A, name):
    z = np.load(f'{A}/daten/kopf-{name}.npz'); return {k: jnp.asarray(z[k]) for k in z.files if k not in ('mu', 'sd')}, {k: jnp.asarray(z[k]) for k in ('mu', 'sd')}


def lernen(A, name, runden=16, samen=1, anfang=None, hart=2.):
    r = np.random.default_rng(samen); R = [z for _, z in lade(A, 'ueben', 'rufe')]; Xp, Gp, Vp = (np.concatenate([z[k] for z in R]) for k in 'XGV'); S = stroeme(A, 'ueben'); print(len(Xp), 'Rufe,', round(sum(len(x) for _, x, _ in S) * .08 / 3600, 1), 'h anderes', {n[12:]: round(len(x) * .08 / 3600, 1) for n, x, _ in S}, flush=True)
    Xn, ok = np.concatenate([x for _, x, _ in S]), np.concatenate([o for _, _, o in S]); del S, R; GP, VP = Gp[:, F - 1:], Vp[:, F - 1:]
    if anfang: p, f = kopf(A, anfang); p = {**google(A + '/dl/embedding_model.onnx'), **p}; rate = 7e-4
    else: q = Xn[r.choice(len(Xn), 100000)].astype(np.float32); p, f = anlegen(samen, q.mean(0), q.std(0) + 1e-3); rate = 2e-3
    BP, BN, LN, BH, LH, je = 256, 256, 24, 768, 3, 150      # Rufe; zusammenhängende Stücke mit je LN Zeitpunkten; schwere Stellen mit Nachbarn; Schritte je Runde
    plan = optax.cosine_decay_schedule(rate, runden * je, .02); o = optax.chain(optax.clip_by_global_norm(1.), optax.adamw(plan, weight_decay=2e-4)); z = o.init(p); gl = p; sacht = {k: .3 if k in SCHICHTEN else 1. for k in p}
    mittel = lambda y, m: (jax.nn.softplus(y) * m).sum() / (m.sum() + 1)

    def verlust(p, xp, g, v, xz, mz, xh, mh, s):
        a, b, c = jax.random.split(s, 3); y = netz(p, f, xp, a); m = jnp.where(g, y, -1e9).max(1)
        return jax.nn.softplus(-m).mean() + .3 * mittel(y, v) + mittel(netz(p, f, xz, b), mz) + hart * mittel(netz(p, f, xh, c), mh)

    @jax.jit
    def schritt(p, z, gl, xp, g, v, xz, mz, xh, mh, s, n):
        l, d = jax.value_and_grad(verlust)(p, xp, g, v, xz, mz, xh, mh, s); d, z = o.update(d, z, p); p = optax.apply_updates(p, {k: w * sacht[k] for k, w in d.items()}); return p, z, jax.tree.map(lambda a, b: a + (b - a) * jnp.maximum(.002, 1 / (1 + n / 8)), gl, p), l
    FN, FH = np.arange(F + LN - 1)[None] - F + 1, np.arange(F + LH - 1)[None] - F + 1 - LH // 2; gilt = np.nonzero(ok)[0]; gilt = gilt[(gilt > F + 2) & (gilt < len(Xn) - LN - 2)]; w = bewerte(gl, f, Xn) if anfang else None; s = jax.random.PRNGKey(samen + 99); t0 = time.time()
    def schwerste(w): w[~ok] = -99; w[:F + 3] = w[-LN - 2:] = -99; return np.argpartition(-w, 60000)[:60000]
    schwer = schwerste(w) if anfang else r.choice(gilt, 200000)
    for run in range(runden):
        ls = []
        for k in range(je):
            j = r.integers(0, len(Xp), BP); s, u = jax.random.split(s); zi, hi = gilt[r.integers(0, len(gilt), BN)][:, None] + FN, schwer[r.integers(0, len(schwer), BH)][:, None] + FH
            p, z, gl, l = schritt(p, z, gl, Xp[j].astype(np.float32), GP[j], VP[j], Xn[zi].astype(np.float32), ok[zi[:, F - 1:]], Xn[hi].astype(np.float32), ok[hi[:, F - 1:]], u, float(run * je + k)); ls.append(l)
        w = bewerte(gl, f, Xn); schwer = schwerste(w); print(f'Runde {run + 1}/{runden} Verlust {np.mean([float(a) for a in ls]):.4f} schwerste Gegenprobe {np.sort(w)[-20:].mean():.2f} {time.time() - t0:.0f} s', flush=True)
        if run % 4 == 3 or run == runden - 1: np.savez(f'{A}/daten/kopf-{name}.npz', **{k: np.asarray(v) for k, v in {**gl, **f}.items()}); messen(A, name, 'wahl')


def ausloeser(w, schwelle, sperre=12):
    """Meldungen im Dauerstrom, danach eine Sekunde Ruhe"""
    i = np.nonzero(w > schwelle)[0]; n = 0; letzte = -99
    for k in i:
        if k - letzte > sperre: n += 1; letzte = k
    return n


def messen(A, namen, teil='wahl'):
    P = [kopf(A, n) for n in namen.split(',')]; wert = lambda X: np.mean([bewerte(p, f, X) for p, f in P], 0); STR, NEG = {}, []
    for n, X, ok in stroeme(A, teil):
        w = wert(X); w[~ok] = -99
        if 'gemisch' in n: d = dict(lade(A, teil, 'strom'))[n]['neg']; NEG += [(a, w[v:b + 1].max() if b >= v else -99) for v, b, a in d]
        else: STR[n] = (w, len(X) * .08 / 3600)
    h = sum(v[1] for v in STR.values()); art, nw = np.array([a for a, _ in NEG]), np.array([w for _, w in NEG]); R = lade(A, teil, 'rufe'); X, G = (np.concatenate([z[k] for _, z in R]) for k in 'XG'); ort, stimme, satz = (np.concatenate([z[k] for _, z in R]) for k in ('ort', 'stimme', 'satz'))
    y = np.mean([np.concatenate([np.asarray(_werte(p, f, X[a:a + 2048].astype(np.float32))) for a in range(0, len(X), 2048)]) for p, f in P], 0); m = np.where(G[:, F - 1:], y, -99).max(1); letzte = None
    print(f'  {teil}: {len(m)} Rufe, echte Sprache {h:.1f} h, {len(nw)} Verwechslungen')
    for ziel in (5, 1, .5, .1):
        lo, hi = -10., 25.
        for _ in range(30): mi = (lo + hi) / 2; lo, hi = (mi, hi) if sum(ausloeser(w, mi) for w, _ in STR.values()) / h > ziel else (lo, mi)
        if hi == letzte: continue
        letzte = hi; zeile(hi, ziel, m, ort, stimme, satz, art, nw, STR)
    for th in np.quantile(m, [.1, .05]): zeile(th, 0, m, ort, stimme, satz, art, nw, STR)
    return y, m, STR


def zeile(th, ziel, m, ort, stimme, satz, art, nw, STR):
    t = m > th; O = ['klar', 'zimmer', 'klasse', 'musik', 'laut']; print(f"  Schwelle {th:5.2f}{f' (höchstens {ziel} je Stunde)' if ziel else ''}: Treffer {100 * t.mean():.1f} % | " + ' '.join(f'{O[o]} {100 * t[ort == o].mean():.0f}' for o in range(5) if (ort == o).any()) + ' | ' + ' '.join(f'{s} {100 * t[stimme == s].mean():.0f}' for s in sorted(set(stimme))) + f' | Satz {100 * t[satz == 1].mean():.0f} | falsch: ' + ' '.join(f"{n} {100 * (nw[art == i] > th).mean():.1f} %" for i, n in enumerate(['hart', 'hey+', 'satz', 'worte', 'rede']) if (art == i).any()) + ' | ' + ' '.join(f"{k.split('-', 2)[2]} {ausloeser(v[0], th) / v[1]:.2f}/h" for k, v in STR.items()), flush=True)


def ausgeben(A, name, schwelle, unsicher, ziel):
    z = np.load(f'{A}/daten/kopf-{name}.npz'); w = {k: np.asarray(z[k], np.float32) for k in TEILE}; w['ob'] = w['ob'] - float(schwelle); d = {'was': 'Kopf für „Hey Leo“, selbst gelernt mit lernen.py; Reihenfolge und Form siehe ruf.c', 'schwelle': .5, 'unsicher': round(1 / (1 + float(np.exp(float(schwelle) - float(unsicher)))), 4)}; roh = lambda v: np.asarray(v).astype('<f2').tobytes()
    if 'c15' in z.files:                      # die mitgelernten Faltungen 15 bis 19 in der Reihenfolge der Datei: [Ausgang][Eingang][Nachbar], Versatz; der letzte Versatz steckt in mu
        w['mu'][:96] -= z['d19']; d['netz'] = base64.b64encode(b''.join(roh(z[f'c{l}'].reshape(3, 96, 96).transpose(2, 1, 0)) + (roh(z[f'd{l}']) if l < 19 else b'') for l in range(15, 20))).decode()
    d['werte'] = {k: base64.b64encode(roh(v)).decode() for k, v in w.items()}; json.dump(d, open(ziel, 'w', encoding='utf-8'), ensure_ascii=False, indent=0); print(os.path.getsize(ziel), 'Bytes')


if __name__ == '__main__':
    a = sys.argv[1:]
    if a[1] == 'lernen': lernen(a[0], a[2], *(int(x) for x in a[3:5]))
    elif a[1] == 'fein': lernen(a[0], a[2], *(int(x) for x in a[4:6]), **({} if len(a) > 5 else {'samen': 1}), anfang=a[3])
    elif a[1] == 'ausgeben': ausgeben(a[0], *a[2:6])
    else: messen(a[0], a[2], a[3])
