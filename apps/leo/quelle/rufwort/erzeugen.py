"""Künstliche Stimmen sprechen „Hey Ion“ und alles, was so ähnlich klingt.
python -I erzeugen.py <Modellordner> <Zielordner> <ueben|wahl|pruefen> <positiv|anrede|hart|satz> <Stimme> <Anzahl> [Zufallszahl]
Ergebnis je Lauf: eine .npz mit Ton (16 kHz, 16 Bit, aneinandergehängt), Längen, Texten und Sprechern."""
import sys, os, json, glob, random, numpy as np, onnxruntime as ort
from scipy.signal import resample_poly
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import saetze as S
from lautschrift import ipa
from reihen import wahlstimme

# Stimme: Ordner, Art, Sprecher zum Üben, Sprecher nur zum Prüfen, Lizenz der Stimmdaten
STIMMEN = {
    'libritts': ('vits-piper-en_US-libritts_r-medium-int8', 'piper', range(0, 800), range(800, 904), 'CC BY 4.0'),
    'vctk': ('vits-piper-en_GB-vctk-medium', 'piper', range(0, 88), range(88, 109), 'CC BY 4.0'),
    'eva': ('vits-piper-de_DE-eva_k-x_low', 'piper', [0], [], 'M-AILABS, frei auch gewerblich'),
    'kerstin': ('vits-piper-de_DE-kerstin-low', 'piper', [0], [], 'CC0'),
    'thorsten': ('vits-piper-de_DE-thorsten-medium', 'piper', [0], [], 'CC0'),
    'gefuehle': ('vits-piper-de_DE-thorsten_emotional-medium', 'piper', range(0, 8), [], 'CC0'),
    'karlsson': ('vits-piper-de_DE-karlsson-low', 'piper', [], [0], 'M-AILABS, frei auch gewerblich'),
    'ramona': ('vits-piper-de_DE-ramona-low', 'piper', [], [0], 'M-AILABS, frei auch gewerblich'),
    'miro': ('vits-piper-de_DE-miro-high', 'piper', [], [0], 'nur zum Prüfen'),
    'dii': ('vits-piper-de_DE-dii-high', 'piper', [], [0], 'nur zum Prüfen'),
    'super': ('sherpa-onnx-supertonic-3-tts-int8-2026-05-11', 'super', [0, 1, 2, 4, 5, 6, 7, 9], [3, 8], 'MIT'),
    'kokoro': ('kokoro-multi-lang-v1_0', 'kokoro', [i for i in range(53) if i % 5 != 2], [i for i in range(53) if i % 5 == 2], 'Apache-2.0'),
}


def ziehe(r, l):
    return r.choices([v[0] for v in l], [v[1] for v in l])[0]


def rufwort(r):
    return ziehe(r, S.HEY) + ziehe(r, S.TRENNER) + ziehe(r, S.ION)


FREMD = {'ç': 'ʃ', 'x': 'h', 'ʏ': 'ʊ', 'y': 'u', 'ø': 'ɜ', 'œ': 'ɜ', 'ʁ': 'ɹ', 'ɾ': 'ɹ', 'ɐ': 'ɚ', 'ɜ': 'ɚ'}


def laute(text, r):
    """deutsche Lautschrift, „hey“ so gesprochen, wie man es sagt"""
    t = ipa(text)
    for alt in ('hˈaɪ', 'haɪ'):
        if text.lower().startswith('hey') and t.startswith(alt):
            t = ziehe(r, S.HEY) + t[len(alt):]
    if 'John' in text or 'Johnny' in text:
        t = t.replace('dʒˈɔn', r.choice(['dʒˈɔn', 'dʒˈɒn', 'dʒˈɔn', 'ʒˈɔn', 'tʃˈɔn']))
    if ' Ion' in ' ' + text:      # auch als falsches Beispiel alle Aussprachen von „Ion“
        t = t.replace('ˈɪoːn', r.choice(['ˈɪoːn', 'ˈiːɔn', 'iˈoːn', 'ˈiːoːn', 'jˈoːn']), 1)
    return t


class Piper:
    def __init__(self, ordner):
        p = [f for f in glob.glob(ordner + '/*.onnx')][0]
        self.c = json.load(open(p + '.json')); o = ort.SessionOptions(); o.intra_op_num_threads = 1; o.inter_op_num_threads = 1; o.log_severity_level = 3
        self.n = ort.InferenceSession(p, o, providers=['CPUExecutionProvider']); self.rate = self.c['audio']['sample_rate']; self.englisch = self.c['espeak']['voice'].startswith('en')

    def __call__(self, t, sid, r, tempo):
        if self.englisch:
            for a, b in FREMD.items(): t = t.replace(a, b)
        k = self.c['phoneme_id_map']; ids = [1, 0]
        for z in t:
            if z in k: ids += [k[z][0], 0]
        ids.append(2)
        ein = {'input': np.array([ids], np.int64), 'input_lengths': np.array([len(ids)], np.int64), 'scales': np.array([r.uniform(.35, .85), tempo, r.uniform(.4, .95)], np.float32)}
        if self.c.get('num_speakers', 1) > 1: ein['sid'] = np.array([sid], np.int64)
        return self.n.run(None, ein)[0].ravel(), self.rate


class Sherpa:
    def __init__(self, ordner, art):
        import sherpa_onnx as so
        d = ordner + '/'; self.so, self.art = so, art
        if art == 'super':
            m = so.OfflineTtsModelConfig(supertonic=so.OfflineTtsSupertonicModelConfig(duration_predictor=d + 'duration_predictor.int8.onnx', text_encoder=d + 'text_encoder.int8.onnx', vector_estimator=d + 'vector_estimator.int8.onnx',
                vocoder=d + 'vocoder.int8.onnx', tts_json=d + 'tts.json', unicode_indexer=d + 'unicode_indexer.bin', voice_style=d + 'voice.bin'), num_threads=1, provider='cpu')
        else:
            m = so.OfflineTtsModelConfig(kokoro=so.OfflineTtsKokoroModelConfig(model=d + 'model.onnx', voices=d + 'voices.bin', tokens=d + 'tokens.txt', data_dir=d + 'espeak-ng-data', lexicon=d + 'lexicon-us-en.txt', lang='de'), num_threads=1, provider='cpu')
        self.t = so.OfflineTts(so.OfflineTtsConfig(model=m, max_num_sentences=1))

    def __call__(self, text, sid, r, tempo):
        g = self.so.GenerationConfig(); g.sid = sid; g.speed = 1 / tempo; g.num_steps = r.choice([4, 5, 6]); g.extra = {'lang': r.choice(['de', 'de', 'de', 'de', 'en'])} if self.art == 'super' else {}
        if self.art == 'kokoro':        # bekommt die Lautschrift; englische Sprecher kennen Zwielaute als eigene Zeichen
            t = text.replace('dʒ', 'ʤ').replace('tʃ', 'ʧ')
            if sid < 28:
                for a, b in (('eɪ', 'A'), ('ɛɪ', 'A'), ('æɪ', 'A'), ('aɪ', 'I'), ('aʊ', 'W'), ('ɔø', 'Y')): t = t.replace(a, b)
            g.tokens = [list(t)]; g.extra = {'lang': 'de'}; text = ''
        a = self.t.generate(text, g); return np.array(a.samples, np.float32), a.sample_rate


def saeubern(x, rate):
    """auf 16 kHz, Stille an den Rändern weg, volle Lautstärke"""
    if rate != 16000:
        g = np.gcd(rate, 16000); x = resample_poly(x, 16000 // g, rate // g)
    if len(x) < 2400: return None
    h = np.sqrt(np.convolve(x ** 2, np.ones(160) / 160, 'same')); s = h.max()
    if s < 1e-3: return None
    l = np.nonzero(h > s * .02)[0]; x = x[max(0, l[0] - 80):l[-1] + 160]
    return (x / np.abs(x).max() * 30000).astype(np.int16)


def main(modelle, ziel, teil, art, name, zahl, samen=1):
    ordner, typ, ueben, pruefen, _ = STIMMEN[name]; sprecher = [s for s in ueben if wahlstimme(name, s)] if teil == 'wahl' else list(ueben if teil == 'ueben' else pruefen)
    if not sprecher: return print(name, 'hat hier keine Sprecher')
    r = random.Random(f'{samen}{teil}{art}{name}'); p = glob.glob(f'{modelle}/{ordner}/{ordner}')[0]; m = Piper(p) if typ == 'piper' else Sherpa(p, typ)
    if teil != 'pruefen': hart, saetz, namen = S.HART, S.UNTERRICHT, S.NAMEN
    else: hart, saetz, namen = S.HART_PRUEF + S.HART, S.UNTERRICHT_PRUEF, S.NAMEN_PRUEF + S.NAMEN
    ton, laenge, texte, wer, i = [], [], [], [], 0
    while len(ton) < zahl:
        sid = sprecher[i % len(sprecher)]; i += 1; tempo = r.uniform(.72, 1.35) if art == 'positiv' else r.uniform(.75, 1.25)
        if art == 'positiv':
            if typ != 'super': t = rufwort(r); spr = t + ziehe(r, S.SCHLUSS)
            else: t = spr = r.choice(S.GESCHRIEBEN)
        elif art == 'anrede':         # Rufwort und Befehl in einem Atemzug
            b = r.choice(S.BEFEHLE); k = r.choice([', ', ', ', ' ', '. ', '! '])
            if typ != 'super': t = rufwort(r); spr = t + k + ipa(b) + '.'
            else: t = r.choice(S.GESCHRIEBEN[:4] + S.GESCHRIEBEN[5:8]).rstrip('!?.'); spr = t + k + b
        else:
            t = r.choice(saetz) if art == 'satz' else 'hey ' + r.choice(namen) if r.random() < .42 else r.choice(hart)
            spr = laute(t, r) + r.choice(['', '.', '!', '?', ',']) if typ != 'super' else t[0].upper() + t[1:]
        x = saeubern(*m(spr, sid, r, tempo))
        if x is None or art == 'positiv' and not 4800 <= len(x) <= 28000: continue
        ton.append(x); laenge.append(len(x)); texte.append(t); wer.append(sid)
    os.makedirs(ziel, exist_ok=True); np.savez(f'{ziel}/{teil}-{art}-{name}-{samen}.npz', ton=np.concatenate(ton), laenge=np.array(laenge), texte=np.array(texte), wer=np.array(wer))
    print(teil, art, name, len(ton), 'Stück,', round(sum(laenge) / 16000 / 60, 1), 'Minuten, Mittel', round(np.mean(laenge) / 16000, 2), 's')


if __name__ == '__main__':
    a = sys.argv[1:]; main(a[0], a[1], a[2], a[3], a[4], int(a[5]), int(a[6]) if len(a) > 6 else 1)
