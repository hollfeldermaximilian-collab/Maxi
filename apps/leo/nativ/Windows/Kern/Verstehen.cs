using System.Numerics;
using System.Text;
using Microsoft.ML.OnnxRuntime;

namespace Leo;

/// <summary>
/// Aus Ton wird deutscher Text, auf diesem Gerät. Modell: Kroko-ASR (Zipformer). Dieselbe Rechnung wie in <c>quelle/gehoer/kern.js</c>:
/// Merkmale wie bei Kaldi (25 ms Fenster alle 10 ms, 80 Mel-Bänder), der Kodierer behält je Block seinen Zustand, und ein Blick voraus rechnet
/// mit Stille am Ende weiter, ohne den Zustand zu verändern. So steht der Text schon da, bevor ein Block (1,3 Sekunden) voll ist.
/// Nur von einem Faden zugleich benutzen.
/// </summary>
public sealed class Verstehen : IDisposable
{
    private const int hz = 16_000, fensterbreite = 400, schritt = 160, punkte = 512, baender = 80, breit = 4;
    private static readonly float leise = MathF.Log(1.1920929e-7f);
    private static readonly double[] fenster = [.. Enumerable.Range(0, fensterbreite).Select(i => Math.Pow(0.5 - 0.5 * Math.Cos(2 * Math.PI * i / (fensterbreite - 1)), 0.85))];
    private static readonly int[] kehr = [.. Enumerable.Range(0, punkte).Select(i => { var r = 0; for (int b = 1, k = punkte >> 1; b < punkte; b <<= 1, k >>= 1) if ((i & b) != 0) r |= k; return r; })];
    private static readonly Complex[] dreh = [.. Enumerable.Range(0, punkte / 2).Select(i => Complex.FromPolarCoordinates(1, -2 * Math.PI * i / punkte))];
    private static readonly (int Ab, double[] Gewicht)[] filter = Filter();
    private static (int, double[])[] Filter()
    {
        static double mel(double f) => 1127 * Math.Log(1 + f / 700);
        double u = mel(20), o = mel(hz / 2.0 - 400), d = (o - u) / (baender + 1);
        return [.. Enumerable.Range(0, baender).Select(b =>
        {
            double l = u + b * d, m = l + d, r = m + d;
            List<double> g = [];
            var ab = -1;
            for (var i = 0; i < punkte / 2; i++) { var x = mel((double)i * hz / punkte); if (x > l && x < r) { if (ab < 0) ab = i; g.Add(x <= m ? (x - l) / (m - l) : (r - x) / (r - m)); } }
            return (ab, g.ToArray());
        })];
    }

    private sealed class Knoten { public readonly Dictionary<char, Knoten> Kinder = []; public double Gut; public bool Ende; }
    private readonly record struct Folge(Knoten Ort, double Soll, double Plus);
    /// <summary>Eine Lesart: Zeichenfolge, Wahrscheinlichkeit, wie sicher jedes Zeichen war und wo sie in der Wortliste steht.</summary>
    private sealed class Lesart { public required string Spur; public required int[] Zeichen; public required double[] Sicher; public required Knoten Ort; public double P, Soll; }
    private sealed record Stand(OrtValue[] Zustand, List<Lesart> Lesarten) { public void Frei() { foreach (var z in Zustand) z.Dispose(); } }

    private readonly InferenceSession kodierer, dekodierer, verbinder;
    private readonly string[] kopf, laut, ein, aus;
    private readonly long[][] form;
    private readonly int lang, block;
    private readonly float[] anfang;
    private readonly Dictionary<(int, int), float[]> vorher = [];
    private readonly RunOptions lauf = new();
    private readonly Complex[] f = new Complex[punkte];
    private readonly double[] roh = new double[fensterbreite];
    private Knoten baum = new();
    private readonly Knoten leer = new();

    /// <param name="ordner">Enthält encoder.onnx, decoder.onnx, joiner.onnx und tokens.txt.</param>
    public Verstehen(string ordner)
    {
        string d(string n) => Modellordner.Datei(ordner, n);
        kopf = [.. File.ReadAllLines(d("tokens.txt")).Where(z => z.Length > 0).Select(z => z[..z.LastIndexOf(' ')])];
        laut = [.. kopf.Select(k => k.Replace('▁', ' ').ToLowerInvariant())];
        using var o = new SessionOptions { GraphOptimizationLevel = GraphOptimizationLevel.ORT_ENABLE_ALL, IntraOpNumThreads = Math.Clamp(Environment.ProcessorCount / 4, 1, 2), InterOpNumThreads = 1 };
        // Zwischen zwei Blöcken schlafen statt warten: Leo hört den ganzen Tag zu.
        o.AddSessionConfigEntry("session.intra_op.allow_spinning", "0");
        kodierer = new(d("encoder.onnx"), o);
        dekodierer = new(d("decoder.onnx"), o);
        verbinder = new(d("joiner.onnx"), o);
        long[] groesse(string n) => [.. kodierer.InputMetadata[n].Dimensions.Select(x => (long)Math.Max(1, x))];
        lang = (int)groesse("x")[1];
        block = lang - 13;
        ein = [.. kodierer.InputNames.Where(n => n != "x")];
        aus = ["encoder_out", .. ein.Select(n => "new_" + n)];
        form = [.. ein.Select(groesse)];
        anfang = Dekodiere(-1, 0);
    }
    public void Dispose() { lauf.Dispose(); kodierer.Dispose(); dekodierer.Dispose(); verbinder.Dispose(); }

    /// <summary>Wortliste als Buchstabenbaum. Wer einem Wort folgt, bekommt je Buchstabe etwas gutgeschrieben und gibt es zurück, wenn er davon abkommt.</summary>
    public void Woerter(IEnumerable<(string Wort, double Gewicht)> l)
    {
        var neu = new Knoten();
        foreach (var (w, g) in l)
        {
            var k = neu;
            foreach (var c in " " + w.ToLowerInvariant()) { if (!k.Kinder.TryGetValue(c, out var n)) k.Kinder[c] = n = new(); n.Gut = Math.Max(n.Gut, g); k = n; }
            k.Ende = true;
        }
        baum = neu;
    }
    /// <summary>Rechnet ohne Wortliste. In fremden Aufnahmen kommen „Hey Leo“ und die Befehlswörter nicht öfter vor als alles andere.</summary>
    internal T OhneWoerter<T>(Func<T> tu) { var b = baum; baum = leer; try { return tu(); } finally { baum = b; } }
    private Folge Folgt(Knoten ort, double soll, string t)
    {
        static (Knoten Ort, double Gut)? geh(Knoten q, string t) { var p = 0d; foreach (var c in t) { if (!q.Kinder.TryGetValue(c, out var n)) return null; q = n; p += q.Gut; } return (q, p); }
        var plus = 0d;
        var r = ReferenceEquals(ort, baum) ? null : geh(ort, t);
        if (r is null) { plus -= soll; soll = 0; r = geh(baum, t); }
        if (r is not { } x) return new(baum, 0, plus);
        plus += x.Gut; soll += x.Gut;
        return x.Ort.Ende ? new(x.Ort.Kinder.Count > 0 ? x.Ort : baum, 0, plus) : new(x.Ort, soll, plus);
    }

    private float[] Dekodiere(int a, int b)
    {
        using var y = OrtValue.CreateTensorValueFromMemory(new long[] { a, b }, [1, 2]);
        using var r = dekodierer.Run(lauf, ["y"], [y], ["decoder_out"]);
        return r[0].GetTensorDataAsSpan<float>().ToArray();
    }
    private float[] Davor(int[] m)
    {
        if (m.Length == 0) return anfang;
        var s = (m.Length > 1 ? m[^2] : 0, m[^1]);
        if (vorher.TryGetValue(s, out var v)) return v;
        if (vorher.Count > 3000) vorher.Clear();
        return vorher[s] = Dekodiere(s.Item1, s.Item2);
    }
    private Stand Frisch() => new([.. form.Select((g, i) => { var n = g.Aggregate(1L, (a, b) => a * b); return ein[i] == "processed_lens" ? OrtValue.CreateTensorValueFromMemory(new long[n], g) : OrtValue.CreateTensorValueFromMemory(new float[n], g); })], [new() { Spur = "", Zeichen = [], Sicher = [], Ort = baum }]);

    /// <summary>Ein Block: Rahmen hinein, die besten Lesarten heraus.</summary>
    private Stand Block(float[] x, Stand z)
    {
        using var tx = OrtValue.CreateTensorValueFromMemory(x, [1, lang, baender]);
        var r = kodierer.Run(lauf, ["x", .. ein], [tx, .. z.Zustand], aus);
        using var kodiert = r[0];
        var g = kodiert.GetTensorTypeAndShape().Shape;
        int l = (int)g[1], b = (int)g[2];
        var e = kodiert.GetTensorDataAsSpan<float>();
        var lesarten = z.Lesarten;
        for (var i = 0; i < l; i++)
        {
            var n = lesarten.Count;
            float[] ee = new float[n * b], dd = new float[n * b];
            for (var k = 0; k < n; k++) { e.Slice(i * b, b).CopyTo(ee.AsSpan(k * b)); Davor(lesarten[k].Zeichen).CopyTo(dd, k * b); }
            using var te = OrtValue.CreateTensorValueFromMemory(ee, [n, b]);
            using var td = OrtValue.CreateTensorValueFromMemory(dd, [n, b]);
            using var logit = verbinder.Run(lauf, ["encoder_out", "decoder_out"], [te, td], ["logit"]);
            var q = logit[0].GetTensorDataAsSpan<float>();
            var v = q.Length / n;
            Dictionary<string, Lesart> neu = [];
            void nimm(Lesart h) { if (neu.TryGetValue(h.Spur, out var a)) { var m = Math.Max(a.P, h.P); a.P = m + Math.Log(1 + Math.Exp(Math.Min(a.P, h.P) - m)); } else neu[h.Spur] = h; }
            for (var k = 0; k < n; k++)
            {
                var h = lesarten[k];
                var zeile = q.Slice(k * v, v);
                double max = -1e9, s = 0;
                foreach (var w in zeile) if (w > max) max = w;
                foreach (var w in zeile) s += Math.Exp(w - max);
                var norm = max + Math.Log(s);
                nimm(new() { Spur = h.Spur, Zeichen = h.Zeichen, Sicher = h.Sicher, Ort = h.Ort, Soll = h.Soll, P = h.P + zeile[0] - norm });
                for (var c = 1; c < v; c++)
                {
                    var p = zeile[c] - norm;
                    if (c == 2 || p < -7) continue;                          // 2 heißt „unbekannt“
                    var o = Folgt(h.Ort, h.Soll, laut[c]);
                    nimm(new() { Spur = h.Spur + (char)c, Zeichen = [.. h.Zeichen, c], Sicher = [.. h.Sicher, p], Ort = o.Ort, Soll = o.Soll, P = h.P + p + o.Plus });
                }
            }
            lesarten = [.. neu.Values.OrderByDescending(h => h.P).Take(breit)];
        }
        var top = lesarten[0].P;
        // Die Lesarten im alten Stand bleiben, wie sie waren: Er wird nach einem Blick voraus noch gebraucht.
        return new([.. r.Skip(1)], [.. lesarten.Select(h => new Lesart { Spur = h.Spur, Zeichen = h.Zeichen, Sicher = h.Sicher, Ort = h.Ort, Soll = h.Soll, P = h.P - top })]);
    }

    private void Rahmen(Span<float> ziel)
    {
        var m = roh.Average();
        for (var i = 0; i < fensterbreite; i++) roh[i] -= m;
        for (var i = fensterbreite - 1; i > 0; i--) roh[i] -= 0.97 * roh[i - 1];
        roh[0] -= 0.97 * roh[0];
        for (var i = 0; i < punkte; i++) { var k = kehr[i]; f[i] = k < fensterbreite ? roh[k] * fenster[k] : 0; }
        for (int h = 1, s = punkte >> 1; h < punkte; h <<= 1, s >>= 1)
            for (var a = 0; a < punkte; a += h * 2)
                for (int j = 0, w = 0; j < h; j++, w += s) { var x = f[a + j + h] * dreh[w]; f[a + j + h] = f[a + j] - x; f[a + j] += x; }
        for (var b = 0; b < baender; b++)
        {
            var (ab, g) = filter[b];
            var e = 0d;
            for (var i = 0; i < g.Length; i++) { var c = f[ab + i]; e += g[i] * (c.Real * c.Real + c.Imaginary * c.Imaginary); }
            ziel[b] = (float)Math.Log(Math.Max(e, 1.1920929e-7));
        }
    }

    /// <summary>Ein Satz: Ton kommt in beliebigen Stücken, der Text wächst.</summary>
    public sealed class Satz(Verstehen v) : IDisposable
    {
        private Stand z = v.Frisch();
        private Stand? vorab;
        private float[] ton = new float[hz * 4], merkmale = new float[baender * 512];
        private int n, weg, fertig, da;

        public void Gib(ReadOnlySpan<float> a)
        {
            var hin = Math.Max(0, da * schritt - fensterbreite) - weg;
            if (hin > hz * 2) { ton.AsSpan(hin, n - hin).CopyTo(ton); n -= hin; weg += hin; }
            if (n + a.Length > ton.Length) Array.Resize(ref ton, (n + a.Length) * 2);
            a.CopyTo(ton.AsSpan(n));
            n += a.Length;
            vorab?.Frei(); vorab = null;
            var bis = Math.Max(0, (weg + n - (fensterbreite / 2 + schritt / 2)) / schritt + 1);
            for (; da < bis; da++)
            {
                var p = (da - fertig) * baender;
                if (p + baender > merkmale.Length) Array.Resize(ref merkmale, merkmale.Length * 2);
                // Rahmen t beginnt bei t·160−120 (Mitte im Schritt); vor dem Anfang wird gespiegelt.
                var ab = da * schritt + schritt / 2 - fensterbreite / 2;
                for (var i = 0; i < fensterbreite; i++) { var k = ab + i; if (k < 0) k = -k - 1; k -= weg; v.roh[i] = k < n ? ton[Math.Max(0, k)] : 0; }
                v.Rahmen(merkmale.AsSpan(p, baender));
            }
        }
        /// <summary>Rechnet volle Blöcke und den Blick voraus. <paramref name="ende"/>: auch den Rest, dann ist der Satz abgeschlossen.</summary>
        /// <param name="voraus">Ohne den Blick voraus kommt erst am Ende Text, dafür geht es schneller.</param>
        public (string Text, double Sicher) Rechne(bool ende, bool voraus = true)
        {
            if (ende) Gib(new float[(int)(hz * .4)]);
            while (da - fertig >= v.lang)
            {
                var neu = v.Block(merkmale[..(v.lang * baender)], z);
                z.Frei(); z = neu;
                merkmale.AsSpan(v.block * baender, (da - fertig - v.block) * baender).CopyTo(merkmale);
                fertig += v.block;
            }
            if (!ende && !voraus) return ("", 0);
            var s = z;
            if (da - fertig is var rest && rest >= 14)
            {
                if (vorab is null)
                {
                    var x = new float[v.lang * baender];
                    Array.Fill(x, leise);
                    merkmale.AsSpan(0, Math.Min(rest, v.lang) * baender).CopyTo(x);
                    vorab = v.Block(x, z);
                }
                s = vorab;
            }
            var h = s.Lesarten.Aggregate((a, b) => b.P - b.Soll > a.P - a.Soll ? b : a);
            var t = new StringBuilder();
            foreach (var i in h.Zeichen) t.Append(v.kopf[i]);
            return (t.Replace('▁', ' ').ToString().Trim(), h.Sicher.Length > 0 ? Math.Exp(h.Sicher.Average()) : 0);
        }
        public void Dispose() { z.Frei(); vorab?.Frei(); vorab = null; }
    }
}
