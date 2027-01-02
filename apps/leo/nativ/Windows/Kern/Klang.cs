using System.Buffers.Binary;

namespace Leo;

/// <summary>Welche Stimmen es gibt und wie sie gerechnet werden (<c>nativ/stimme.json</c>). Jede ist eine Mischung aus den Stilen, die das Modell mitbringt.</summary>
public sealed class Stimmwahl
{
    /// <param name="Hoehe">Tonhöhe als Faktor.</param>
    /// <param name="Waerme">Dezibel für die Tiefen und die Höhen.</param>
    public sealed record Stimme(string Name, IReadOnlyDictionary<int, double> Klang, double Hoehe, double[] Waerme);
    public IReadOnlyList<Stimme> Stimmen { get; }
    public int Schritte { get; }
    public double Tempo { get; }

    public Stimmwahl(Wert w)
    {
        List<Stimme> l = [];
        foreach (var s in w["stimmen"].Elemente)
        {
            var k = s["klang"].Felder.Where(e => int.TryParse(e.Key, out _) && e.Value.Zahl is not (null or 0)).ToDictionary(e => int.Parse(e.Key), e => e.Value.Zahl!.Value);
            if (k.Count == 0) continue;
            double[] warm = [.. s["waerme"].Elemente.Where(e => e.Zahl is not null).Select(e => Math.Clamp(e.Zahl!.Value, -8, 8))];
            l.Add(new(s["name"].Wort ?? "Leo", k, Math.Clamp(s["hoehe"].Zahl ?? 1, 0.85, 1.2), warm.Length == 2 ? warm : []));
        }
        Stimmen = l.Count > 0 ? l : throw LeoFehler.Fehler("In stimme.json steht keine Stimme.");
        Schritte = Math.Clamp(w["rechnen"]["app"]["schritte"].Ganz ?? w["schritte"].Ganz ?? 8, 3, 16);
        Tempo = Math.Clamp(w["rechnen"]["app"]["tempo"].Zahl ?? w["tempo"].Zahl ?? 1, 0.7, 1.4);
    }
    /// <summary>Nummer oder Name; Unbekanntes wird zur ersten.</summary>
    public int Nummer(Wert w)
    {
        if (w.Ganz is { } n) return n >= 0 && n < Stimmen.Count ? n : 0;
        for (var i = 0; i < Stimmen.Count; i++) if (string.Equals(Stimmen[i].Name, w.Wort, StringComparison.OrdinalIgnoreCase)) return i;
        return 0;
    }
    /// <summary>Baut aus der Stimmdatei des Modells eine neue, in der Sprecher 0, 1, … genau diese Mischungen sind. Aufbau: sechs 64-Bit-Zahlen (Anzahl, Zeilen, Breite je Tabelle), dann beide Tabellen als 32-Bit-Kommazahlen.</summary>
    public byte[] Datei(ReadOnlySpan<byte> d)
    {
        var kaputt = LeoFehler.Fehler("Die Stimmdatei ist beschädigt.");
        if (d.Length <= 48) throw kaputt;
        var k = new long[6];
        for (var i = 0; i < 6; i++) k[i] = BinaryPrimitives.ReadInt64LittleEndian(d[(8 * i)..]);
        if (k.Any(x => x is < 1 or > 4096) || k[0] != k[3]) throw kaputt;
        int alle = (int)k[0], a = (int)(k[1] * k[2]), b = (int)(k[4] * k[5]);
        if (d.Length != 48 + 4L * alle * (a + (long)b) || Stimmen.Any(s => s.Klang.Keys.Any(n => n < 0 || n >= alle))) throw kaputt;
        var aus = new byte[48 + 4 * Stimmen.Count * (a + b)];
        long[] kopf = [Stimmen.Count, k[1], k[2], Stimmen.Count, k[4], k[5]];
        for (var i = 0; i < 6; i++) BinaryPrimitives.WriteInt64LittleEndian(aus.AsSpan(8 * i), kopf[i]);
        var p = 48;
        foreach (var (ab, n) in new[] { (0, a), (alle * a, b) }) foreach (var s in Stimmen) for (var i = 0; i < n; i++, p += 4)
        {
            var summe = 0d;
            foreach (var (nr, g) in s.Klang) summe += g * BinaryPrimitives.ReadSingleLittleEndian(d[(48 + 4 * (ab + nr * n + i))..]);
            BinaryPrimitives.WriteSingleLittleEndian(aus.AsSpan(p), (float)summe);
        }
        return aus;
    }
}

public static class Klang
{
    /// <summary>Der letzte Schliff für gerechnete Sprache: Wärme, gleiche Lautstärke, Stille am Rand weg, Tonhöhe. Dieselben Schritte wie in <c>Stimmwahl.swift</c>.</summary>
    public static float[] Schliff(ReadOnlySpan<float> roh, double rate, double hoehe = 1, double[]? waerme = null)
    {
        var x = roh.ToArray();
        if (waerme is { Length: 2 } w) { Regler(x, rate, 250, w[0], false); Regler(x, rate, 4500, w[1], true); }
        int breite = Math.Max(1, (int)(rate / 200)), m = x.Length / breite;
        if (m <= 2) return [];
        var staerke = new float[m];
        for (var i = 0; i < m; i++) { float q = 0; for (var k = i * breite; k < (i + 1) * breite; k++) q += x[k] * x[k]; staerke[i] = MathF.Sqrt(q / breite); }
        var laut = staerke.Max();
        if (laut <= 0.0005f) return [];
        double quadrate = 0; var zahl = 0;
        foreach (var s in staerke) if (s > laut * 0.12f) { quadrate += s * s; zahl++; }
        double mittel = Math.Sqrt(quadrate / Math.Max(1, zahl)), spitze = x.Max(MathF.Abs);
        var g = (float)Math.Min(Math.Clamp(Math.Pow(0.19 / mittel, 0.75), 0.6, 3), 0.93 / spitze);
        var still = 0.0042f / g;
        int a = Array.FindIndex(staerke, s => s >= still), b = Array.FindLastIndex(staerke, s => s >= still);
        if (a < 0) return [];
        a = Math.Max(0, a - 6) * breite;
        b = Math.Min(x.Length, (b + 14) * breite);
        var aus = Hoeher(x[a..b], hoehe);
        for (var i = 0; i < aus.Length; i++) aus[i] *= g;
        var blende = Math.Min(aus.Length / 2, (int)(rate * 0.006));
        for (var i = 0; i < blende; i++) { var k = (float)i / blende; aus[i] *= k; aus[^(i + 1)] *= k; }
        return aus;
    }
    /// <summary>Sanfter Regler: hebt oder senkt alles unter oder über einer Frequenz um einige Dezibel.</summary>
    private static void Regler(float[] x, double rate, double f, double db, bool hoch)
    {
        double gross = Math.Pow(10, db / 40), w = 2 * Math.PI * f / rate, c = Math.Cos(w), v = hoch ? -1 : 1;
        double q = 2 * Math.Sqrt(gross) * Math.Sin(w) * Math.Sqrt(0.5), p = gross + 1, m = gross - 1, n = p + v * m * c + q;
        double b0 = gross * (p - v * m * c + q) / n, b1 = v * 2 * gross * (m - v * p * c) / n, b2 = gross * (p - v * m * c - q) / n, a1 = -v * 2 * (m + v * p * c) / n, a2 = (p + v * m * c - q) / n;
        double s = 0, u = 0;
        for (var i = 0; i < x.Length; i++) { double e = x[i], y = b0 * e + s; s = b1 * e - a1 * y + u; u = b2 * e - a2 * y; x[i] = (float)y; }
    }
    /// <summary>Hebt den Ton um diesen Faktor, indem es schneller abtastet. Das Stück wird dabei um denselben Faktor kürzer.</summary>
    public static float[] Hoeher(float[] t, double hoehe)
    {
        if (Math.Abs(hoehe - 1) <= 0.002 || hoehe is <= 0.5 or >= 2 || t.Length <= 4) return t;
        int letzter = t.Length - 1;
        var aus = new float[(int)(letzter / hoehe) + 1];
        for (var i = 0; i < aus.Length; i++)
        {
            var ort = i * hoehe;
            var k = Math.Min(letzter, (int)ort);
            var x = (float)(ort - k);
            // Kubisch zwischen vier Nachbarn: weich genug für Sprache bei 44,1 kHz.
            float a = t[Math.Max(0, k - 1)], b = t[k], c = t[Math.Min(letzter, k + 1)], d = t[Math.Min(letzter, k + 2)];
            aus[i] = (((0.5f * (d - a) + 1.5f * (b - c)) * x + (a - 2.5f * b + 2 * c - 0.5f * d)) * x + 0.5f * (c - a)) * x + b;
        }
        return aus;
    }
    /// <summary>Ein Stück mit der Pause danach. Ohne Satzzeichen ist sie negativ: Dann fällt ein Teil der eigenen Stille am Ende weg.</summary>
    /// <returns><c>Pause</c>: so viele Abtastwerte am Ende sind Stille.</returns>
    public static (float[] Ton, int Pause) Naht(float[] ton, double pause, double rate)
    {
        var n = (int)Math.Round(Math.Abs(pause) * rate, MidpointRounding.AwayFromZero);
        if (pause >= 0) return ([.. ton, .. new float[n]], n);
        var t = ton[..^Math.Min(n, ton.Length / 2)];
        var blende = Math.Min(t.Length / 2, (int)(rate * 0.006));
        for (var i = 0; i < blende; i++) t[^(i + 1)] *= (float)i / blende;
        return (t, 0);
    }
}

/// <summary>Bringt Ton in fortlaufenden Stücken auf eine andere Rate: gefensterte Sinc-Funktion in 64 Zwischenstellungen, dieselbe Rechnung wie in der Webseite.</summary>
public sealed class Wandler
{
    private readonly double schritt;
    private readonly int breite;
    private readonly float[][] filter = new float[64][];
    private float[] rest;
    private double ort;
    public Wandler(double von, double nach)
    {
        schritt = von / nach;
        breite = (int)Math.Ceiling(8 * Math.Max(1, schritt));
        var g = Math.Min(1, nach / von) * .92;
        rest = new float[2 * breite];
        for (var p = 0; p < 64; p++)
        {
            var z = new double[2 * breite];
            for (var i = 0; i < z.Length; i++) { double t = i - breite + 1 - p / 64.0, a = Math.PI * t * g; z[i] = Math.Abs(t) < breite ? (Math.Abs(a) < 1e-6 ? 1 : Math.Sin(a) / a) * (.5 + .5 * Math.Cos(Math.PI * t / breite)) : 0; }
            var s = z.Sum();
            filter[p] = [.. z.Select(v => (float)(v / s))];
        }
    }
    public float[] Nimm(ReadOnlySpan<float> x)
    {
        if (schritt == 1) return x.ToArray();
        float[] y = [.. rest, .. x];
        var aus = new List<float>((int)(x.Length / schritt) + 2);
        while ((int)ort + 2 * breite <= y.Length)
        {
            var i = (int)ort;
            var z = filter[(int)((ort - i) * 64)];
            float s = 0;
            for (var k = 0; k < z.Length; k++) s += y[i + k] * z[k];
            aus.Add(s);
            ort += schritt;
        }
        var ab = Math.Min(y.Length, (int)ort);
        rest = y[ab..];
        ort -= ab;
        return [.. aus];
    }
}

/// <summary>Das Band, von dem Leo spricht: Der Rechner schreibt hinten an, der Tonfaden spielt vorn ab. Ohne Sperren, denn der Tonfaden darf nie warten. Die Stelle überlebt einen Wechsel des Lautsprechers.</summary>
public sealed class Band
{
    public const int Rate = 44_100;
    private const int groesse = 1 << 22, nachher = Rate * 2;                 // 95 Sekunden; zwei davon bleiben zum Zurückspringen stehen
    private readonly float[] ton = new float[groesse];
    private long geschrieben, gelesen, verworfen;
    private volatile float ziel = 1, laut;
    private volatile bool haelt;
    private float staerke = 1;                                               // gehört dem Tonfaden

    /// <summary>Tonfaden: füllt den ganzen Bereich, notfalls mit Stille.</summary>
    public void Spiele(Span<float> aus)
    {
        long p = Volatile.Read(ref gelesen), ende = Volatile.Read(ref geschrieben), weg = Volatile.Read(ref verworfen);
        var stumm = haelt || weg > p;
        // Steht das Band, bleibt die Stelle unberührt; nur dann darf jemand sie von außen versetzen.
        if (stumm && staerke <= 0 && weg <= p) { aus.Clear(); laut = 0; return; }
        var soll = stumm ? 0 : ziel;
        // Verstummen in 12 ms, absenken in 80 ms: ohne Knacken, aber sofort.
        var schritt = (float)(1 / ((stumm ? 0.012 : 0.08) * Rate));
        float summe = 0;
        var i = 0;
        for (; i < aus.Length; i++)
        {
            staerke = staerke < soll ? Math.Min(soll, staerke + schritt) : Math.Max(soll, staerke - schritt);
            if (stumm && staerke <= 0) break;
            float v = 0;
            if (p < ende) v = ton[p++ & (groesse - 1)] * staerke;
            aus[i] = v;
            summe += v * v;
        }
        aus[i..].Clear();
        if (staerke <= 0 && weg > p) { p = weg; staerke = ziel; }
        Volatile.Write(ref gelesen, p);
        laut = MathF.Sqrt(summe / Math.Max(1, aus.Length));
    }

    /// <summary>Stelle, die gerade gespielt wird, und Ende des Beschriebenen, in Abtastwerten seit Beginn.</summary>
    public long Stelle => Math.Max(Volatile.Read(ref gelesen), Volatile.Read(ref verworfen));
    public long Ende => Volatile.Read(ref geschrieben);
    /// <summary>Sekunden, die noch zu hören sind.</summary>
    public double Vorrat => Math.Max(0, Ende - Stelle) / (double)Rate;
    /// <summary>0 bis 1, wie laut es gerade wirklich ist.</summary>
    public float Pegel => Math.Min(1, laut * 4);

    /// <summary>Hängt an und liefert den Beginn. <c>null</c>: gerade kein Platz.</summary>
    public long? Schreibe(ReadOnlySpan<float> t)
    {
        var e = geschrieben;
        if (e + t.Length - Volatile.Read(ref gelesen) > groesse - nachher) return null;
        for (var i = 0; i < t.Length; i++) ton[(e + i) & (groesse - 1)] = t[i];
        Volatile.Write(ref geschrieben, e + t.Length);
        return e;
    }
    /// <summary>Alles Offene vergessen. Klingt in Millisekunden aus.</summary>
    public void Verwirf() { Volatile.Write(ref verworfen, geschrieben); haelt = false; }
    public void Halte(bool an) => haelt = an;
    public void StelleStaerke(float v) => ziel = v;
    /// <summary>Setzt bei angehaltenem Band auf die leiseste Stelle der letzten halben Sekunde zurück, damit kein halbes Wort beginnt.</summary>
    public void HoleAus(long nichtVor)
    {
        if (!haelt) return;
        long p = Volatile.Read(ref gelesen), beste = p;
        const int breite = Rate / 50;
        var wenig = float.MaxValue;
        for (var a = p - breite; a >= Math.Max(nichtVor, p - Rate / 2); a -= breite)
        {
            float s = 0;
            for (var i = 0; i < breite; i++) { var v = ton[(a + i) & (groesse - 1)]; s += v * v; }
            if (s < wenig) (wenig, beste) = (s, a);
        }
        Volatile.Write(ref gelesen, beste);
    }
}
