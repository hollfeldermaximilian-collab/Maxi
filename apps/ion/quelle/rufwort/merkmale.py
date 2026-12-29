"""Von 16-kHz-Ton zu Sprachmerkmalen, Zeile für Zeile so gerechnet wie in ruf.c.
Ton (Skala 16 Bit) -> 32 Mel-Bänder alle 10 ms -> 480 Zahlen alle 80 ms aus Googles freiem Sprachmerkmal-Netz (Apache-2.0):
96 vom Ausgang (Überblick über 0,76 s) und 4 x 96 von der Schicht davor (zweimal 40 ms, zwei Bänder; feiner, Überblick über 0,4 s)."""
import numpy as np, onnx, onnxruntime as ort
from onnx import helper, numpy_helper as nh

RATE, FENSTER, SCHRITT, FFT, BAENDER = 16000, 400, 160, 512, 32
VORLAUF, TAKT = 76, 8          # Mel-Zeilen bis zum ersten Merkmal, danach eines je TAKT
ZAHL = 480                     # Zahlen je Merkmal


def mel_gewichte():
    """Dreiecksfilter 60 bis 3800 Hz auf der Slaney-Skala, flächengleich"""
    l = np.log(6.4) / 27
    hin = lambda f: f * 3 / 200 if f < 1000 else 15 + np.log(f / 1000) / l
    e = np.array([m * 200 / 3 if m < 15 else 1000 * np.exp(l * (m - 15)) for m in np.linspace(hin(60.), hin(3800.), BAENDER + 2)])
    f = np.linspace(0, RATE / 2, FFT // 2 + 1)
    w = [np.maximum(0, np.minimum((f - e[i]) / (e[i + 1] - e[i]), (e[i + 2] - f) / (e[i + 2] - e[i + 1]))) * 2 / (e[i + 2] - e[i]) for i in range(BAENDER)]
    return np.stack(w, 1).astype(np.float32)


_W, _H = mel_gewichte(), (.5 - .5 * np.cos(2 * np.pi * np.arange(FENSTER) / FENSTER)).astype(np.float32)


def mel(x):
    """x: float32 in 16-Bit-Skala. Der Boden liegt fest bei Leistung 1, damit Stille überall gleich aussieht."""
    n = 1 + (len(x) - FFT) // SCHRITT
    if n < 1:
        return np.zeros((0, BAENDER), np.float32)
    s = np.lib.stride_tricks.sliding_window_view(x, FFT)[::SCHRITT][:n, 56:456] * _H
    p = np.abs(np.fft.rfft(s, FFT)) ** 2
    return (np.log10(np.maximum(p @ _W, 1.)) + 2).astype(np.float32)


class Merkmale:
    def __init__(self, pfad, faeden=1):
        m = onnx.load(pfad); g = m.graph
        for i in g.initializer:                       # beliebige Länge statt fester 76 Zeilen
            if i.name == g.node[0].input[1]: i.CopyFrom(nh.from_array(np.array([0, 1, -1, 32], np.int64), i.name))
        ende = g.node[-1]; aus = ende.input[0]; g.node.remove(ende); del g.output[:]
        mitte = [n for n in g.node if n.op_type == 'MaxPool'][3].output[0]
        for a in (aus, mitte): g.output.append(helper.make_tensor_value_info(a, onnx.TensorProto.FLOAT, None))
        del g.value_info[:]
        g.input[0].type.tensor_type.shape.dim[1].dim_param = 'zeit'
        o = ort.SessionOptions(); o.intra_op_num_threads = faeden; o.inter_op_num_threads = 1
        self.n = ort.InferenceSession(m.SerializeToString(), o, providers=['CPUExecutionProvider']); self.ein = g.input[0].name

    def __call__(self, mels):
        """mels: [Stapel, Zeit, 32] -> [Stapel, Schritte, 480]"""
        r, m = self.n.run(None, {self.ein: mels[..., None].astype(np.float32)}); n = r.shape[2]
        m = m.transpose(0, 2, 3, 1).reshape(len(m), -1, 192)[:, 8:8 + 2 * n]          # Zeilen, die im selben Augenblick fertig sind wie der Ausgang
        return np.concatenate([r[:, :, :, 0].transpose(0, 2, 1), m.reshape(len(m), n, 384)], -1)

    def ton(self, x):
        m = mel(x); return self(m[None])[0] if len(m) >= VORLAUF else np.zeros((0, ZAHL), np.float32)
