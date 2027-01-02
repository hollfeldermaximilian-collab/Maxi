using System.Text.RegularExpressions;

namespace Leo;

/// <summary>Macht Satzzeichen hörbar. Regeln und Werte wie <c>ruhe()</c>, <c>satzzeichen()</c>, <c>atme()</c>, <c>zuordnen()</c> und <c>setze()</c> in <c>quelle/stimme/arbeiter.js</c>.
/// Das Modell liest über ein Komma meist hinweg, über „;,“ nicht, und dem Doppelpunkt hilft ein Punkt dahinter. Also bekommt es diese Zeichen zu lesen, und jede Pause wird danach auf ihr Maß gebracht.</summary>
public static partial class Satzzeichen
{
    /// <summary>L.E.O.s Grundtempo. Schneller gesprochen werden die Pausen nur wenig kürzer.</summary>
    public const double Ruhig = 1.12;
    /// <param name="Davor">Buchstaben und Ziffern vor dem Zeichen.</param>
    /// <param name="Pause">So lange soll es danach still sein, in Sekunden.</param>
    public readonly record struct Luft(int Davor, double Pause);

    public static double Mass(double tempo) => Math.Clamp(Math.Sqrt(Ruhig / Math.Max(0.1, tempo)), 0.8, 1.3);
    public static int Buchstaben(string t) => t.Count(char.IsLetterOrDigit);
    /// <summary>Das Maß jeder Pause in Sekunden, im Stück wie an der Naht: Nach einem langen Satz holt man länger Luft als nach „Guten Tag“.</summary>
    /// <param name="satz">Buchstaben des Satzes, der hier endet.</param>
    public static double Ruhe(char k, int satz) => k switch
    {
        '.' or '!' or '。' or '！' => 0.34 + 0.2 * Math.Sqrt(Math.Min(1, satz / 90d)), '?' or '…' or '？' => 0.39 + 0.2 * Math.Sqrt(Math.Min(1, satz / 90d)),
        ':' or '：' => 0.3, ',' or '，' or '、' => 0.18, _ => 0.22
    };

    [GeneratedRegex(@"([.!?…]+|[,;:])([""“”)\]]*)\s+(?=\S)|\s[–—-]\s+(?=\S)")] private static partial Regex Zeichen();
    [GeneratedRegex(@"^[„""“(]?\p{Ll}")] private static partial Regex Klein();
    [GeneratedRegex(@"(?<!\p{L})(?:\p{L}|Dr|St|Nr|Prof)$")] private static partial Regex Abkuerzung();
    [GeneratedRegex(@"^[„""“(]?[^\s,;.:!?]+([,;.:!?])")] private static partial Regex EinWort();
    [GeneratedRegex(@"^[„""“(]?(?:Sürr|Sir)(?!\p{L})")] private static partial Regex Anrede();
    [GeneratedRegex(@"[.!?…:;]\s")] private static partial Regex Ende();

    /// <summary>Der Text für das Modell und zu jedem Zeichen darin die Pause. Vor einer Anrede ist fast keine, ein einzelnes Wort zwischen zwei Zeichen, etwa ein Glied einer Aufzählung, bekommt eine kurze.</summary>
    public static (string Text, List<Luft> Luft) Lies(string t, double tempo = Ruhig)
    {
        var mass = Mass(tempo);
        var anfang = 0;
        List<Luft> luft = [];
        var text = Zeichen().Replace(t, m =>
        {
            string vor = t[..m.Index], nach = t[(m.Index + m.Length)..];
            var k = m.Groups[1].Length > 0 ? m.Groups[1].Value[^1] : '–';
            if (k is '.' or '…' && Klein().IsMatch(nach) || k == '.' && Abkuerzung().IsMatch(vor)) return m.Value;
            var s = Ruhe(k, Buchstaben(t[anfang..m.Index]));
            var ruf = false;
            if (k == ',')
            {
                var satz = Ende().Split(vor)[^1];
                var reihe = satz.Contains(',');
                var allein = EinWort().Match(nach);
                ruf = Anrede().IsMatch(nach) || !reihe && allein.Success && ".:!?".Contains(allein.Groups[1].Value);
                if (ruf) s = 0.04; else if (allein.Success || reihe && !satz.Split(", ")[^1].Trim().Any(char.IsWhiteSpace)) s = 0.12;
            }
            if (k is '.' or '!' or '?' or '…') anfang = m.Index + m.Length;
            luft.Add(new(Buchstaben(vor), s * mass));
            return k == ',' && !ruf ? ";," + m.Groups[2].Value + " " : k == ':' ? ":." + m.Groups[2].Value + " " : m.Value;
        });
        return (text, luft);
    }

    /// <summary>So lang darf Stille ohne Satzzeichen höchstens sein, und so viel Spiel bleibt jeder Pause nach beiden Seiten.</summary>
    private const double Lose = 0.07, Spiel = 0.15;
    /// <summary>So leise muss es sein, wo eine fehlende Satzpause hinkommt.</summary>
    private const float Leise = 0.03f;
    /// <summary>Stille vorn und hinten an jedem Stück, in Sekunden.</summary>
    public const double Rand = 0.1;

    /// <summary>Bringt jede Pause auf ihr Maß. Am Zeichen wird eine zu kurze länger und eine zu lange kürzer. Stille ohne Zeichen ist ein Verschlusslaut und wird höchstens <see cref="Lose"/> lang.
    /// Endet ein Satz ganz ohne Stille, kommt die Pause an die leiseste Stelle in der Nähe, aber nur, wenn dort fast nichts klingt. Ein Komma ohne Stille bleibt, wie es ist: Gemessen träfe die Pause dort jedes zweite Mal mitten in ein Wort.
    /// Gemessen wird in Rahmen von fünf Millisekunden, am Rand nie; Stille zählt ab dreißig.</summary>
    public static float[] Atme(float[] ton, double rate, IReadOnlyList<Luft> luft, int buchstaben)
    {
        int f = Math.Max(1, (int)(rate / 200)), m = ton.Length / f, v = -1;
        if (m <= 42) return ton;
        double s = f / rate, ganz = ton.Length / rate, alle = Math.Max(1, buchstaben), lang = 0;
        var e = new float[m];
        List<(double Von, double Bis)> still = [];
        List<(double Von, double Bis, double Soll)> plan = [];
        for (var i = 0; i < m; i++) { var q = 0f; foreach (var x in ton.AsSpan(i * f, f)) q += x * x; e[i] = MathF.Sqrt(q / f); }
        for (var i = 20; i < m - 20; i++)
        {
            if (e[i] < 0.0042f) { if (v < 0) v = i; }
            else if (v >= 0) { if (i - v >= 6) still.Add((v * s, i * s)); v = -1; }
        }
        var zu = Zuordnen(still, luft, ganz, buchstaben);
        for (var i = 0; i < still.Count; i++)
        {
            double d = still[i].Bis - still[i].Von, soll = zu.TryGetValue(i, out var k) ? luft[k].Pause : 0;
            if (d >= Lose) lang += d;
            plan.Add((still[i].Von, still[i].Bis, soll > Lose ? Math.Max(soll * (1 - Spiel), Math.Min(soll * (1 + Spiel), d)) : Math.Min(Lose, d)));
        }
        for (var k = 0; k < luft.Count; k++)
        {
            if (luft[k].Pause < 0.2 || zu.ContainsValue(k)) continue;
            double ort = 0.08 + luft[k].Davor / alle * Math.Max(0.1, ganz - lang - Rand), w = 1e9;
            foreach (var (a, b) in still) if (a < ort && b - a >= Lose) ort += b - a;
            var g = -1;
            for (int i = Math.Max(21, (int)Math.Round((ort - 0.22) / s, MidpointRounding.AwayFromZero)), z = Math.Min(m - 21, (int)Math.Round((ort + 0.22) / s, MidpointRounding.AwayFromZero)); i <= z; i++)
            {
                var laut = (e[i - 1] + e[i] + e[i + 1]) / 3;
                double t = i * s, wert = laut / Leise + Math.Abs(t - ort) * 4;
                if (laut < Leise && wert < w && !still.Any(x => t > x.Von - 0.06 && t < x.Bis + 0.06)) { w = wert; g = i; }
            }
            if (g >= 0) plan.Add((g * s, (g + 1) * s, luft[k].Pause));
        }
        return Setze(ton, rate, plan.OrderBy(x => x.Von));
    }

    /// <summary>Welche Stille gehört zu welchem Zeichen? Verglichen wird, wie viel bis dahin gesprochen ist, mit dem Anteil der Buchstaben davor; die Reihenfolge bleibt. Je kürzer eine Stille, desto genauer muss sie liegen.</summary>
    public static Dictionary<int, int> Zuordnen(IReadOnlyList<(double Von, double Bis)> still, IReadOnlyList<Luft> luft, double laenge, int buchstaben)
    {
        int p = still.Count, l = luft.Count;
        var weg = 0d;
        var ort = new double[p];
        for (var i = 0; i < p; i++) { var d = still[i].Bis - still[i].Von; ort[i] = still[i].Von - weg - 0.05; if (d >= Lose) weg += d; }
        double rede = Math.Max(0.1, laenge - weg - Rand), alle = Math.Max(1, buchstaben);
        var w = new double[p + 1, l + 1];
        var h = new byte[p + 1, l + 1];
        for (var i = 0; i <= p; i++) for (var k = 0; k <= l; k++)
        {
            if (i + k == 0) continue;
            w[i, k] = 1e9;
            var d = i > 0 ? still[i - 1].Bis - still[i - 1].Von : 0;
            void nimm(double x, byte r) { if (x < w[i, k]) { w[i, k] = x; h[i, k] = r; } }
            if (i > 0) nimm(w[i - 1, k] + (d < Lose ? 0.5 * d : 0.1 + d), 1);
            if (k > 0) nimm(w[i, k - 1] + 0.35, 2);
            if (i > 0 && k > 0) nimm(w[i - 1, k - 1] + Math.Abs(ort[i - 1] - luft[k - 1].Davor / alle * rede) + Math.Max(0, 0.24 - 2 * d), 3);
        }
        Dictionary<int, int> aus = [];
        for (int i = p, k = l; i + k > 0;) switch (h[i, k]) { case 3: aus[--i] = --k; break; case 1: i--; break; default: k--; break; }
        return aus;
    }

    /// <summary>Von jeder Stille bleiben die Ränder, in der Mitte kommt Ruhe dazu oder fällt weg; acht Millisekunden Blende, so knackt nichts.</summary>
    private static float[] Setze(float[] ton, double rate, IEnumerable<(double Von, double Bis, double Soll)> plan)
    {
        List<float> aus = new(ton.Length + (int)rate);
        int von = 0, weich = (int)Math.Round(rate * 0.008, MidpointRounding.AwayFromZero);
        void nimm(int bis, bool blende)
        {
            int a = aus.Count, n = bis - von, w = Math.Min(weich, n);
            aus.AddRange(ton.AsSpan(von, n));
            for (var i = 0; i < w; i++) { if (von > 0) aus[a + i] *= (float)i / w; if (blende) aus[a + n - 1 - i] *= (float)i / w; }
        }
        foreach (var x in plan)
        {
            int a = (int)Math.Round(x.Von * rate, MidpointRounding.AwayFromZero), b = (int)Math.Round(x.Bis * rate, MidpointRounding.AwayFromZero), z = (int)Math.Round(x.Soll * rate, MidpointRounding.AwayFromZero), halb = Math.Min(z, b - a) / 2;
            if (Math.Abs(z - b + a) < weich / 2) continue;
            nimm(a + halb, true);
            aus.AddRange(new float[z - 2 * halb]);
            von = b - halb;
        }
        if (von == 0) return ton;
        nimm(ton.Length, false);
        return [.. aus];
    }
}
