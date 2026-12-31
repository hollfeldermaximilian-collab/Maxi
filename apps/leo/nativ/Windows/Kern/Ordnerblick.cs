namespace Leo;

/// <summary>
/// Sieht am Inhalt eines Ordners, was seit dem letzten Blick fertig dazugekommen ist. Halb geladenes zählt erst, wenn es zweimal gleich groß dalag.
/// Rechnet nur, liest nichts: Der Ordner wird von außen hereingereicht. Zwilling: Kern/Sources/LeoKern/Ordnerblick.swift.
/// </summary>
public sealed class Ordnerblick
{
    private static readonly string[] halb = [".crdownload", ".part", ".partial", ".download", ".opdownload", ".tmp", ".temp", ".aria2", ".!ut"];
    /// <summary>Bekannt: Größe -1. Sonst die Größe beim letzten Blick, solange die Datei noch auf ihren zweiten wartet.</summary>
    private Dictionary<string, long>? stand;

    /// <summary>So nennen Browser, was sie gerade erst laden.</summary>
    public static bool Unfertig(string name) => halb.Any(e => name.EndsWith(e, StringComparison.OrdinalIgnoreCase));
    private static bool Zaehlt(string name) => !Unfertig(name) && !name.StartsWith('.') && !name.StartsWith("~$", StringComparison.Ordinal) && !name.Equals("desktop.ini", StringComparison.OrdinalIgnoreCase) && !name.Equals("Thumbs.db", StringComparison.OrdinalIgnoreCase);

    /// <summary>Der erste Blick meldet nichts: Was da liegt, ist bekannt. Nur leere Dateien nicht, denn so legt Firefox das Ziel an, bevor es fertig ist.</summary>
    public List<(string Name, long Groesse)> Sieh(IEnumerable<(string Name, long Groesse)> jetzt)
    {
        var (neu, fertig) = (new Dictionary<string, long>(StringComparer.Ordinal), new List<(string, long)>());
        foreach (var (name, groesse) in jetzt)
        {
            if (!Zaehlt(name)) continue;
            if (stand is null) neu[name] = groesse > 0 ? -1 : 0;
            else if (!stand.TryGetValue(name, out var vorher)) neu[name] = groesse;
            else if (vorher < 0) neu[name] = -1;
            else if (groesse > 0 && groesse == vorher) { neu[name] = -1; fertig.Add((name, groesse)); }
            else neu[name] = groesse;
        }
        stand = neu;
        return fertig;
    }
}
