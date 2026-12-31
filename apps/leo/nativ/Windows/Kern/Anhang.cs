namespace Leo;

/// <summary>Regeln für Dateien, die an Mails hängen. Den Namen hat ein Fremder gewählt, und der Inhalt kommt von ihm.</summary>
public static class Anhang
{
    /// <summary>Größer liest und holt L.E.O. sie nicht.</summary>
    public const long Hoechstens = 25_000_000;

    // Nur was ein gewöhnliches Programm anzeigt. Alles andere lässt sich sichern, aber nicht von hier aus starten.
    private static readonly HashSet<string> zeigbar = ["pdf", "jpg", "jpeg", "png", "gif", "webp", "heic", "bmp", "tif", "tiff", "txt", "csv", "docx", "xlsx", "pptx", "odt", "ods", "odp", "rtf", "ics", "vcf", "mp3", "m4a", "wav", "mp4", "mov"];

    public static bool Oeffenbar(string name) => zeigbar.Contains(Path.GetExtension(name).TrimStart('.').ToLowerInvariant());

    /// <summary>Ein Dateiname ohne Pfad und ohne Zeichen, die etwas anderes vortäuschen, als dasteht („rechnung\u202Efdp.exe“).</summary>
    public static string Name(string? roh, int nr)
    {
        var s = (roh ?? "").Split('/', '\\')[^1];
        s = string.Concat(s.Select(c => c is ':' or '*' or '?' or '"' or '<' or '>' or '|' ? '-' : char.IsControl(c) || char.GetUnicodeCategory(c) == System.Globalization.UnicodeCategory.Format ? '\0' : c)).Replace("\0", "", StringComparison.Ordinal).Trim().TrimEnd('.', ' ');
        if (s.Length > 120) { var e = Path.GetExtension(s); s = e.Length is > 0 and < 12 ? s[..(120 - e.Length)].TrimEnd() + e : s[..120]; }
        return s.Trim('.').Length == 0 ? $"Anhang {nr}" : s;
    }
}
