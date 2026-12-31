using System.Text.RegularExpressions;

namespace Leo;

/// <summary>Macht Satzzeichen hörbar. Regeln und Werte wie <c>satzzeichen()</c>, <c>zuordnen()</c> und <c>dehne()</c> in <c>quelle/stimme/arbeiter.js</c>.
/// Das Modell liest über ein Komma meist hinweg, über ein Semikolon nicht. Also bekommt es Semikolons zu lesen, und jede Pause wird danach auf ihr Maß gebracht.</summary>
public static partial class Satzzeichen
{
    /// <summary>L.E.O.s ruhiges Grundtempo. Schneller gesprochen werden die Pausen nur wenig kürzer.</summary>
    public const double Ruhig = 0.88;
    /// <param name="Davor">Buchstaben und Ziffern vor dem Zeichen.</param>
    /// <param name="Pause">So lange soll es danach still sein, in Sekunden.</param>
    public readonly record struct Luft(int Davor, double Pause);

    public static double Mass(double tempo) => Math.Clamp(Math.Sqrt(Ruhig / Math.Max(0.1, tempo)), 0.8, 1.3);
    public static int Buchstaben(string t) => t.Count(char.IsLetterOrDigit);

    [GeneratedRegex(@"([.!?…]+|[,;:])([""“”)\]]*)\s+(?=\S)|\s[–—-]\s+(?=\S)")] private static partial Regex Zeichen();
    [GeneratedRegex(@"^[„""“(]?\p{Ll}")] private static partial Regex Klein();
    [GeneratedRegex(@"(?<!\p{L})(?:\p{L}|Dr|St|Nr|Prof)$")] private static partial Regex Abkuerzung();
    [GeneratedRegex(@"^[„""“(]?[^\s,;.:!?]+[,;.:!?]")] private static partial Regex EinWort();
    [GeneratedRegex(@"^[„""“(]?(?:dass|ob|weil|wenn|wie|was|wo|wer|als|denn|der|die|das|dem|den|deren|dessen|welche[rnms]?|damit|sodass|obwohl|bevor|nachdem|während)(?!\p{L})", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)] private static partial Regex Nebensatz();
    [GeneratedRegex(@"[.!?…:;]\s")] private static partial Regex Ende();

    /// <summary>Der Text für das Modell und zu jedem Zeichen darin die Pause. Ein einzelnes Wort zwischen zwei Zeichen, eine Anrede oder ein Glied einer Aufzählung, behält sein Komma und eine kurze Pause.</summary>
    public static (string Text, List<Luft> Luft) Lies(string t, double tempo = Ruhig)
    {
        var mass = Mass(tempo);
        List<Luft> luft = [];
        var text = Zeichen().Replace(t, m =>
        {
            string vor = t[..m.Index], nach = t[(m.Index + m.Length)..];
            var k = m.Groups[1].Length > 0 ? m.Groups[1].Value[^1] : '–';
            if (k is '.' or '…' && Klein().IsMatch(nach) || k == '.' && Abkuerzung().IsMatch(vor)) return m.Value;
            var satz = Ende().Split(vor)[^1];
            var wort = EinWort().IsMatch(nach) || k == ',' && satz.Contains(',') && !satz.Split(", ")[^1].Trim().Any(char.IsWhiteSpace);
            var s = k switch { '.' or '!' => 0.66, '…' => 0.7, '?' => 0.74, ':' => 0.46, ',' => wort ? 0.17 : Nebensatz().IsMatch(nach) ? 0.25 : 0.33, _ => 0.38 };
            luft.Add(new(Buchstaben(vor), s * mass));
            return k == ',' && !wort ? ";" + m.Groups[2].Value + " " : m.Value;
        });
        return (text, luft);
    }

    /// <summary>Atempausen im fertigen Ton, in Abtastwerten. Alles unter 70 Millisekunden ist nur ein Verschlusslaut.</summary>
    public static List<(int Von, int Bis)> Pausen(ReadOnlySpan<float> ton, double rate)
    {
        int f = Math.Max(1, (int)(rate / 200)), m = ton.Length / f, von = -1;
        List<(int, int)> l = [];
        for (var i = 20; i < m - 20; i++)
        {
            var q = 0f;
            foreach (var x in ton.Slice(i * f, f)) q += x * x;
            if (MathF.Sqrt(q / f) < 0.0042f) { if (von < 0) von = i; }
            else if (von >= 0) { if (i - von >= 14) l.Add((von * f, i * f)); von = -1; }
        }
        return l;
    }

    /// <summary>Welche Stille gehört zu welchem Zeichen? Verglichen wird, wie viel bis dahin gesprochen ist, mit dem Anteil der Buchstaben davor; die Reihenfolge bleibt.
    /// Findet sich zu einem Zeichen keine Stille, bleibt die Stelle, wie sie ist: Eine Pause mitten im Wort klänge schlimmer als keine.</summary>
    public static Dictionary<int, int> Zuordnen(IReadOnlyList<(double Von, double Bis)> pausen, IReadOnlyList<Luft> luft, double laenge, int buchstaben)
    {
        int p = pausen.Count, l = luft.Count;
        var still = 0d;
        var ort = new double[p];
        for (var i = 0; i < p; i++) { ort[i] = pausen[i].Von - still; still += pausen[i].Bis - pausen[i].Von; }
        var rede = Math.Max(0.1, laenge - still);
        var w = new double[p + 1, l + 1];
        var h = new byte[p + 1, l + 1];
        for (var i = 0; i <= p; i++) for (var k = 0; k <= l; k++)
        {
            if (i + k == 0) continue;
            w[i, k] = 1e9;
            if (i > 0 && w[i - 1, k] + 0.1 + pausen[i - 1].Bis - pausen[i - 1].Von is var a && a < w[i, k]) { w[i, k] = a; h[i, k] = 1; }
            if (k > 0 && w[i, k - 1] + 0.55 is var b && b < w[i, k]) { w[i, k] = b; h[i, k] = 2; }
            if (i > 0 && k > 0 && w[i - 1, k - 1] + Math.Abs(ort[i - 1] - luft[k - 1].Davor / (double)Math.Max(1, buchstaben) * rede) is var c && c < w[i, k]) { w[i, k] = c; h[i, k] = 3; }
        }
        Dictionary<int, int> aus = [];
        for (int i = p, k = l; i + k > 0;) switch (h[i, k]) { case 3: aus[--i] = --k; break; case 1: i--; break; default: k--; break; }
        return aus;
    }

    /// <summary>Verlängert die Stille an jedem Satzzeichen auf ihr Maß. Der gesprochene Ton bleibt unverändert.</summary>
    public static float[] Dehne(float[] ton, double rate, IReadOnlyList<Luft> luft, int buchstaben)
    {
        if (luft.Count == 0 || ton.Length == 0) return ton;
        var pausen = Pausen(ton, rate);
        var zu = Zuordnen([.. pausen.Select(x => (x.Von / rate, x.Bis / rate))], luft, ton.Length / rate, buchstaben);
        List<float> aus = new(ton.Length + (int)rate);
        int von = 0, weich = (int)(rate * 0.008);
        foreach (var (i, k) in zu.OrderBy(x => x.Key))
        {
            var fehlt = (int)Math.Round(luft[k].Pause * rate) - (pausen[i].Bis - pausen[i].Von);
            if (fehlt <= 0) continue;
            var m = (pausen[i].Von + pausen[i].Bis) / 2;
            aus.AddRange(ton.AsSpan(von, m - von));
            for (var q = 0; q < Math.Min(weich, m - von); q++) aus[^(q + 1)] *= (float)q / weich;
            aus.AddRange(new float[fehlt]);
            von = m;
        }
        if (von == 0) return ton;
        aus.AddRange(ton.AsSpan(von));
        return [.. aus];
    }
}
