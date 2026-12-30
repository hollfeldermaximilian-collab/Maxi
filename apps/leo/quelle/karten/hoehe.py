"""Höhen und Meerestiefen der Erde als kleines Graubild (AVIF, 4096 × 2048, Länge × Breite).

Quelle: Terrarium-Höhenkacheln, Stufe 4 (https://registry.opendata.aws/terrain-tiles/). Auf dieser Stufe stammen
sie aus ETOPO1 (NOAA), GMTED2010 (USGS) und SRTM (NASA), alles gemeinfrei. Verkleinert, geglättet, gepackt.
Ein Bildpunkt sind am Äquator 9,8 km. Grauwert v: Land h = ((v-96)/159)²·8900 m, Meer h = -((96-v)/96)²·11000 m.

Aufruf: python3 -I hoehe.py <Ordner mit x-y.png der Stufe 4> <Ziel.avif>
"""
import sys

import numpy as np
from PIL import Image


def lies(ordner):
    m = np.zeros((4096, 4096), np.float32)
    for x in range(16):
        for y in range(16):
            a = np.asarray(Image.open(f"{ordner}/{x}-{y}.png").convert("RGB")).astype(np.float32)
            m[y * 256 : y * 256 + 256, x * 256 : x * 256 + 256] = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
    # einzelne Ausreißer: weichen sie weit vom Mittel der Nachbarn ab, gilt das Mittel
    n = (np.roll(m, 2, 0) + np.roll(m, -2, 0) + np.roll(m, 2, 1) + np.roll(m, -2, 1)) / 4
    return np.where(np.abs(m - n) > 2600, n, m)


def gleichabstand(m, breit=4096, mehr=2):
    """von der Mercator-Karte auf gleichabständige Längen und Breiten"""
    h = breit // 2
    b = 90 - (np.arange(h * mehr) + 0.5) * 180 / (h * mehr)
    y = (1 - np.log(np.tan(np.pi / 4 + np.radians(np.clip(b, -85.05, 85.05)) / 2)) / np.pi) / 2 * 4096
    y = np.clip(y, 0, 4094.99)
    x = (np.arange(breit * mehr) + 0.5) / (breit * mehr) * 4096
    y0, x0 = y.astype(int), np.minimum(x.astype(int), 4094)
    fy, fx = (y - y0)[:, None], (x - x0)[None, :]
    a = m[y0][:, x0] * (1 - fy) * (1 - fx) + m[y0 + 1][:, x0] * fy * (1 - fx)
    a += m[y0][:, x0 + 1] * (1 - fy) * fx + m[y0 + 1][:, x0 + 1] * fy * fx
    return a.reshape(h, mehr, breit, mehr).mean((1, 3))


def weich(a, n):
    for _ in range(n):
        a = (np.roll(a, 1, 0) + 2 * a + np.roll(a, -1, 0)) / 4
        a = (np.roll(a, 1, 1) + 2 * a + np.roll(a, -1, 1)) / 4
    return a


def main(ordner, ziel):
    e = gleichabstand(lies(ordner))
    # das tiefe Meer darf weicher sein als das Land, das spart die Hälfte
    e = np.where(e < -300, weich(e, 6), e)
    v = np.where(e >= 0, 96 + 159 * np.sqrt(np.clip(e, 0, None) / 8900), 96 - 96 * np.sqrt(np.clip(-e, 0, None) / 11000))
    Image.fromarray(np.clip(v, 0, 255).round().astype(np.uint8)).save(ziel, "AVIF", quality=int(sys.argv[3]) if len(sys.argv) > 3 else 45, speed=0)
    w = np.asarray(Image.open(ziel).convert("L")).astype(np.float32)
    d = np.where(w >= 96, ((w - 96) / 159) ** 2 * 8900, -(((96 - w) / 96) ** 2) * 11000)
    f, land = np.abs(d - e), e > 300
    import os

    print(os.path.getsize(ziel), "Bytes; Abweichung über 300 m Höhe: im Mittel %.0f m, 95 %% unter %.0f m; höchster Punkt %.0f m, tiefster %.0f m" % (f[land].mean(), np.percentile(f[land], 95), d.max(), d.min()))


main(sys.argv[1], sys.argv[2])
