"""Räume, Geräusche, Stimmengewirr und Musik, wie sie ein Mikrofon hört. Alles gerechnet, nichts aufgenommen
(nur die Haushaltsgeräusche stammen aus Speech Commands, CC BY 4.0)."""
import glob, numpy as np, soundfile as sf
from scipy.signal import fftconvolve, butter, sosfilt
R = 16000


def raum(r, hall=None, weit=None):
    """Raumantwort: Spiegelquellen für die ersten 60 ms, danach abklingendes Rauschen, Höhen schneller als Tiefen"""
    hall = r.uniform(.15, .8) if hall is None else r.uniform(*hall); weit = r.uniform(.3, 4) if weit is None else r.uniform(*weit)
    L = np.array([r.uniform(3, 9), r.uniform(2.5, 8), r.uniform(2.3, 3.5)]); mic = L * np.array([r.uniform(.15, .85), r.uniform(.15, .85), r.uniform(.25, .5)])
    v = np.array([r.normal(), r.normal(), r.normal() * .3]); q = np.clip(mic + v / np.linalg.norm(v) * weit, .2, L - .2); weit = max(.15, np.linalg.norm(q - mic))
    n = int((hall + .1) * R); h = np.zeros(n)
    b = np.sqrt(max(0, 1 - min(.95, .161 * L.prod() / (2 * (L[0] * L[1] + L[1] * L[2] + L[0] * L[2]) * hall))))
    k = np.arange(-8, 9); g = np.stack(np.meshgrid(k, k, k, [0, 1], [0, 1], [0, 1], indexing='ij'), -1).reshape(-1, 6)
    ort = (1 - 2 * g[:, 3:]) * q + 2 * g[:, :3] * L; d = np.linalg.norm(ort - mic, axis=1); wand = np.abs(2 * g[:, :3] - g[:, 3:]).sum(1)
    t = np.round(d / 343 * R).astype(int); ok = t < min(n, int(weit / 343 * R) + 960); np.add.at(h, t[ok], b ** wand[ok] / d[ok] * np.where(wand[ok] % 2, -1, 1) ** r.integers(0, 2))
    z = np.arange(n) / R; ab = int(weit / 343 * R) + 640; s = r.normal(size=n)
    tief = sosfilt(butter(1, 1200, 'low', fs=R, output='sos'), s) * 2.2; hoch = s - tief / 2.2
    schwanz = tief * 10 ** (-3 * z / hall) + hoch * 10 ** (-3 * z / (hall * r.uniform(.4, .8))); schwanz[:ab] = 0
    krit = .057 * np.sqrt(L.prod() / hall); schwanz *= np.exp(-.276 / hall) / krit / (np.sqrt((schwanz ** 2).sum()) + 1e-9)      # Pegel des diffusen Felds nach 40 ms
    h += schwanz; i = int(weit / 343 * R); h = h[max(0, i - 8):]; return (h / np.sqrt((h ** 2).sum())).astype(np.float32)


def musik(r, sek):
    """einfache Lieder: Akkordfolge, Bass, Melodie, Schlagzeug"""
    n = int(sek * R); y = np.zeros(n + R); bpm = r.uniform(70, 150); b = 60 / bpm; grund = r.integers(45, 57); dur = [[0, 4, 7], [7, 11, 14], [9, 12, 16], [5, 9, 12]]; moll = [[0, 3, 7], [8, 12, 15], [3, 7, 10], [10, 14, 17]]
    f = dur if r.random() < .5 else moll; r.shuffle(f); art = r.integers(1, 7); oben = r.integers(3, 10)

    def ton(m, t0, d, a, o):
        i = int(t0 * R); k = min(int(d * R), len(y) - i)
        if k <= 0: return
        t = np.arange(k) / R; fr = 440 * 2 ** ((m - 69) / 12); w = sum(np.sin(2 * np.pi * fr * j * t * (1 + 1e-4 * j)) / j ** (1 + art / 4) for j in range(1, o) if fr * j < 7600)
        y[i:i + k] += a * w * np.minimum(1, t / .01) * np.exp(-t * r.uniform(.5, 4)) * np.minimum(1, (d - t) / .03).clip(0)
    t, s = 0., 0
    while t < sek:
        ak = f[(s // 4) % 4]
        if s % 4 == 0:
            for m in ak: ton(grund + 12 + m, t, 4 * b, .12, oben)
        if r.random() < .8: ton(grund - 12 + ak[0], t, b, .3, 4)
        for h in range(2):
            if r.random() < .55: ton(grund + 24 + r.choice(ak) + r.choice([0, 0, 0, 2]), t + h * b / 2, b * r.uniform(.4, 1), .2, oben)
        i = int(t * R); k = min(3000, len(y) - i); z = np.arange(k) / R
        y[i:i + k] += (.6 * np.sin(2 * np.pi * (50 * z + 6 * (1 - np.exp(-z * 40)))) * np.exp(-z * 18) if s % 2 == 0 else .35 * r.normal(size=k) * np.exp(-z * 25))
        i = int((t + b / 2) * R); k = min(900, len(y) - i)
        if k > 0: y[i:i + k] += .12 * r.normal(size=k) * np.exp(-np.arange(k) / R * 90)
        t += b; s += 1
    y = y[:n]; return (y / (np.sqrt((y ** 2).mean()) + 1e-9)).astype(np.float32)


def rauschen(r, n, farbe=None):
    farbe = r.uniform(0, 2) if farbe is None else farbe; s = np.fft.rfft(r.normal(size=n)); f = np.arange(len(s)) + 20.; y = np.fft.irfft(s * f ** (-farbe / 2), n)
    if r.random() < .3: y = y / y.std() + sum(np.sin(2 * np.pi * 50 * k * np.arange(n) / R + r.uniform(0, 6)) * r.uniform(0, .5) for k in range(1, 8))
    if r.random() < .3:                     # Klappern, Tippen, Stuhlrücken
        for _ in range(r.integers(1, 12)):
            i = r.integers(0, n); k = min(n - i, r.integers(200, 4000)); y[i:i + k] += y.std() * r.uniform(1, 8) * r.normal(size=k) * np.exp(-np.arange(k) / k * 6)
    return (y / (np.sqrt((y ** 2).mean()) + 1e-9)).astype(np.float32)


class Klang:
    def __init__(self, samen, geraeusche, sprache=None, raeume=160, lieder=12, teil=0):
        """geraeusche: Ordner mit wav; sprache: Liste von int16-Stücken für Stimmengewirr; teil 0 üben, 1 prüfen"""
        r = np.random.default_rng(samen); self.sprache = sprache
        self.g = []
        for p in sorted(glob.glob(geraeusche + '/*.wav')):
            x = sf.read(p, dtype='float32')[0]; h = len(x) * 3 // 5; x = x[h:] if teil else x[:h]; self.g.append(x / (np.sqrt((x ** 2).mean()) + 1e-9))
        self.nah = [raum(r, (.15, .35), (.3, 1)) for _ in range(raeume)]; self.zimmer = [raum(r, (.3, .6), (1, 3)) for _ in range(raeume)]
        self.klasse = [raum(r, (.5, .85), (1.5, 5)) for _ in range(raeume)]; self.lieder = [musik(r, 30) for _ in range(lieder)]

    def stueck(self, r, x, n):
        if len(x) <= n: x = np.tile(x, n // len(x) + 1)
        i = r.integers(0, len(x) - n + 1); return x[i:i + n]

    def grund(self, r, n, art):
        if art == 'geraet': return rauschen(r, n) if r.random() < .5 else self.stueck(r, self.g[r.integers(len(self.g))], n).copy()
        if art == 'musik': return self.stueck(r, self.lieder[r.integers(len(self.lieder))], n).copy()
        y = np.zeros(n, np.float32)         # Stimmengewirr: mehrere Leute, jeder aus eigener Richtung
        for _ in range(r.integers(1, 8)):
            x = self.sprache[r.integers(len(self.sprache))]; x = self.stueck(r, x.astype(np.float32), n); x = x / (np.sqrt((x ** 2).mean()) + 1); y += r.uniform(.3, 1) * fftconvolve(x, self.klasse[r.integers(len(self.klasse))])[:n]
        return y / (np.sqrt((y ** 2).mean()) + 1e-9)

    def mikro(self, r, y):
        """Klangfarbe, Pegel und Übersteuerung des Mikrofons, Ergebnis in 16-Bit-Skala"""
        if r.random() < .5: y = sosfilt(butter(1, r.uniform(60, 300), 'high', fs=R, output='sos'), y)
        if r.random() < .3: y = sosfilt(butter(1, r.uniform(2000, 7000), 'low', fs=R, output='sos'), y)
        s = np.abs(y).max() + 1e-9; z = 10 ** (r.uniform(-32, -1) / 20)
        if r.random() < .05: y = np.tanh(y / s * r.uniform(1.5, 4)); s = 1
        return np.clip(np.round(y / s * z * 32767), -32768, 32767).astype(np.float32)

    ORTE = {'klar': ('nah', 'geraet', 22, 38), 'zimmer': ('zimmer', 'geraet', 10, 25), 'klasse': ('klasse', 'gewirr', 4, 15), 'musik': ('zimmer', 'musik', 0, 12), 'laut': ('zimmer', 'geraet', 0, 10)}

    def misch(self, r, x, ort, vor=0, nach=0, wo=None):
        """x (16-Bit-Skala) in den Raum stellen, mit Umgebung davor und danach; wo: Stellen, an denen gesprochen wird (für den Pegel)"""
        w, art, lo, hi = self.ORTE[ort]; hall = getattr(self, w); x = x.astype(np.float32); y = fftconvolve(x, hall[r.integers(len(hall))])[:len(x) + nach]
        y = np.concatenate([np.zeros(vor, np.float32), y, np.zeros(max(0, len(x) + nach - len(y)), np.float32)]); k = y[vor:vor + len(x)]; k = k if wo is None else k[wo]; p = np.sqrt((k ** 2).mean()) + 1e-9
        return self.mikro(r, y / p + self.grund(r, len(y), art) * 10 ** (-r.uniform(lo, hi) / 20))


def verstimmen(r, x, f):
    """Tonhöhe und Klangfarbe zusammen verschieben: jünger (f>1) oder älter (f<1)"""
    n = int(len(x) / f); return np.interp(np.arange(n) * f, np.arange(len(x)), x.astype(np.float32)).astype(np.int16)
