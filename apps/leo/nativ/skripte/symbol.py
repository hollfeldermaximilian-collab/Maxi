"""Macht aus dem Bild des Nutzers (Kugel aus Lichtpunkten) das App-Symbol: python3 symbol.py <bild> <apps/leo/nativ>.
Mac: schwarze Kachel mit dem üblichen Rand, Windows: Kachel bis zum Rand. In der App selbst kommt das Bild nicht vor.
Klein verschwämmen die Punkte zu Grau: Sie werden vor dem Verkleinern größer und heller, je kleiner, desto mehr."""
import sys
from PIL import Image, ImageChops, ImageDraw, ImageFilter
MITTE, RADIUS = (626, 610), 356

def kugel(bild, seite, anteil):
    """Quadratischer Ausschnitt, in dem die Kugel den Anteil der Breite füllt."""
    h = RADIUS / anteil
    dick, hell = next((d, g) for s, d, g in ((20, 7, 1.7), (28, 7, 1.6), (40, 5, 2.0), (52, 5, 1.7), (72, 3, 1.9), (140, 3, 1.35), (10_000, 1, 1)) if seite <= s)
    n = 2048 if dick == 1 else 512
    a = bild.transform((n, n), Image.Transform.EXTENT, (MITTE[0] - h, MITTE[1] - h, MITTE[0] + h, MITTE[1] + h), Image.Resampling.BICUBIC)
    if dick > 1: a = ImageChops.screen(a.filter(ImageFilter.MaxFilter(dick)).filter(ImageFilter.GaussianBlur(dick / 6)), a)
    a = a.resize((seite, seite), Image.Resampling.LANCZOS)
    # Flächen zwischen den Linien dunkel halten, die Linien selbst hell.
    return a.point(lambda v: min(255, round(255 * (v / 255) ** 1.7 * hell))) if hell > 1 else a

def kachel(bild, seite, randlos):
    rand = 0 if randlos else round(seite * 100 / 1024)
    innen = seite - 2 * rand
    k = kugel(bild, innen, .80 if seite > 40 else .88)
    gross = 8 if seite <= 256 else 4
    m = Image.new('L', (innen * gross, innen * gross), 0)
    ImageDraw.Draw(m).rounded_rectangle((0, 0, innen * gross - 1, innen * gross - 1), innen * gross * .2237, fill=255)
    f = Image.new('RGBA', (seite, seite), (0, 0, 0, 0))
    f.paste(k, (rand, rand), m.resize((innen, innen), Image.Resampling.LANCZOS))
    return f

if __name__ == '__main__':
    bild, ziel = Image.open(sys.argv[1]).convert('RGB'), sys.argv[2]
    for s in (16, 32, 64, 128, 256, 512, 1024): kachel(bild, s, False).save(f'{ziel}/Mac/Assets.xcassets/AppIcon.appiconset/leo-{s}.png', optimize=True)
    alle = [kachel(bild, s, True) for s in (256, 128, 96, 64, 48, 40, 32, 24, 20, 16)]
    alle[0].save(f'{ziel}/Windows/App/leo.ico', sizes=[b.size for b in alle], append_images=alle[1:])
