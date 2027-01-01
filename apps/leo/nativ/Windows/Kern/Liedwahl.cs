using System.Globalization;
using System.Text;

namespace Leo;

/// <summary>Zum Hochfahren läuft immer dasselbe Lied: „Back in Black“ von AC/DC. L.E.O. wählt dafür die passende Datei auf dem Gerät, gefragt wird niemand. Dasselbe steht in Kern/Sources/LeoKern/Liedwahl.swift.</summary>
public static class Liedwahl
{
    public const string Titel = "Back in Black";
    public static readonly HashSet<string> Arten = new(StringComparer.OrdinalIgnoreCase) { ".mp3", ".m4a", ".wav", ".wma", ".flac", ".aac" };
    /// <summary>Andere Aufnahmen desselben Lieds. Sie kommen nur dran, wenn es keine bessere gibt.</summary>
    private static readonly string[] anders = ["live", "karaoke", "cover", "remix", "instrumental", "tribute", "8bit", "nightcore", "slowed", "backing"];

    private static string[] Worte(string s)
    {
        var b = new StringBuilder(" ");
        foreach (var c in s.Normalize(NormalizationForm.FormD)) if (CharUnicodeInfo.GetUnicodeCategory(c) != UnicodeCategory.NonSpacingMark) b.Append(char.IsLetterOrDigit(c) ? char.ToLowerInvariant(c) : ' ');
        return b.ToString().Split(' ', StringSplitOptions.RemoveEmptyEntries);
    }
    private static bool Enthaelt(string[] w, params string[] t) => Enumerable.Range(0, Math.Max(0, w.Length - t.Length + 1)).Any(i => w.Skip(i).Take(t.Length).SequenceEqual(t));

    /// <summary>Die beste Datei aus dem, was die Suche fand. Der Ordner allein genügt nicht: Das Album heißt genauso, und „Hells Bells“ liegt auch darin.</summary>
    public static string? Beste(IEnumerable<string> pfade)
    {
        var ziel = Worte(Titel);
        int? Note(string p)
        {
            var name = Worte(Path.GetFileNameWithoutExtension(p.Replace('\\', '/')));
            if (!Arten.Contains(Path.GetExtension(p)) || !Enthaelt(name, ziel)) return null;
            var ort = Worte(p);
            return (name.SequenceEqual(ziel) ? 4 : 0) + (Enthaelt(ort, "ac", "dc") || ort.Contains("acdc") ? 3 : 0) - (name.Any(anders.Contains) ? 8 : 0);
        }
        return pfade.Select(p => (p, n: Note(p))).Where(x => x.n is not null).OrderByDescending(x => x.n).ThenBy(x => x.p.Length).ThenBy(x => x.p, StringComparer.Ordinal).Select(x => x.p).FirstOrDefault();
    }
}
