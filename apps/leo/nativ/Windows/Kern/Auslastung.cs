using System.Globalization;
using System.Text.RegularExpressions;

namespace Leo;

/// <summary>Ein Prozess: wie lange er schon gerechnet hat (in 100 Nanosekunden), wie viel Speicher nur ihm gehört und wie viele Fäden er hat.</summary>
public readonly record struct Vorgang(int Pid, string Name, long Zeit, long Speicher, int Faeden = 1);
/// <summary>Ein Programm mit allen seinen Prozessen zusammen.</summary>
/// <param name="Anteil">Prozent der ganzen Rechenleistung</param>
public sealed record Verbrauch(string Name, int Pid, double Anteil, long Speicher);

/// <summary>Das Rechnen für die Werte des Rechners, ohne Windows. Windows zählt nur hoch; was gerade geschieht, ist der Unterschied zwischen zwei Blicken.</summary>
public static partial class Auslastung
{
    /// <summary>Auslastung je Kern in Prozent, <c>null</c>, wenn die Blicke nicht zusammenpassen.</summary>
    /// <param name="alt">je Kern: Zeit im Leerlauf und Zeit überhaupt</param>
    public static double[]? Kerne(IReadOnlyList<(long Leer, long Alles)>? alt, IReadOnlyList<(long Leer, long Alles)>? neu)
    {
        if (alt is null || neu is null || alt.Count != neu.Count || neu.Count == 0) return null;
        var r = new double[neu.Count];
        for (var i = 0; i < r.Length; i++)
        {
            double alles = neu[i].Alles - alt[i].Alles, leer = neu[i].Leer - alt[i].Leer;
            r[i] = alles > 0 ? Math.Clamp(100 * (1 - leer / alles), 0, 100) : 0;
        }
        return r;
    }

    /// <summary>Zuwachs je Sekunde. Fiel der Zähler zurück, etwa nach einem Netzwechsel, gibt es keinen Wert.</summary>
    public static double? JeSekunde(long? alt, long? neu, double sekunden) => alt is { } a && neu is { } n && n >= a && sekunden > .05 ? (n - a) / sekunden : null;

    /// <summary>Wer gerade am meisten rechnet. Ein Browser hat Dutzende Prozesse, gemeint ist er als Ganzes.</summary>
    public static List<Verbrauch> Hungrige(IEnumerable<Vorgang>? alt, IReadOnlyList<Vorgang> neu, double sekunden, int kerne, int zahl)
    {
        var vorher = (alt ?? []).DistinctBy(v => v.Pid).ToDictionary(v => v.Pid);
        var ganz = Math.Max(sekunden, .05) * 1e7 * Math.Max(1, kerne);
        // Dieselbe Nummer mit anderem Namen ist ein anderer Prozess.
        double neues(Vorgang v) => alt is null ? 0 : vorher.TryGetValue(v.Pid, out var a) && a.Name == v.Name ? Math.Max(0, v.Zeit - a.Zeit) : v.Zeit;
        return [.. neu.Where(v => v.Pid != 0 && v.Name.Length > 0).GroupBy(v => v.Name, StringComparer.OrdinalIgnoreCase)
            .Select(g => new Verbrauch(g.Key, g.MaxBy(v => v.Speicher).Pid, Math.Min(100, 100 * g.Sum(neues) / ganz), g.Sum(v => v.Speicher)))
            .OrderByDescending(v => Math.Round(v.Anteil, 1)).ThenByDescending(v => v.Speicher).Take(zahl)];
    }

    /// <summary>Welche Programme den meisten Arbeitsspeicher belegen.</summary>
    public static List<Verbrauch> Grosse(IReadOnlyList<Vorgang> l, int zahl) => [.. Hungrige(null, l, 1, 1, int.MaxValue).OrderByDescending(v => v.Speicher).Take(zahl)];

    [GeneratedRegex("luid_0x([0-9A-Fa-f]+)_0x([0-9A-Fa-f]+)(?:_phys_(\\d+))?(?:_eng_(\\d+))?")] private static partial Regex Karte();
    /// <summary>Die Kennung der Grafikkarte im Namen eines Zählers.</summary>
    public static ulong? Kennung(string zaehler) => Karte().Match(zaehler) is { Success: true } m ? ulong.Parse(m.Groups[1].Value, NumberStyles.HexNumber, CultureInfo.InvariantCulture) << 32 | ulong.Parse(m.Groups[2].Value, NumberStyles.HexNumber, CultureInfo.InvariantCulture) : null;
    /// <summary>
    /// Auslastung je Grafikkarte. Windows zählt je Prozess und Rechenwerk; zusammen gehören die Prozesse desselben Werks. Es gilt das am stärksten belastete Werk, wie im Task-Manager.
    /// </summary>
    public static Dictionary<ulong, double> Grafik(IEnumerable<(string Name, double Wert)> zaehler)
    {
        var werke = new Dictionary<(ulong, string), double>();
        foreach (var (name, wert) in zaehler)
        {
            if (Karte().Match(name) is not { Success: true } m || !double.IsFinite(wert)) continue;
            var k = (Kennung(name)!.Value, m.Groups[3].Value + "/" + m.Groups[4].Value);
            werke[k] = werke.GetValueOrDefault(k) + Math.Max(0, wert);
        }
        return werke.GroupBy(w => w.Key.Item1).ToDictionary(g => g.Key, g => Math.Min(100, g.Max(w => w.Value)));
    }

    [GeneratedRegex(@"\((?:R|TM|C)\)|®|™|\bCPU\b|\bProcessor\b|\b\d+-Core\b|\bwith Radeon.*$|@.*$|\bLaptop GPU\b", RegexOptions.IgnoreCase)] private static partial Regex Beiwerk();
    /// <summary>Der Name des Bausteins ohne Warenzeichen und Taktangabe.</summary>
    public static string Name(string? roh) => Regex.Replace(Beiwerk().Replace(roh ?? "", " "), @"\s+", " ").Trim();

    /// <summary>Auf eine Stelle nach dem Komma, damit nicht jede Winzigkeit neu gesendet wird.</summary>
    public static double Rund(double v, int stellen = 1) => Math.Round(v, stellen, MidpointRounding.AwayFromZero);
}

/// <summary>Was die Anzeigen auf dem Hintergrund brauchen und wer sie gerade sieht. Sieht niemand hin, wird nichts gemessen.</summary>
public sealed record Bedarf(bool Rechner, bool Klang, bool Maus, bool Musik)
{
    public static readonly Bedarf Nichts = new(false, false, false, false);
    public static Bedarf Aus(Wert d) => new(d["rechner"].Ja == true, d["klang"].Ja == true, d["maus"].Ja == true, d["musik"].Ja == true);
    public Bedarf Und(Bedarf b) => new(Rechner || b.Rechner, Klang || b.Klang, Maus || b.Maus, Musik || b.Musik);
}

/// <summary>Erkennt einen Klick auf dem freien Schreibtisch, ohne ihn jemandem wegzunehmen: gedrückt und losgelassen am selben Fleck. Ein Auswahlrahmen oder ein langes Halten zählt nicht.</summary>
public sealed class Wandklick
{
    public const int Spielraum = 6;
    public const double Hoechstens = 0.7;
    private (double X, double Y, DateTime Zeit)? unten;
    /// <param name="frei">Liegt an dieser Stelle wirklich der Schreibtisch, kein Fenster?</param>
    public void Runter(double x, double y, bool frei, DateTime jetzt) => unten = frei ? (x, y, jetzt) : null;
    public bool Hoch(double x, double y, bool frei, DateTime jetzt)
    {
        var u = unten;
        unten = null;
        return frei && u is { } p && Math.Abs(p.X - x) <= Spielraum && Math.Abs(p.Y - y) <= Spielraum && (jetzt - p.Zeit).TotalSeconds <= Hoechstens;
    }
}
