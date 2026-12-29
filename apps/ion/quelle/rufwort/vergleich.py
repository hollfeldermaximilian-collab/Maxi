"""Rechnet ruf.c dasselbe wie die Vorlage aus lernen.py? Beide bekommen dieselbe echte Sprache mit einer langen Stille darin.
python -I vergleich.py <Arbeitsordner> <Kopfname> <Schwelle> <ruf.so> <ruf.bin>      Kopfname und Schwelle wie bei „lernen.py … ausgeben“"""
import sys, os, time, ctypes, numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import merkmale as M, lernen as L, reihen as Re, pruefen as P
R, TAKT = 16000, 1280


def kern(k, x):
    """Mel-Zeilen, Merkmale, Rohwert und ob überhaupt gerechnet wurde, je Takt"""
    m, e, w, an = [], [], [], []; k.l.ruf_leeren(k.p); k.l.ruf_schwelle_setzen(k.p, 2.)
    for i in range(len(x) // TAKT):
        c = np.ascontiguousarray(x[i * TAKT:(i + 1) * TAKT], np.float32); k.l.ruf_ton(k.p, ctypes.c_void_p(c.ctypes.data), TAKT); an.append(k.l.ruf_wert(k.p) > 0)
        for z, was, n in ((m, 0, 256), (e, 1, M.ZAHL), (w, 2, 1)): z.append(np.ctypeslib.as_array(k.l.ruf_innen(k.p, was), (n,)).copy())
    return np.array(m), np.array(e), np.array(w)[:, 0], np.array(an)


def main(A, name, schwelle, so, bin_):
    k = P.Kern(so, bin_); g = bytearray(open(bin_, 'rb').read()); g[5000] ^= 1; assert k.l.ruf_laden(k.p, bytes(g), len(g)) == 0, 'beschädigte Datei angenommen'; k = P.Kern(so, bin_)
    p, f = L.kopf(A, name); rede = np.concatenate(Re.reden(A + '/daten', 'pruefen')[:6]).astype(np.float32) / 32768; x = np.concatenate([rede[:20 * R], np.random.default_rng(1).normal(size=30 * R) * 2e-4, rede[20 * R:40 * R]]).astype(np.float32)
    m = M.mel(np.concatenate([np.zeros(352, np.float32), x]) * 32768); e = M.Merkmale(A + '/dl/embedding_model.onnx')(m[None, 4:])[0]; w = L.bewerte(p, f, e.astype(np.float32), 512) - float(schwelle)
    t = time.time(); km, ke, kw, an = kern(k, x); t = time.time() - t; n = len(kw); seit = np.zeros(n, int)      # Takte seit der letzten Ruhepause des Kerns
    for i in range(1, n): seit[i] = seit[i - 1] + 1 if an[i] else 0
    j = np.arange(L.F - 1, min(len(e), n - 9)); d = np.abs(kw[j + 9] - w[j]); ganz = seit[j + 9] >= 27; kurz = an[j + 9] & ~ganz & (j > 60)      # 0,76 s Netz und 16 Merkmale Kopf, danach zählt nichts Älteres mehr
    z = (j + 9)[ganz]; mel = np.abs(km[z].reshape(-1, 32) - m[(z[:, None] * 8 + np.arange(8)).ravel()]).max(); eigen = 'c15' in p
    print(f'{len(z)} Takte verglichen: Mel {mel:.1e}, Merkmal {np.abs(ke[z][:, 96 if eigen else 0:] - e[j[ganz]][:, 96 if eigen else 0:]).max():.3f} bei Streuung {e.std():.1f}, Rohwert {d[ganz].max():.4f}; in den zwei Sekunden nach einer Ruhepause {d[kurz].max() if kurz.any() else 0:.3f}')
    print(f'gerechnet in {100 * an.mean():.0f} % der Zeit, {100 * t / (len(x) / R):.2f} % eines Kerns, {k.l.ruf_platz() / 1e6:.2f} MB')


if __name__ == '__main__': main(*sys.argv[1:])
