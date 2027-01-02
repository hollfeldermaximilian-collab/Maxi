using System.Globalization;
using System.Text;

namespace Leo;

/// <summary>Teilt einen Text in Stücke, die einzeln gesprochen werden. Regeln wie in <c>Saetze.swift</c>.</summary>
public static class Saetze
{
    /// <param name="Von">Beginn im ganzen Text, in UTF-16-Zeichen wie in der Seite.</param>
    /// <param name="Pause">So lange soll es danach still sein, in Sekunden (<see cref="Satzzeichen.Ruhe"/>). Negativ, wo kein Zeichen steht: Dort greifen die stillen Ränder ineinander. <see cref="Fluss.Pause"/> rechnet die Ränder ab.</param>
    public sealed record Stueck(string Text, int Von, int Bis, double Pause);

    private static readonly HashSet<string> kurz = ["z", "b", "u", "a", "d", "h", "o", "s", "ä", "dr", "prof", "nr", "st", "bzw", "ca", "etc", "evtl", "ggf", "inkl", "usw", "vgl", "zzgl", "mr", "mrs", "str", "tel", "min", "max", "mio", "mrd", "abs", "art", "jh", "geb", "ing"];
    private static readonly HashSet<string> bindewort = ["und", "aber", "oder", "denn", "sondern", "dass", "weil", "wenn", "damit", "sobald", "bis", "während", "obwohl", "sodass", "doch", "danach", "dann", "falls", "nachdem", "bevor"];
    private static readonly string[] monate = ["januar", "februar", "märz", "april", "mai", "juni", "juli", "august", "september", "oktober", "november", "dezember"];
    private const double absatz = 0.64;
    private static double Pause(string t) => t.LastOrDefault(c => !"“”\"»)』」）".Contains(c)) is var k && ".!?…。！？:：,;–—，、；".Contains(k) ? Satzzeichen.Ruhe(k, Satzzeichen.Buchstaben(t)) : -0.055;
    private static bool Leer(char c) => c is ' ' or '\n' or '\r' or '\t' or '\u00A0';

    /// <param name="zuerst">Obergrenze für das erste Stück. Kurz gehalten klingt es, bevor der Rest gerechnet ist.</param>
    public static List<Stueck> Teile(string z, int hoechstens = 220, int? zuerst = null)
    {
        List<Stueck> aus = [];
        int von = 0, i = 0;
        void nimm(int bis, double? fest = null)
        {
            int a = von, e = bis;
            while (a < e && Leer(z[a])) a++;
            while (e > a && Leer(z[e - 1])) e--;
            von = bis;
            var t = z[a..e];
            // Nur Zeichensetzung gehört zum Satz davor.
            if (t.Any(char.IsLetterOrDigit)) aus.Add(new(t, a, e, fest ?? Pause(t)));
        }
        bool satzende(int p)
        {
            if (z[p] != '.') return true;                                    // ! ? … :
            var a = p;
            while (a > von && !Leer(z[a - 1]) && !".(„\"".Contains(z[a - 1])) a--;
            var wort = z[a..p];
            if (wort.Length == 0) return true;
            if (wort.All(char.IsAsciiDigit))                                 // „3. Mai“, aber „um 9. Dann“
            {
                var n = p + 1;
                while (n < z.Length && Leer(z[n])) n++;
                var folgt = z[n..Math.Min(n + 12, z.Length)].ToLowerInvariant();
                return !(monate.Any(m => folgt.StartsWith(m, StringComparison.Ordinal)) || n < z.Length && char.IsLower(z[n]));
            }
            return !kurz.Contains(wort.ToLowerInvariant());
        }
        while (i < z.Length)
        {
            var c = z[i];
            if (c == '\n') { nimm(i + 1, absatz); i++; continue; }
            // Chinesisch und Japanisch: Nach dem Satzzeichen kommt kein Leerraum.
            if ("。！？".Contains(c)) { var e = i + 1; while (e < z.Length && "。！？」』”）".Contains(z[e])) e++; nimm(e); i = e; continue; }
            if (".!?…".Contains(c) && (i + 1 == z.Length || Leer(z[i + 1]) || "“”\"»)".Contains(z[i + 1])))
            {
                var e = i + 1;
                while (e < z.Length && ".!?…“”\"»)".Contains(z[e])) e++;
                if ((e == z.Length || Leer(z[e])) && satzende(i)) { nimm(e); i = e; continue; }
            }
            // Zu langes Stück: am letzten Komma trennen, sonst vor einem Bindewort, zur Not an einem Leerraum.
            var grenze = aus.Count == 0 ? zuerst ?? hoechstens : hoechstens;
            if (i - von >= grenze)
            {
                var ab = von + grenze / 3;
                int letzte(Func<int, bool> f) { for (var p = i - 1; p >= ab; p--) if (f(p)) return p; return -1; }
                string wort(int p) { var e = p + 1; while (e < i && !Leer(z[e])) e++; return z[(p + 1)..e]; }
                string davor(int p) { var a = p; while (a > von && !Leer(z[a - 1])) a--; return z[a..p]; }
                // Ein einzelnes Wort zwischen zwei Kommas, etwa die Anrede, bleibt am Satzteil davor.
                bool allein(int p) { var a = p + 1; while (a < z.Length && Leer(z[a])) a++; var e = a; while (e < z.Length && !Leer(z[e])) e++; return e == a || ",;.!?".Contains(z[e - 1]); }
                var t = letzte(p => ",;:–".Contains(z[p]) && p + 1 < z.Length && Leer(z[p + 1]) && !allein(p) || "，、；：".Contains(z[p]));
                if (t >= 0) { nimm(t + 1); continue; }
                // „und danach“ bleibt zusammen.
                t = letzte(p => Leer(z[p]) && bindewort.Contains(wort(p)) && !bindewort.Contains(davor(p)));
                if (t < 0) t = letzte(p => Leer(z[p]));
                if (t >= 0) { nimm(t); continue; }
            }
            i++;
        }
        nimm(z.Length);
        // Hier ist der Text zu Ende, auch wenn kein Satzzeichen steht.
        if (aus.Count > 0 && aus[^1].Pause < 0.2) aus[^1] = aus[^1] with { Pause = 0.2 };
        return aus;
    }

    /// <summary>Stelle im ganzen Text, wenn von einem Stück dieser Anteil (0 bis 1) gesprochen ist. Springt nur auf Wortgrenzen.</summary>
    public static int Stelle(Stueck s, double anteil)
    {
        if (anteil >= 1) return s.Bis;
        var n = (int)Math.Floor(s.Text.Length * Math.Max(0, anteil));
        while (n > 0 && n < s.Text.Length && s.Text[n - 1] != ' ') n--;
        return s.Von + n;
    }
}

/// <summary>Damit die Rede nicht hakt: wann der erste Ton kommt und wie lang die Pausen zwischen den Sätzen werden, wenn der Rechner knapp rechnet. Regeln und Werte aus <c>Fluss.swift</c>.</summary>
public static class Fluss
{
    /// <param name="Dauer">Sekunden Ton.</param>
    /// <param name="Pause">Sekunden Pause danach.</param>
    /// <param name="Fertig">Schon gerechnet?</param>
    public readonly record struct Stueck(double Dauer, double Pause, bool Fertig);
    /// <summary>So viel länger darf eine Pause zwischen zwei Sätzen werden, und so lange darf der Beginn höchstens auf sich warten lassen.</summary>
    public const double Atem = 0.16, Warten = 5, Rand = 0.45;
    /// <summary>Endet hier ein Satz? Nur dort lässt sich eine Pause unauffällig dehnen.</summary>
    public static bool Satz(double pause) => pause > 0.155;
    /// <summary>Was zwischen zwei Stücken noch fehlt: Ihre eigenen stillen Ränder zählen mit. Pausen werden mit dem Tempo nur wenig kürzer. Wo keine steht (negativ), bleibt es dabei.</summary>
    public static double Pause(double pause, double tempo) => pause > 0 ? Math.Max(0, pause * Satzzeichen.Mass(tempo) - Satzzeichen.Rand) : pause;
    /// <summary>So lange dauert dieser Text ungefähr. Zum Rechnen kommt fast eine halbe Sekunde <see cref="Rand"/>, der später abgeschnitten wird.</summary>
    public static double Dauer(string t, double tempo = 1) => (0.12 + 0.067 * t.Length) / Math.Max(0.1, tempo);

    /// <summary>Wie lange mit dem ersten dieser Stücke noch zu warten ist und um wie viel jede Pause zwischen zwei Sätzen länger wird, damit danach nichts abreißt.</summary>
    /// <param name="je">Rechenzeit für eine Sekunde Ton.</param>
    /// <param name="gerechnet">So lange rechnet er schon am ersten Stück, das noch nicht fertig ist.</param>
    /// <param name="ab">Sekunden, bis das erste Stück an der Reihe ist.</param>
    /// <param name="nachSatz">Davor endet ein Satz, dessen Pause sich noch dehnen lässt.</param>
    public static (double Warte, double Atem) Plan(IReadOnlyList<Stueck> l, double je, double gerechnet = 0, double ab = 0, bool nachSatz = false)
    {
        double fertig = -gerechnet, t = ab, n = nachSatz ? 1 : 0;
        var erst = true;
        List<(double, double)> luecken = [];
        foreach (var s in l)
        {
            if (!s.Fertig)
            {
                var k = je * (s.Dauer + Rand);
                fertig = erst ? Math.Max(k * 0.15, fertig + k) : fertig + k;
                erst = false;
                luecken.Add((fertig - t, n));
            }
            t += s.Dauer + s.Pause;
            if (Satz(s.Pause)) n++;
        }
        double warte(double a) => luecken.Aggregate(0d, (m, x) => Math.Max(m, x.Item1 - x.Item2 * a));
        var atem = 0d;
        while (atem < Atem - 0.001 && warte(atem) > 0.04) atem += 0.08;
        return (warte(atem), atem);
    }
    /// <summary>Gleiches Tempo über alle Stücke: Das Modell streut je Satz um acht Prozent. Liefert den Faktor, um den das Stück länger werden soll.</summary>
    public static double Takt(string text, double dauer)
    {
        if (dauer <= 0.05) return 1;
        return Math.Clamp(Math.Pow(Soll(text) / dauer, 0.6), 0.88, 1.15);
    }
    /// <summary>So lange braucht die Stimme für diesen deutschen Text im Mittel, bei Tempo 1.</summary>
    public static double Soll(string text)
    {
        var z = text.Normalize(NormalizationForm.FormC);
        int laute = z.EnumerateRunes().Count(r => Rune.IsLetterOrDigit(r) && Rune.GetUnicodeCategory(r) is not (UnicodeCategory.NonSpacingMark or UnicodeCategory.SpacingCombiningMark));
        var kommas = Enumerable.Range(0, Math.Max(0, z.Length - 1)).Count(i => z[i] is ',' or ';' or ':' && char.IsWhiteSpace(z[i + 1]));
        return 0.786 + 0.0656 * laute + 0.134 * kommas;
    }
    /// <summary>Kurze Sätze verschluckt die Stimme sonst: So viele Sekunden mehr Raum bekommen sie.</summary>
    public static double Raum(double soll) => 0.3 * Math.Clamp((3.2 - soll) / 1.2, 0, 1);
}
